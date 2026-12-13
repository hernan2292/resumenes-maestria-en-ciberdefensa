# Resumen técnico — los algoritmos de BPM, uno por uno

> **Para qué es.** Para que entiendas cada algoritmo que usa BPM: qué es, cómo funciona por dentro, con qué parámetros lo usamos, por qué lo elegimos y dónde están sus límites. Los parámetros están sacados del código, no de la spec.
>
> **Cómo está ordenado:**
> 1. Mapa general.
> 2. Primitivas simétricas: AES-GCM, HMAC, HKDF y Argon2id.
> 3. Primitivas asimétricas clásicas: X25519 y Ed25519.
> 4. Primitivas poscuánticas: ML-KEM y ML-DSA.
> 5. Construcciones que combinan primitivas: ECIES, cifrado híbrido, búsqueda cifrada, ticket y rotación.
> 6. Criptografía del servidor: hash de contraseña, JWT y TOTP.
> 7. Conceptos transversales.

---

## 0. Mapa general

| Algoritmo | Tipo | Dónde corre | Para qué lo usa BPM | Estándar |
|---|---|---|---|---|
| Argon2id | KDF basada en contraseña | navegador y servidor | contraseña → semilla maestra; hash de login | RFC 9106 |
| HKDF-SHA256 | KDF | navegador | semilla → 7 subclaves; clave de cada sobre ECIES | RFC 5869 |
| AES-256-GCM | cifrado autenticado (AEAD) | navegador y servidor | documentos, títulos, sobres, posting lists, secreto TOTP | NIST SP 800-38D |
| HMAC-SHA256 | PRF / MAC | navegador y servidor | trapdoors y etiquetas de alcance; JWT | RFC 2104 |
| X25519 | intercambio de claves (ECDH) | navegador | mitad clásica del sobre ECIES | RFC 7748 |
| Ed25519 | firma digital | navegador y servidor | mitad clásica de la firma del ticket | RFC 8032 |
| ML-KEM-768 | KEM poscuántico | navegador | mitad poscuántica del sobre ECIES | FIPS 203 |
| ML-DSA-65 | firma poscuántica | navegador y servidor | mitad poscuántica de la firma del ticket | FIPS 204 |
| TOTP | segundo factor (HMAC-SHA1) | servidor y celular | 2FA obligatorio para médicos | RFC 6238 |

Hay una regla que ordena todo: **lo simétrico cifra y busca; lo asimétrico transporta claves y firma.** Además, toda la criptografía de datos clínicos corre en el navegador. El servidor solo guarda, compara bytes opacos y verifica firmas.

---

# Parte 1 — Primitivas simétricas

## 1. AES-256-GCM

**Qué es.** Es un cifrado autenticado (AEAD, *Authenticated Encryption with Associated Data*). En una sola operación da:
- **confidencialidad:** nadie lee el contenido sin la clave;
- **integridad y autenticidad:** si alguien cambia un solo bit, el descifrado falla en vez de devolver basura.

**Cómo funciona por dentro.** GCM es la combinación de dos piezas:
- **AES en modo CTR (contador).** AES cifra bloques de 16 bytes. En CTR no cifra el mensaje directamente: cifra un contador (IV‖1, IV‖2, …) y hace XOR del resultado con el texto. Así AES se usa como un generador de flujo y se puede paralelizar.
- **GHASH.** Es un MAC polinomial sobre el cuerpo GF(2¹²⁸) con una clave H = AES_K(0¹²⁸). Recorre el texto cifrado y los datos asociados, y produce el **tag** de 16 bytes.

Para descifrar, primero se recalcula el tag. Si no coincide, se rechaza todo.

**Parámetros en BPM** ([aesGcm.ts](osa/client/src/crypto/aesGcm.ts)):
- Clave de 256 bits.
- IV de 96 bits (12 bytes), aleatorio y distinto en cada cifrado.
- Tag de 128 bits.
- Formato que se guarda: `IV(12) ‖ texto cifrado ‖ tag(16)`, o sea 28 bytes fijos de overhead.
- En el navegador se usa **WebCrypto** (`crypto.subtle`), nativo y rápido. En el servidor, Go `crypto/cipher`.

**Dónde se usa:**
- contenido, título y tipo de cada documento, bajo `K_doc`;
- el sobre simétrico de `K_doc`, bajo `K_enc`;
- las posting lists del índice y el nombre del alcance de una delegación, bajo `K_enc`;
- la parte DEM (simétrica) de cada sobre ECIES;
- en el servidor, el secreto TOTP en reposo.

**Padding de los documentos.** Antes de cifrar se agrega padding estilo ISO/IEC 7816-4: un byte `0x80` y después ceros. El largo se calcula para que el blob final, incluidos los 28 bytes de IV y tag, sea **múltiplo exacto de 64 KiB**. Así el tamaño no revela si el documento es una receta corta o un informe largo, y el servidor rechaza cualquier blob que no cumpla. Títulos, sobres y posting lists no llevan padding porque su largo ya es casi fijo.

**Por qué este y no otro.** Es el AEAD estándar, tiene aceleración por hardware (AES-NI) y está en WebCrypto en todos los navegadores. ChaCha20-Poly1305 sería igual de bueno, pero WebCrypto no lo trae.

**Límites y ataques que tenés que conocer:**
- **Reutilizar un nonce es catastrófico.** Si se repite un IV con la misma clave:
  - el XOR de los dos textos cifrados es el XOR de los dos textos planos;
  - además se puede recuperar H y **falsificar tags**.

  Por eso el IV es aleatorio en cada cifrado.
- **Límite de uso con IV aleatorio de 96 bits.** La recomendación del NIST es no pasar de unos 2³² cifrados por clave. `K_doc` cifra solo 3 cosas, así que está lejísimos; `K_enc` cifra posting lists y sobres, también lejos.
- **Frente a la computación cuántica:** Grover reduce la seguridad a la raíz cuadrada, así que AES-256 queda en ~128 bits. Es suficiente.

---

## 2. HMAC-SHA256

**Qué es.** Es un MAC basado en una función hash. En la práctica se lo trata como una **PRF** (función pseudoaleatoria): con la clave, la salida es determinística; sin la clave, es indistinguible de bytes al azar.

**Cómo funciona.** `HMAC(K, m) = H((K ⊕ opad) ‖ H((K ⊕ ipad) ‖ m))`. El doble hash con dos máscaras distintas evita el ataque de extensión de longitud que sí tiene un `SHA256(K‖m)` ingenuo.

**Dónde se usa en BPM** ([sseCore.ts](osa/client/src/crypto/sseCore.ts)):
- **Trapdoor de búsqueda:** `L_w = HMAC-SHA256(K_idx, w ‖ 0x01)`. La palabra `w` se normaliza antes: minúsculas y sin acentos.
- **Etiqueta de alcance:** `HMAC-SHA256(K_idx, "SCOPE#categoría" ‖ 0x02)`.
- **Separación de dominios:** el `0x01` y el `0x02` finales hacen que un trapdoor de palabra nunca pueda coincidir con una etiqueta de alcance, aunque usen la misma clave.
- **Dentro de HKDF**, que está construida con HMAC.
- **En el servidor,** en el JWT (HS256) y en TOTP (HMAC-SHA1).

**Por qué es la pieza clave de la búsqueda.** Es determinística: la misma palabra con la misma clave da siempre la misma etiqueta. Eso permite que el servidor busque por igualdad. Y como es una PRF, el servidor no puede invertirla ni probar un diccionario sin `K_idx`.

**Límite.** Ser determinística es justamente lo que filtra el **patrón de búsqueda**: dos búsquedas de "glucosa" producen la misma etiqueta y el servidor ve que se repitió. Más detalle en la sección 9.

---

## 3. HKDF-SHA256

**Qué es.** Es una función de derivación de claves. A partir de material secreto con buena entropía saca varias claves independientes. **No sirve para contraseñas** (para eso está Argon2id): asume que la entrada ya es fuerte.

**Cómo funciona.** Tiene dos etapas:
1. **Extract:** `PRK = HMAC(salt, IKM)`. Concentra la entropía de la entrada en una clave pseudoaleatoria uniforme. Si no hay salt, se usa un salt de ceros.
2. **Expand:** `T(i) = HMAC(PRK, T(i−1) ‖ info ‖ i)`. Estira la PRK a la longitud pedida.

El parámetro **`info`** es una etiqueta de contexto: con distinto `info` salen claves independientes.

**Dónde se usa en BPM** ([keyDerivation.ts](osa/client/src/crypto/keyDerivation.ts)):

1. **Siete subclaves desde la semilla maestra.** Cada una tiene su `info`:

   | `info` | Largo | Qué sale |
   |---|---|---|
   | `osa/identity-x25519` | 32 B | clave privada X25519 (recibir sobres) |
   | `osa/identity-ed25519` | 32 B | semilla Ed25519 (firmar) |
   | `osa/identity-mlkem768` | 64 B | semilla `d‖z` de ML-KEM-768 |
   | `osa/identity-mldsa65` | 32 B | semilla `ξ` de ML-DSA-65 |
   | `osa/k-enc` | 32 B | `K_enc`: cifrado simétrico del paciente |
   | `osa/k-idx` | 32 B | `K_idx`: clave del índice de búsqueda |
   | `osa/k-mask` | 32 B | `K_mask`: reservada, sin uso |

2. **La clave de cada sobre ECIES.** Combina los secretos compartidos con salt y `info`; está en la sección 7.

**Qué te da la separación de dominios.** Si alguien obtiene `K_idx`, no puede calcular `K_enc` ni las claves privadas: HKDF es de un solo sentido y cada `info` da una salida independiente. Por eso compartir `K_idx` y `K_enc` con un médico no le entrega la identidad del paciente.

**Por qué las etiquetas dicen `osa`.** Son parte del protocolo. Si se cambian, cambian todas las claves y cada cuenta pierde sus documentos (adenda, punto 27).

---

## 4. Argon2id

**Qué es.** Es una función de derivación desde contraseña, **lenta y con mucha memoria a propósito** (*memory-hard*). Ganó la Password Hashing Competition en 2015 y está estandarizada en el RFC 9106.

**El problema que resuelve.** Una contraseña tiene poca entropía. Si la derivación fuera rápida, como un SHA-256, un atacante con GPU o ASIC probaría miles de millones de contraseñas por segundo. Argon2id hace que **cada intento cueste 64 MiB de RAM y varias pasadas sobre ella**. La memoria es cara de paralelizar en hardware dedicado, y ahí está la ventaja frente a PBKDF2 o bcrypt.

**Cómo funciona.**
- Llena una matriz de bloques de 1 KiB (m = 65 536 bloques = 64 MiB), dividida en p carriles.
- Cada bloque se calcula mezclando bloques anteriores con una función de compresión basada en BLAKE2b.
- Hace t pasadas sobre la matriz.
- La "id" es un híbrido:
  - la primera mitad de la primera pasada elige los bloques de forma **independiente de los datos** (como Argon2i), lo que resiste ataques de canal lateral por tiempo o caché;
  - el resto, de forma **dependiente de los datos** (como Argon2d), lo que resiste los *trade-offs* tiempo-memoria de las GPU.

**Dos usos independientes en BPM** (adenda, punto 13):

| | Navegador (cifrado) | Servidor (login) |
|---|---|---|
| Archivo | [keyDerivation.ts](osa/client/src/crypto/keyDerivation.ts) | [password.go](osa/server/internal/crypto/password.go) |
| Parámetros | t=3, m=64 MiB, p=4, salida 32 B | t=3, m=64 MiB, p=4, salida 32 B |
| Salt | `kdf_salt`, 32 B, generado en el registro | aleatorio de 16 B, propio del servidor |
| Resultado | semilla maestra (nunca sale del navegador) | hash `$argon2id$v=19$...` guardado en la base |
| Comparación | — | tiempo constante (`subtle.ConstantTimeCompare`) |

Los parámetros (t=3, 64 MiB, p=4) son la segunda configuración recomendada por el RFC 9106.

**Por qué dos derivaciones con salts distintos.** Si roban la base y crackean el hash del login, eso no da la semilla de cifrado, ni al revés: son cálculos independientes. Igual, la contraseña es una sola. Quien la adivine por fuerza bruta contra el hash del servidor tiene las dos cosas. Por eso OPAQUE queda como trabajo futuro: con OPAQUE el servidor nunca vería la contraseña.

---

# Parte 2 — Asimétrico clásico (curvas elípticas)

## 5. X25519 (ECDH sobre Curve25519)

**Qué es.** Es un intercambio de claves Diffie-Hellman sobre la curva elíptica Curve25519. Dos partes, cada una con su par de claves, llegan al mismo secreto compartido sin haberlo transmitido nunca.

**Cómo funciona.**
- Curve25519 es una curva de Montgomery, `y² = x³ + 486662x² + x`, sobre el primo `p = 2²⁵⁵ − 19`; de ahí el nombre.
- La clave privada es un escalar `a` de 32 bytes, "clampeado": se fijan algunos bits para evitar subgrupos pequeños.
- La clave pública es `A = a·G`, donde G es el punto base.
- El secreto compartido es `S = a·B = b·A = ab·G`.
- La seguridad descansa en el **problema del logaritmo discreto en curvas elípticas (ECDLP):** conocido `A`, no se puede calcular `a`.
- Da ~128 bits de seguridad con claves de 32 bytes. RSA necesita ~3072 bits para lo mismo.

**Por qué X25519 y no P-256.** Fue diseñada para ser difícil de implementar mal:
- la *Montgomery ladder* es de tiempo constante por construcción;
- no hay que validar puntos.

WebCrypto no la soporta de forma pareja en todos los navegadores, así que usamos `@noble/curves`, una librería auditada (adenda, punto 10).

**En BPM.** Cada usuario tiene un par X25519 derivado de su contraseña. La clave pública queda en el servidor. Es la mitad clásica de los sobres ECIES: sirve para que el Dr. Pérez le cierre un sobre a Ana sin haber hablado nunca con ella. La clave privada nunca se guarda: se recalcula en cada login.

**Límite.** El **algoritmo de Shor** resuelve el ECDLP en tiempo polinomial en una computadora cuántica suficientemente grande. Por eso se combina con ML-KEM.

---

## 6. Ed25519 (firma EdDSA)

**Qué es.** Es la firma digital EdDSA sobre una curva de Edwards "retorcida" (*twisted Edwards*), birracionalmente equivalente a Curve25519. Sirve para probar quién escribió un mensaje (autenticidad) y que nadie lo cambió (integridad). Además da **no repudio**: solo el dueño de la clave privada pudo firmar.

**Cómo funciona, a grandes rasgos:**
1. Con la clave privada se calculan, mediante SHA-512, un escalar `a` y un prefijo secreto.
2. El nonce se obtiene de forma **determinística**: `r = H(prefijo ‖ M)`. No depende de un generador aleatorio en el momento de firmar.
3. Se calculan `R = r·G` y `S = r + H(R ‖ A ‖ M)·a`.
4. La firma es `(R, S)`, de 64 bytes.
5. Para verificar se comprueba que `S·G = R + H(R ‖ A ‖ M)·A`.

**Por qué importa el nonce determinístico.** En ECDSA, si se repite el nonce aleatorio, o si es apenas sesgado, se recupera la clave privada. Así se rompió la firma de la PlayStation 3. Ed25519 elimina ese riesgo de diseño.

**Tamaños:** clave pública de 32 B, firma de 64 B.

**En BPM.** Es la mitad clásica de la firma del ticket de delegación. Firma Ana en el navegador y verifican dos partes:
- el servidor, con Go `crypto/ed25519`;
- el médico, de nuevo en su navegador.

**Límite.** También cae ante Shor. Por eso va siempre junto con ML-DSA.

---

# Parte 3 — Poscuántico

## Contexto: qué rompe una computadora cuántica

- **Shor:** factoriza y calcula logaritmos discretos en tiempo polinomial. **Rompe RSA, Diffie-Hellman, ECDH (X25519) y ECDSA/EdDSA (Ed25519).** Es una ruptura total, no una degradación.
- **Grover:** acelera la búsqueda exhaustiva de forma cuadrática. Una clave de n bits pasa a valer n/2. **AES-256 queda en ~128 bits y SHA-256/HMAC siguen bien.** Toda la parte simétrica de BPM, incluida la búsqueda, ya era resistente.
- **"Guardar hoy, descifrar mañana"** (*harvest now, decrypt later*): alguien roba hoy la base con los sobres y la abre cuando tenga la computadora cuántica. Para datos médicos, que tienen que seguir siendo secretos décadas, este es el riesgo real. Por eso se migra **ahora**.
- **Las firmas son menos urgentes.** Una firma solo tiene que resistir mientras el ticket sea válido (máximo 2 horas). Igual se agregó ML-DSA, por consistencia y para el no repudio a largo plazo.

## 7a. ML-KEM-768 (FIPS 203, ex Kyber)

**Qué es.** Es un **KEM** (*Key Encapsulation Mechanism*), estandarizado por el NIST en agosto de 2024. Un KEM no cifra un mensaje elegido: tiene tres operaciones.
- `KeyGen() → (ek, dk)`.
- `Encaps(ek) → (ct, K)`: genera un secreto K al azar y su encapsulado `ct`.
- `Decaps(dk, ct) → K`: el dueño de `dk` recupera K.

Es la contraparte poscuántica de "hacer un ECDH con una clave efímera".

**En qué problema se basa: Module-LWE** (*Learning With Errors* sobre módulos de retículos).
- Trabaja con polinomios de grado 256 con coeficientes módulo q = 3329, en matrices k×k; en la versión 768, k = 3.
- La clave pública es esencialmente `t = A·s + e`, donde `s` es el secreto y `e` es un "error" pequeño.
- Sin el error, recuperar `s` sería álgebra lineal trivial. Con el error, es un problema de retículos para el que no se conoce un algoritmo eficiente, **ni siquiera cuántico**.

**Cómo llega a IND-CCA2.** La base es un cifrado de clave pública con seguridad IND-CPA. Encima se aplica una variante de la **transformación de Fujisaki-Okamoto**:
- al desencapsular, se vuelve a cifrar y se compara con `ct`;
- si no coincide, devuelve un K pseudoaleatorio en vez de un error (*implicit rejection*).

Así un atacante no aprende nada mandando textos cifrados manipulados.

**Tamaños de ML-KEM-768** (categoría 3 del NIST, comparable a AES-192):

| Elemento | Tamaño |
|---|---|
| clave pública (ek) | 1184 B |
| clave privada (dk) | 2400 B |
| texto cifrado (ct) | 1088 B |
| secreto compartido K | 32 B |

**En BPM.**
- La clave se genera de forma determinística desde una semilla `d‖z` de 64 B que sale de HKDF. Igual que con las demás, no se guarda: se recalcula en cada login.
- Se usa con `@noble/post-quantum` 0.7.1. El servidor no hace KEM: solo guarda la clave pública.

**Por qué 768 y no 512 o 1024.** 768 es el punto que recomiendan la mayoría de las guías y el que usan los navegadores en TLS (X25519MLKEM768). 512 tiene menos margen y 1024 agrega tamaño sin necesidad para este caso.

## 7b. ML-DSA-65 (FIPS 204, ex Dilithium)

**Qué es.** Es la firma digital poscuántica estandarizada por el NIST en 2024.

**En qué se basa.** En Module-LWE y Module-SIS (*Short Integer Solution*) sobre los mismos tipos de retículos. La construcción es **"Fiat-Shamir con abortos":**
1. El firmante elige un vector enmascarador `y`.
2. Calcula un desafío `c = H(mensaje ‖ compromiso)`.
3. Arma la respuesta `z = y + c·s`.
4. Si `z` revelaría información sobre el secreto `s` (porque cae fuera de cierto rango), **aborta y vuelve a intentar**.

Este rechazo es lo que hace que la firma no filtre la clave.

**Tamaños de ML-DSA-65** (categoría 3):

| Elemento | Tamaño |
|---|---|
| clave pública | 1952 B |
| clave privada | 4032 B |
| firma | 3309 B (vs. 64 B de Ed25519) |

**En BPM.**
- La clave se genera de forma determinística desde una semilla `ξ` de 32 B que sale de HKDF.
- Firma el mismo mensaje que Ed25519.
- La verifican el servidor (Go `crypto/mldsa`) y el médico (`@noble/post-quantum`).
- Probamos la interoperabilidad: una firma hecha con noble verifica en Go.
- El servidor exige exactamente 3309 bytes antes de verificar.

**Costo de todo lo poscuántico:** ~1 KB más por sobre y ~3.3 KB más por firma. Es aceptable porque se usa en claves y tickets, no en documentos.

---

# Parte 4 — Construcciones

## 8. ECIES híbrido (sobres de clave)

**Qué es.** ECIES (*Elliptic Curve Integrated Encryption Scheme*) sirve para cifrarle algo a alguien de quien solo tenés la clave pública. Es un esquema **KEM/DEM**:
- un KEM acuerda una clave simétrica;
- un DEM (*Data Encapsulation Mechanism*, aquí AES-GCM) cifra los datos con ella.

**Cómo lo arma BPM, versión 3 híbrida** ([keyExchange.ts](osa/client/src/crypto/keyExchange.ts)). Para cerrarle un sobre a Ana, el emisor:
1. Genera un par X25519 **efímero** `(e, E)`. Se usa una vez y se descarta.
2. Calcula `S₁ = X25519(e, PK_x25519_Ana)`.
3. Calcula `(ct, S₂) = ML-KEM.Encaps(PK_mlkem_Ana)`.
4. Deriva la clave del sobre con HKDF:
   `k = HKDF(IKM = S₁ ‖ S₂, salt = E ‖ PK_x25519_Ana ‖ ct, info = "osa/ecies-v3/<uso>")`.
5. Cifra con AES-GCM bajo `k`.
6. Borra de memoria S₁ y S₂ (`fill(0)`).

**Formato del sobre:** `0x03 ‖ E(32) ‖ ct_mlkem(1088) ‖ IV(12) ‖ texto cifrado ‖ tag(16)`. Para un `K_doc` de 32 bytes da **1181 bytes**.

**Las tres decisiones de diseño que te pueden preguntar:**
- **Combinador por concatenación.** Concatenar `S₁ ‖ S₂` antes del KDF es el combinador estándar; es lo que hacen X-Wing y X25519MLKEM768 en TLS. La clave es segura **mientras al menos uno** de los dos secretos lo sea: si cae X25519 protege ML-KEM, y si se encuentra una falla en ML-KEM, que es nuevo, protege X25519.
- **Atar el contexto en el salt** (`E ‖ PK ‖ ct`). La clave queda ligada a este sobre y a este destinatario. Impide reusar o mezclar componentes de sobres distintos.
- **`info` con el uso.** Las etiquetas son `document-key` y `delegation-keys`. Un sobre de `K_doc` no se puede hacer pasar por un sobre de delegación.

**Versiones, por compatibilidad:**
- **v3** es la híbrida.
- **v2** es solo X25519, con salt `E‖PK`. Se usa para cuentas viejas que todavía no tienen clave ML-KEM.
- **v1** es la original, sin salt.

Para abrir se prueba v3, después v2, después v1; el tag de GCM dice cuál era la correcta. La rotación de clave pasa todo a v3.

**Límite: ECIES no autentica al emisor.** Prueba que solo Ana puede abrir el sobre, pero **no quién lo cerró**: cualquiera con su clave pública puede hacerlo. Por eso los documentos subidos no prueban su origen. Si te preguntan, la solución es que el médico firme la subida con Ed25519 y ML-DSA (es trabajo futuro).

## 9. Cifrado híbrido del documento: K_doc y doble sobre

**El esquema** ([documentCrypto.ts](osa/client/src/services/documentCrypto.ts)):
1. Por cada documento se genera una `K_doc` aleatoria de 32 B con `crypto.getRandomValues`.
2. Con AES-GCM bajo `K_doc` se cifran el contenido (con padding a 64 KiB), el título y el tipo de estudio.
3. `K_doc` se guarda en dos sobres:
   - **Sobre asimétrico,** siempre: ECIES híbrido para la clave pública de Ana. Lo puede cerrar cualquiera, por ejemplo un médico que sube un estudio.
   - **Sobre simétrico,** opcional: AES-GCM bajo `K_enc`. Se crea cuando quien sube tiene `K_enc`, que es el caso de Ana o de un médico con delegación vigente. Con él, un médico delegado abre el documento sin necesitar la clave privada de Ana.

**Por qué "cifrado híbrido".** Lo asimétrico es lento y caro en tamaño, así que solo mueve 32 bytes. Lo simétrico hace el trabajo pesado. Es el mismo principio que TLS o PGP.

**Por qué una clave por documento.** Para rotar la identidad de Ana alcanza con volver a cerrar 32 bytes por documento. No hay que volver a cifrar los archivos. Además, si se filtra la clave de un documento, no se comprometen los demás.

## 10. Búsqueda cifrada (SSE-2)

**Qué es.** *Searchable Symmetric Encryption.* Sirve para que el dueño de los datos busque palabras en documentos cifrados que están en un servidor, sin que el servidor sepa qué palabra buscó ni qué dicen los documentos. El esquema base es el SSE-2 de Curtmola, Garay, Kamara y Ostrovsky (2006), con seguridad adaptativa.

**Cómo está armado el índice invertido:**
- Para cada palabra `w`, la clave de la tabla es `L_w = HMAC(K_idx, w ‖ 0x01)`.
- El valor es la posting list `P_w = AES-GCM_{K_enc}(lista de IDs de documentos)`.
- El servidor ve una tabla de pares (32 bytes opacos → bytes cifrados).

**Cómo funciona una búsqueda:**
1. Ana escribe "glucosa". Su navegador calcula `L_glucosa` y le agrega **3 trapdoors señuelo**: HMACs de palabras aleatorias, indistinguibles de los reales.
2. El servidor busca esas etiquetas por igualdad y devuelve las posting lists cifradas que encuentre.
3. El navegador descifra con `K_enc`, obtiene los IDs y pide esos documentos.

**Quién escribe el índice.** Ana indexa sus documentos. Un médico solo puede escribir el índice con una delegación vigente, y el servidor lo exige. Si un médico sube un documento sin delegación, no tiene `K_idx`, así que el documento queda marcado como `needs_indexing` y el navegador de Ana lo indexa la próxima vez.

**Ventaja frente a PEKS** (búsqueda con clave pública, Boneh et al. 2004). En PEKS cualquiera puede calcular un "cifrado de la palabra" con la clave pública, así que el servidor puede probar un diccionario contra un trapdoor y descubrir la palabra. En SSE las etiquetas salen de una PRF con clave secreta: **sin `K_idx` no hay diccionario posible.**

**La fuga, que es lo que más preguntan:**

| Fuga | Qué ve el servidor | Mitigación en BPM |
|---|---|---|
| Patrón de búsqueda | que dos búsquedas son de la misma palabra (misma etiqueta) | ninguna: los señuelos ocultan cuántas palabras se buscan, pero no que una se repite (cambian en cada búsqueda y la real es la única que se repite) |
| Patrón de acceso | qué documentos devuelve cada búsqueda | ninguna criptográfica (haría falta ORAM) |
| Volumen / tamaño | cuántos resultados hay y de qué tamaño son | padding a 64 KiB en los documentos |
| Sin *forward privacy* | si se agrega un documento, el servidor puede comprobar si contiene palabras buscadas antes | trabajo futuro: Sophos (Bost, 2016) |

**Ataques de la literatura** (para nombrar, no para detallar):
- **IKK (2012)** y los ***leakage-abuse attacks*** de Cash et al. (2015): con conocimiento previo de los documentos, se reconstruyen consultas a partir del patrón de acceso.
- ***File-injection*** de Zhang, Katz y Papamanthou (2016): si el atacante puede **meter documentos** en el índice de la víctima, sabe qué palabras tienen; viendo cuáles vuelven en cada búsqueda, deduce la palabra buscada. En BPM es relevante porque **subir no depende de la delegación ni va firmado**: un servidor malicioso, o un médico en complicidad con él, podría inyectar documentos que Ana después indexaría. Es otro motivo para firmar las subidas. *Forward privacy* también ayuda contra este ataque.

**Etiquetas de alcance.** Cuando Ana limita una delegación a "cardiología", el documento lleva `HMAC(K_idx, "SCOPE#cardiologia" ‖ 0x02)` y el ticket, la misma etiqueta. El servidor aplica la restricción **comparando dos HMACs**, sin saber qué especialidad es. El nombre legible va cifrado con `K_enc` para que el médico lo vea.

## 11. El ticket de delegación con firma híbrida

**Para qué sirve.** Ana le da al Dr. Pérez acceso temporal a su historia. Tiene que quedar probado que fue ella, y el permiso no se puede modificar ni reutilizar.

**Qué arma el navegador de Ana** ([delegationCrypto.ts](osa/client/src/crypto/delegationCrypto.ts)):
1. **Paquete de claves:** `K_idx ‖ K_enc` (64 B), en un sobre ECIES híbrido para el médico con la etiqueta `delegation-keys`.
2. **Mensaje a firmar,** con campos separados por `|`:
   `osa-delegation-v2 | nonce | paciente | médico | alcance | etiqueta | nombre cifrado | desde | hasta | sobre`.
3. **Dos firmas sobre el mismo mensaje:** Ed25519 (64 B) y ML-DSA-65 (3309 B).

**Qué hace cada campo, criptográficamente:**
- **Prefijo `osa-delegation-v2`:** separación de dominios. Una firma de ticket no puede reinterpretarse como firma de otra cosa.
- **Nonce de 16 B aleatorio:** anti-replay. El servidor lo guarda con restricción de unicidad; un ticket reenviado da **409**.
- **Ventana `desde`/`hasta`:** máximo 120 minutos, validado en el cliente y en el servidor.
- **El sobre dentro del mensaje firmado:** ata las claves al permiso. No se puede cambiar el sobre por otro sin invalidar las firmas.

**Quién verifica.**
- El servidor verifica **ambas** firmas antes de guardar el ticket.
- El navegador del médico las **vuelve a verificar** antes de usar las claves, porque no confía en el servidor.

**Composición de las firmas: AND.** Se exigen las dos, así que para falsificar un ticket hay que romper **las dos**. Una computadora cuántica rompe Ed25519, pero no ML-DSA.

## 12. Revocación y rotación de clave maestra

**Revocar es política, no criptografía.** El servidor marca la delegación como revocada y deja de entregar documentos, y el navegador del médico borra las claves. Pero el médico **ya tuvo** `K_idx` y `K_enc`, y lo compartido no se puede des-compartir: si las copió, siguen sirviendo con cualquier texto cifrado que consiga.

**La revocación criptográfica es rotar** ([rekey.ts](osa/client/src/services/rekey.ts)). Ana elige una contraseña nueva, de la que salen un `kdf_salt` nuevo, una semilla nueva y las siete claves nuevas. Su navegador:
1. Abre cada sobre asimétrico con las claves viejas y lo vuelve a cerrar en **v3** con la identidad nueva. Son 32 bytes por documento; los documentos no se vuelven a cifrar.
2. Reconstruye el índice completo con el `K_idx` nuevo y cifra las posting lists con el `K_enc` nuevo.
3. Le manda todo al servidor, que en **una sola transacción atómica**:
   - reemplaza los sobres y el índice;
   - borra los sobres simétricos (estaban bajo el `K_enc` viejo y se regeneran al reindexar);
   - revoca todas las delegaciones.

Desde ahí, ninguna clave vieja abre nada nuevo.

**Límite.** Un médico que **ya descargó y descifró** un documento lo tiene en claro; ninguna criptografía lo deshace. La revocación sin rotar queda como trabajo futuro: *proxy re-encryption*, o claves por época.

---

# Parte 5 — Criptografía del servidor

No son parte del núcleo de cifrado, pero te pueden preguntar.

## 13. Hash de contraseña del login

Está explicado en la sección 4. Usa Argon2id con salt propio y se guarda en formato PHC: `$argon2id$v=19$m=65536,t=3,p=4$salt$hash`. La comparación es en tiempo constante para no filtrar información por tiempo de respuesta.

## 14. JWT con HS256

- Es el token de sesión, firmado con **HMAC-SHA256** y una clave del servidor ([jwt.go](osa/server/internal/crypto/jwt.go)).
- El algoritmo está **fijado a HS256** al verificar (`WithValidMethods`). Esto evita los ataques clásicos:
  - `alg: none`;
  - confusión de algoritmo (presentar un token RS256 usando la clave pública como secreto HMAC).
- Viaja como *Bearer token*, no como cookie. Eso elimina CSRF por diseño, y el cliente lo guarda solo en memoria.

## 15. TOTP (segundo factor)

- Está definido en el RFC 6238: `código = Truncar(HMAC-SHA1(secreto, ⌊tiempo/30⌋)) mod 10⁶`. Son 6 dígitos que cambian cada 30 segundos.
- El servidor acepta una ventana de ±1 intervalo por desfase de reloj.
- Usar SHA-1 acá **no es un problema**: el ataque conocido contra SHA-1 es de colisiones, y HMAC no depende de la resistencia a colisiones.
- El secreto TOTP se guarda **cifrado con AES-256-GCM** bajo una clave del servidor ([totp.go](osa/server/internal/crypto/totp.go)).
- Es obligatorio para médicos: sin TOTP, `/delegations/active` responde **428**. Así, robar solo la contraseña de un médico no alcanza para obtener las claves de sus pacientes.

---

# Parte 6 — Conceptos transversales

- **Aleatoriedad.** Todo lo aleatorio sale de un CSPRNG:
  - en el navegador, `crypto.getRandomValues`; en el servidor, Go `crypto/rand`;
  - qué se genera así: `K_doc`, los IV, las claves efímeras, los nonces, los señuelos y los salts.

  Nunca se usa `Math.random`.
- **Separación de dominios.** Es la idea que se repite en todo el diseño. Cada uso de una primitiva lleva su etiqueta:
  - en HKDF, `info`;
  - en HMAC, los sufijos `0x01` y `0x02`;
  - en ECIES, el `<uso>`;
  - en la firma, el prefijo `osa-delegation-v2`.

  Así una salida de un contexto nunca sirve en otro.
- **Determinismo derivado.** Ninguna clave privada se guarda. Todas se recalculan desde la contraseña en cada login, y se borran de memoria (`fill(0)`) al cerrar sesión.
- **Composición híbrida.** En el KEM se combinan los secretos con KDF, que es seguro si **cualquiera** de los dos resiste. En la firma se exigen las dos, que es segura si **cualquiera** de las dos resiste.
- **Modelo de adversario.** El servidor es **honesto pero curioso**: cumple el protocolo pero mira todo. Además se considera el robo de la base y el atacante cuántico futuro.
- **Lo que la criptografía no resuelve en BPM:**
  - la autenticidad de origen de las subidas;
  - la fuga de la búsqueda (patrón de búsqueda, patrón de acceso y falta de *forward privacy*);
  - la revocación sin rotar;
  - que el servidor vea la contraseña en el login (se resolvería con OPAQUE).

---

## Chuleta de números

| Cosa | Valor |
|---|---|
| Argon2id | t=3, m=64 MiB, p=4, 32 B |
| `kdf_salt` / salt del servidor | 32 B / 16 B |
| AES-GCM | clave de 256 bits, IV de 96 bits, tag de 128 bits, 28 B de overhead |
| Padding de documentos | múltiplo de 64 KiB (65 536 B) |
| X25519 / Ed25519 | claves de 32 B, firma de 64 B, ~128 bits de seguridad |
| ML-KEM-768 | ek 1184 B, dk 2400 B, ct 1088 B, K 32 B |
| ML-DSA-65 | pk 1952 B, sk 4032 B, firma 3309 B |
| Sobre ECIES v3 de una `K_doc` | 1181 B |
| Paquete de delegación | 64 B (`K_idx‖K_enc`) |
| Nonce del ticket | 16 B |
| Duración máxima de una delegación | 120 min |
| Señuelos por búsqueda | 3 |
| Seguridad poscuántica de AES-256 (Grover) | ~128 bits |
