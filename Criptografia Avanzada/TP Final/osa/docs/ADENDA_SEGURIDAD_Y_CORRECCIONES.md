# Adenda de Seguridad y Correcciones a ESPECIFICACION_TECNICA_SSE2.md

Este documento registra las brechas de privacidad/seguridad detectadas en la
especificación v2.0.0 durante la implementación, y la corrección aplicada en
el código. Se prioriza confidencialidad del paciente por sobre conveniencia
de implementación.

## 1. `doc_type` en texto plano filtraba metadatos clínicos (CRÍTICO)

**Problema:** la tabla `medical_documents` guardaba `doc_type` (`lab_result`,
`imaging`, ...) sin cifrar. Aunque el contenido está cifrado, el servidor (o
cualquiera con acceso a la base) podía inferir el tipo de condición del
paciente (p. ej. distinguir "imaging" oncológico de una receta común) —
justo lo que la Sección 7.4 (padding anti-inferencia) buscaba evitar.

**Corrección:** `doc_type` se cifra igual que `title` (`doc_type_encrypted`,
AES-256-GCM). El servidor nunca ve la categoría en claro.

## 2. `scope` de la delegación no se validaba en el servidor

**Problema:** `access_delegations.scope` ("cardiología", "todos", ...) se
guardaba pero `SearchAsDoctor` nunca lo usaba para filtrar resultados. Un
médico con delegación restringida a una especialidad podía en la práctica
buscar y ver *todo* el historial del paciente.

**Corrección:** se introduce un esquema de "etiquetas de alcance" análogo al
de SSE-2: al subir un documento, el cliente calcula
`scope_label = HMAC-SHA256(K_idx, "SCOPE#" || categoria)` y lo guarda en
`document_scope_labels`. Al crear una delegación con alcance restringido, el
paciente adjunta el mismo `scope_label` (no la categoría en claro). El
servidor, ciego a la categoría real, sólo intersecta la posting list con los
documentos que tengan ese `scope_label`, sin poder invertir el HMAC (no
conoce `K_idx`). Así el enforcement es real y sigue siendo zero-knowledge.

## 3. Sin límite de intentos / fuerza bruta en `/auth/login`

**Corrección:** rate limiting por IP+email (token bucket) en middleware,
más backoff exponencial registrado en auditoría (`LOGIN_FAILED`,
`LOGIN_LOCKED`).

## 4. Sin segundo factor para médicos

Un ticket de delegación depende de que la cuenta del médico no esté
comprometida (su `SK_med` descifra las claves del paciente). Se agrega TOTP
(RFC 6238) opcional-pero-recomendado para rol `doctor`/`clinic_admin`,
obligatorio se puede forzar por política.

## 5. Falta de cabeceras de seguridad HTTP

Se agrega middleware con `Strict-Transport-Security`,
`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
`Content-Security-Policy` restrictiva, `Referrer-Policy: no-referrer`.

## 6. CSRF

Se evita completamente: autenticación por `Authorization: Bearer <JWT>` en
vez de cookies de sesión. No hay estado de sesión en cookie que un sitio de
terceros pueda reutilizar.

## 7. Minimización de IP en auditoría (GDPR data minimization)

**Problema:** `client_ip` en texto plano y sin política de retención choca
con minimización de datos de GDPR para un log que además es "inmutable".

**Corrección:** se guarda el IP truncado (últimos 8 bits en IPv4 / se
conserva sólo el prefijo `/48`, es decir se ponen a cero los últimos 80
bits, en IPv6) salvo que la política del deployment exija IP completa por
razones legales locales (config `AUDIT_IP_TRUNCATE=true` por defecto). Se documenta una política de retención sugerida (p. ej. purgar o
archivar logs de auditoría después de N años según normativa local) como
tarea operativa, no de código.

## 8. Padding de tamaño y trapdoors señuelo (mencionados pero no
   especificados) — implementados

- `aesGcm.ts` aplica *length padding* (ISO/IEC 7816-4 style: `0x80` + ceros)
  hasta el múltiplo de 64 KiB superior antes de cifrar cualquier blob.
- El buscador del médico agrega automáticamente 2-4 trapdoors señuelo
  aleatorios a cada lote de búsqueda (`POST /api/v1/search/batch`); el
  servidor no distingue reales de señuelo (ambos son HMACs opacos), así que
  no requiere cambios de confianza en el servidor, sólo que el endpoint
  acepte lotes.

## 9. Zero-fill de claves en RAM y cierre por inactividad

`CryptoSessionContext.tsx` guarda las claves de sesión sólo en variables de
JS (nunca `localStorage`/`sessionStorage`/`IndexedDB`), sobrescribe los
`Uint8Array` con ceros al cerrar sesión o expirar el timer de 10 minutos de
inactividad (mousemove/keydown/visibilitychange), y limpia el bundle
descifrado del médico al expirar el TTL de la delegación activa (chequeo
cliente cada 15s, independiente de la validación server-side que sigue
siendo la autoridad real).

## 10. X25519 real en frontend y backend (la spec mezclaba P-256 y X25519)

**Problema:** la Sección 2 declara `X25519` como primitiva de intercambio
de claves, pero el ejemplo de código de `delegationCrypto.ts` (Sección 6.2)
usaba `ECDH` con `P-256` de WebCrypto (WebCrypto nativo no soporta X25519
de forma consistente entre navegadores).

**Corrección:** se usa `@noble/curves` (implementación auditada, constante
en tiempo, puro TS) para X25519 y Ed25519 tanto en el cifrado de sobres
(`Enc_PK_pac`, `Enc_PK_med`) como en las firmas de tickets/consentimientos.
El servidor Go no hace ECDH: sólo verifica las firmas Ed25519 con
`crypto/ed25519` (todo ECIES ocurre en los navegadores; ver punto 25). AES-GCM sigue usando WebCrypto nativo (sí soportado de
forma consistente y con mejor rendimiento que una implementación JS).

## 11. Auditoría cubre las tres acciones de la tabla, no sólo búsqueda

El código de ejemplo sólo registraba `SEARCH_QUERY`. Se agrega logging
para `UPLOAD` (médico o paciente sube documento) y `DOCUMENT_DOWNLOAD`
(cualquier descarga/descifrado de blob), cumpliendo lo que la Sección 5.1
promete ("registro firmado de cada intento de búsqueda médica") pero
extendido a todo acceso a datos clínicos, como exige HIPAA §164.312(b).

## 12. Tope de 120 min de delegación validado en servidor, no sólo en UI

`delegation_service.CreateDelegation` rechaza (`400`) cualquier
`valid_until - valid_from > 120min`, en vez de confiar en que el cliente
React respete el límite.

## 13. Hash de contraseña de servidor vs. clave de cifrado de cliente

Se refuerza explícitamente en el código que `auth_password_hash` (Argon2id
en servidor, para autenticar la sesión HTTP) y la KDF cliente que deriva
`K_enc/K_idx/SK_pac` a partir de la misma contraseña son **derivaciones
independientes con salts y `info` distintos** (dominio separado vía
HKDF `info="osa/authhash"` vs `info="osa/enckey"` etc.), para que un
volcado del hash de autenticación no ayude a atacar las claves de cifrado.

## 14. Inconsistencia en la resolución de la posting list (CRÍTICO)

**Problema:** el código Go de ejemplo (Sección 5.3) hace
`s.indexRepo.ResolvePostingList(ctx, entry.EncryptedPostingList)` para
obtener los `docIDs` en claro y luego `s.docRepo.GetDocumentsByIDs(...)` en
el mismo request. Pero `encrypted_posting_list` está cifrada con material
que sólo el paciente/médico delegado poseen (`K_idx`/`K_enc` nunca llegan al
servidor) — el servidor **no puede** descifrarla ni "resolverla" a IDs. Tal
como estaba escrito, el código no compila conceptualmente sin romper el
modelo zero-knowledge (o bien el servidor terminaría teniendo la clave, lo
cual anula todo el diseño).

**Corrección — flujo en dos pasos:**
1. `POST /api/v1/search/batch` (`SearchAsDoctor`/`SearchAsPatient`): el
   servidor valida delegación/TTL/firma, hace el lookup por `L_w` y
   devuelve `encrypted_posting_list` **tal cual, todavía cifrada**, al
   cliente. El servidor sigue sin saber cuántos ni cuáles documentos
   matchean en claro.
2. El cliente descifra la posting list localmente (con `K_idx`/`K_enc` en
   RAM) y obtiene los `docID` reales.
3. `GET /api/v1/documents/{id}` (`GetDocument`): el cliente pide los blobs
   uno por uno (o en lote) usando el mismo ticket de delegación. Acá es
   donde el servidor **sí** puede y debe aplicar el control de acceso:
   pertenencia a `patient_id`, TTL/revocación de la delegación, y — este es
   también el punto correcto para aplicar el enforcement de `scope` de la
   Sección 3.1 (ver punto 2 de esta adenda): si la delegación restringe a
   una especialidad, el documento debe tener el `scope_label`
   correspondiente en `document_scope_labels` o se responde `403`, sin que
   el servidor necesite saber la especialidad real en ningún momento.

Este rediseño es además más fiel al espíritu "zero-knowledge" que el pseudo
código original, y es el que implementa `sse_search_service.go` +
`document_service.go`.

## 15. Código público en vez de email para localizar pacientes/médicos

**Problema:** la Sección 4.1 dice que el médico "selecciona el paciente
mediante su identificador/código médico público", pero no lo define, y el
resto de la spec sólo tiene `email` como identificador. Un endpoint de
"buscar por email" habilita cosechado/enumeración de las direcciones de
correo de pacientes y médicos (un problema de privacidad en sí mismo para
una plataforma de salud).

**Corrección:** cada usuario recibe al registrarse un `public_code`
aleatorio no adivinable (ej. `BPM-7F3K-9QRT`; `OSA-…` en cuentas anteriores al punto 27; 40 bits de entropía — ver
punto 25), pensado
para compartirse verbalmente o por QR en el consultorio. Todo lookup
cruzado (médico busca paciente, paciente busca médico para delegar) se hace
por `public_code`, nunca por email. `GET /api/v1/users/by-code/{code}` sólo
devuelve `id`, `role` y las claves públicas — nunca el email.

## 16. Un médico delegado no tenía forma de LEER los documentos, sólo de
    encontrarlos — y tampoco podía indexar los que sube (CRÍTICO)

**Problema (dos caras del mismo bug):** siguiendo el pseudocódigo original
de la Sección 4.1 al pie de la letra, cada documento se cifraría con una
clave `K_doc` envuelta únicamente con `PK_pac` (ECIES). Pero un médico con
una delegación activa (Sección 3) sólo recibe `K_idx`/`K_enc` — **nunca**
`SK_pac`. Resultado: un médico delegado podía ejecutar búsquedas SSE-2 y
obtener IDs de documentos coincidentes, pero jamás podía descifrar el
`encrypted_key_envelope` de ninguno de ellos para leerlos — el caso de uso
central de la delegación ("el médico busca y visualiza el historial")
quedaba roto. Además, el problema simétrico ya señalado (adenda original):
un médico subiendo un documento sin `K_idx` no puede calcular trapdoors
reales para indexarlo.

**Corrección — doble sobre de clave, y `needs_indexing` en vez de una cola
cifrada de palabras:**
- Cada documento sigue teniendo una `K_doc` efímera (AES-256) que cifra
  `title`/`doc_type`/`blob`. Esa `K_doc` se envuelve de HASTA DOS formas,
  guardadas en columnas separadas (`migrations/0001_init.sql`):
  - `encrypted_key_envelope` = `ECIES_{PK_pac}(K_doc)` — **siempre**
    presente. Garantiza que el paciente pueda descifrar cualquier
    documento propio pase lo que pase.
  - `encrypted_key_envelope_symmetric` = `AES-GCM_{K_enc}(K_doc)` —
    presente cuando quien subió el documento tenía `K_enc` en ese momento
    (el paciente, siempre; un médico, sólo si en ese momento tenía una
    delegación activa para ese paciente). Es el camino que un médico
    delegado SÍ puede usar, porque `K_enc` es justo lo que la delegación le
    entrega.
- `needs_indexing BOOLEAN` reemplaza a la cola cifrada de palabras clave de
  una versión anterior de esta adenda: si quien sube el documento ya tenía
  `K_idx` (mismo criterio que arriba), indexa con trapdoors reales en el
  acto — para eso `POST /api/v1/index/upsert` ahora también acepta al rol
  `doctor`/`clinic_admin` si adjuntan un `delegation_id` válido y vigente
  (antes era sólo para `patient`). Si no tenía `K_idx`, el documento queda
  con `needs_indexing = TRUE` y sin `encrypted_key_envelope_symmetric`.
- El paciente ve en su portal "N documentos por indexar" y, al procesarlos,
  simplemente **descifra el documento como cualquier otro** (ya tiene
  `SK_pac` siempre disponible), tokeniza el contenido en claro que obtiene
  de ese mismo descifrado — sin necesitar un sobre cifrado de palabras
  clave aparte, ni volver a llamar a un tokenizador distinto del que ya
  usa para sus propias subidas — sube los trapdoors reales, y adjunta el
  `encrypted_key_envelope_symmetric` faltante en la misma llamada a
  `POST /api/v1/documents/{id}/confirm-indexed`. A partir de ahí cualquier
  médico delegado futuro lee ese documento por el camino rápido.

El servidor sigue sin ver nunca palabras clave, títulos ni contenido en
claro en ningún paso. El único trade-off explícito es que un documento
subido por un médico SIN delegación activa (p. ej. un laboratorio
enviando resultados de forma asíncrona, sin una consulta en curso) queda
invisible a la búsqueda y sólo el paciente puede leerlo hasta que lo
procese — un compromiso razonable para un MVP, y estrictamente mejor que
el modelo original, que ni siquiera era descifrable por el médico en el
caso "feliz" de una delegación activa.

## 17. Qué clave cifra `title_encrypted`/`doc_type_encrypted`: aclaración

La spec no especifica con qué clave se cifran el título y el tipo de
documento al subir un archivo. La implementación usa, de forma uniforme
para autosubida del paciente y subida por un tercero, la misma `K_doc`
efímera por documento que ya cifra el blob (ver punto 16 arriba): se genera
aleatoria, cifra título + tipo + contenido, y esa `K_doc` (no título ni
tipo directamente) es lo que viaja envuelto — por uno o los dos caminos
descritos arriba, según qué clave tenía disponible quien subió. Así el
flujo de descarga es el mismo sin importar quién subió el documento:
descifrar cualquiera de los dos sobres da `K_doc`, y con eso se descifra
todo lo demás.

## 18. `RequireDoctorMFA` existía pero no se llamaba desde ningún lado (CRÍTICO)

**Problema:** el punto 4 de esta misma adenda documentaba TOTP como
"obligatorio se puede forzar por política" para `doctor`/`clinic_admin`, y el
código tenía efectivamente una función `service.RequireDoctorMFA(u)` que
implementa exactamente esa regla — pero nada en el árbol de rutas HTTP la
invocaba. En la práctica, cualquier cuenta de médico sin TOTP habilitado
podía igual llamar a `GET /api/v1/delegations/active` y obtener el sobre
cifrado con `K_idx`/`K_enc` de un paciente en cuanto un paciente le
delegara acceso: la política de 2FA obligatorio era, hasta esta corrección,
puramente aspiracional/documental.

**Corrección:** nuevo middleware `RequireDoctorMFA(users)` en
`transport/http/middleware.go` que consulta el estado *actual* de
`TOTPEnabled` en base de datos (no se puede leer del JWT: ese estado puede
cambiar entre login y el momento de la request, y el JWT no debería tener
que reemitirse sólo por eso) y responde `428 Precondition Required` si el
rol es médico/clínica y no tiene TOTP activo. Se aplica al único endpoint
por el que el cliente de un médico llega a obtener material de clave de
delegación, `GET /api/v1/delegations/active`
(`server.authedRoleWithDoctorMFA`, `router.go`): sin pasar por ahí, el
frontend del médico nunca tiene `K_idx`/`K_enc` de ningún paciente, así que
gatear ese único punto de entrada es, en la práctica, suficiente para
bloquear toda la superficie de búsqueda/lectura delegada sin tener que
repetir el chequeo en cada endpoint que consume esas claves. El frontend
(`doctor/DoctorDashboard.tsx`) detecta el `428` y guía al médico a
`/doctor/seguridad` para activar TOTP antes de reintentar.

## 19. La rotación de clave maestra (Flujo B) dejaba indescifrable TODO el historial previo (CRÍTICO — pérdida de datos)

**Problema:** `RekeyService.Rekey` (Sección 4.2, "rotación soberana de clave
maestra") reemplazaba la identidad X25519/Ed25519 del paciente
(`users.RekeyIdentity`) y todo el índice SSE-2, pero nunca tocaba
`medical_documents.encrypted_key_envelope`. Ese campo es, para cada
documento, `ECIES_{PK_pac}(K_doc)` — cifrado específicamente para la clave
pública X25519 *vieja*. En cuanto la identidad rotaba, la única `SK_pac` que
puede abrir ese sobre dejaba de existir en ningún lado (ni siquiera el
propio paciente la conserva a propósito, es lo que se está rotando) y **cada
documento subido antes de la rotación quedaba criptográficamente
irrecuperable para siempre** — no es un bug de disponibilidad temporal, es
pérdida de datos permanente disfrazada de "función de seguridad". Esto
volvía inutilizable en la práctica la funcionalidad que la Sección 4.2
describe como respuesta legítima a "sospecha de compromiso de dispositivo":
usarla borraba el historial clínico del paciente.

**Corrección:** `RekeyInput` ahora exige `NewDocumentKeyEnvelopes` — un
`encrypted_key_envelope` re-envuelto client-side (descifrado con la
`SK_pac` vieja, re-cifrado con ECIES para la `PK_pac` nueva) por **cada**
documento que el paciente tiene en ese momento. `RekeyService.Rekey`, dentro
de la misma transacción atómica que ya usaba para el índice y las
delegaciones, primero lista los IDs de documentos existentes
(`ListDocumentIDsForPatientTx`) y rechaza la operación completa (`400`, sin
tocar nada) si el conjunto recibido no cubre exactamente esos IDs — ni de
más ni de menos, ni duplicados — antes de aplicar
`RewrapKeyEnvelopesForPatient`. Como `K_enc` también rota en el mismo flujo,
el sobre simétrico viejo de cada documento (`encrypted_key_envelope_symmetric`,
adenda punto 16) ya no es abrible con el `K_enc` nuevo tampoco: en vez de
dejarlo como un AEAD que fallaría en silencio la próxima vez que un médico
delegado intente leerlo, se limpia (`NULL`) y el documento vuelve a
`needs_indexing = TRUE`, reutilizando el mismo flujo de backfill que ya
existía para documentos subidos sin `K_idx` (el paciente los "reprocesa" una
vez, igual que a cualquier documento pendiente, y recupera también la
indexación bajo el `K_idx` nuevo).

El costo para el cliente es real pero acotado: antes de poder rotar, el
portal del paciente debe descargar y descifrar (con las claves viejas, que
sigue teniendo en RAM durante el propio flujo de rotación) el
`encrypted_key_envelope` de cada uno de sus documentos, y volver a
envolverlo — trabajo proporcional al tamaño del historial, no a su
contenido (no hace falta re-descargar ni re-cifrar los blobs en sí, sólo la
`K_doc` de 32 bytes de cada uno). `SecurityPanel.tsx` implementa este flujo
completo antes de llamar a `POST /api/v1/patient/rekey-batch`.

## 20. El padding de 64KiB nunca coincidía con lo que el servidor exigía (CRÍTICO — todo upload fallaba)

**Problema:** `padToBlock` (Sección 7.4 / adenda punto 8) rellena el
*plaintext* hasta el próximo múltiplo de 64KiB, y `encryptDocumentBlob`
cifra ese plaintext ya paddeado. Pero AES-GCM antepone un IV de 12 bytes y
agrega un tag de autenticación de 16 bytes al resultado — 28 bytes de
overhead fijo que el cálculo del padding no tenía en cuenta. El servidor
(`document_service.go`) valida `len(encrypted_blob) % 65536 == 0` sobre el
blob *final* (IV+ciphertext+tag), que por construcción nunca podía ser
múltiplo de 65536 salvo coincidencia aritmética: **todo upload de documento
fallaba con `400`**. Este bug estaba presente desde que se escribió
`aesGcm.ts` y pasó inadvertido en la verificación manual (typecheck/build)
porque nunca se había ejecutado un upload real de punta a punta contra el
servidor — lo detectó `integration-test/run.ts` en su primera corrida.

**Corrección:** `padToBlock` ahora acepta un `targetResidue` opcional: en
vez de rellenar hasta el próximo múltiplo de `blockSize` (residuo 0),
`encryptDocumentBlob` le pide el residuo `(BLOCK_SIZE - 28) % BLOCK_SIZE`,
de modo que sea el paquete *final* (con IV y tag ya incluidos) el que caiga
exacto en el múltiplo de 64KiB que el servidor exige — no el plaintext
paddeado por sí solo. El overhead de 28 bytes es constante y público (no
depende del contenido ni revela nada que el propio esquema de bloques de
64KiB no revele ya), así que corregir el cálculo no reintroduce ninguna
fuga de tamaño.

## 21. El ticket de delegación no tenía separación de dominio ni protección contra replay

**Problema:** el mensaje firmado era `patientId|doctorId|scope|...` sin
prefijo ni identificador único. La firma Ed25519 del paciente no quedaba
ligada a un contexto (cualquier otro uso futuro de la misma clave podría
producir un mensaje con la misma forma), y el mismo ticket firmado podía
registrarse más de una vez dentro de la ventana de ±2 minutos de
`valid_from`.

**Corrección (formato v1):** el mensaje es
`osa-delegation-v1|nonce|patientId|doctorId|scope|scopeLabel|scopeNameEnc|validFrom|validUntil|encKeys`.
El prefijo separa el dominio y versiona el formato; el nonce son 16 bytes
aleatorios del paciente, cubiertos por la firma. `ticket_nonce` tiene un
índice único (`migrations/0002_delegation_ticket_v1.sql`): reenviar el mismo
ticket responde `409 Conflict`. Las delegaciones previas se revocan en la
migración porque se firmaron con el formato anterior (duran como máximo 120
minutos).

## 22. El nombre de la categoría del scope se guardaba en claro

**Problema:** el punto 2 hizo que el servidor filtre por una etiqueta opaca,
pero `access_delegations.scope` seguía guardando el nombre elegido por el
paciente ("oncología", "psiquiatría"…) en texto plano, y viajaba así en cada
respuesta. El servidor no lo necesita para nada: es exactamente la clase de
metadato clínico que el punto 1 sacó de `doc_type`.

**Corrección:** `scope` sólo admite `all` o `restricted` (CHECK en la base y
validación en `DelegationService.Create`, que rechaza cualquier otro valor).
El nombre viaja y se guarda como `scope_name_encrypted =
AES-256-GCM_{K_enc}(categoría)`: lo descifran el paciente (para su panel de
accesos) y el médico (que recibe `K_enc` con la delegación). Ambos campos
están dentro del mensaje firmado. La migración borra los nombres en claro
existentes.

## 23. El médico confiaba en el servidor para la validez del ticket

**Problema:** el servidor verificaba la firma del paciente al crear la
delegación, pero el cliente del médico usaba el sobre que le devolvía
`GET /delegations/active` sin verificar nada. Cualquiera puede cifrar para
la PK del médico, así que un servidor malicioso podía entregarle un sobre
fabricado por él (con claves que no son las del paciente) o alterar el
alcance o el vencimiento que el médico ve.

**Corrección:** `GET /delegations/active` devuelve todos los campos firmados
y la firma (fechas en UTC con el mismo formato del mensaje). Antes de
descifrar, `PatientAccessPanel.tsx` reconstruye el mensaje y lo verifica con
la PK_sig del paciente (`verifyDelegationTicket`); si no verifica, no usa
las claves. Límite conocido: esa PK_sig también la entrega el servidor
(confianza en el primer uso); cerrarlo del todo requiere comparar huellas de
clave fuera de banda.

## 24. ECIES no ligaba la derivación a las claves públicas

**Problema:** la clave del sobre se derivaba como
`HKDF(S, info = "osa/ecies/<uso>")`, sólo a partir del secreto ECDH. SEC 1
e ISO/IEC 18033-2 recomiendan incluir la clave efímera `E` (y opcionalmente
la del destinatario) en la entrada del KDF, para que la clave quede ligada
al encoding concreto del sobre.

**Corrección (ECIES v2):** `k = HKDF-SHA256(S, salt = E ‖ PK_dest, info =
"osa/ecies-v2/<uso>")`. Todo sobre nuevo usa v2. Para no perder los sobres
ya guardados, `eciesDecrypt` prueba v2 y, si el tag GCM no verifica, la
derivación v1; la próxima rotación de clave maestra re-envuelve todo con
v2. Probar dos claves no debilita el esquema: el tag GCM rechaza la clave
equivocada y no hay autenticación de emisor que degradar (cualquiera puede
cifrar para una PK).

## 25. Correcciones a la documentación (spec y adenda)

- **Código público:** son 40 bits de entropía (8 caracteres Base32 de 5
  bits), no ~60 como decía el punto 15. Alcanza porque el lookup exige
  sesión autenticada y nunca devuelve el email.
- **Auditoría:** la spec (5.1, 7.5) habla de un "registro firmado". El log
  es append-only a nivel de aplicación; no está firmado ni encadenado por
  hash. Revocar UPDATE/DELETE al rol de la app sigue siendo una
  recomendación de despliegue (ver `0001_init.sql`).
- **X25519 en el servidor:** el servidor no implementa ECDH (ver punto 10).
- **K_mask:** se deriva (`osa/k-mask`) y se borra al cerrar sesión, pero
  ningún flujo la usa: queda reservada.
- **No implementado de la spec:** PBKDF2 como KDF alternativa (sólo
  Argon2id), frase de recuperación BIP-39 y QR/enlace de delegación rápida
  (el único QR es el de alta de TOTP).

## 26. La criptografía asimétrica no resistía a un adversario cuántico

**Problema:** toda la parte asimétrica del sistema usaba curvas elípticas
(X25519 para los sobres ECIES, Ed25519 para firmar delegaciones). El
algoritmo de Shor, en una computadora cuántica suficientemente grande,
resuelve el logaritmo discreto en curvas elípticas igual que factoriza RSA.
El riesgo más serio es *harvest now, decrypt later*: el servidor guarda los
sobres de `K_doc` y de `K_idx‖K_enc` indefinidamente, así que un volcado de
la base obtenido hoy podría descifrarse en el futuro y exponer todo el
historial. La parte simétrica no está afectada del mismo modo: Grover sólo
reduce a la mitad la seguridad efectiva de AES-256, HMAC-SHA256, HKDF y
Argon2id (de 256 a unos 128 bits), que sigue siendo suficiente; por eso el
índice SSE-2 ya era resistente.

**Corrección — esquema híbrido, no reemplazo** (como recomiendan NIST, BSI
y ANSSI durante la transición, y como hace TLS con X25519MLKEM768):

- **Sobres (ECIES v3):** `0x03 ‖ E(32) ‖ ct_mlkem(1088) ‖ AES-GCM(...)`, con
  `k = HKDF-SHA256(S_x25519 ‖ S_mlkem, salt = E ‖ PK_x25519 ‖ ct_mlkem,
  info = "osa/ecies-v3/<uso>")`, donde `S_mlkem` sale de encapsular con
  **ML-KEM-768** (FIPS 203) para la clave pública del destinatario. Mientras
  resista X25519 **o** ML-KEM, la clave del sobre es segura. El sobre de
  `K_doc` pasa de 92 a 1181 bytes.
- **Firma del ticket (formato v2):** el mensaje canónico (prefijo
  `osa-delegation-v2`) se firma con Ed25519 **y** con **ML-DSA-65** (FIPS
  204, firma de 3309 bytes). El servidor (`crypto/mldsa` de Go) y el
  navegador del médico exigen que verifiquen las dos.
- **Claves:** las identidades ML-KEM-768 y ML-DSA-65 se derivan de la
  semilla maestra con HKDF (`osa/identity-mlkem768`, 64 bytes, y
  `osa/identity-mldsa65`, 32 bytes) usando la generación determinística de
  FIPS 203/204: como el resto, se re-derivan en cada login y no se guardan.
  El servidor almacena sólo las claves públicas (`users.kem_public_key`,
  `users.pq_signing_public_key`) y las valida al recibirlas.
- **Librerías:** `@noble/post-quantum` 0.7.1 en el navegador (mismo autor que
  `@noble/curves`/`@noble/hashes`) y la librería estándar de Go 1.27 en el
  servidor (`crypto/mlkem` para validar claves, `crypto/mldsa` para
  verificar). Se comprobó que una firma ML-DSA-65 generada en el navegador
  verifica en Go.

**Migración** (`migrations/0003_postquantum_hybrid.sql`):

- Las cuentas existentes quedan sin claves poscuánticas hasta su próximo
  login: el cliente las deriva de la contraseña y las registra con
  `POST /api/v1/users/me/pq-keys`, que sólo se acepta una vez (después sólo
  cambian con una rotación de clave maestra; si no, `409`).
- Mientras un destinatario no tenga clave ML-KEM, los sobres para él se
  arman sólo con X25519 (v2). Todo sobre nuevo para una cuenta actualizada
  es híbrido.
- Los sobres ya guardados se siguen abriendo (el formato es
  autodescriptivo); la rotación de clave maestra los re-envuelve en v3.
- Las delegaciones vigentes se revocan porque tienen una sola firma.

**Verificación:** el test de integración suma 6 controles (38 en total):
registro sin claves poscuánticas rechazado, sobre v3 de 1181 bytes, firma
ML-DSA alterada rechazada por el servidor, verificación de ambas firmas por
el médico, ticket inválido con sólo la Ed25519 correcta y claves públicas
poscuánticas expuestas por `by-code`. Se verificó además a mano la
actualización de una cuenta anterior a la migración.

**Lo que no cubre:** la confidencialidad del transporte depende de TLS (los
navegadores actuales ya negocian X25519MLKEM768), y el JWT, el TOTP y el
hash de autenticación son simétricos. La seguridad de ML-KEM y ML-DSA es
más reciente que la de las curvas elípticas; por eso se combinan y no se
reemplaza una por otra.

## 27. Cambio de nombre: OSA pasa a BPM (Bitácora Personal Médica)

El proyecto cambia de nombre visible. Se renombró todo lo que ve un usuario
o un lector: interfaz (`Brand.tsx`, título de la página), emisor TOTP en la
app de autenticación (`BPM`), prefijo del código público de las cuentas
nuevas (`BPM-XXXX-XXXX`) y documentación.

**Lo que conserva el nombre anterior, a propósito:**

- **Etiquetas criptográficas** (`osa/identity-*`, `osa/k-enc`, `osa/k-idx`,
  `osa/k-mask`, `osa/ecies-v3/<uso>`, `osa-delegation-v2`). Son entradas de
  HKDF y del mensaje firmado: cambiarlas cambia todas las claves derivadas y
  todas las firmas, con lo que cada cuenta existente perdería el acceso a sus
  documentos. Funcionan como identificadores de protocolo, no como marca; si
  algún día se versionan (por ejemplo `bpm/...`), tiene que ser con una
  migración que re-derive y re-envuelva todo, igual que una rotación.
- **Códigos públicos ya emitidos** (`OSA-XXXX-XXXX`): siguen siendo válidos;
  el lookup es por igualdad exacta.
- **Infraestructura**: carpeta `osa/`, módulo Go `github.com/osa-project/server`,
  proyecto de Docker Compose `osa` y base `osa_dev`. Renombrar el proyecto de
  Compose crearía un volumen de Postgres nuevo y vacío; el resto es interno.

## Fuera de alcance de este MVP (recomendado para siguiente iteración)

- Break-glass / acceso de emergencia con doble autorización.
- Cifrado transparente a nivel de disco de Postgres (TDE) — depende del
  proveedor de hosting.
- Rotación automática de `medical_license` / verificación contra colegio
  médico real.
- Exportación/portabilidad de datos formato FHIR.

### Límites estructurales (trabajo futuro)

No son bugs puntuales sino propiedades del diseño elegido; se mitigan pero
no se eliminan sin cambiar de esquema:

- **Fuga de SSE y forward privacy:** el servidor ve el patrón de búsqueda y
  de acceso, y al indexar puede vincular un documento nuevo con búsquedas
  anteriores. Requiere un esquema SSE dinámico con forward privacy (p. ej.
  Σοφος, Bost 2016).
- **Integridad del cliente:** el mismo servidor entrega el JavaScript que
  maneja las claves. Requiere un cliente con integridad verificable
  (extensión o app firmada, builds reproducibles).
- **El servidor ve la contraseña en el login:** un servidor activamente
  malicioso podría derivar las claves. Requiere un PAKE asimétrico (OPAQUE,
  RFC 9807) para autenticar sin revelar la contraseña.
- **Revocación sin rotar:** revocar una delegación es control de acceso;
  las claves ya entregadas siguen siendo válidas hasta la rotación. Es
  inherente a compartir claves simétricas.
