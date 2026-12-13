# Speech técnico — BPM (19 filminas)
## Basado en: `bpm_presentacion_tecnica.pptx`, TP final de Criptografía Avanzada

> **Nombre:** el proyecto se llamaba OSA y ahora es **BPM, Bitácora Personal Médica**. En el código vas a seguir viendo `osa` en las etiquetas criptográficas (`osa/k-enc`, `osa-delegation-v2`…) y en la carpeta del proyecto: es a propósito, ver la pregunta 24 y el punto 27 de la adenda.

> [!TIP]
> Para cada filmina tenés:
> - qué muestra;
> - la idea en una frase;
> - un discurso sugerido para decir en voz alta;
> - **lo que tenés que saber**: el detalle técnico de fondo, verificado contra el código. No hace falta decirlo, pero sí manejarlo si te preguntan.
>
> Al final hay una hoja de datos duros, las diferencias entre la documentación y el código, y preguntas probables del jurado.
>
> **Duración:** unos 28 minutos a 1,5 min por filmina. Si tenés 15 minutos, mencioná al pasar la 4 (tabla de primitivas), la 14 (defensa en profundidad) y la 17 (capturas), y resumí la 15 y la 16 en una frase cada una. La 13 (poscuántica) no la saltees: es lo más actual de la charla.

---

## Mapa de la exposición

| # | Filmina | Idea en una frase |
|:-:|:--|:--|
| 1 | Portada | Un servidor que custodia datos clínicos que no puede leer |
| 2 | Qué tiene que garantizar el sistema | Cuatro requisitos y un adversario: el propio servidor |
| 3 | La criptografía de datos vive en el navegador | Arquitectura: cliente criptográfico, servidor ciego |
| 4 | Cada primitiva tiene un rol acotado | Mapa primitiva → problema que resuelve |
| 5 | Una contraseña, siete claves independientes | Argon2id + HKDF con separación de dominios |
| 6 | K_doc efímera y doble sobre | Cifrado híbrido por documento |
| 7 | ECIES híbrido: X25519 + ML-KEM-768 | El KEM/DEM concreto, clásico + poscuántico, byte a byte |
| 8 | Índice invertido cifrado, estilo SSE-2 | Búsqueda con trapdoors HMAC, en dos pasos |
| 9 | Qué ve el servidor y cómo se acota | Análisis de fuga (leakage) y mitigaciones |
| 10 | El ticket con firma híbrida | Delegación: ECIES para las claves, Ed25519 + ML-DSA-65 para el no repudio |
| 11 | Qué garantiza la política y qué la criptografía | Revocar ≠ invalidar claves; scope opaco |
| 12 | Rotación atómica y sin pérdida de datos | La única revocación criptográfica real |
| 13 | Qué rompe una computadora cuántica | Shor rompe lo asimétrico, Grover no alcanza para lo simétrico: híbrido |
| 14 | Defensa en profundidad | Controles alrededor de la criptografía |
| 15 | Lo que sólo apareció al implementarlo | Seis fallas de diseño y su corrección |
| 16 | Endurecimiento posterior a la primera versión | Replay, categoría, firma, ECIES y resistencia cuántica |
| 17 | La aplicación funcionando | Evidencia: capturas + test 38/38 |
| 18 | Límites estructurales y trabajo futuro | Lo que no se arregla con un parche, y cómo se resolvería |
| 19 | Qué demuestra BPM | Cuatro conclusiones y referencias |

---

## Filmina 1 — Portada

### 🧠 Idea
BPM es una historia clínica *zero-knowledge*: el servidor guarda todo, pero no puede leer nada.

### 🗣️ Discurso sugerido
> "Buenas. Les voy a presentar BPM, el trabajo final de Criptografía Avanzada. Es una historia clínica digital donde el servidor guarda los documentos, el índice de búsqueda y los permisos de los médicos, pero no puede leer nada de eso. La idea de la charla no es mostrar la aplicación, sino justificar criptográficamente cada decisión: qué problema resuelve Argon2id, por qué HKDF, por qué cifrado híbrido con ECIES, cómo se busca sobre datos cifrados con SSE-2, para qué hace falta Ed25519, y por qué toda la parte asimétrica va duplicada con algoritmos poscuánticos, ML-KEM y ML-DSA."

### 📚 Lo que tenés que saber
- *Zero-knowledge* acá **no** es una prueba de conocimiento cero (ZKP), sino el sentido de "arquitectura de conocimiento cero": el proveedor no conoce los datos. Si te lo marcan, aclaralo así.

---

## Filmina 2 — Qué tiene que garantizar el sistema

### 📋 Qué muestra
Cuatro requisitos (confidencialidad frente al servidor, búsqueda cifrada, varios escritores sin secreto compartido, delegación temporal firmada) y el modelo de adversario.

### 🧠 Idea
Cada requisito exige una familia criptográfica distinta; ninguna primitiva resuelve todo sola.

### 🗣️ Discurso sugerido
> "Partimos de cuatro requisitos:
> - El servidor no tiene que ver contenido, ni títulos, ni el tipo de documento, ni claves.
> - Tiene que poder buscar sobre esos datos sin saber qué se buscó.
> - Un médico tiene que poder escribir en el historial de un paciente sin haber compartido nunca un secreto con él.
> - El paciente tiene que poder darle acceso temporal a un médico, revocarlo y dejar constancia firmada de que lo autorizó.
>
> El adversario principal es el propio servidor, en el modelo honesto-pero-curioso: ejecuta el protocolo, pero lee todo lo que tiene. También consideramos un volcado completo de la base y el robo de la contraseña de un médico. Fuera de alcance: un navegador comprometido y el análisis de tráfico."

### 📚 Lo que tenés que saber
- **Honesto-pero-curioso (semi-honest):** sigue el protocolo y trata de aprender de lo que ve. Contra un servidor **malicioso** (que desvía el protocolo), BPM mantiene la confidencialidad del contenido, pero el servidor podría negar servicio, servir otro JavaScript o no aplicar una revocación (ver filminas 11 y 18). Desde la segunda revisión, tampoco puede alterar un ticket de delegación sin que el médico lo detecte (filmina 10).
- **Por qué el navegador comprometido queda fuera:** las claves viven en la memoria del navegador; con malware o XSS ahí, cualquier cifrado de extremo a extremo cae. Es el límite estándar del modelo.

---

## Filmina 3 — La criptografía de datos vive en el navegador

### 📋 Qué muestra
Tres bloques:
- **Navegador:** React 18 + TypeScript.
- **API:** Go 1.27 con `net/http` estándar.
- **Base de datos:** PostgreSQL 16, todo en Docker Compose.

### 🧠 Idea
El cliente hace toda la criptografía de datos clínicos. La criptografía del servidor es sólo de autenticación.

### 🗣️ Discurso sugerido
> "La arquitectura tiene tres piezas. En el navegador corre toda la criptografía de datos:
> - Argon2id, HKDF y HMAC con la librería `@noble/hashes`;
> - X25519 y Ed25519 con `@noble/curves`;
> - ML-KEM-768 y ML-DSA-65, los poscuánticos, con `@noble/post-quantum`;
> - AES-256-GCM con WebCrypto, la API nativa del navegador.
>
> La tokenización de los documentos corre en un Web Worker para no congelar la interfaz.
>
> El servidor, en Go, no descifra nada: persiste blobs cifrados, verifica las firmas (Ed25519 y ML-DSA-65) y los vencimientos, y aplica control de acceso. Su propia criptografía es de autenticación: Argon2id para el hash de la contraseña, JWT y TOTP. PostgreSQL guarda todo ya cifrado."

### 📚 Lo que tenés que saber
- **El servidor no implementa X25519.** Solo usa `crypto/ed25519` de la librería estándar para **verificar** la firma del ticket (`delegation_service.go`). Todo ECIES ocurre en los navegadores (paciente y médico).
- **Poscuántico en el servidor:** Go 1.27 trae `crypto/mlkem` y `crypto/mldsa` en la librería estándar. El servidor usa `crypto/mlkem` sólo para **validar** las claves públicas ML-KEM que recibe y `crypto/mldsa` para **verificar** la firma ML-DSA-65 del ticket; nunca encapsula ni descifra. Por eso hubo que subir el proyecto de Go 1.22 a 1.27.
- **Por qué `net/http` estándar:** menos dependencias, menos superficie de ataque. El ruteo por método usa el `ServeMux` que existe desde Go 1.22 (`"POST /api/v1/…"`).
- **Dependencias del servidor:**
  - `golang.org/x/crypto`, por Argon2;
  - `golang-jwt/jwt/v5`;
  - `pquerna/otp`, para TOTP;
  - `pgx` y `google/uuid`.
- **Token en memoria y CSRF:** el token va en la cabecera `Authorization: Bearer`, no en cookies. Por eso no hay CSRF (adenda 6): un sitio ajeno no puede hacer que el navegador lo envíe solo.

---

## Filmina 4 — Cada primitiva tiene un rol acotado

### 📋 Qué muestra
Tabla con primitiva, rol, dónde corre y parámetros.

### 🧠 Idea
Simétrico para el volumen, asimétrico sólo para transportar claves y firmar, y KDFs para derivar y separar.

### 🗣️ Discurso sugerido
> "Este es el mapa completo. Lo importante es que cada primitiva hace una sola cosa:
> - **Argon2id** convierte una contraseña de baja entropía en material de clave.
> - **HKDF** separa ese material en subclaves independientes.
> - **AES-256-GCM** cifra con autenticación todo lo voluminoso.
> - **X25519** aparece sólo dentro de ECIES, para mandar claves a alguien con quien no compartimos secreto.
> - **Ed25519** firma la delegación.
> - **HMAC** es la función pseudoaleatoria del índice de búsqueda.
>
> Las dos últimas filas son del servidor y son únicamente de autenticación."

### 📚 Lo que tenés que saber
- **Argon2id del cliente:** `t=3`, `m=64 MiB`, `p=4`, salida de 32 bytes y salt de 32 bytes (256 bits). Se calcula con `argon2idAsync` de @noble/hashes, en JS puro, que tarda algunos segundos; por eso la UI muestra una barra de progreso.
- **Argon2id del servidor:** los mismos `t`, `m` y `p`, salt de 16 bytes y formato PHC (`$argon2id$v=19$m=65536,t=3,p=4$salt$hash`). La comparación es en tiempo constante (`subtle.ConstantTimeCompare`).
- **AES-GCM:** IV de 96 bits **aleatorio** en cada cifrado y tag de 128 bits.
- **JWT:** HS256 con una clave del servidor de al menos 32 caracteres y TTL de 15 minutos. El verificador **fija** el algoritmo (`WithValidMethods(["HS256"])`), lo que evita el clásico ataque de `alg: none` o de confusión de algoritmo.
- **ML-KEM-768 y ML-DSA-65 (FIPS 203 y 204, agosto de 2024):**
  - **Nivel:** los dos son de la categoría de seguridad 3 de NIST, comparable a romper AES-192.
  - **Tamaños de ML-KEM-768:** clave pública de 1184 bytes y texto cifrado de 1088.
  - **Tamaños de ML-DSA-65:** clave pública de 1952 bytes y firma de 3309.
  - **Por qué no el nivel 5 (ML-KEM-1024, ML-DSA-87):** el 3 es el más recomendado para uso general, y es el que usan los navegadores en TLS.

---

## Filmina 5 — Una contraseña, siete claves independientes

### 📋 Qué muestra
Contraseña + `kdf_salt` → Argon2id → semilla maestra → HKDF → identidad X25519, firma Ed25519, `K_enc`, `K_idx`, `K_mask`.

### 🧠 Idea
Argon2id hace cara la fuerza bruta, HKDF separa dominios, y nada privado se guarda nunca: se re-deriva en cada login.

### 🗣️ Discurso sugerido
> "Todo nace de la contraseña. Argon2id, con 64 MiB de memoria, la convierte en una semilla de 32 bytes. Al ser *memory-hard*, cada intento de adivinar cuesta memoria, lo que encarece los ataques con GPU o ASIC.
>
> De esa semilla, HKDF-SHA256 deriva siete subclaves, cada una con una etiqueta `info` distinta: las identidades X25519 y ML-KEM-768 para recibir sobres, las identidades Ed25519 y ML-DSA-65 para firmar, `K_enc` para cifrar, `K_idx` para el índice y `K_mask`, que está reservada.
>
> Las claves privadas se derivan de forma determinística, así que en el servidor sólo quedan las públicas y el salt: en cada login se vuelve a derivar todo.
>
> Un detalle importante: la misma contraseña también sirve para autenticarse ante el servidor, pero ahí el servidor la hashea con su propio Argon2id y su propio salt. Son dos derivaciones independientes: robar el hash de autenticación no ayuda a atacar las claves de cifrado."

### 📚 Lo que tenés que saber
- **Etiquetas `info` exactas:** `osa/identity-x25519`, `osa/identity-ed25519`, `osa/identity-mlkem768` (64 bytes), `osa/identity-mldsa65` (32 bytes), `osa/k-enc`, `osa/k-idx`, `osa/k-mask` (`client/src/crypto/keyDerivation.ts`). El salt de HKDF no se pasa (`undefined`), así que por RFC 5869 se usa un salt de ceros. Es correcto porque la entrada (la semilla de Argon2id) ya es uniforme.
- **Pares de claves desde la semilla:** `x25519.keygen(seed)` y `ed25519.keygen(seed)`. En X25519 la seed se "clampea" como escalar; en Ed25519 la seed se hashea con SHA-512 para obtener el escalar y el prefijo de nonce. Para lo poscuántico, FIPS 203 y FIPS 204 definen la generación de claves como una función determinística de una semilla: `ml_kem768.keygen(seed64)` usa los 64 bytes como `d ‖ z`, y `ml_dsa65.keygen(seed32)` usa los 32 bytes como `ξ`. Por eso tampoco hay que guardar las claves privadas poscuánticas.
- **`kdf_salt`:**
  - lo genera el cliente al registrarse;
  - es metadato público;
  - el servidor lo devuelve en la respuesta del login, **después** de autenticar.
- **Separación de dominios (adenda 13):** la contraseña viaja una vez al servidor por TLS en login y registro. El servidor la hashea con un salt suyo, independiente del `kdf_salt`.
  - **Consecuencia que conviene asumir:** un servidor *activamente malicioso* ve la contraseña en el login y podría derivar las claves. El modelo protege contra servidor curioso y volcado de base, no contra un servidor que cambia su código. Ver la pregunta del jurado n.º 3.
- **K_mask:** se deriva y se borra al cerrar sesión, pero **no se usa** en ningún flujo (la spec la reservaba para enmascaramiento). Si preguntan, decilo así.

---

## Filmina 6 — K_doc efímera y doble sobre de clave

### 📋 Qué muestra
`K_doc` aleatoria cifra título, tipo y cuerpo con AES-256-GCM, y se envuelve dos veces: `ECIES(PK_pac, K_doc)` y `AES-GCM(K_enc, K_doc)`.

### 🧠 Idea
El contenido nunca se cifra con una clave de largo plazo: una clave por documento, y lo que viaja envuelto es esa clave.

### 🗣️ Discurso sugerido
> "Cada documento tiene su propia clave aleatoria de 32 bytes, `K_doc`. Con ella se cifran por separado el título, el tipo de documento y el cuerpo. El tipo también va cifrado porque saber que es una imagen oncológica y no una receta ya es información clínica. El cuerpo, además, se rellena hasta un múltiplo de 64 KiB para ocultar el tamaño real.
>
> Después, `K_doc` se envuelve de dos formas:
> - **Sobre asimétrico:** con ECIES para la clave pública del paciente. Siempre existe, así que el paciente siempre puede leer.
> - **Sobre simétrico:** con AES-GCM bajo `K_enc`. Sólo existe si quien sube tiene `K_enc` en ese momento, y es lo que le permite leer a un médico delegado, que recibe `K_enc` pero nunca la clave privada del paciente.
>
> Si un médico sube algo sin tener una delegación activa, sólo existe el primer sobre. El documento queda marcado como pendiente de indexar hasta que el paciente lo procese."

### 📚 Lo que tenés que saber
- **Por qué una clave por documento:**
  - limita el impacto si se compromete una clave;
  - permite rotar la identidad re-envolviendo 32 bytes por documento, sin re-cifrar los blobs (filmina 12);
  - evita reutilizar la misma clave en muchos cifrados con IV aleatorio.
- **Padding (adenda 8 y 20):** estilo ISO/IEC 7816-4: un byte `0x80` y después ceros, siempre al menos un byte para que el `unpad` no sea ambiguo.
  - **Truco de la corrección #20:** el padding apunta a un residuo `(65536 − 28) mod 65536`, para que el blob **final** (IV de 12 + ciphertext + tag de 16) sea múltiplo exacto de 64 KiB.
  - **Lado servidor:** el servidor valida `len % 65536 == 0` y un tope de 128 MiB.
- **Lo que no tiene padding:** las posting lists y los sobres usan `encryptSmall`, sin padding, porque son de tamaño casi fijo y el padding de 64 KiB sería puro desperdicio.
- **Qué guarda la tabla `medical_documents`:**
  - `title_encrypted`, `doc_type_encrypted` y `encrypted_blob`;
  - `encrypted_key_envelope` (el sobre ECIES) y `encrypted_key_envelope_symmetric` (opcional);
  - `needs_indexing`.
- **Borrado de `K_doc`:** se hace `kDoc.fill(0)` al terminar. En JavaScript es *best effort*: el recolector de basura puede haber copiado el buffer. Decilo si te preguntan.

---

## Filmina 7 — ECIES híbrido: X25519 + ML-KEM-768

### 📋 Qué muestra
- **Cuatro pasos:** ECDH X25519, encapsulado ML-KEM-768, combinación con HKDF y AES-GCM.
- **Formato del sobre v3:** `03 ‖ E(32) ‖ ct ML-KEM(1088) ‖ IV(12) ‖ ciphertext ‖ tag(16)`.
- **Usos:** `document-key` y `delegation-keys`.

### 🧠 Idea
La clave del sobre sale de dos secretos independientes, uno clásico y uno poscuántico: hay que romper los dos para abrirlo. El dato lo sigue cifrando AES-GCM.

### 🗣️ Discurso sugerido
> "ECIES es el patrón KEM/DEM: una parte asimétrica encapsula una clave simétrica, y la clave simétrica cifra el dato. En BPM la parte asimétrica es doble:
> 1. Un acuerdo Diffie-Hellman con X25519, usando un par efímero nuevo en cada sobre, que da un primer secreto, S1.
> 2. Un encapsulado con ML-KEM-768, el estándar poscuántico de NIST, para la clave pública ML-KEM del destinatario: produce un texto cifrado de 1088 bytes y un segundo secreto, S2.
> 3. HKDF combina los dos secretos, concatenados, y usa como salt la clave efímera, la clave pública del destinatario y el texto cifrado de ML-KEM. Así la clave queda ligada a este sobre concreto.
> 4. AES-GCM cifra el dato con esa clave.
>
> El resultado es que el sobre es seguro mientras resista cualquiera de los dos: si mañana aparece una computadora cuántica, protege ML-KEM; si a ML-KEM, que es un estándar nuevo, se le encuentra una falla, protege X25519. Es el mismo combinador que usan hoy los navegadores en TLS."

### 📚 Lo que tenés que saber
- **Código:** `eciesEncrypt` y `eciesDecrypt` en `client/src/crypto/keyExchange.ts`.
  - **Derivación v3:** `k = HKDF-SHA256(S1 ‖ S2, salt = E ‖ PK_x25519 ‖ ct_mlkem, info = "osa/ecies-v3/<uso>")`.
- **Combinador:**
  - **Por qué es seguro:** concatenar los secretos y pasarlos por un KDF es el combinador clásico de KEM híbridos (por ejemplo X-Wing, o `X25519MLKEM768` en TLS 1.3). Si cualquiera de los dos secretos es indistinguible de aleatorio para el atacante, la clave derivada también lo es.
  - **Por qué entra `ct_mlkem` en el salt:** liga la clave a ese texto cifrado concreto. ML-KEM ya liga su secreto al texto cifrado y a la clave pública (transformación de Fujisaki-Okamoto), así que es una precaución extra.
- **ML-KEM en dos líneas:** es un KEM basado en el problema *Module Learning With Errors* (MLWE), sobre retículos. No se conoce un algoritmo cuántico eficiente para MLWE; por eso NIST lo eligió (era CRYSTALS-Kyber).
- **Rechazo implícito:** si alguien manda un texto cifrado de ML-KEM inválido, `decapsulate` no falla, sino que devuelve un secreto pseudoaleatorio (*implicit rejection*, parte de FIPS 203). En BPM eso termina en que el tag de AES-GCM no verifica y el sobre no se abre.
- **Compatibilidad:**
  - **Si el destinatario no tiene clave ML-KEM:** son cuentas anteriores a la migración que todavía no volvieron a iniciar sesión. Para ellas el sobre se arma como v2 (solo X25519).
  - **Al descifrar:** si el sobre empieza con `0x03` y el usuario tiene clave ML-KEM, se prueba v3; si no, v2 y después v1. Por eso los documentos viejos se siguen abriendo (verificado con documentos reales de la base).
  - **Cuentas viejas:** en el próximo login el cliente registra sus claves poscuánticas, y la rotación de clave pasa todos los sobres a v3.
- **Tamaños:**
  - sobre de `K_doc`: 1 + 32 + 1088 + 12 + 32 + 16 = **1181 bytes** (antes 92);
  - sobre de delegación: **1213 bytes** (antes 124).
  - Para una historia clínica, que tiene pocas claves por documento, es irrelevante.
- **Por qué `@noble/post-quantum` (0.7.1):** es del mismo autor que `@noble/curves` y `@noble/hashes`, que ya usaba BPM, sin dependencias nuevas. WebCrypto todavía no expone ML-KEM en todos los navegadores. Se eligió una versión con más de dos semanas de publicada, por precaución de cadena de suministro.

---

## Filmina 8 — Índice invertido cifrado, estilo SSE-2

### 📋 Qué muestra
- **Fórmulas:**
  - `L_w = HMAC(K_idx, w ‖ 0x01)`;
  - `scope = HMAC(K_idx, "SCOPE#"cat ‖ 0x02)`;
  - `P_w = AES-GCM(K_enc, {documentIds})`.
- **Ejemplo:** la tabla `sse_patient_index` tal como la ve el servidor.
- **Búsqueda en cuatro pasos:** tokenizar, trapdoors y señuelos, lookup ciego, descifrar y pedir.

### 🧠 Idea
La búsqueda es simétrica: el servidor sólo compara etiquetas opacas y devuelve listas que sigue sin poder leer.

### 🗣️ Discurso sugerido
> "El índice es un índice invertido cifrado:
> - **Clave de búsqueda:** por cada palabra `w`, la clave es su trapdoor, `L_w`, un HMAC con `K_idx`.
> - **Valor:** la lista de documentos que contienen la palabra, la *posting list*, cifrada con `K_enc`.
>
> El servidor ve una tabla de hashes de 32 bytes apuntando a blobs cifrados.
>
> Para buscar, el navegador normaliza la palabra, calcula `L_w`, la mezcla con tres trapdoors aleatorios y manda el lote. El servidor hace una búsqueda exacta y devuelve la posting list todavía cifrada. Recién el cliente la descifra, obtiene los IDs y pide cada documento. Ese pedido es el punto donde el servidor aplica el control de acceso: que el documento sea del paciente, que la delegación esté vigente y que coincida con el alcance.
>
> Los bytes `0x01` y `0x02` al final separan dominios: un trapdoor de palabra nunca puede coincidir con una etiqueta de alcance."

### 📚 Lo que tenés que saber
- **"Estilo SSE-2", con precisión:**
  - **El SSE-2 original:** el de Curtmola, Garay, Kamara y Ostrovsky (2006) guarda una entrada por cada par (palabra, i-ésima ocurrencia), con etiqueta `F(K, w‖i)`, y rellena el índice para ocultar cuántos documentos tiene cada palabra. Es la construcción con seguridad **adaptativa** (IND-CKA2).
  - **Lo que hace BPM:** una etiqueta PRF por palabra (el `‖ 0x01` evoca ese contador, pero acá se usa como separador de dominio) y **una** posting list cifrada por etiqueta, **sin** padding del índice.
  - **Cómo decirlo:** "inspirado en SSE-2", no "SSE-2 exacto". Si te lo marcan, es la respuesta correcta.
- **Consecuencia de no rellenar:** el largo del ciphertext de cada posting list revela aproximadamente cuántos documentos tiene esa palabra (un JSON de UUIDs: unos 39 bytes por ID). Es fuga de frecuencia, y es una buena respuesta si te preguntan qué filtra un volcado de la base.
- **Normalización:** NFD, sin diacríticos, minúsculas, sólo `[a-z0-9]+` y tokens de 2 o más caracteres (`tokenize` en `sseCore.ts`). Coincidencia exacta: no hay búsqueda por prefijo ni difusa.
- **Señuelos:** palabras aleatorias de 16 bytes hasta `__dummy__<hex>` → HMAC. Nunca coinciden con nada; el servidor no puede distinguirlas de una búsqueda real sin resultados. El médico siempre manda 3; el paciente, 3 si deja marcada la casilla.
- **Lote:** el servidor acepta hasta 32 etiquetas por pedido; al indexar, el cliente manda lotes de 28.
- **Indexar:**
  - el cliente pide las `P_w` existentes (con el mismo endpoint de búsqueda), las descifra, agrega el ID nuevo, las vuelve a cifrar con un IV nuevo y hace upsert por etiqueta;
  - **condición de carrera:** dos subidas simultáneas sobre la misma palabra pueden pisarse (*lost update*); en un MVP de un solo usuario no ocurre, pero es un límite real.
- **Complejidad:** lookup por clave primaria `(patient_id, lookup_label)`, O(1) por etiqueta, sin recorrer el índice. Es la ventaja de SSE frente a PEKS, que tiene que probar cada entrada.
- **Auditoría:** cada etiqueta consultada se registra como `SEARCH_QUERY` con sólo los primeros 8 bytes del trapdoor.

---

## Filmina 9 — Qué ve el servidor y cómo se acota

### 📋 Qué muestra
Tres columnas: nunca ve, sí filtra y mitigaciones.

### 🧠 Idea
Todo esquema SSE práctico filtra algo; lo profesional es acotarlo y documentarlo.

### 🗣️ Discurso sugerido
> "Seamos precisos sobre lo que el servidor aprende.
>
> **Nunca ve:** contenido, títulos, tipo, palabras buscadas, nombres de categorías ni claves.
>
> **Sí ve:**
> - el **patrón de búsqueda**: como `L_w` es determinística, sabe cuándo se repite una búsqueda, aunque no sepa qué palabra es;
> - el **patrón de acceso**: qué documentos se piden después;
> - cuántos documentos hay y su tamaño en bloques de 64 KiB;
> - al indexar un documento nuevo, qué etiquetas cambian. Por eso el esquema no tiene *forward privacy*: puede vincular un documento nuevo con búsquedas anteriores.
>
> **Mitigaciones:** trapdoors señuelo, padding, cifrado del tipo de documento y una auditoría que guarda el trapdoor truncado y la IP truncada. Es la fuga estándar de SSE: el diseño la acota y la documenta, no la elimina."

### 📚 Lo que tenés que saber
- **Terminología de leakage (Curtmola et al.):** *search pattern* (qué consultas se repiten) y *access pattern* (qué resultados devuelve cada consulta).
- **Forward privacy:** que una actualización no revele si toca palabras buscadas antes. La definió formalmente Stefanov et al. en 2014; la construcción práctica conocida es **Σοφος** (Sophos, Bost, CCS 2016). **Backward privacy:** que una búsqueda no revele documentos ya borrados. BPM no tiene ninguna de las dos.
- **Ataques de abuso de fuga:**
  - Islam, Kuzu y Kantarcioglu (NDSS 2012) recuperan consultas a partir del patrón de acceso + conocimiento auxiliar;
  - Cash, Grubbs, Perry y Ristenpart (CCS 2015) hacen ataques prácticos con fuga de conteo;
  - Zhang, Katz y Papamanthou (2016) hacen inyección de archivos.
- **Inyección de archivos en BPM:** un médico puede subir documentos al paciente (es una funcionalidad). Con una delegación activa los indexa, y podría plantar palabras para correlacionarlas después. Es un riesgo conocido de SSE dinámico.
- **IP truncada:** IPv4 con el último octeto en cero; IPv6 conserva sólo el prefijo /48. Configurable con `AUDIT_IP_TRUNCATE`, que por defecto está activo.

---

## Filmina 10 — El ticket con firma híbrida

### 📋 Qué muestra
Tres columnas: lo que hace el paciente (fórmulas), lo que valida el servidor y lo que hace el médico.

### 🧠 Idea
ECIES garantiza que sólo el médico abra las claves; Ed25519 garantiza quién autorizó qué, con qué alcance y hasta cuándo.

### 🗣️ Discurso sugerido
> "Para delegar, el paciente concatena `K_idx` y `K_enc`, 64 bytes, y los cifra con ECIES para la clave pública del médico. Después arma un mensaje canónico que empieza con un prefijo de dominio, `osa-delegation-v2`, y un nonce aleatorio de 16 bytes, y sigue con todo lo demás: paciente, médico, alcance, etiqueta de alcance, el nombre de la categoría cifrado, desde, hasta y el sobre. Lo firma dos veces, sobre el mismo mensaje: con Ed25519 y con ML-DSA-65, la firma poscuántica de NIST.
>
> El servidor:
> - verifica las dos firmas con las claves públicas del paciente; si falla cualquiera, rechaza el ticket;
> - controla que la ventana sea de 120 minutos como máximo (lo valida el servicio y además un CHECK en la base);
> - controla que el inicio esté a menos de dos minutos de su reloj;
> - rechaza con un 409 cualquier nonce que ya haya visto, así que el mismo ticket no se puede registrar dos veces;
> - guarda el sobre, que no puede abrir.
>
> El médico sólo puede obtener ese sobre si tiene el segundo factor activo; si no, recibe un 428. Antes de usar nada, **verifica él mismo las dos firmas del paciente**: no le alcanza con que el servidor diga que las validó. Recién después abre el sobre con sus claves privadas X25519 y ML-KEM, en memoria. Cada búsqueda y cada descarga vuelven a validar vencimiento, revocación y titularidad: nada se cachea.
>
> Como todo va firmado dos veces y el médico lo re-verifica, un servidor comprometido no puede alterar el alcance, el plazo ni el sobre sin que se note, ni siquiera con una computadora cuántica: para falsificar el ticket tendría que romper Ed25519 y también ML-DSA."

### 📚 Lo que tenés que saber
- **Mensaje canónico exacto (formato v2, adenda 21 y 26):** `osa-delegation-v2|nonceHex|patientId|doctorId|scope|scopeLabelHex|base64(scopeNameEnc)|validFrom|validUntil|base64(c)`.
  - Las fechas van en RFC 3339, en UTC y sin milisegundos.
  - `scope` vale `all` o `restricted`. Con `all`, la etiqueta y el nombre cifrado van vacíos.
  - **Detalle de interoperabilidad:** debe coincidir byte a byte entre TypeScript (`canonicalSigningMessage`) y Go (`CanonicalSigningMessage`). Por eso las fechas se formatean sin milisegundos: Go usa `time.RFC3339`.
- **Por qué Ed25519:**
  - la firma es determinística (el nonce sale de un hash de la clave y el mensaje), así que no depende del RNG en cada firma; esto evita el desastre de ECDSA con nonce repetido (PS3, 2010);
  - firmas de 64 bytes y verificación rápida.
- **Por qué dos pares (X25519 y Ed25519) y no uno:** usar el mismo material para cifrar y firmar es mala práctica (separación de usos). Además, la conversión entre las formas Montgomery y Edwards existe, pero mezclar roles complica el análisis de seguridad. Acá salen de semillas HKDF distintas.
- **Ventana de ±2 minutos + nonce:** la ventana impide reutilizar un ticket firmado viejo. El nonce único (índice `UNIQUE` sobre `ticket_nonce`) impide registrar el mismo ticket dos veces **dentro** de la ventana: el reenvío recibe `409 Conflict`.
- **Prefijo de dominio:** `osa-delegation-v2` (era `v1` antes de la firma híbrida) separa estas firmas de cualquier otro uso futuro de la clave Ed25519 del paciente, porque un mensaje firmado acá no puede reinterpretarse como otro tipo de mensaje. Además versiona el formato.
- **Firma híbrida (adenda 26):** las dos firmas van sobre exactamente el mismo mensaje y se exigen las dos.
  - **Tamaño:** ML-DSA-65 se basa en retículos (MLWE y MSIS; era CRYSTALS-Dilithium), con firma de 3309 bytes.
  - **Cómo se firma:** en el navegador, con `ml_dsa65.sign`, en modo *hedged* (aleatorizado), que es el predeterminado.
  - **Cómo verifica el servidor:** con `crypto/mldsa` de la librería estándar de Go. Se comprobó la interoperabilidad: una firma hecha en el navegador verifica en Go, y una alterada no.
  - **Detalle técnico:** se usa ML-DSA "puro" con contexto vacío (FIPS 204 admite un *context string*). La separación de dominio ya la da el prefijo del mensaje.
- **Verificación por el médico (adenda 23):** `GET /delegations/active` devuelve todos los campos firmados y la firma. `verifyDelegationTicket` reconstruye el mensaje y lo verifica con la PK_sig del paciente (que llega con `GET /users/by-code`). Si no verifica, no se usan las claves.
  - **Qué evita:** cualquiera puede cifrar para la PK del médico, así que sin esta verificación un servidor malicioso podía entregarle un sobre fabricado por él (con un historial falso) o mostrarle otro alcance u otro plazo. El test cubre ese caso: un vencimiento alterado no verifica.
  - **Límite que conviene admitir:** la PK_sig del paciente también la entrega el servidor (*trust on first use*). Cerrarlo del todo requiere comparar huellas de clave fuera de banda, por ejemplo con un QR en el consultorio.
- **Migración:** las delegaciones creadas con el formato anterior se revocaron en `0002_delegation_ticket_v1.sql`. Duran como máximo 120 minutos, así que no se perdió nada relevante.
- **428 Precondition Required:** el middleware `RequireDoctorMFA` consulta el estado actual de TOTP en la base, no en el JWT, porque puede cambiar sin reemitir el token. Sólo protege `GET /delegations/active`, el único endpoint por el que un médico obtiene material de clave (adenda 18).
- **Chequeo cada 15 s:** el cliente del médico borra el bundle al vencer. La autoridad real es el servidor.

---

## Filmina 11 — Qué garantiza la política y qué la criptografía

### 📋 Qué muestra
Dos columnas: revocación por política (botón o TTL) y revocación criptográfica (rotación). Abajo, las etiquetas de alcance.

### 🧠 Idea
Revocar una delegación es control de acceso; invalidar las claves entregadas sólo se logra rotando.

### 🗣️ Discurso sugerido
> "Esta distinción me parece la más importante de la charla. Cuando el paciente revoca, o cuando vence el plazo, el servidor marca la delegación como revocada y rechaza búsquedas y descargas, y el cliente del médico borra las claves. Eso funciona mientras el servidor cumpla el protocolo.
>
> Pero el médico ya tuvo `K_idx` y `K_enc` en su memoria. Si las copió, siguen siendo matemáticamente válidas para el índice actual. La única forma de invalidarlas es la rotación de la clave maestra: claves nuevas, con lo que todo lo entregado antes deja de servir.
>
> Abajo, el alcance por categoría. El servidor sólo recibe tres cosas: la palabra 'restricted', una etiqueta que es un HMAC de la categoría, y el nombre de la categoría cifrado con `K_enc`. Filtra comparando etiquetas opacas, sin saber qué especialidad es."

### 📚 Lo que tenés que saber
- **Revocar no es criptográfico:**
  - **Por qué:** es un problema clásico. Con claves simétricas compartidas no hay forma de "des-compartir"; la revocación criptográfica exige re-cifrar (o *proxy re-encryption*, o *broadcast encryption*).
  - **Qué necesitaría además el médico:** para aprovechar claves copiadas necesita los **ciphertexts**, que le entrega el servidor. Si el servidor cumple y niega el acceso, las claves copiadas no le sirven de nada. Por eso el modelo es coherente con un servidor honesto-pero-curioso.
- **Scope labels (adenda 2):**
  - **Cómo se calculan:** `HMAC-SHA256(K_idx, "SCOPE#" ‖ categoría_en_minúsculas ‖ 0x02)`.
  - **Qué se guarda:** al subir, las etiquetas se guardan en `document_scope_labels`.
  - **Dónde se aplica el filtro:** al pedir un documento con una delegación restringida, el servidor exige que el documento tenga la etiqueta de la delegación; si no, responde 403. En la búsqueda no se aplica, sólo en la descarga.
- **Nombre de la categoría (adenda 22):**
  - **Antes:** `access_delegations.scope` guardaba el nombre en claro ("oncología").
  - **Ahora:** `scope` sólo admite `all` o `restricted` (CHECK en la base y validación en el servicio, que rechaza cualquier otro valor con 400). El nombre viaja como `scope_name_encrypted = AES-GCM(K_enc, categoría)`.
  - **Quién lo descifra:** el paciente, en su panel de accesos, y el médico, que recibe `K_enc` con la delegación.
- **Fuga del scope:** las etiquetas son determinísticas, así que el servidor sabe qué documentos comparten categoría, aunque no sepa cuál es.
- **Requisito de las categorías:** tienen que coincidir textualmente con las que usa el paciente al delegar. La UI lo advierte ("Deben coincidir con las que el paciente usa…").

---

## Filmina 12 — Rotación atómica y sin pérdida de datos

### 📋 Qué muestra
Cinco pasos: identidad nueva, re-envolver `K_doc`, índice nuevo, envío atómico y transacción única. Abajo, el bug de la adenda 19 y el costo.

### 🧠 Idea
Rotar es re-envolver claves, no re-cifrar datos, y es todo o nada.

### 🗣️ Discurso sugerido
> "La rotación funciona así:
> 1. Se genera un salt nuevo y con Argon2id se deriva una identidad completamente nueva.
> 2. Para cada documento, el navegador abre el sobre asimétrico con la clave privada vieja y vuelve a envolver la misma `K_doc` para la clave pública nueva. Los blobs no se tocan: sólo cambian 32 bytes por documento.
> 3. Se reconstruye el índice con la `K_idx` nueva.
> 4. Todo viaja en un solo pedido.
> 5. El servidor lo aplica en una transacción: verifica que haya exactamente un sobre por cada documento existente, ni uno más ni uno menos, reemplaza el índice, revoca todas las delegaciones y actualiza la identidad y el hash de autenticación. O todo, o nada.
>
> El recuadro amarillo es un bug real: la primera versión rotaba la identidad sin re-envolver los sobres, y todo el historial previo quedaba indescifrable para siempre, incluso para el paciente."

### 📚 Lo que tenés que saber
- **Endpoint:** `POST /api/v1/patient/rekey-batch`. El servidor verifica cantidad igual, pertenencia de cada ID y ausencia de duplicados. Se ejecuta en una transacción con `pgx` (`rekey_service.go`).
- **Sobre simétrico viejo:** queda en `NULL` y el documento vuelve a `needs_indexing = true`. El paciente lo reprocesa (backfill) y genera el sobre nuevo con la `K_enc` nueva.
- **Una tensión conceptual que conviene reconocer:** la `K_doc` de cada documento **no cambia**. Si un médico delegado copió una `K_doc` concreta (la obtuvo al abrir el sobre simétrico), sigue sirviendo para **ese** documento. Lo que la rotación invalida son `K_enc`, `K_idx` y la identidad, es decir, el acceso a todo lo demás y a lo futuro. Re-cifrar cada blob con una `K_doc` nueva cerraría eso, a costa de procesar todo el historial.
- **La contraseña nueva viaja al servidor** para recalcular el hash de autenticación.

---

## Filmina 13 — Qué rompe una computadora cuántica

### 📋 Qué muestra
- **Tabla:** qué componentes de BPM resisten un ataque cuántico (todo lo simétrico) y cuáles no (lo asimétrico), con qué se reforzó cada uno.
- **Recuadro "Guardar hoy, descifrar mañana".**
- **Recuadro "Por qué híbrido".**
- **El costo en bytes.**

### 🧠 Idea
Lo simétrico ya resistía; lo asimétrico no. Y lo urgente son los sobres, porque el servidor los guarda para siempre.

### 🗣️ Discurso sugerido
> "Una pregunta obligada hoy: ¿qué pasa con todo esto frente a una computadora cuántica?
>
> Hay dos algoritmos cuánticos que importan:
> - **Grover** acelera la búsqueda por fuerza bruta, pero sólo cuadráticamente. A AES-256, a HMAC-SHA256 o a Argon2id les baja la seguridad efectiva de 256 a unos 128 bits, que sigue siendo inalcanzable. Por eso toda la parte simétrica de BPM, incluido el índice de búsqueda cifrada, ya resistía.
> - **Shor** es otra cosa: resuelve en tiempo polinomial la factorización y el logaritmo discreto. Rompe RSA y también las curvas elípticas, o sea X25519 y Ed25519. Eso era lo vulnerable.
>
> Y no es un problema del futuro. El servidor guarda los sobres de clave para siempre: alguien que robe hoy la base puede guardarla y descifrarla el día que exista la computadora cuántica. Se llama 'guardar hoy, descifrar mañana', y es la razón por la que los sobres son lo urgente. Las firmas son menos urgentes: falsificar un permiso exige tener la computadora cuántica en ese momento, y los permisos duran dos horas como máximo.
>
> La solución no fue reemplazar, sino combinar. X25519 más ML-KEM-768 en los sobres, Ed25519 más ML-DSA-65 en las firmas: los dos algoritmos poscuánticos que NIST estandarizó en 2024. Seguimos protegidos mientras resista cualquiera de los dos, que es lo que recomiendan NIST y las agencias europeas durante la transición, y lo mismo que ya hacen los navegadores en TLS. El costo son unos kilobytes más por sobre y por firma."

### 📚 Lo que tenés que saber
- **Por qué Grover no preocupa:**
  - **Qué hace:** da una aceleración cuadrática, de 2^n a 2^(n/2) operaciones. Con claves de 256 bits quedan ~2^128.
  - **Por qué en la práctica es todavía más débil:** Grover no se paraleliza bien y cada paso es una operación cuántica cara. NIST considera AES-128 aceptable, y AES-256 holgado.
- **Por qué Shor sí:**
  - **Qué hace:** resuelve el problema del subgrupo oculto en grupos abelianos, que incluye factorizar y el logaritmo discreto, también en curvas elípticas.
  - **Curvas vs RSA:** las curvas no son "más seguras" contra Shor que RSA; de hecho, con las estimaciones actuales hacen falta menos qubits para romper ECC-256 que RSA-2048.
- **Por qué híbrido y no solo poscuántico:**
  - **Madurez:** ML-KEM y ML-DSA tienen mucho menos tiempo de análisis público que las curvas elípticas.
  - **Antecedente:** SIKE, otro candidato poscuántico, se rompió en 2022 con una computadora común.
  - **Lo que gana el híbrido:** que una falla en un algoritmo nuevo no deje expuesto el sistema.
  - **Quién lo recomienda:** BSI (Alemania) lo recomienda y ANSSI (Francia) lo exige durante la transición; NIST lo admite.
- **Por qué nivel 3 (768/65):** es el equilibrio recomendado entre seguridad y tamaño, y el mismo nivel que `X25519MLKEM768` en los navegadores (Chrome y Firefox ya lo negocian por defecto).
- **Qué no cambió:**
  - **Transporte:** la confidencialidad en tránsito depende de TLS, y eso lo resuelven el navegador y el servidor web.
  - **Lo simétrico:** JWT HS256, TOTP y el hash de autenticación son simétricos y no se tocaron.
- **Migración (adenda 26):**
  - **Base de datos:** columnas nuevas `users.kem_public_key`, `users.pq_signing_public_key` y `access_delegations.patient_pq_signature`.
  - **Cuentas viejas:** registran sus claves poscuánticas en el próximo login (`POST /api/v1/users/me/pq-keys`, que solo se acepta una vez).
  - **Delegaciones vigentes:** se revocan, porque tenían una sola firma.

---

## Filmina 14 — Defensa en profundidad

### 📋 Qué muestra
Ocho controles: bloqueo por intentos, 428, JWT de 15 min, auto-bloqueo de 10 min, tope de 120 min, código público de 40 bits, auditoría append-only y cabeceras HTTP.

### 🧠 Idea
La criptografía de datos no protege contra el robo de credenciales ni contra el abuso de sesión: estos controles sí.

### 🗣️ Discurso sugerido
> "Alrededor de la criptografía hay controles clásicos:
> - **Credenciales:** cinco intentos fallidos bloquean la cuenta 15 minutos, con un límite de 10 logins por minuto por IP; y para los médicos, segundo factor obligatorio.
> - **Sesión:** un JWT de 15 minutos, enviado como Bearer y sin cookies, y un auto-bloqueo por inactividad que borra las claves de memoria.
> - **Identificación:** un código público aleatorio, para que nadie tenga que buscar a otro por email.
> - **Auditoría** append-only de cada acceso.
> - **Cabeceras HTTP** de seguridad."

### 📚 Lo que tenés que saber
- **Bloqueo de cuenta:** `maxFailedLogins = 5` y `accountLockDelay = 15 min` (`auth_service.go`). El rate limit del login es por **IP** (el comentario del router aclara que no lee el email del body para no consumirlo); el límite por cuenta lo da el contador de fallos.
- **TOTP:**
  - RFC 6238 con los valores por defecto de `pquerna/otp`: SHA-1, 6 dígitos, período de 30 s, tolerancia ±1 paso;
  - el secreto se guarda cifrado con AES-256-GCM bajo `TOTP_ENCRYPTION_KEY`, una clave del servidor de 32 bytes;
  - **asimetría:** es el único secreto que el **servidor** sí puede descifrar, porque lo necesita para validar el código.
- **Auto-bloqueo:** 10 minutos sin `mousemove`, `keydown` ni `visibilitychange`. Al dispararse, se hace zero-fill de todos los `Uint8Array` de claves (`CryptoSessionContext.tsx`).
- **Código público:**
  - formato `BPM-XXXX-XXXX` en Base32 Crockford (sin I, L, O ni U); las cuentas anteriores al cambio de nombre conservan su `OSA-XXXX-XXXX`, que sigue siendo válido;
  - **entropía:** 8 caracteres × 5 bits = **40 bits**; como 256 es múltiplo de 32, el `byte % 32` no tiene sesgo de módulo;
  - **la adenda dice "~60 bits" y está mal** (ver la sección de diferencias);
  - **protección contra fuerza bruta:** el endpoint `GET /users/by-code/{code}` exige estar autenticado, devuelve sólo ID, rol y claves públicas (nunca el email), y 2^40 combinaciones no se recorren sin que se note.
- **Auditoría:**
  - **Acciones registradas:**
    - `UPLOAD`, `SEARCH_QUERY` y `DOCUMENT_DOWNLOAD`;
    - `LOGIN_SUCCESS`, `LOGIN_FAILED` y `LOGIN_LOCKED`;
    - `DELEGATION_CREATE`, `DELEGATION_REVOKE` y `REKEY`.
  - **Inmutabilidad:** es append-only **a nivel de aplicación**. La migración recomienda `REVOKE UPDATE, DELETE` al rol de la app en producción. **No está firmada ni encadenada**: no digas "log firmado".
- **Cabeceras:**
  - **API:** HSTS (2 años, `preload`), `nosniff`, `X-Frame-Options DENY`, `CSP default-src 'none'; frame-ancestors 'none'` y `Referrer-Policy`.
  - **nginx del cliente:** `nosniff`, `X-Frame-Options DENY` y `Referrer-Policy no-referrer`.
- **Tope de delegación:** el máximo de 120 min está en tres lugares: la UI, `delegation_service.go` y el `CHECK (valid_until <= valid_from + INTERVAL '120 minutes')` de la migración.

---

## Filmina 15 — Lo que sólo apareció al implementarlo

### 📋 Qué muestra
Tabla con seis hallazgos de la adenda (#10, #14, #16, #18, #19 y #20), su impacto y su corrección.

### 🧠 Idea
Un diseño criptográfico correcto en papel puede romperse en la integración; hay que ejecutarlo.

### 🗣️ Discurso sugerido
> "Seis fallas que aparecieron recién al construir:
> - **#10:** la especificación declaraba X25519 pero su código de ejemplo usaba ECDH P-256.
> - **#14:** el servidor 'resolvía' posting lists que, por diseño, no puede descifrar. Eso se volvió una búsqueda en dos pasos.
> - **#16:** un médico delegado encontraba documentos pero no podía leerlos, porque la clave sólo estaba envuelta para el paciente. Así nació el doble sobre.
> - **#18:** el segundo factor existía como función, pero nada lo invocaba.
> - **#19:** la rotación destruía el historial.
> - **#20:** el padding no contaba los 28 bytes de IV y tag, y todo upload fallaba.
>
> Varias aparecieron recién con el test de integración de punta a punta contra la API y la base reales."

### 📚 Lo que tenés que saber
- **El #14 es el más conceptual.** El pseudocódigo hacía `ResolvePostingList` en el servidor, lo que exige que el servidor tenga la clave: contradice el modelo. La corrección mueve el descifrado al cliente y el control de acceso a la descarga por documento.
- **El #16 muestra la diferencia entre "encontrar" y "leer".** La búsqueda necesita `K_idx`; la lectura, una forma de obtener `K_doc`. La delegación entregaba la primera pero no la segunda.
- **El #20 lo detectó el test de integración en su primera corrida.** El typecheck y el build no lo detectan porque es aritmética de tamaños.
- **Otros hallazgos de la adenda que no están en la tabla:**
  - #1: `doc_type` iba en claro;
  - #2: el scope no se aplicaba;
  - #3 a #5: rate limit, TOTP y cabeceras;
  - #7: IP completa en auditoría;
  - #13: separación de dominios;
  - #15: búsqueda por email que permitía enumerar usuarios.

---

## Filmina 16 — Endurecimiento posterior a la primera versión

### 📋 Qué muestra
Tabla con los puntos #21 a #24 de la adenda: hallazgo, riesgo y corrección. Abajo, que están cubiertos por el test (32/32).

### 🧠 Idea
Una segunda revisión criptográfica sobre la versión que ya funcionaba encontró debilidades más finas. Ninguna exponía contenido, pero cada una ampliaba lo que podía hacer un servidor comprometido.

### 🗣️ Discurso sugerido
> "Con la aplicación funcionando hicimos una segunda revisión criptográfica: aparecieron cuatro puntos más, y además sumamos la resistencia cuántica:
> - **#21:** el ticket firmado no tenía prefijo de dominio ni identificador único, así que dentro de la ventana de dos minutos se podía registrar dos veces. Ahora lleva un prefijo de dominio y un nonce firmado; un reenvío recibe 409.
> - **#22:** el nombre de la categoría del alcance quedaba en claro en la base, justo el tipo de metadato clínico que habíamos sacado del tipo de documento. Ahora el servidor sólo ve 'restricted' y el nombre cifrado.
> - **#23:** el médico confiaba en que el servidor había verificado la firma. Ahora la verifica él, antes de usar las claves.
> - **#24:** ECIES derivaba la clave sólo del secreto compartido; ahora también de las dos claves públicas, como recomiendan los estándares, sin dejar de abrir los sobres viejos.
>
> - **#26:** toda la parte asimétrica era vulnerable a una computadora cuántica. Ahora es híbrida: X25519 con ML-KEM-768 en los sobres, y Ed25519 con ML-DSA-65 en la firma.
>
> Todos están cubiertos por verificaciones nuevas del test de integración."

### 📚 Lo que tenés que saber
- **Por qué esta filmina suma:** muestra un proceso de revisión iterativo. El jurado suele valorar que se encontraron y corrigieron debilidades propias, con evidencia (test) y documentación (adenda 21 a 25).
- **Verificaciones nuevas del test.** De 26 a 32 por los puntos 21 a 24, y de 32 a 38 por el 26: registro sin claves poscuánticas rechazado, sobre híbrido de 1181 bytes, firma ML-DSA alterada rechazada, verificación de las dos firmas por el médico, ticket inválido con solo la Ed25519 correcta, y claves poscuánticas expuestas por `by-code`. Las de los puntos 21 a 24 son:
  1. El servidor guarda sólo `restricted` y nunca el nombre en claro.
  2. Reenviar el mismo ticket → 409.
  3. Mandar una categoría en claro como `scope` → 400.
  4. El médico verifica la firma.
  5. Un vencimiento alterado no verifica.
  6. El médico descifra el nombre de la categoría con `K_enc`.
- **Archivos:**
  - `server/migrations/0002_delegation_ticket_v1.sql`;
  - `delegation_service.go` (formato v1 y validaciones);
  - `client/src/crypto/delegationCrypto.ts` (ticket v1, `verifyDelegationTicket`);
  - `client/src/crypto/keyExchange.ts` (ECIES v2).
- **El punto 25 de la adenda** corrige la documentación:
  - el código público tiene 40 bits, no 60;
  - el log no está firmado;
  - el servidor no hace ECDH;
  - `K_mask` está reservada;
  - lista lo que la especificación promete y no se implementó.

---

## Filmina 17 — La aplicación funcionando

### 📋 Qué muestra
Dos capturas: la búsqueda del paciente con señuelos y el portal del médico después de consumir una delegación, con la firma verificada. Debajo, la verificación (test 32/32 y recorrido automatizado).

### 🗣️ Discurso sugerido
> "A la izquierda, el paciente busca 'glucosa': el navegador manda sólo trapdoors, con señuelos, y el resultado se descifra localmente. A la derecha, el médico, después de activar el segundo factor, consume la delegación: verifica las dos firmas del paciente, la clásica y la poscuántica, ve cuánto le queda, y las claves viven en memoria hasta el vencimiento. Todo el flujo está cubierto por un test de integración de 38 pasos contra la API y la base reales, y por un recorrido automatizado de ambos roles en Chrome."

### 📚 Lo que tenés que saber
- **El test:** `client/integration-test/run.ts` se corre con `npx tsx integration-test/run.ts` sobre los servicios levantados. Usa **el mismo código criptográfico** del cliente, no una versión simplificada.
- **Si hacés demo en vivo:** `docker compose up -d` en `TP Final/osa`, y se abre en http://localhost:5173.
  - **Para mostrar el 2FA:** registrá antes paciente y médico. El médico necesita una app TOTP (Google Authenticator o similar) para activar el segundo factor.
  - **Tiempos:** Argon2id en JS tarda unos segundos en login y registro; avisalo para que no parezca colgado.
- **Las claves viven sólo en RAM**, así que recargar la página cierra la sesión. Es intencional.

---

## Filmina 18 — Límites estructurales y trabajo futuro

### 📋 Qué muestra
- **Izquierda:** los cuatro límites estructurales, cada uno con el cambio de esquema que lo resolvería.
- **Derecha:** otras mejoras de implementación pendientes.
- **Abajo:** que los ataques de abuso de fuga existen.

### 🧠 Idea
Hay límites que no se arreglan con un parche: exigen cambiar de esquema. Saber exactamente dónde termina la garantía, y qué la extendería, es parte del análisis criptográfico.

### 🗣️ Discurso sugerido
> "Lo que corregimos en la segunda revisión eran fallas puntuales. Estos cuatro, en cambio, son límites del diseño, y los dejamos como trabajo futuro con su solución conocida:
> - **Búsqueda:** el SSE que usamos filtra patrones de búsqueda y de acceso, y no tiene forward privacy. Lo resolvería un esquema dinámico con forward privacy, como Sophos.
> - **Código del cliente:** el mismo servidor que guarda los datos entrega el JavaScript que maneja las claves. Uno malicioso podría servir código que las exfiltre. Lo resuelve un cliente con integridad verificable: una app o extensión firmada, o builds reproducibles.
> - **Contraseña:** el servidor la ve en el login, así que uno activamente malicioso podría derivar las claves. Lo resuelve un PAKE asimétrico como OPAQUE, donde el servidor autentica sin ver nunca la contraseña.
> - **Revocación:** revocar una delegación es control de acceso; las claves entregadas siguen valiendo hasta rotar. Es inherente a compartir claves simétricas; fuera de la rotación, la alternativa es *proxy re-encryption*.
>
> A la derecha, mejoras de implementación pendientes: auditoría encadenada por hash, control de concurrencia y padding en las posting lists, una rotación profunda que re-cifre cada documento, acceso de emergencia, un tokenizador clínico, matrícula real y FHIR.
>
> Y abajo: estas fugas no son teóricas. Hay ataques publicados que las explotan con conocimiento auxiliar."

### 📚 Lo que tenés que saber
- **Sophos (Σοφος):** Raphael Bost, CCS 2016. Logra forward privacy con permutaciones de trampa (RSA): el token de búsqueda permite al servidor recorrer las actualizaciones **pasadas** de una palabra, pero no "avanzar" hacia las futuras sin la clave privada. Por eso una subida nueva no se vincula con búsquedas anteriores.
- **El problema del JavaScript servido:**
  - **Qué hacen otros:** es el mismo que tienen ProtonMail o los gestores de contraseñas web.
  - **Mitigaciones:**
    - Subresource Integrity (SRI), que sólo cubre recursos de terceros, no el HTML principal;
    - apps de escritorio o extensiones firmadas;
    - builds reproducibles con hash publicado.
- **OPAQUE (RFC 9807):** PAKE asimétrico ("aumentado").
  - **Qué guarda el servidor:** un registro derivado con una OPRF, nunca la contraseña ni un hash que permita atacarla offline.
  - **Qué gana BPM:** la OPRF da además una clave de exportación que podría reemplazar la derivación actual con Argon2id. El servidor no vería la contraseña ni siquiera en el login.
- **Proxy re-encryption:** permite que el servidor transforme ciphertexts cifrados para el paciente en ciphertexts para el médico sin poder leerlos. Revocar sería dejar de transformar, sin haber entregado nunca `K_enc`. Es más pesado que el modelo actual.
- **Break-glass:** acceso de emergencia (paciente inconsciente). Sin clave del paciente no hay forma de descifrar; requeriría *escrow* con secreto compartido (Shamir) entre instituciones, con doble autorización y auditoría.

---

## Filmina 19 — Qué demuestra BPM

### 🗣️ Discurso sugerido
> "Cierro con cuatro ideas:
> 1. Zero-knowledge de verdad exige que toda la criptografía de datos ocurra en el cliente: el servidor sólo hace búsquedas ciegas y control de acceso.
> 2. El modelo híbrido es lo que resuelve los requisitos difíciles, incluida la amenaza cuántica: lo asimétrico, X25519 con ML-KEM y Ed25519 con ML-DSA, sólo transporta claves y firma; lo simétrico, AES-GCM y HMAC, hace el volumen y la búsqueda.
> 3. Cada primitiva tiene un rol acotado, con dominios separados: el `info` de HKDF, los prefijos `0x01` y `0x02`, las etiquetas de ECIES y el prefijo del ticket.
> 4. La seguridad se valida ejecutando y revisando: diez fallas aparecieron al implementar, probar de punta a punta y revisar la versión funcionando.
>
> Muchas gracias. Quedo a disposición para preguntas."

### Referencias, por si las piden
- Curtmola, Garay, Kamara, Ostrovsky — *Searchable Symmetric Encryption: Improved Definitions and Efficient Constructions*, CCS 2006 (SSE-1, SSE-2, IND-CKA1/2).
- Bernstein — *Curve25519: new Diffie-Hellman speed records*, PKC 2006.
- Bernstein, Duif, Lange, Schwabe, Yang — *High-speed high-security signatures* (Ed25519), CHES 2011 / RFC 8032.
- RFC 7748 (X25519) · RFC 9106 (Argon2) · RFC 5869 (HKDF) · RFC 2104 (HMAC) · NIST SP 800-38D (GCM) · RFC 6238 (TOTP) · RFC 9807 (OPAQUE).
- SEC 1 v2 (SECG) e ISO/IEC 18033-2 — ECIES.
- NIST FIPS 203 — *Module-Lattice-Based Key-Encapsulation Mechanism Standard* (ML-KEM), 2024 · NIST FIPS 204 — *Module-Lattice-Based Digital Signature Standard* (ML-DSA), 2024.
- Shor — *Algorithms for quantum computation: discrete logarithms and factoring*, FOCS 1994 · Grover — *A fast quantum mechanical algorithm for database search*, STOC 1996.
- Bost — *Σοφος: Forward Secure Searchable Encryption*, CCS 2016.
- Islam, Kuzu, Kantarcioglu — *Access Pattern disclosure on Searchable Encryption*, NDSS 2012 · Cash, Grubbs, Perry, Ristenpart — *Leakage-Abuse Attacks Against Searchable Encryption*, CCS 2015.

---

## 📌 Hoja de datos duros

| Dato | Valor | Dónde está |
|:--|:--|:--|
| Argon2id cliente | t=3, m=64 MiB, p=4, salida 32 B, salt 32 B | `client/src/crypto/keyDerivation.ts` |
| Argon2id servidor | t=3, m=64 MiB, p=4, salt 16 B, formato PHC | `server/internal/crypto/password.go` |
| HKDF info | `osa/identity-x25519`, `osa/identity-ed25519`, `osa/k-enc`, `osa/k-idx`, `osa/k-mask` | `keyDerivation.ts` |
| ECIES v3 (híbrido) | `03 ‖ E ‖ ct_mlkem(1088) ‖ AES-GCM`; `k = HKDF(S1‖S2, salt = E‖PK‖ct, info = osa/ecies-v3/<uso>)`; abre también v2 y v1 | `keyExchange.ts`; adenda 24 y 26 |
| ML-KEM-768 | FIPS 203; PK 1184 B, ct 1088 B; semilla HKDF de 64 B | `keyDerivation.ts`, `@noble/post-quantum` 0.7.1 |
| ML-DSA-65 | FIPS 204; PK 1952 B, firma 3309 B; semilla HKDF de 32 B; el servidor verifica con `crypto/mldsa` (Go 1.27) | `keyDerivation.ts`, `postquantum.go` |
| Formato ECIES | `E(32) ‖ IV(12) ‖ ct ‖ tag(16)` | `keyExchange.ts` |
| Trapdoor | `HMAC-SHA256(K_idx, w ‖ 0x01)` | `sseCore.ts` |
| Scope label | `HMAC-SHA256(K_idx, "SCOPE#"cat ‖ 0x02)` | `sseCore.ts` |
| Posting list | `AES-GCM(K_enc, JSON{documentIds})`, sin padding | `sseCore.ts` |
| Padding | 64 KiB, `0x80` + ceros, residuo 65536−28 | `aesGcm.ts`; adenda 20 |
| Señuelos | 3 por búsqueda | `pages/*/SearchPanel.tsx` |
| Lote de búsqueda | ≤ 32 etiquetas (cliente usa 28 al indexar) | `indexing.ts` |
| Delegación | ≤ 120 min; `validFrom` ±2 min; CHECK en SQL | `delegation_service.go`, `0001_init.sql` |
| Mensaje firmado (Ed25519 y ML-DSA-65) | `osa-delegation-v2\|nonce\|pac\|méd\|scope\|label\|b64(nombreCif)\|desde\|hasta\|b64(c)` | `delegationCrypto.ts` ↔ `delegation_service.go` |
| Anti-replay | nonce de 16 B firmado, índice único → 409 | `0002_delegation_ticket_v1.sql` |
| Scope | `all` o `restricted`; nombre = `AES-GCM(K_enc, cat)` | `delegationCrypto.ts`; adenda 22 |
| JWT | HS256, 15 min, Bearer | `jwt.go`, `config.go` |
| Login | 5 fallos → bloqueo 15 min; 10/min por IP | `auth_service.go`, `config.go` |
| TOTP | RFC 6238 (SHA-1, 6 dígitos, 30 s), secreto AES-GCM en reposo | `totp.go` |
| MFA médico | 428 en `GET /delegations/active` | `middleware.go`, `router.go` |
| Sesión cliente | auto-bloqueo 10 min; chequeo de vencimiento cada 15 s | `CryptoSessionContext.tsx` |
| Código público | `BPM-XXXX-XXXX` (cuentas viejas: `OSA-…`), Base32 Crockford, **40 bits** | `publiccode.go` |
| Test E2E | 38 pasos | `client/integration-test/run.ts` |

---

## ⚠️ Diferencias entre la documentación y el código (que no te agarren desprevenido)

> Ya están corregidas en la adenda (punto 25) y en los comentarios del código; la especificación original no se tocó. Conviene conocerlas igual: si alguien lee la spec, puede preguntarte por la diferencia.

1. **Entropía del código público:** decían "~60 bits". El código genera 8 caracteres de un alfabeto de 32: son **40 bits**. Decí 40.
2. **"Registro de auditoría firmado e inmutable":** la spec y el speech viejo de SSE lo dicen así. El log es **append-only a nivel aplicación**, sin firma ni encadenado de hashes. El `REVOKE UPDATE, DELETE` está recomendado en un comentario de la migración, no aplicado.
3. **X25519 en el servidor:** la adenda 10 y un comentario de `keyExchange.ts` decían que el servidor usa `curve25519`/`crypto/ecdh`. En realidad el servidor **no hace ECDH**: sólo verifica Ed25519. Lo que tiene que coincidir byte a byte entre navegador y servidor es el mensaje firmado.
4. **PBKDF2:** la spec lo ofrece como alternativa a Argon2id; **no está implementado**. Sólo Argon2id.
5. **Frase BIP-39 de recuperación y QR de delegación rápida** (spec 6.1): **no están implementados.** El QR que existe es el de alta de TOTP.
6. **SSE-2:** es "estilo SSE-2" (etiqueta PRF por palabra y una posting list cifrada), no la construcción exacta de Curtmola et al. con una entrada por ocurrencia y padding del índice.
7. **K_mask:** se deriva y se borra al cerrar sesión, pero **no se usa** todavía: queda reservada.
8. **README:** decía que el servidor "nunca recibe contraseñas"; la recibe en login y registro (por TLS) y guarda sólo su hash. Ya está corregido.

---

## 🔥 Preguntas probables del jurado

### 1. "¿Por qué no usaron PEKS si hay varios escritores?"
> "Porque PEKS resuelve 'cualquiera cifra palabras con la clave pública', y ese es justamente el origen del ataque de adivinación de palabras (Byun et al., 2006): con un trapdoor filtrado, se prueban candidatas contra la clave pública. En BPM los trapdoors son HMAC con `K_idx`, una clave simétrica que nunca sale del navegador, así que no hay contra qué probar candidatas sin el secreto. El problema multi-escritor lo resolvemos de otra forma: el médico cifra el **documento** con la clave pública del paciente (ECIES), y sólo indexa si el paciente le delegó `K_idx`."

### 2. "¿Qué aprende el servidor de un volcado completo de la base?"
> "Contenido, títulos, tipos, palabras y claves, nada. Aprende:
> - **Volumen:** cuántos documentos tiene cada paciente y en cuántos bloques de 64 KiB.
> - **Índice:** cuántas palabras distintas hay en su índice, y aproximadamente cuántos documentos tiene cada etiqueta, por el largo de cada posting list cifrada.
> - **Delegaciones:** quién delegó a quién, cuándo, y si el acceso es total o restringido. El nombre de la categoría está cifrado con `K_enc`.
> - **Auditoría:** el log, con trapdoors truncados.
>
> Con conocimiento auxiliar sobre la frecuencia de términos médicos, eso habilita ataques de inferencia: es la fuga que documentamos."

> 💡 Hasta la segunda revisión, el nombre de la categoría se guardaba en claro en `access_delegations.scope` (adenda 22). Si te preguntan, contalo como ejemplo de metadato que se escapó en la primera versión y se corrigió.

### 3. "Si la contraseña viaja al servidor, ¿no puede derivar todas las claves?"
> "Un servidor **activamente malicioso**, sí: ve la contraseña en el login y conoce el `kdf_salt`, así que podría correr el mismo Argon2id. Por eso el modelo es honesto-pero-curioso. Lo que la separación de dominios sí garantiza es que un **volcado** de la base, con el hash de autenticación incluido, no sirve para derivar las claves: es otro salt y otra derivación, y además hay que invertir Argon2id. La mejora sería un protocolo PAKE como OPAQUE, donde el servidor nunca ve la contraseña."

### 4. "¿Por qué AES-GCM con IV aleatorio? ¿No hay riesgo de colisión de nonce?"
> "Con IVs aleatorios de 96 bits, NIST SP 800-38D recomienda no superar 2^32 cifrados por clave para mantener la probabilidad de colisión por debajo de 2^-32. `K_doc` cifra tres mensajes. `K_enc` cifra posting lists y sobres; ni con un historial enorme se llega a ese orden. Si hubiera que escalar, se puede pasar a AES-GCM-SIV o XChaCha20-Poly1305, con nonce de 192 bits."

### 5. "¿Por qué Ed25519 y no ECDSA?"
> "Ed25519 es determinístico: el nonce sale de un hash de la clave privada y el mensaje, así que un RNG malo no filtra la clave, a diferencia de ECDSA, donde reutilizar el nonce la revela (el caso PS3). Además tiene firmas de 64 bytes, verificación rápida y fórmulas completas en la curva de Edwards, lo que reduce los casos borde de implementación."

### 6. "¿Por qué dos pares de claves, X25519 y Ed25519?"
> "Por separación de usos: un par para acuerdo de claves y otro para firma. Reutilizar la misma clave en dos esquemas complica las pruebas de seguridad y abre ataques cruzados. Los dos salen de la misma semilla, pero por HKDF con `info` distintos, así que son independientes."

### 7. "¿Qué pasa si el médico copia las claves de la delegación?"
> "Las tiene mientras dure la delegación, y matemáticamente le seguirían sirviendo después. Pero para usarlas necesita los ciphertexts, que el servidor deja de entregarle al vencer o revocar. Para invalidarlas criptográficamente, el paciente rota la clave maestra: cambian `K_enc` y `K_idx` y se revocan todas las delegaciones. La `K_doc` de un documento que el médico ya abrió no cambia con la rotación; cerrar eso implicaría re-cifrar los blobs."

### 8. "¿Cómo evitan que el servidor modifique el alcance o el vencimiento de una delegación?"
> "Están dentro del mensaje firmado con Ed25519: prefijo, nonce, paciente, médico, alcance, etiqueta, nombre cifrado, desde, hasta y el sobre cifrado. El servidor verifica la firma al crearla y **el médico la vuelve a verificar** antes de usar las claves, así que no depende del servidor. Cambiar cualquier campo invalida la firma; el test lo comprueba alterando el vencimiento. El único supuesto que queda es que la clave pública de firma del paciente que recibe el médico sea la auténtica; eso se cierra comparando huellas fuera de banda."

### 9. "¿Y si alguien reenvía un ticket firmado (replay)?"
> "Hay dos capas. Primero, el servidor exige que `validFrom` esté a menos de dos minutos de su reloj, así que un ticket viejo no se puede reusar. Segundo, cada ticket lleva un nonce aleatorio de 16 bytes dentro de lo firmado, y la base tiene un índice único sobre ese nonce: reenviar el mismo ticket, incluso dentro de la ventana, devuelve 409. Además el prefijo `osa-delegation-v2` evita que esa firma se reinterprete en otro contexto."

### 10. "¿Qué protege el padding de 64 KiB y qué no?"
> "Oculta el tamaño exacto del documento: una nota corta y un informe mediano caen en el mismo bloque. No oculta documentos muy grandes (ocupan más bloques) ni la cantidad de documentos. Se calcula sobre el blob final, incluyendo IV y tag, para que el servidor pueda validar que todo blob sea múltiplo de 64 KiB."

### 11. "¿Los trapdoors señuelo sirven de algo si el servidor ve que nunca matchean?"
> "Ocultan cuántos términos reales tiene una consulta. Un término real sin resultados también da 'sin coincidencia', así que el servidor no distingue un señuelo de una búsqueda real fallida. Lo que no ocultan es el patrón de búsqueda de los términos reales que sí se repiten."

### 12. "¿Por qué el 428 y no un 403?"
> "Porque no es un problema de permisos, sino una precondición: el médico tiene derecho, pero le falta activar el segundo factor. 428 Precondition Required lo expresa, y el frontend lo usa para llevar al médico a la pantalla de alta de TOTP."

### 13. "¿Por qué JWT con HMAC (HS256) y no con firma asimétrica?"
> "Porque el emisor y el verificador son el mismo servicio: no hay terceros que necesiten verificar sin poder emitir. HS256 es más simple y rápido. El verificador fija el algoritmo para evitar la confusión de algoritmo, y el token dura 15 minutos."

### 14. "¿Cómo se garantiza que la rotación no deje documentos huérfanos?"
> "El servidor, dentro de la transacción, lista los IDs de documentos del paciente y exige exactamente un sobre re-envuelto por cada uno: misma cantidad, todos del paciente y sin duplicados. Si algo no cuadra, responde 400 y no toca nada."

### 15. "¿Esto escala?"
> "La búsqueda es O(1) por término, con lookup por clave primaria. El costo está en el cliente:
> - Argon2id, unos segundos por login;
> - indexar, que es leer-fusionar-reescribir por palabra;
> - la rotación, proporcional a la cantidad de documentos.
>
> Para producción habría que agregar control de concurrencia en las posting lists y, si se quiere forward privacy, un esquema SSE dinámico como Sophos."

### 16. "¿Qué pasa si el paciente olvida la contraseña?"
> "Pierde el acceso a su historial: las claves se derivan de la contraseña y no hay escrow. Es la consecuencia directa de zero-knowledge. La especificación preveía una frase de recuperación BIP-39, pero no está implementada; sería el siguiente paso, junto con el acceso de emergencia."

### 17. "¿Por qué @noble y no libsodium compilado a WASM?"
> "Las dos son opciones válidas. @noble es TypeScript puro, sin WASM, auditada, de tiempo constante en lo posible y con una API mínima, lo que simplifica el build y la revisión. Para AES-GCM usamos WebCrypto nativo, que es más rápido y está en todos los navegadores."

### 18. "¿Por qué no usan RSA?" o "Escuché que RSA ya no es seguro."
> "BPM no usa RSA: usa curvas elípticas, que para el mismo nivel de seguridad tienen claves mucho más chicas y son más rápidas. Pero frente a una computadora cuántica, RSA y las curvas elípticas caen por igual con el algoritmo de Shor. Por eso no alcanza con 'cambiar RSA por curvas': hace falta criptografía poscuántica, y en BPM la agregamos en forma híbrida, con ML-KEM-768 y ML-DSA-65."

### 19. "¿Por qué híbrido y no directamente poscuántico?"
> "Porque ML-KEM y ML-DSA son estándares de 2024: tienen mucho menos años de análisis que las curvas elípticas, y ya hubo un candidato poscuántico, SIKE, que se rompió en 2022 con una computadora común. Con el esquema híbrido, para abrir un sobre o falsificar una firma hay que romper los dos algoritmos. Es lo que recomienda BSI y exige ANSSI durante la transición, y lo que hacen los navegadores en TLS con X25519MLKEM768."

### 20. "¿La búsqueda cifrada también es vulnerable a la computación cuántica?"
> "No en forma relevante. El índice usa HMAC-SHA256 y AES-256-GCM, que son simétricos: Grover a lo sumo reduce su seguridad efectiva a la mitad, de 256 a unos 128 bits, y eso sigue siendo inalcanzable. Lo vulnerable era lo asimétrico, que es lo que reforzamos."

### 21. "¿Qué pasa con los documentos que ya estaban guardados con X25519?"
> "Se siguen abriendo: el formato del sobre es autodescriptivo, y el cliente prueba primero el híbrido y después el clásico. Pero quedan protegidos solo con X25519 hasta que el paciente rota su clave maestra, que re-envuelve todos los sobres en el formato híbrido. Si el riesgo de 'guardar hoy, descifrar mañana' preocupa, la recomendación para un despliegue real sería forzar esa rotación."

### 22. "¿No es muy caro?"
> "En tiempo, no: ML-KEM y ML-DSA son de los algoritmos más rápidos que hay, más rápidos que RSA. En espacio, el sobre de cada documento pasa de 92 a 1181 bytes, y la firma del permiso de 64 a unos 3,4 KB. Para una historia clínica, donde un solo estudio pesa megabytes, es irrelevante."

### 23. "¿Cómo saben que la implementación es correcta?"
> "Tres cosas. Primero, son implementaciones de terceros, no propias: `@noble/post-quantum` en el navegador y la librería estándar de Go en el servidor. Segundo, verificamos la interoperabilidad: una firma ML-DSA hecha en el navegador la acepta Go, y una alterada no. Tercero, el test de integración ejercita los sobres híbridos y la doble firma de punta a punta. Lo que no tenemos es una certificación FIPS 140-3 del módulo del navegador; eso sería un requisito para un despliegue regulado."

### 24. "Si el sistema se llama BPM, ¿por qué en el código las etiquetas dicen `osa`?"
> "Porque el proyecto se llamaba OSA, y esas etiquetas no son marca: son parte del protocolo criptográfico. Entran en HKDF y en el mensaje que se firma, así que cambiarlas cambia todas las claves derivadas y todas las firmas: cada cuenta existente perdería el acceso a sus documentos. Funcionan como un identificador de versión, igual que los nombres de protocolo en TLS. Si algún día se cambian, tiene que ser con una migración que re-derive y re-envuelva todo, igual que una rotación de clave. Está documentado en el punto 27 de la adenda."
