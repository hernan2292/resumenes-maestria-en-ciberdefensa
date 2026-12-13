# Guion corto — BPM en 15 minutos (sólo criptografía)

> **Para qué es.** Es el guion de `bpm_presentacion_corta.pptx`: 11 filminas, unos 14 minutos, contado como una historia con una paciente, Ana, y su médico, el Dr. Pérez.
>
> **Qué quedó afuera:** todo lo que no es criptografía (arquitectura, 2FA, JWT, bloqueos, bugs de implementación, demo). Si el jurado pregunta por eso, tenés las respuestas en `speech_bpm_tecnico.md`.
>
> **Cómo leerlo:** al lado de cada filmina va el tiempo objetivo. Si a los 7 minutos no llegaste a la filmina 7, acortá la 3 y la 4.

---

**[Filmina 1 — Portada] · 0:30**

Buenas. Les voy a presentar BPM, Bitácora Personal Médica: una historia clínica donde el servidor guarda todo, pero no puede leer nada. No les voy a mostrar la aplicación, sino la criptografía que la sostiene: qué primitiva resuelve cada problema y por qué la elegimos, incluso pensando en las computadoras cuánticas.

**[Filmina 2 — Qué tiene que garantizar la criptografía] · 1:30**

Pensemos en Ana, una paciente. La criptografía le tiene que garantizar cuatro cosas:
- Que el servidor no pueda leer sus documentos. Para eso, toda la criptografía corre en su navegador: el servidor guarda, compara y verifica, pero nunca descifra.
- Poder buscar en su historial sin que el servidor sepa qué buscó.
- Que un médico que nunca vio, el Dr. Pérez, pueda cifrar un estudio para ella sin haber compartido ningún secreto.
- Poder darle acceso temporal a ese médico, con una firma que pruebe que fue ella quien lo autorizó.

¿De quién nos cuidamos? Del propio servidor, que cumple el protocolo pero mira todo; de quien robe la base entera; y, a futuro, de una computadora cuántica.

**[Filmina 3 — Cada primitiva tiene un rol acotado] · 1:00**

Para eso usamos estas piezas, y cada una hace un solo trabajo *(recorrer la tabla de arriba abajo)*:
- **Argon2id y HKDF** derivan las claves.
- **AES-GCM** cifra con integridad.
- **X25519 y ML-KEM** sirven para mandarle una clave a alguien.
- **Ed25519 y ML-DSA** firman.
- **HMAC** arma el índice de búsqueda.

Fíjense que lo asimétrico va siempre de a pares, uno clásico y uno poscuántico. A eso volvemos al final.

**[Filmina 4 — Una contraseña, siete claves independientes] · 1:15**

Todo nace de la contraseña de Ana. Como una contraseña es débil, pasa por Argon2id: una función lenta a propósito, que usa 64 megas de memoria por intento, para que la fuerza bruta sea cara. Sale una semilla, y de ella HKDF deriva siete claves, cada una con una etiqueta distinta: para recibir sobres, para firmar, para cifrar, para el índice. Así, comprometer una no revela las otras. Y ninguna clave privada se guarda: se recalculan en cada ingreso.

**[Filmina 5 — K_doc efímera y doble sobre] · 1:15**

El Dr. Pérez le sube un análisis a Ana. Su navegador genera una clave aleatoria, solo para ese documento, y con AES-GCM cifra el título, el tipo de estudio y el contenido. Después guarda esa clave en sobres:
- uno con la clave pública de Ana, que siempre existe;
- otro con una clave simétrica que Ana comparte cuando delega, para que un médico autorizado también pueda leer.

Es cifrado híbrido en estado puro: lo asimétrico mueve 32 bytes, y lo simétrico hace todo el trabajo pesado.

**[Filmina 6 — ECIES híbrido: X25519 + ML-KEM-768] · 1:30**

¿Cómo se cierra el sobre para Ana sin un secreto previo? Con ECIES, y lo hacemos doble *(señalar los pasos)*:
1. Un acuerdo Diffie-Hellman con X25519 da un primer secreto.
2. Un encapsulado con ML-KEM-768, el estándar poscuántico de NIST, da un segundo secreto.
3. HKDF los combina, atados a las claves públicas y al texto cifrado.
4. AES-GCM cierra el sobre.

Para abrirlo hay que romper los dos. Si llega la computadora cuántica, protege ML-KEM; si a ML-KEM, que es nuevo, se le encuentra una falla, protege X25519.

**[Filmina 7 — Buscar sin revelar qué se busca] · 1:45**

Ana busca "glucosa". Su navegador no manda la palabra: manda su HMAC con una clave de índice que solo ella tiene, mezclada con tres huellas falsas. El servidor tiene una tabla de huellas, cada una apuntando a una lista de documentos cifrada. Busca por igualdad, devuelve la lista todavía cerrada, y recién el navegador la abre.

Una ventaja frente a la búsqueda con clave pública, como PEKS: sin la clave de índice no se puede probar un diccionario de palabras.

Pero seamos honestos *(señalar el recuadro amarillo)*: el servidor ve que una búsqueda se repite, ve qué documentos se piden y no tiene *forward privacy*. Es la fuga estándar de la búsqueda cifrada: la acotamos con señuelos y padding, no la eliminamos.

**[Filmina 8 — El ticket con firma híbrida] · 1:30**

Ana quiere que el Dr. Pérez vea su historial durante la consulta. Su navegador:
1. Mete las claves de búsqueda y de lectura en un sobre híbrido para el médico.
2. Arma un mensaje con quién, qué, hasta cuándo y un número al azar contra el reenvío.
3. Lo firma dos veces: con Ed25519 y con ML-DSA-65.

El servidor verifica las dos firmas y guarda el sobre sin poder abrirlo. El médico, antes de usar nada, vuelve a verificar las dos firmas él mismo: no confía en el servidor. Para falsificar ese permiso hay que romper las dos firmas, aun con una computadora cuántica.

**[Filmina 9 — Revocar: política contra criptografía] · 1:30**

Termina la consulta y Ana revoca. El servidor deja de entregar documentos y el médico borra las claves. *(pausa)* Pero ojo: el médico ya tuvo esas claves simétricas. Si las copió, siguen sirviendo. Revocar es una regla del servidor, no criptografía: lo que se compartió no se puede "des-compartir".

La revocación criptográfica es rotar la clave maestra: Ana elige una contraseña nueva, salen claves nuevas, y cada sobre se vuelve a cerrar para la nueva identidad. Son 32 bytes por documento, sin re-cifrar el contenido. Desde ahí, ninguna clave vieja abre nada.

Abajo, un detalle elegante: Ana puede limitar el permiso a "cardiología", y el servidor lo aplica comparando HMACs, sin saber qué especialidad es.

**[Filmina 10 — Qué rompe una computadora cuántica] · 1:30**

¿Y frente a una computadora cuántica? *(señalar la tabla)*
- **Grover** solo reduce a la mitad la seguridad simétrica: AES-256 queda en el equivalente de 128 bits, que sigue siendo suficiente. Toda la parte simétrica, incluida la búsqueda, ya resistía.
- **Shor** rompe las curvas elípticas igual que RSA. Eso era lo vulnerable.

Y es urgente por una razón: alguien puede robar hoy la base y abrirla dentro de unos años. Guardar hoy, descifrar mañana. Por eso combinamos los clásicos con ML-KEM y ML-DSA, los estándares FIPS 203 y 204 de 2024, igual que ya hacen los navegadores en TLS. El costo es un kilobyte más por sobre y tres por firma.

**[Filmina 11 — Qué demuestra BPM] · 1:00**

Cierro con tres ideas:
1. Para que un servidor no pueda leer, la criptografía tiene que ocurrir del lado de las personas.
2. Lo asimétrico y lo simétrico se complementan: lo asimétrico, reforzado contra la computación cuántica, transporta claves y firma; lo simétrico cifra y busca.
3. Cada primitiva tiene un solo rol y su propio dominio, para que no se mezclen.

Como trabajo futuro quedan:
- búsqueda con *forward privacy*;
- un protocolo para que el servidor no vea nunca la contraseña, como OPAQUE;
- revocación sin necesidad de rotar.

Muchas gracias. Quedo a disposición para preguntas.

---

**Total ≈ 14 minutos.** Si te sobra tiempo, la filmina donde más podés profundizar es la 7, con la comparación con PEKS y su ataque de diccionario.
