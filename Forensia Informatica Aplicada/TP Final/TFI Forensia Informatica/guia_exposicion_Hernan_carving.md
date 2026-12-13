# Guía de exposición — Hernán Herrera
## Placas 5 y 6: file carving, reconstrucción del CD y conclusiones

> Basada en `04_Hernan_Herrera.pdf`, contrastada cifra por cifra con el dictamen (`Perito_Informa.pdf`, §4.5, §5.6, §5.8 y §6) y con los anexos I y J. Al final hay **dos correcciones al PDF** y las preguntas difíciles.

---

## 1. Qué te toca y en qué orden

- **Placa 5 (≈ 2,5 min):** cómo se recuperó lo borrado y cómo se identificó cada documento aunque tuviera otro nombre.
- **Placa 6 (≈ 2,5 min):** qué pasó con el CD, la línea de tiempo integrada y qué se puede y qué no se puede concluir.

**La idea de fondo:** el informante copió 17 documentos del proyecto secreto a un pendrive (RM#2) y a un CD (RM#3), les cambió nombre y extensión para que parecieran fotos, música o texto, y después los borró. Ustedes demostraron que igual se pueden recuperar y que son los documentos de la empresa.

---

## 2. Cinco conceptos que tenés que poder explicar

| Concepto | Explicación corta |
|:--|:--|
| **Listar borrados** | Usa las **estructuras del sistema de archivos**: en FAT32, una entrada borrada queda marcada pero conserva nombre, tamaño y clúster de inicio. The Sleuth Kit las lista. Se obtienen nombre, ruta y fechas. |
| **File carving** | Ignora el sistema de archivos y **lee los bytes crudos** del espacio no asignado buscando firmas de inicio y fin de cada tipo de archivo. Recupera contenido aunque no quede ninguna entrada, pero **pierde nombre, ruta y fechas** (por eso PhotoRec los llama `f0029724.pptx`). |
| **Firma (magic number)** | Los primeros bytes identifican el formato, sin importar la extensión: `D0 CF 11 E0 A1 B1 1A E1` es Office 97-2003 (.doc/.xls/.ppt); `50 4B 03 04` es un ZIP, que es lo que son por dentro los .docx/.xlsx/.pptx. Es la columna `inicio_hex` del anexo I. |
| **Hash MD5** | Huella del **contenido**. Si dos archivos tienen el mismo MD5, son el mismo contenido byte a byte, aunque cambie el nombre o la extensión: renombrar no cambia el hash. **No** prueba quién lo hizo ni en qué dirección se copió. |
| **UDF y VAT** | **UDF:** el sistema de archivos del CD. Este CD se grabó en modo "como unidad USB" (escritura incremental). **VAT** (Virtual Allocation Table): como un CD-R no se puede sobrescribir, cada vez que se modifica algo se escribe una VAT **nueva** al final, que además apunta a la anterior. Leyendo la cadena de VAT hacia atrás se ve cómo estaba el disco en cada momento. |

---

## 3. Paso a paso: cómo se obtuvo cada dato

### Paso 0 — Trabajar sobre copias verificadas
Antes de analizar, se verificó cada imagen E01: el MD5 y el SHA-1 calculados coinciden con los guardados al adquirir (§5.1). Todo el análisis fue en solo lectura. Este paso le da validez a todo lo que sigue.

### Paso 1 — Listar los archivos borrados (The Sleuth Kit / Autopsy)
- **Cómo:** se cargaron RM#1, RM#2 y la PC en Autopsy, que usa The Sleuth Kit, y se listaron las entradas de archivo, incluidas las borradas (aparecen en `$OrphanFiles`). Se exportaron y se les calculó MD5 y SHA-1.
- **Resultado en RM#2:** **41 archivos borrados con contenido y ningún archivo vigente.** Las únicas entradas "asignadas" son estructuras del propio FAT32. Ahí aparecen las carpetas `design`, `pricing decision`, `progress`, `proposal` y `technical review`, creadas el 24/03 entre 13:59 y 14:00 UTC.
- **Respaldo:** `anexos/I_carving/listado_archivos_rm2.csv` (todas las entradas) y `hashes_archivos_removibles.csv` (los 41 con su MD5). Captura 14 del anexo M.

### Paso 2 — Identificar el tipo real y el título interno
- **Cómo:** a cada archivo recuperado se le leyó la **firma** (primeros bytes) y los **metadatos del documento** (título, autor, fechas internas de Office).
- **Resultado:** los 17 archivos de RM#2 son documentos de Office **disfrazados**, todos con títulos internos `[secret_project]_…`. Ejemplos:

| Nombre en RM#2 | Tipo real | Título interno |
|:--|:--|:--|
| `landscape.png` | Word (.docx) | `[secret_project]_proposal` |
| `winter_storm.amr` | PowerPoint (.ppt) | `[secret_project]_revised_points` |
| `super_bowl.avi` | Excel (.xls) | `[secret_project]_market_shares` |
| `my_favorite_cars.db` | Excel (.xls) | `[secret_project]_price_analysis_#2` |

- **Respaldo:** `metadatos_documentos.csv` y la tabla completa de los 17 en el dictamen §5.8.

### Paso 3 — Comparar por hash entre medios
- **Cómo:** se cruzaron los MD5 de todo lo recuperado con los de los documentos originales vigentes en RM#1 y con una lista de hashes conocidos.
- **Resultado:**
  - **4 documentos están en los tres medios (RM#1, RM#2 y RM#3)** con el mismo MD5: `landscape.png`, `a_gift_from_you.gif`, `winter_storm.amr` y `winter_whether_advisory.zip`.
  - Los otros 13 coinciden entre RM#2 y RM#3.
- **Por qué solo 4 con RM#1:** RM#1 tiene vigentes los cinco originales de "Secret Project Data", y solo 4 de esos cinco son idénticos byte a byte a alguno de los 17.
- **Ejemplo para la placa:** `landscape.png` tiene MD5 `14c3030e006b9c2545be9d23fc0c284f`, el mismo que `[secret_project]_proposal.docx` en RM#1.
- **Respaldo:** `coincidencias_entre_medios.csv` y `hashes_conocidos.csv`.

### Paso 4 — File carving con PhotoRec (módulo de Autopsy)
- **Cómo:** PhotoRec 7.1 recorrió el espacio **no asignado** de cada medio buscando firmas.

| Medio | Qué se analizó | Resultado del carving |
|:--|:--|:--|
| RM#1 | No asignado | Ningún documento adicional (los 5 originales siguen vigentes) |
| RM#2 | No asignado + 2,73 GiB sin particionar | 16 documentos Office |
| RM#3 (CD) | Imagen completa | 11 documentos Office + las 3 imágenes jpg |
| PC (C:) | 3,55 GB de bloques libres | **155 archivos** (113 jpg, 26 doc, 5 docx, 4 ppt, 2 xls, 2 xlsx, 2 pptx, 1 pub). **15 tienen el MD5 de documentos del proyecto**: estuvieron en la propia PC y se borraron. |

- **Qué es "un documento" en estas cuentas:** se cuentan solo los archivos Office (.doc, .docx, .xls, .xlsx, .ppt, .pptx). El resto de lo que recuperó PhotoRec en los pendrives son fragmentos de la tabla FAT, un `.xml` y las imágenes.
- **Los 2 que faltan en la PC:** de los 17 documentos, no se encontraron en la PC `my_friends.svg` (progress_#3) y `new_year_calendar.one` (progress_#2).
- **Respaldo:**
  - `photorec_removibles.csv` y `photorec_pc_resumen.csv`;
  - `photorec_pc_documentos_del_proyecto.csv`, la lista de los 15. Ojo: `photorec_pc_coincidencias.csv` está vacío; el dato real está en este otro archivo;
  - capturas 15 y 15b del anexo M.

### Paso 5 — Reconstrucción del CD a partir de las tablas VAT
- **El problema:** Autopsy usa The Sleuth Kit, que **no soporta UDF**, así que en Autopsy el CD aparece vacío. Montado en Windows, muestra solo el estado final: `Koala.jpg`, `Penguins.jpg` y `Tulips.jpg`.
- **Cómo se resolvió:** con un script propio (`udf_vat.py`) se leyó la estructura UDF directamente.
  1. Se ubicó la última VAT, que corresponde al estado final.
  2. Desde ahí se siguió la cadena de punteros a la VAT anterior (columna `VAT_previa`), hasta llegar a la primera.
  3. Para cada VAT se reconstruyó el árbol de archivos de ese momento y se exportaron los archivos con su MD5.
- **Resultado:** 9 estados del disco, todos del 24/03/2015 (UTC):

| Estado | Hora UTC | Qué pasó |
|:-:|:--|:--|
| 1 | 20:53:17 | Formato del CD como "IAMAN CD" (vacío) |
| 2 | 20:55:47 | Se graban las 5 carpetas con los 17 documentos |
| 3–7 | 20:56:14 a 20:56:39 | Las carpetas se renombran como `de`, `pd`, `prog`, `prop` y `tr` (una por estado) |
| 8 | 20:57:03 | Se agregan las 3 imágenes de muestra (20 archivos en total) |
| 9 | 20:58:15 | Se borran todas las carpetas: quedan solo las 3 imágenes |

- **Coincidencia con RM#2:** los 17 documentos de los estados 2 a 8 tienen **el mismo MD5 que los 17 de RM#2**.
- **Respaldo:** `rm3_udf_estados.csv` (las 9 VAT) y `rm3_udf_archivos_por_estado.csv` (cada archivo de cada estado, con MD5 y sectores).
- **Para mostrarlo en vivo:** `copias_de_trabajo/rm3_cd.iso` es la imagen del CD verificada contra el hash de adquisición. Con doble clic se monta y se ve el estado 9.

### Paso 6 — Línea de tiempo integrada
- **Cómo:** se juntaron en una sola tabla, en UTC, los hechos de todas las fuentes: registro de Windows, setupapi, Jump Lists y LNK, historial de navegadores, correo, sistemas de archivos y VAT del CD.
- **Respaldo:** `anexos/J_linea_de_tiempo/linea_de_tiempo.csv`.

---

## 4. Guion de la placa 5

> "Para recuperar lo borrado usamos dos técnicas complementarias.
> - **Listar borrados:** se apoya en el sistema de archivos y conserva nombres y fechas.
> - **File carving:** con PhotoRec, ignora el sistema de archivos y busca firmas en los bytes libres. Recupera contenido aunque no quede rastro de la entrada, pero pierde nombre y fechas.
>
> En el pendrive RM#2 no quedaba ningún archivo vigente, pero sí 41 borrados, y entre ellos 17 documentos de Office disfrazados. Por ejemplo, `landscape.png` no es una imagen: su firma es la de un Word y su título interno es `[secret_project]_proposal`. Lo mismo `winter_storm.amr`, que es un PowerPoint, y `super_bowl.avi`, que es un Excel. La extensión es solo una etiqueta; la estructura interna dice qué es el archivo.
>
> Para identificarlos usamos el hash MD5. Cambiar el nombre no cambia el hash, así que cuatro de esos documentos son idénticos a los originales que siguen en RM#1, y los 17 son idénticos a los del CD. En la PC, el carving de 3,55 GB libres recuperó 155 archivos, y 15 tienen el hash de documentos del proyecto: estuvieron en la PC y se borraron.
>
> Dos límites: el carving pierde nombres y fechas, y un hash igual prueba que el contenido es el mismo, no quién lo copió."

**No sumes las cifras** (41, 17, 155, 15, 4): son conjuntos distintos y se superponen.

## 5. Guion de la placa 6

> "El CD es el caso más interesante. Si lo montás, solo muestra tres fotos de muestra de Windows. Pero un CD-R no se puede sobrescribir: cada cambio se agrega al final con una tabla nueva, la VAT, que apunta a la anterior. Siguiendo esa cadena reconstruimos nueve estados del 24 de marzo, en UTC:
> - formato a las 20:53;
> - grabación de las cinco carpetas con los 17 documentos a las 20:55;
> - renombrado de las carpetas a siglas a las 20:56;
> - las tres fotos a las 20:57;
> - borrado de las carpetas a las 20:58.
>
> Los 17 documentos de esos estados son idénticos por hash a los de RM#2.
>
> Integrado con el resto: el 24 a las 13:58 se conecta RM#2 y a las 13:59 aparecen los documentos; entre las 20:53 y las 20:58 se graba el CD; a las 21:05 el informante le escribe a spy 'It's done'. El 25 hay descargas de Eraser y CCleaner, vaciado de la papelera y borrado de rastros.
>
> **Conclusión:** la evidencia es consistente con la transferencia de los documentos a medios removibles, con su ocultamiento mediante renombrado y con acciones posteriores para eliminar rastros.
>
> **Límites:**
> - no prueba quién estaba físicamente frente al equipo, ni que la información haya llegado efectivamente al conspirador;
> - no se analizó la instantánea de volumen (VSS) del 25/03 a las 14:57 UTC, que es anterior al borrado, y se propone como ampliación;
> - el CD tiene 16 sectores ilegibles, que no impidieron recuperar los documentos."

---

## 6. ⚠️ Dos correcciones al PDF antes de exponer

1. **"RM#3: se recuperaron los mismos 17 por PhotoRec"** (placa 5) y **"PhotoRec recuperó los documentos"** (placa 6): **no coincide con el anexo.** PhotoRec recuperó **11** documentos Office del CD (`photorec_removibles.csv`). Los **17** idénticos por MD5 a RM#2 salen de la **reconstrucción por VAT** (`rm3_udf_archivos_por_estado.csv`). El dictamen §5.8 lo dice de forma ambigua ("tienen el mismo MD5 que los de RM#2 y PhotoRec los recupera del CD").
   - **Decilo así:** *"Los 17 se reconstruyeron desde las tablas VAT y coinciden por MD5 con RM#2; además, el carving con PhotoRec recuperó 11 de ellos directamente de los bytes del CD."*
2. **Horas:** todas las de la placa 6 están en UTC. La hora local del equipo es UTC-4 (EDT). Aclaralo de entrada.

---

## 7. Preguntas difíciles y cómo responderlas

**¿Por qué Autopsy no muestra el contenido del CD?**
> "Autopsy usa The Sleuth Kit, que no soporta UDF. Por eso el CD se analizó con un script propio que lee la estructura UDF y sus VAT, y además con carving sobre la imagen completa."

**¿Cómo se puede recuperar algo de un CD-R si se "borró"?**
> "En un CD-R no se puede sobrescribir. 'Borrar' es escribir una VAT nueva que ya no lista esos archivos, pero los datos y las VAT anteriores siguen grabados."

**¿Qué diferencia hay entre carving y listar borrados?**
> "Listar usa las estructuras del sistema de archivos y conserva nombre y fechas. El carving examina los datos crudos y no las necesita, pero pierde esa información."

**¿Por qué 41 borrados en RM#2 si el listado de The Sleuth Kit tiene más entradas?**
> "El listado tiene 86 entradas de archivo borradas porque FAT guarda entradas duplicadas y vacías (nombres largos, temporales). Los 41 son los archivos borrados con contenido, los que se exportaron y hashearon."

**¿Qué son los 16 sectores ilegibles del CD? ¿Afectan el resultado?**
> "Quedaron registrados en la adquisición. Están junto a los puntos donde se escribió cada VAT, lo que es compatible con los bloques de enlace que deja la escritura incremental en un CD. No afectaron el resultado: los 17 documentos se recuperaron completos y su hash coincide con RM#2."

**¿El hash prueba que el informante filtró la información?**
> "Prueba igualdad de contenido. La atribución sale de correlacionar fuentes independientes: el usuario `informant`, las conexiones de los dispositivos, los accesos recientes, el correo a spy y la línea de tiempo. Aun así, el dictamen no afirma culpabilidad ni la entrega efectiva."

**⚠️ Detalle que conviene tener preparado.** La línea de tiempo registra a las **20:44:13 UTC** la apertura de `D:\de\winter_whether_advisory.zip` en un CD "IAMAN CD" con **serie de volumen E297-F1A5**. Pero RM#3 recién se formatea a las 20:53. Las imágenes que se abren a las 21:01 son de un volumen con **serie AE88-F176**. Además, la papelera tiene elementos enviados a las 19:51 y 20:11 desde la carpeta de grabación de CD.
- **Lo que no dice el dictamen:** no explica esta diferencia.
- **Si te preguntan:**
  > "Hay un acceso a las 20:44 a una carpeta `de` en un disco con otra serie de volumen, anterior al formato de RM#3. Es consistente con un intento de grabación previo, o con otro disco que no forma parte de las evidencias. El dictamen no lo atribuye a RM#3."

**¿Podés mostrar los scripts?**
> "El código fuente está a disposición del juzgado, con su SHA-256 en el anexo A."

Ojo: `udf_vat.py` y los demás scripts no están en esta computadora ni dentro del `.rar`. Si te los piden, los tiene quien corrió el análisis (el equipo indica `C:\Users\Local-Admin`).

---

## 8. Dónde está cada respaldo (por si te piden mostrar)

| Dato | Archivo |
|:--|:--|
| 41 borrados de RM#2 con MD5 | `anexos/I_carving/hashes_archivos_removibles.csv` |
| Tipo real y título interno | `anexos/I_carving/metadatos_documentos.csv` |
| 4 coincidencias entre los tres medios | `anexos/I_carving/coincidencias_entre_medios.csv` |
| Carving de RM#2 y RM#3 | `anexos/I_carving/photorec_removibles.csv` |
| 155 de la PC / 15 del proyecto | `photorec_pc_resumen.csv` / `photorec_pc_documentos_del_proyecto.csv` |
| 9 estados del CD | `anexos/I_carving/rm3_udf_estados.csv` y `rm3_udf_archivos_por_estado.csv` |
| Línea de tiempo | `anexos/J_linea_de_tiempo/linea_de_tiempo.csv` |
| Capturas | `anexos/M_capturas/14_autopsy_rm2_borrados.png`, `15_autopsy_rm2_carving.png`, `15b_autopsy_rm3_carving.png` |
| Imagen del CD montable | `copias_de_trabajo/rm3_cd.iso` (MD5 `df914108fb3d86744eb688eba482fbdf`) |
