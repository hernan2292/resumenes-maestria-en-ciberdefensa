# Guion-relato — BPM, Bitácora Personal Médica

> **Para qué es este guion.** Es para **decir en voz alta**, como una historia que avanza de filmina en filmina. El detalle técnico de cada parte y las preguntas del jurado están en `speech_bpm_tecnico.md`; acá está el hilo para no perderse.
>
> **Personajes del relato:**
> - **Ana**, una paciente;
> - el **Dr. Pérez**, su médico;
> - el **servidor**, que guarda todo pero no puede leer nada.
>
> **Duración:** unos 28 minutos. Entre corchetes van las indicaciones de escena: **[Filmina N]** es cuándo pasar; *(pausa)* y *(señalar…)* son gestos.

---

## Primer acto — El problema

**[Filmina 1 — Portada]**

Buenas. Les quiero contar la historia de Ana, que tiene su historia clínica en una plataforma digital. Como casi todas las plataformas, esa plataforma guarda sus estudios, sus diagnósticos y sus recetas en un servidor. Y ahí está el problema: quien administra ese servidor, o quien lo hackee, puede leer todo.

BPM, Bitácora Personal Médica, es nuestra respuesta: una historia clínica donde el servidor guarda todo, pero no puede leer nada. Durante la charla les voy a mostrar cómo se logra, pieza por pieza, y por qué elegimos cada algoritmo, incluso pensando en las computadoras cuánticas que todavía no existen.

**[Filmina 2 — Qué tiene que garantizar el sistema]**

Ana necesita cuatro cosas:
- Que nadie del lado del servidor pueda leer sus documentos *(señalar el candado)*.
- Poder buscar "glucosa" en su historial sin que el servidor sepa que buscó "glucosa".
- Que el Dr. Pérez, a quien nunca vio antes, pueda subirle un estudio sin haber compartido con ella ningún secreto.
- Poder darle acceso a ese médico por un rato, quitárselo cuando quiera, y que quede constancia firmada de que fue ella quien lo autorizó.

¿De quién nos cuidamos? Del propio servidor. Lo pensamos como un empleado honesto pero curioso: hace su trabajo, pero lee todo lo que pasa por sus manos. También de alguien que se robe la base de datos entera, y de que le roben la contraseña a un médico. *(pausa)* Hay algo que dejamos afuera a conciencia: si la computadora de Ana está infectada, ninguna criptografía del mundo la salva.

**[Filmina 3 — La criptografía de datos vive en el navegador]**

La decisión que ordena todo es dónde se hace la criptografía: en el navegador de Ana y en el del Dr. Pérez, nunca en el servidor. El servidor, escrito en Go, es un custodio ciego: guarda cajas cerradas, verifica firmas y vencimientos, y decide quién puede pedir qué caja. Pero las llaves de esas cajas nunca pasan por sus manos.

---

## Segundo acto — Las herramientas

**[Filmina 4 — Cada primitiva tiene un rol acotado]**

Para construir esto usamos un conjunto de piezas criptográficas, y la regla es que cada una hace un solo trabajo *(recorrer la tabla con la mano)*:
- **Argon2id** convierte una contraseña en una clave.
- **HKDF** reparte esa clave en varias, independientes entre sí.
- **AES-GCM** cifra y protege la integridad de todo lo voluminoso.
- **X25519 y ML-KEM** sirven para mandarle una llave a alguien con quien no compartimos ningún secreto.
- **Ed25519 y ML-DSA** firman los permisos.
- **HMAC** arma el índice de búsqueda.

Fíjense que lo asimétrico va siempre de a pares: uno clásico y uno poscuántico. A eso vamos a volver.

**[Filmina 5 — Una contraseña, siete claves independientes]**

Todo empieza cuando Ana escribe su contraseña. Una contraseña es débil: la gente elige palabras. Por eso pasa primero por Argon2id, que es deliberadamente lento y gasta 64 megas de memoria en cada intento. A un atacante que quiera probar millones de contraseñas, eso le cuesta carísimo.

De ahí sale una semilla, y de la semilla HKDF saca siete claves distintas, cada una con su etiqueta: una para recibir sobres, otra para firmar, una para cifrar, una para el índice… *(señalar las cajas)*. Si alguien obtiene una, no puede deducir las otras.

Lo mejor es que ninguna clave privada se guarda en ningún lado: cada vez que Ana entra, se vuelven a calcular desde su contraseña. Del lado del servidor solo quedan las claves públicas.

---

## Tercer acto — Ana usa el sistema

**[Filmina 6 — K_doc efímera y doble sobre de clave]**

El Dr. Pérez le sube a Ana un análisis de sangre. Su navegador hace tres cosas:
1. Inventa una llave nueva, solo para ese documento: `K_doc`.
2. Con ella cifra el título, el tipo de estudio y el contenido. El tipo también, porque saber que es "oncología" ya es información.
3. Guarda esa llave en dos sobres:
   - uno que solo Ana puede abrir, con su clave pública;
   - si el médico tiene permiso activo, otro sellado con una clave que Ana comparte cuando delega, para que un médico autorizado también pueda leer.

El servidor recibe una caja cerrada y dos sobres cerrados.

**[Filmina 7 — ECIES híbrido]**

¿Cómo se cierra el sobre para Ana si el Dr. Pérez nunca habló con ella? Con un mecanismo que se llama ECIES, y acá lo hacemos doble *(señalar los pasos 1 y 2)*:
- Primero, un acuerdo de claves con curvas elípticas, X25519: el médico combina un número al azar con la clave pública de Ana y obtiene un secreto que solo Ana va a poder recalcular.
- Además, encapsula un segundo secreto con ML-KEM, el estándar poscuántico.
- Los dos secretos se mezclan en una sola llave, y con esa llave se cierra el sobre.

*(pausa)* ¿Por qué dos? Porque así, para abrir el sobre, hay que romper los dos. Si un día aparece una computadora cuántica, protege ML-KEM. Si a ML-KEM, que es nuevo, se le encuentra una falla, protege la curva elíptica.

**[Filmina 8 — Índice invertido cifrado, estilo SSE-2]**

Ahora Ana quiere buscar "glucosa". Su navegador no manda la palabra: manda una huella, un HMAC de la palabra calculado con una clave que solo ella tiene. Y la mezcla con tres huellas falsas, para que el servidor ni siquiera sepa cuántas palabras buscó.

El servidor tiene una tabla de huellas y, al lado de cada una, una lista de documentos cifrada. Encuentra la huella, devuelve la lista todavía cerrada, y recién el navegador de Ana la abre y pide los documentos. El servidor encontró algo sin saber qué buscaba ni qué encontró.

**[Filmina 9 — Qué ve el servidor y cómo se acota]**

Ahora, seamos honestos *(cambio de tono)*: el servidor no es ciego del todo:
- Si Ana busca "glucosa" dos veces, el servidor ve dos veces la misma huella. No sabe qué palabra es, pero sabe que se repitió.
- Ve qué documentos se piden después.
- Ve cuántos hay y de qué tamaño aproximado.

Eso se llama fuga, y existe en todo esquema de búsqueda cifrada práctico. Lo que hicimos fue acotarla:
- huellas falsas;
- todos los archivos rellenados a bloques de 64 KB;
- el tipo de documento cifrado.

Pero no la vamos a negar.

---

## Cuarto acto — Ana confía en su médico

**[Filmina 10 — El ticket con firma híbrida]**

Ana tiene turno con el Dr. Pérez y quiere que él pueda ver su historial durante la consulta, digamos treinta minutos. Su navegador arma un permiso:
- Las llaves de búsqueda y de lectura, metidas en un sobre que solo el Dr. Pérez puede abrir.
- Para quién es, qué puede ver y hasta cuándo.
- Un número al azar, para que nadie pueda reutilizar el permiso.

Y lo firma dos veces: con Ed25519 y con ML-DSA, la firma poscuántica.

El servidor verifica las dos firmas, controla que no dure más de dos horas y lo guarda, sin poder abrir el sobre. Cuando el Dr. Pérez lo pide, el sistema le exige segundo factor. Antes de usar nada, su navegador vuelve a verificar las dos firmas: no confía en que el servidor diga que estaba bien. Recién entonces abre el sobre y empieza a buscar.

**[Filmina 11 — Qué garantiza la política y qué la criptografía]**

Termina la consulta y Ana revoca el permiso. El servidor deja de entregarle documentos al médico, y el navegador del médico borra las llaves. *(pausa)* Pero acá hay una sutileza que me parece la más importante de la charla. Durante esos treinta minutos, el Dr. Pérez tuvo las llaves en su memoria. Si las copió, siguen funcionando matemáticamente. Revocar es una regla que cumple el servidor; no es criptografía.

Abajo, otro detalle fino: Ana puede limitar el permiso a "cardiología", y el servidor lo aplica sin saber qué especialidad es, porque solo ve una huella de la palabra y el nombre cifrado.

**[Filmina 12 — Rotación de clave maestra]**

¿Y si Ana sospecha que alguien le robó la contraseña? Tiene un botón de pánico: rotar su clave maestra. Su navegador calcula claves nuevas, abre cada sobre viejo y lo vuelve a cerrar con la llave nueva, sin tocar los documentos, y reconstruye el índice. Manda todo junto, y el servidor lo aplica en una sola operación: o se hace todo, o no se hace nada.

Esta es la revocación de verdad: cualquier llave entregada antes deja de servir. *(señalar el recuadro amarillo)* Y les cuento un error de la primera versión: rotaba la identidad pero se olvidaba de volver a cerrar los sobres. Resultado: Ana perdía todo su historial para siempre. Lo encontramos probando.

---

## Quinto acto — La amenaza que viene

**[Filmina 13 — Qué rompe una computadora cuántica]**

Hasta acá, todo bien… con las computadoras de hoy. Pero hay una pregunta que hoy no se puede esquivar: ¿qué pasa cuando exista una computadora cuántica lo suficientemente grande?

Hay dos algoritmos que importan *(señalar la tabla)*:
- **Grover** acelera la fuerza bruta, pero poco: a AES-256 lo deja en el equivalente de 128 bits, que sigue siendo inalcanzable. Por eso todo lo simétrico de BPM, incluida la búsqueda, ya resistía.
- **Shor** es otra historia: rompe RSA y también las curvas elípticas. Eso era lo vulnerable.

*(pausa)* Y no es un problema del futuro. Alguien puede robar hoy la base de BPM, guardarla en un cajón y abrirla dentro de quince años, cuando tenga la computadora cuántica. Se llama "guardar hoy, descifrar mañana", y por eso los sobres eran lo urgente.

La respuesta no fue cambiar un algoritmo por otro, sino sumar: los estándares poscuánticos que NIST publicó en 2024, ML-KEM y ML-DSA, junto a los clásicos. Es lo mismo que ya hacen los navegadores en TLS. ¿El precio? Un kilobyte más por sobre y tres por firma: para una historia clínica, nada.

---

## Sexto acto — Cómo sabemos que funciona

**[Filmina 14 — Defensa en profundidad]**

La criptografía no trabaja sola. Alrededor hay controles más clásicos:
- **Contraseña:** cinco intentos fallidos bloquean la cuenta.
- **Médicos:** segundo factor obligatorio.
- **Sesión:** dura quince minutos, sin cookies.
- **Memoria:** a los diez minutos sin uso, la pantalla se bloquea y las llaves se borran.
- **Permisos:** nunca duran más de dos horas.
- **Auditoría:** queda un registro de cada acceso.

**[Filmina 15 — Lo que sólo apareció al implementarlo]**

Ahora la parte que más me enseñó. Teníamos una especificación que en papel parecía correcta. Al construirla aparecieron seis fallas *(recorrer la tabla)*. La más ilustrativa: el Dr. Pérez podía encontrar un documento de Ana, pero no podía abrirlo, porque la llave solo estaba en el sobre de Ana. Encontrar y leer resultaron ser dos permisos distintos, y así nació el doble sobre que vieron al principio. Varias de estas fallas las detectó un test que ejecuta el sistema completo, no la lectura del código.

**[Filmina 16 — Endurecimiento posterior]**

Con la aplicación ya funcionando, la revisamos otra vez con ojo de atacante y aparecieron detalles más finos:
- Un permiso firmado se podía registrar dos veces.
- El nombre de la especialidad quedaba en claro.
- El médico confiaba en la verificación del servidor.
- El sobre no estaba atado del todo a sus claves.

Y sumamos la resistencia cuántica. Todo quedó cubierto por pruebas y documentado.

**[Filmina 17 — La aplicación funcionando]**

Y funciona *(señalar las capturas)*. A la izquierda, Ana busca "glucosa": el servidor recibió huellas y devolvió cajas cerradas. A la derecha, el Dr. Pérez, con su segundo factor activo, verificó las dos firmas del permiso de Ana y tiene treinta minutos. Todo esto lo comprueba un test de 38 pasos que corre contra la base y el servidor reales.

---

## Epílogo — Lo que falta y lo que nos llevamos

**[Filmina 18 — Límites estructurales y trabajo futuro]**

Para cerrar con honestidad, hay cosas que no se arreglan con un parche, porque son límites del diseño *(recorrer el recuadro oscuro)*:
- La búsqueda cifrada filtra patrones. Lo resolvería un esquema más moderno con *forward privacy*, como Sophos.
- El mismo servidor que guarda los datos le entrega al navegador el programa que maneja las llaves. Lo resolvería un cliente firmado.
- El servidor ve la contraseña al iniciar sesión. Lo resolvería un protocolo como OPAQUE.
- Revocar no invalida llaves ya entregadas. Lo resuelve la rotación.

Son el trabajo futuro, y algunos son el camino de este proyecto como trabajo final de la especialización.

**[Filmina 19 — Qué demuestra BPM]**

Si me tienen que recordar por cuatro cosas, que sean estas:
1. Para que un servidor no pueda leer, toda la criptografía tiene que ocurrir del lado de las personas.
2. Lo asimétrico y lo simétrico no compiten: lo asimétrico, hoy reforzado contra la computación cuántica, transporta llaves y firma; lo simétrico hace el trabajo pesado y la búsqueda.
3. Cada pieza tiene un solo trabajo y su propia etiqueta, para que no se mezclen.
4. La seguridad no se demuestra en papel: se demuestra ejecutando y volviendo a revisar.

*(pausa)* Ana puede tener su historia clínica en la nube, y dormir tranquila. Muchas gracias, quedo a disposición para preguntas.

---

### Frases puente, por si te perdés

- *"Hasta acá vimos cómo se guarda; ahora veamos cómo se busca."* (de la 7 a la 8)
- *"Ahora, seamos honestos con lo que el servidor sí ve."* (de la 8 a la 9)
- *"Ana ya puede usar el sistema sola; ahora necesita confiar en un médico."* (de la 9 a la 10)
- *"Todo esto resiste a las computadoras de hoy. ¿Y a las de mañana?"* (de la 12 a la 13)
- *"Eso es el diseño. ¿Cómo sabemos que de verdad funciona?"* (de la 13 a la 14)
