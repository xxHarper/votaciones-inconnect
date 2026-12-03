# CajitaVote · INCONNECT

Aplicación local del **Concurso navideño de cajitas 2026**. El kiosco y el panel de administración funcionan desde la LAN. React, Vite, Express, SQLite integrado en Node.js y Sharp se ejecutan en una sola Mini PC. La aplicación sirve sus imágenes y otros recursos desde el propio servidor.

## Instalación en Windows 11 Pro

Instala Node.js 24 LTS con npm. CajitaVote requiere la versión 24.14 o posterior de esa rama. Conserva el proyecto en un disco local de la Mini PC. Ejecuta estos comandos en PowerShell desde la carpeta de CajitaVote.

```powershell
npm ci
npm run setup
npm run build
npm start
```

`npm ci` descarga las dependencias para Windows. Durante el concurso puedes operar sin internet. `setup` crea `.env` a partir de `.env.example`, genera el secreto local `CODE_PEPPER` y pide una contraseña administrativa de 14 a 256 caracteres dos veces, con entrada oculta. La contraseña se conserva como hash scrypt. La base inicial contiene seis equipos numerados y ningún participante. Deja la terminal abierta mientras se use el servicio. Usa **Ctrl+C** para detenerlo o `scripts\iniciar-windows.cmd` para iniciarlo nuevamente.

| Uso | Dirección predeterminada |
| --- | --- |
| Kiosco en la LAN | `http://192.168.50.251:3020/` |
| Administración en la LAN | `http://192.168.50.251:3020/admin` |
| Kiosco desde la Mini PC | `http://localhost:3020/` |
| Demostración en la Mini PC | `http://localhost:3021/` |

### Configuración

Edita `.env` con el servidor detenido. `HOST=0.0.0.0` hace que Express escuche en todas las interfaces IPv4. Usa la IP de la Mini PC en las estaciones. Si cambias el puerto, actualiza también la regla del firewall y las direcciones de acceso.

| Variable | Valor inicial | Uso |
| --- | --- | --- |
| `HOST` | `0.0.0.0` | Interfaz de escucha |
| `PORT` | `3020` | Puerto de producción |
| `DB_PATH` | `./data/cajitavote.sqlite` | Base de producción, relativa a la raíz de CajitaVote o absoluta |
| `CODE_PEPPER` | Generado en la instalación | Secreto de los códigos emitidos. Consérvalo con su base |
| `VOTER_IDLE_SECONDS` | `180` | Tiempo de inactividad del kiosco |
| `VOTER_MAX_SECONDS` | `900` | Límite absoluto de la sesión, igual o mayor que el de inactividad |
| `VOTER_RETURN_SECONDS` | `5` | Tiempo en la pantalla de agradecimiento |
| `ADMIN_IDLE_SECONDS` | `1800` | Caducidad administrativa |
| `TLS_KEY`, `TLS_CERT` | Vacíos | Archivos PEM locales para servir HTTPS |
| `COOKIE_SECURE` | `false` | Usa `true` con HTTPS y ambos PEM configurados |
| `ALLOWED_ORIGINS` | Vacío | Orígenes adicionales exactos, separados por comas |

**Firewall de Windows.** Ejecuta en PowerShell como administrador. Este ejemplo abre el puerto a la subred de los puestos. Sustituye el rango por las IP de las estaciones si prefieres acceso individual.

```powershell
New-NetFirewallRule -DisplayName "CajitaVote LAN" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 3020 -Profile Domain,Private -RemoteAddress 192.168.50.0/24
```

En cada estación abre la URL del kiosco y comprueba que carga. Limita el acceso a la LAN corporativa. Para proteger el código personal y la contraseña administrativa en tránsito, puedes activar HTTPS con un certificado de la autoridad interna, de confianza para las estaciones, que incluya la IP o el nombre que usarán. Sirve una sola instancia por base de datos.

## Operación del concurso

1. **Equipos.** En `/admin` abre **Equipos**. La preparación comienza con seis equipos. Puedes agregar números entre 1 y 9999, retirar equipos que no tengan participantes asociados y editar el nombre y la descripción. Para abrir deben existir al menos dos equipos. Agrega hasta cinco fotos JPG, PNG o WebP de 5 MB y 40 megapíxeles por archivo. Se pueden reemplazar, ordenar, eliminar y marcar como principal. Sharp valida y optimiza a WebP, con imagen de hasta 1920 px y miniatura de hasta 640 px. SQLite guarda ambas para incluirlas en los respaldos. Las tarjetas con fotos pendientes muestran ilustraciones locales.
2. **Participantes.** Usa **Alta individual** o **Importar CSV**. El alta manual acepta un identificador opcional. En blanco se genera uno aleatorio con prefijo `NAV-`. Los integrantes requieren un equipo existente y pueden votar por los demás. Los solo votantes requieren el equipo vacío y pueden votar por cualquiera.
3. **Códigos.** Marca **Generar el código ahora** en un alta manual para verlo y copiarlo una vez. Para registros ya creados usa **Generar código**, o **Emitir códigos** para generar y descargar en bloque los pendientes de emisión. La importación puede emitir un CSV de códigos para los registros nuevos del lote. Entrega cada código individualmente. El valor de ocho caracteres acepta minúsculas y mayúsculas. El servidor conserva únicamente HMAC-SHA-256 y no reutiliza códigos retirados.
4. **Apertura.** En **Resumen**, elige **Abrir votación** y confirma la contraseña. Se requiere que todas las personas activas que ya estén registradas tengan un código. Desde la apertura quedan fijos los equipos candidatos y las fotografías.
5. **Durante la votación.** Agrega integrantes y solo votantes, importa CSV y emite códigos sin interrumpir el concurso. Filtra por equipo y estado, o busca por nombre e identificador. Cambiar el equipo o el tipo de una persona pendiente revoca sus sesiones e invalida el código. Emite uno nuevo tras guardar. Puedes deshabilitar a un pendiente registrado por error y regenerar un código perdido. Regenerar pide el identificador y la contraseña, revoca el código anterior y descarga uno nuevo. Los registros de quienes ya votaron quedan protegidos.
6. **Cierre.** Usa **Cerrar votación** y confirma la contraseña. El cierre es definitivo. **Resultados** muestra ranking, conteos, porcentajes, gráfica y exportación CSV. **Proyectar resultados** abre una vista con pantalla completa bajo la sesión administrativa. Los empates comparten lugar y se saltan posiciones según cuántos equipos lo ocupen. Por ejemplo, dos primeros dejan el siguiente en tercero. Con cero votos el panel informa que no se otorgaron lugares. Los porcentajes por equipo usan votos válidos y la participación usa participantes activos, incluidos los pendientes de emisión. La tarjeta de habilitados cuenta a quienes tienen un código vigente o ya votaron.

### CSV UTF-8

Descarga la plantilla desde **Participantes → Importar CSV**. En Excel guarda como **CSV UTF-8 delimitado por comas**. Este ejemplo muestra cómo adaptar el archivo definitivo.

```csv
id_participante,nombre,equipo,tipo
NAV-001,Empleado Ejemplo 1,1,integrante
NAV-002,Empleado Ejemplo 2,2,integrante
NAV-003,Empleado Ejemplo 3,,solo_votante
```

Se aceptan hasta 10 000 filas, 1 MB, BOM UTF-8 y campos entrecomillados. Los identificadores admiten hasta 64 letras ASCII, dígitos, guiones y guiones bajos. La comparación del identificador ignora mayúsculas. La previsualización muestra altas, coincidencias, conflictos y distribución por equipo. Un mismo identificador con datos distintos bloquea el lote. Los registros idénticos se omiten al reimportar. Los posibles homónimos se detectan ignorando mayúsculas, acentos y espacios repetidos. Revisa y confirma que sean personas distintas antes de guardar. Si una operación concurrente cambia lo que viste, vuelve a previsualizar.

### Voto y estaciones compartidas

El kiosco muestra nombre y equipo tras validar el código. Puedes ampliar las fotos de todos los equipos, incluido el propio. Elegir una cajita y confirmar son acciones separadas. Después de votar, el kiosco limpia identidad, selección y credencial. Cancelar, recargar o salir de la página también limpia la sesión. Cambiar brevemente de pestaña conserva la sesión hasta que expire por inactividad o límite de duración. La credencial se mantiene en memoria de la pestaña y el servidor revoca la sesión de forma transaccional al votar.

Los intentos fallidos de código tienen un límite de 30 por IP y ventana de 15 minutos. Los accesos exitosos no acumulan intentos. El voto único depende del registro de participante en SQLite, independiente de IP, cookies y dispositivo. La papeleta contiene un identificador aleatorio y el equipo elegido. En la misma transacción se consume el derecho a votar; la orden interna se elimina antes de confirmar. El registro de actividad administrativa no contiene quién eligió a qué equipo. Protege el acceso al equipo, al WAL, a la configuración y a los respaldos. El secreto de la papeleta en la aplicación no protege contra un observador con acceso directo al sistema operativo o al tráfico HTTP.

## Comandos de operación

| Comando | Uso |
| --- | --- |
| `npm run demo` | Demostración con datos ficticios |
| `npm run backup` | Instantánea SQLite consistente, con fotos |
| `npm run backup -- "D:\Respaldos\cajitas.sqlite"` | Respaldo a un archivo nuevo |
| `npm run restore -- "D:\Respaldos\cajitas.sqlite" --confirm` | Restauración verificada, con el servidor detenido |
| `npm run migrate` | Aplica migraciones pendientes con el servidor detenido |
| `npm run admin:reset` | Cambia la contraseña administrativa y revoca sus sesiones, con el servidor detenido |

**Demostración.** Ejecuta primero el build y luego `npm run demo`. Al iniciar por primera vez pide su propia contraseña y crea `data/demo/.env`, `data/demo/demo.sqlite` y `data/demo/codigos.csv`. Semilla de 18 personas ficticias, 12 integrantes y 6 solo votantes. Entra a `http://localhost:3021/admin` para abrir el concurso. Puedes editar `data/demo/.env` con el demo detenido para cambiar su puerto. El demo obtiene su configuración de ese archivo y usa una base etiquetada como demostración. Producción rechaza esa base y sus respaldos.

**Respaldos.** Guarda la base y su `.env` en ubicaciones protegidas, conservando `CODE_PEPPER`. Restringe los permisos de las carpetas de datos, códigos y respaldos a las cuentas autorizadas. La copia es consistente incluso si el servidor está activo. La restauración comprueba la identidad y modo de la aplicación, integridad, relaciones y conteos; revoca todas las sesiones. Si la base actual es legible, preserva una copia previa y rechaza respaldos que retrocedan el estado o excluyan votos ya emitidos. Si la base se pierde, el respaldo solo contiene los votos existentes en el momento de su creación. La operación exige un bloqueo exclusivo. Tras una terminación abrupta, confirma con `Get-Process -Id PID` que el proceso del archivo `.lock` terminó antes de retirar el bloqueo residual. Conserva los archivos SQLite `-wal` y `-shm` bajo control de SQLite.

### Actualizaciones mediante Git

Usa un repositorio propio para CajitaVote. Para una actualización con un remoto configurado, crea un respaldo antes del cambio y conserva `.env` y `data/` en la máquina.

```powershell
# Con el servidor detenido y desde la carpeta de CajitaVote
npm run backup
git pull --ff-only
npm ci
npm run migrate
npm run build
npm start
```

El migrador valida que la base pertenezca a CajitaVote. Esta aplicación arranca con su propio esquema, sin migrar ni importar una base de OfrendaVote. `.gitignore` excluye configuración privada, bases, respaldos, CSV, Excel y dependencias.

## Desarrollo y verificación

```powershell
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

El navegador Chromium se descarga solo para pruebas. Para usar Chrome o Edge local, define `PLAYWRIGHT_CHROMIUM_EXECUTABLE` con la ruta completa a su ejecutable. La verificación usa bases temporales y datos ficticios, e incluye solicitudes HTTP simultáneas y ocho conexiones independientes a SQLite.

`npm run dev` abre Vite en `http://localhost:5173` y usa Express en el puerto de `.env`. Ejecuta primero `npm run setup` en tu instalación de desarrollo. El servidor de producción usa el contenido de `dist/`.

| Carpeta | Contenido |
| --- | --- |
| `src/` | Kiosco, panel administrativo y proyección |
| `server/` | API, autenticación, voto, migraciones y fotografías |
| `scripts/` | Instalación, demostración, administración y arranque |
| `public/art/` | Arte navideño local y seis ilustraciones de referencia |
| `tests/` | Pruebas de backend y navegador |

### Arte local

El generador integrado de imágenes creó la portada `public/art/navidad.webp` y una lámina de seis cajitas, separada en `public/art/cajita-1.webp` a `public/art/cajita-6.webp`. Los archivos WebP se sirven desde CajitaVote.

<details>
<summary>Indicaciones de generación</summary>

**Portada**

> Landscape wide editorial 3D still life illustration for INCONNECT's Christmas gift box competition web app. No text, no logos, no numbers. Refined pine green studio background (#164735, edges deep pine), cluster of three handcrafted Christmas gift boxes wrapped in cranberry red paper, cream patterned paper and fir green with fine gold ribbon, fir sprigs, a few soft warm festive lights, sparse little golden stars and gentle snow flurries. Grounded elegant premium holiday product campaign, warm highlights, rich paper texture, soft shadow, no clutter. Arrange the gifts predominantly in the right two thirds, retain dark-green negative space left and at edges, medium-wide framing, all gifts fully visible. This image is for the app hero and fallback artwork when team photos are pending.

**Ilustraciones de referencia**

> One landscape contact sheet of six distinct elegant Christmas gift-box illustrations for fallback cards on INCONNECT's holiday box contest website. Exact layout: three equal columns by two equal rows, edge to edge, no gaps, six rectangular panels, no objects crossing panels. Each panel centers one handcrafted wrapped gift box fully within its tile, with ribbon, a little pine or winter greenery, a soft studio shadow and varied surfaces. From top left: cranberry velvet gift with gold bow on burgundy; fir green gift with ochre bow on soft olive green; cream gift with red ribbon on warm beige; midnight blue gift with pale ribbon against blue fir; wine and plaid paper gift against warm blush; deep pine green and cream gift with red bow against sage. Premium editorial 3D illustration, tactile paper, refined palette and beautiful lighting, coherent across the sheet. No text, no numbers, no labels, no watermarks.

</details>
