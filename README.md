# SYNPLA · Portafolio del estudio

[Ver el portafolio en español e inglés](https://synpla.pages.dev/)

Abre `index.html` en el navegador para consultar el portafolio sin instalación. Incluye textos en español e inglés, filtros de proyectos, un ejemplo interactivo de entregas parciales y un generador de consultas. El contacto por WhatsApp y el registro de cotizaciones requieren la web en línea.

## Publicación

La rama de producción es `main` de [SynPla-Org/SynPla](https://github.com/SynPla-Org/SynPla). Cada push a esa rama activa [el flujo de Cloudflare Pages](https://github.com/SynPla-Org/SynPla/actions/workflows/pages.yml). Para trabajar en equipo, creen una rama, revisen la vista local y fusionen el cambio a main. También pueden iniciar el flujo manualmente desde Actions.

Usa Node 24, la versión fijada en `.nvmrc` (`nvm use`). Instala las dependencias con `npm ci --ignore-scripts`. Ejecuta `npm run format:check`, `npm run check`, `npm test` y `npm run build` para comprobar el formato, los tipos, las rutas y el código y generar `dist/site/`. La compilación también crea la versión en inglés en `dist/site/en/`. Incluye nuevos recursos públicos en la lista de archivos de build.cjs. El HTML autónomo del portafolio se genera por separado con `node exportar.cjs`.

Las cabeceras de seguridad se definen en `_headers`. Cloudflare combina los valores cuando una ruta coincide con varias reglas, así que cada cabecera se declara en una sola regla. El portafolio no admite estilos ni scripts en línea: usa `style.css` y archivos `.js`. Si agregas un recurso externo, amplía la `Content-Security-Policy` correspondiente.

## Desarrollo local

Ejecuta `npm run dev` y abre http://localhost:8788. El comando compila `dist/site` y lo sirve con Wrangler 4.177.0, instalado como dependencia y en la misma versión que usa la publicación, junto con las funciones de `functions/` y una base D1 local para `WA_DB`. La base local se guarda en `.wrangler/`, que Git ignora, y las tablas se crean solas. La compilación no vigila los archivos: tras cada cambio, detén el servidor con Ctrl+C y vuelve a ejecutar el comando.

### Hub en local

`npm run dev:hub` arranca el mismo servidor con credenciales ficticias, crea una sesión de prueba en la base local y abre Chrome o Edge en `/hub/#finanzas` con un perfil aparte. No usa Google ni datos reales. Por defecto entras como Ian (socio). Con `npm run dev:hub -- --admin` entras como Darío y ves «Accesos del equipo». Si no hay Chrome ni Edge, `--no-browser` muestra el valor de la cookie `__Host-synpla-hub` para crearla a mano en DevTools. Detén antes cualquier `npm run dev` abierto, porque ambos usan el puerto 8788. Para empezar con la base vacía, borra la carpeta `.wrangler/`. Clientes, cotizaciones, proyectos y Finanzas guardan en la base local. Los avisos por correo, la copia a Sheets y el resumen diario no se envían, porque requieren los secretos reales de Activepieces.

Antes de subir un cambio del Hub, recorre las pestañas, crea un cliente y una cotización, acéptala y registra en Finanzas un adelanto, un gasto, un pago a socio y una anulación. Comprueba los importes del reparto y que la consola del navegador no muestre errores.

### Compatibilidad con Cloudflare

Las funciones llaman a `fetch` con `redirect: 'error'`, que Cloudflare solo acepta con la opción de compatibilidad `fetch_redirect_error`. Los comandos locales la activan. En producción debe seguir activa en Cloudflare Pages, en Settings > Functions > Compatibility flags. Si falta, fallan GitHub, la copia a Sheets, los avisos y el resumen diario. Si cambian las opciones o la fecha de compatibilidad del proyecto, actualiza también `package.json` y `scripts/dev-hub.mjs`.

Para probar WhatsApp o el registro de solicitudes con `npm run dev`, crea en la raíz un archivo `.dev.vars` con valores ficticios en formato `NOMBRE=valor`, por ejemplo `WA_NUMBERS=51900000001,51900000002`. Git también lo ignora. Para revisar solo el portafolio estático basta con abrir `index.html` en el navegador.

## Formato

El código se formatea con Prettier (`.prettierrc.json`). Antes de abrir un cambio, ejecuta `npm run format`. El flujo de publicación falla si `npm run format:check` encuentra diferencias. Los HTML quedan fuera porque su espaciado afecta a los textos bilingües y a las comprobaciones de build.cjs. `.gitattributes` fija los finales de línea en LF para que Windows y macOS produzcan el mismo resultado.

El entorno de GitHub `production` está limitado a main. Usa los secretos `CLOUDFLARE_ACCOUNT_ID` y `CLOUDFLARE_API_TOKEN` de ese entorno. Para renovar el acceso, usa un token con permiso de edición de Cloudflare Pages en la cuenta de SYNPLA. Nunca pegues el valor en el código, las incidencias o los registros. Para revertir una entrega, revierte el commit en main y comprueba el despliegue en Actions.

## Sincronización del portafolio

Después de publicar, GitHub Actions avisa a Activepieces mediante un webhook autenticado. El entorno `production` guarda la URL de producción en `SYNPLA_AP_WEBHOOK` y la clave de la cabecera `X-Synpla-Key` en `SYNPLA_AP_KEY`. El aviso solo incluye el tipo de evento y la revisión publicada. Si Git puede confirmar que `index.html` no cambió, omite el aviso para ahorrar créditos. Un despliegue manual siempre envía el aviso.

El flujo lee la web pública y compara los proyectos y servicios con un documento dedicado de Google Docs que NotebookLM usa como fuente. Edita los textos en la web. Mantén las notas privadas fuera del documento sincronizado. Si cambia la estructura del HTML o se reducen las secciones, revisa el paso de validación en Activepieces. Comprueba el resultado en el historial de ejecuciones antes de repetir un despliegue desde Actions.

## Contacto por WhatsApp

La primera apertura de WhatsApp o el primer registro de una solicitud asigna el siguiente asesor. Una cookie de 30 días conserva el turno en ese navegador. Al abrir WhatsApp, la función de reparto solo recibe una solicitud vacía y devuelve el número del asesor. El navegador prepara el mensaje y el visitante decide si lo envía en WhatsApp. Abrir el chat no crea una fila en el CRM.

En Cloudflare Pages, producción utiliza la vinculación D1 `WA_DB` y el secreto `WA_NUMBERS` con dos números peruanos separados por una coma, con código de país y sin signos ni espacios. Mantén el mismo orden de asesores en el flujo privado. Las funciones crean las tablas de D1 en el primer uso. La única definición del esquema está en `functions/_schema.js`. Para revisar el SQL o preparar una base a mano, usa `npm run --silent db:schema`. `CREATE TABLE IF NOT EXISTS` no modifica tablas existentes: si cambias una columna o una restricción, prepara una migración para la base de producción. Las pruebas locales se ejecutan con Node 24 y `npm test` y usan datos ficticios.

## Registro opcional de cotizaciones

Desde «Revisar mi solicitud», el visitante puede elegir «Prefiero que me contacten», indicar su WhatsApp con código de país, dar su consentimiento y pulsar «Registrar mi solicitud». La web espera la confirmación de registro con el mismo identificador. Si el servicio falla, siguen disponibles el resumen y el contacto directo.

En producción, configura dos secretos de Cloudflare Pages exclusivos para este flujo. `CRM_WEBHOOK` contiene la URL de producción de Activepieces sin el sufijo `/sync`. `CRM_KEY` coincide con la cabecera de autenticación `X-Synpla-Key`. No uses las credenciales de NotebookLM. La URL de la hoja y las credenciales se mantienen fuera de Git y del navegador del visitante.

El registro se confirma al guardar en D1. La primera fecha de seguimiento es tres días después de la recepción, en hora de Lima. El estado, el responsable y las acciones se gestionan en el Hub. Se conserva el turno original de WhatsApp al reintentar. El registro manual de clientes y cotizaciones queda en el Hub.

Activepieces recibe una copia de las solicitudes del portafolio. Comprueba el ID en la columna M de la hoja privada «Solicitudes» y agrega una fila si es nueva. Los cambios posteriores en la hoja o el Hub son independientes. La cola `crm_outbox` se procesa con actividad del formulario o del Hub y permite hasta cinco intentos. Si se agotan, revisa las ejecuciones y los pendientes antes de reintentar. Las solicitudes anteriores al despliegue del Hub no se migran automáticamente.

D1 conserva las fichas de clientes y cotizaciones. La limpieza de los límites del formulario se ejecuta con la siguiente solicitud, al superar una hora para las firmas de origen y 24 horas para las reservas de envío. Para atender un pedido de eliminación, revisa también las cotizaciones asociadas, las copias pendientes, la hoja y el historial de Activepieces.

## SYNPLA Hub

El [Hub](https://synpla.pages.dev/hub/) requiere una cuenta de Google autorizada. El panel muestra seguimientos, clientes por etapa, vencimientos e importes aceptados por moneda. En Clientes puedes arrastrar una ficha o usar el selector de etapa. Una cotización aceptada crea un proyecto. El registro del pago y el cierre de la oportunidad son decisiones independientes.

El acceso usa Google Identity Services y las funciones `/api/hub/auth` y `/api/hub/data`. Configura un cliente web de Google con el origen JavaScript exacto del sitio, sin ruta. Usa solo identificación básica. Declara en Cloudflare el identificador público `HUB_GOOGLE_CLIENT_ID` y el secreto `HUB_USERS` con un arreglo JSON de dos posiciones. En la primera usa `null` para activar la solicitud de acceso, en la segunda el correo de Google del administrador. No incluyas credenciales, datos de clientes ni correos del equipo en Git. Las tablas se crean en la vinculación D1 `WA_DB` al primer uso.

El socio entra con su cuenta y selecciona «Solicitar acceso como socio». El administrador debe verificar por otro canal que el correo pertenece al socio y aprobarlo en «Accesos del equipo». Las solicitudes pendientes vencen a las 72 horas. Solo se admite un socio activo. Al revocarlo, se invalidan sus sesiones. La sesión dura hasta 12 horas. El acceso al Hub no concede permisos en Drive, Cloudflare ni GitHub.

### Fotografía y acceso del personal

La [sección pública](https://synpla.pages.dev/#fotografia) muestra una selección de [Leonardo Romero](https://leonardoromero.pages.dev/) con su crédito y enlace al portafolio original. Las fotografías de conciertos, danza y deportes en `assets/fotografia/` (02, 16 y 21) se publican con permiso para esta presentación y conservan la autoría de Leonardo Romero. La opción de cotización en español e inglés conserva los dos asesores habituales.

1. El fotógrafo abre [SYNPLA Hub](https://synpla.pages.dev/hub/), elige su cuenta de Google y pulsa **Solicitar acceso a Fotografía**. No necesita una cuenta de Cloudflare, acceso a GitHub ni una plaza de asesor.
2. En **Accesos del equipo → Personal de Fotografía**, el administrador revisa el correo por otro medio, pulsa **Revisar acceso**, introduce el nombre y confirma con **Aprobar Fotografía**. La petición vence a las 72 horas. Después la persona entra con la misma cuenta.
3. En [Fotografía](https://synpla.pages.dev/hub/#fotografia), los asesores crean el encargo con un título, responsable, instrucciones y fecha opcional. Solo copia la información necesaria para el trabajo. Evita incluir contactos, datos de clientes, precios o enlaces privados. Reasignar un encargo da acceso a esas instrucciones al nuevo responsable.
4. El personal solo ve **Mis encargos** y puede marcar sus propios trabajos como pendientes, en curso o listos. Al revocar un acceso se invalidan las sesiones y se conserva el historial para los asesores. Una nueva aprobación no recupera los encargos anteriores.

Las cuentas de Fotografía se guardan aparte de `HUB_USERS` y de la distribución de WhatsApp, avisos y finanzas. El servidor autoriza cada operación de `/api/hub/staff` con la sesión vigente y la versión del encargo. Las otras rutas del negocio siguen reservadas a los asesores. Una cotización aceptada inicia un proyecto interno. La asignación en Fotografía siempre es manual para evitar compartir el contenido comercial. Las visitas del personal aprobado también se excluyen de las estadísticas del portafolio.

### Avisos de cotización

Cada nueva solicitud guardada desde el formulario del portafolio genera un aviso para la cuenta de Google del administrador. El socio recibe una copia oculta si estaba aprobado al registrarse la solicitud y sigue autorizado en el momento del envío. Los cambios de estado, las cotizaciones internas y las solicitudes anteriores a la aprobación del socio no generan avisos adicionales.

El flujo privado «SYNPLA · Avisos de cotización» usa una conexión de Gmail para enviar correo desde la cuenta del administrador. Es independiente de la copia en Sheets. El mensaje incluye el servicio, el asesor, las fechas en hora de Lima y el enlace a Clientes. El teléfono, el presupuesto y el texto del proyecto se omiten del correo. La opción de correo público de `config.js` funciona por separado.

Guarda en los secretos de Cloudflare Pages `MAIL_WEBHOOK` con la URL de producción del flujo sin `/sync` y `MAIL_KEY` con la clave exclusiva de la cabecera `X-Synpla-Key`. Tras cambiar los secretos, vuelve a desplegar. En «Accesos del equipo», el administrador puede enviar una prueba a su propia cuenta cada diez minutos. La prueba no crea registros comerciales.

En D1, `hub_mail` conserva una fila por solicitud. Una fila `pending` se procesa con actividad del formulario o del Hub. El estado `sent` indica que el flujo confirmó el envío y `skipped` indica que se omitió por falta de acceso. Si persiste `unconfirmed`, revisa el historial del flujo y los correos enviados antes de repetir el envío. Ante una respuesta incierta se evita el reintento automático para prevenir duplicados.

### Cotizador y propuesta en PDF

En [Cotizaciones](https://synpla.pages.dev/hub/#cotizaciones), abre «Cotizador». Selecciona el tipo de producto y la moneda. La tarifa empieza vacía. Ajusta las horas de ejemplo, desmarca partidas o agrega funcionalidades propias y escribe tu tarifa en la moneda elegida. El cálculo redondea al céntimo cada partida antes de sumarlas. Cambiar de moneda vacía la tarifa y no hace una conversión.

«Aplicar a la cotización» prepara el título, el alcance y el importe. Confirma el cliente y revisa plazos, condiciones y vigencia antes de guardar. El alcance conserva el desglose de precios. Las horas y la tarifa son datos de trabajo temporales del cotizador. En la vista previa, «Descargar PDF» genera el documento en el navegador. Cada envío al cliente es manual.

### Proyectos y GitHub

Aceptar una cotización abre una única ficha en [Proyectos](https://synpla.pages.dev/hub/#proyectos) con su cliente, asesor y tareas iniciales. Cambiar el estado de la propuesta conserva la ficha y el trabajo ya registrado. Puedes crear proyectos manualmente, editar el responsable, fijar una fecha de entrega y completar tareas.

En la pestaña GitHub elige un repositorio de SynPla-Org y guarda los cambios. El Hub consulta hasta cinco commits, solicitudes de cambio abiertas y ejecuciones de Actions por categoría mediante la API pública de GitHub. Los resultados pueden quedar en caché dos minutos. Si la API limita las consultas, abre el enlace directo. Para repositorios privados, introduce el nombre y consulta la actividad con tu cuenta de GitHub. La integración no escribe en los repositorios.

### Resumen diario

El flujo `.github/workflows/digest.yml` solicita el resumen a las 08:15 de Lima. Cloudflare verifica la identidad temporal de GitHub Actions y consulta D1. El correo contiene solo recuentos por asesor y enlaces al Hub. Incluye seguimientos vencidos o de hoy, cotizaciones enviadas y entregas de proyectos activos o planificados que han vencido o vencen hasta dos días después de hoy. Para detener un recordatorio de contacto, cambia o borra la fecha o marca la oportunidad como ganada o perdida. Si no hay pendientes, el flujo de correo no se ejecuta.

Los secretos de Pages `DIGEST_WEBHOOK` y `DIGEST_KEY` corresponden al flujo «SYNPLA · Resumen diario» y deben ser distintos de los de avisos inmediatos. La ejecución manual de Actions está reservada al administrador original y usa cifras ficticias para su cuenta. En `hub_digests` se reserva el día antes del envío. La prueba usa una clave aparte. Si persiste `unconfirmed`, revisa Activepieces y Gmail antes de tomar medidas.

GitHub puede retrasar una ejecución o pausar la programación tras 60 días de inactividad del repositorio público. Si el resumen no se procesó, abrir el Hub entre las 09:30 y las 12:00 de Lima permite recuperarlo. Para restablecer el horario, revisa «Resumen diario de SYNPLA Hub» en la pestaña Actions. Si se cambia el repositorio o el propietario, actualiza también la identidad esperada en `functions/api/hub/digest.js`.

### Finanzas por proyecto

[Finanzas](https://synpla.pages.dev/hub/#finanzas) utiliza la sesión privada del Hub. Los dos asesores pueden configurar acuerdos, registrar movimientos y anularlos. El servicio `/api/hub/finance` guarda los datos en D1 y conserva las revisiones de los acuerdos, la autoría y las anulaciones. Los importes quedan fuera del portafolio, los mensajes, las hojas de solicitudes y el documento sincronizado del portafolio.

En «Proyectos», abre «Finanzas» y confirma la moneda, el importe acordado y el reparto. La cotización sugiere un precio. Solo un cobro registrado aumenta la caja. La moneda queda fija mientras existan movimientos activos. PEN y USD se presentan por separado. El porcentaje de Ian completa el 100 % tras asignar las partes de Darío y SYNPLA. También puedes dejar el reparto pendiente. Editar un acuerdo recalcula el reparto completo del proyecto y respeta los pagos ya hechos.

Los adelantos y demás ingresos, menos las devoluciones, dan el cobro neto. Se descuentan los gastos del proyecto y se reparte solo el resultado positivo. Los importes se calculan en céntimos y las fracciones sobrantes se asignan por restos mayores. Los gastos de bolsillo se suman al saldo del socio que los cubrió. Registra las entregas y reembolsos realizados en «Pago a socio» para descontarlos de su saldo. El Hub no ejecuta transferencias. La proyección del acuerdo completo supone que los gastos actuales se mantienen.

«Todo SYNPLA» muestra la caja y el fondo para herramientas y activos. Los ingresos generales aumentan el fondo y los gastos generales lo reducen sin cambiar el reparto de cada proyecto. Los déficits y el efectivo comprometido con los socios limitan el disponible. Registra cada compra una sola vez. Si es exclusiva de un proyecto, asígnala a ese proyecto. Si es compartida, usa «Gasto general».

El historial permite filtrar por fecha, tipo y texto, incluir anulaciones y descargar un CSV local. Para corregir un asiento, anula el movimiento original y crea el correcto. Conserva los archivos descargados en un espacio privado.

## Medición del portafolio

En `/hub/#analitica` los dos asesores pueden comparar los últimos 7 o 30 días con el periodo anterior. El día actual está en curso. Cada visita pertenece a su día de inicio en Lima. No hay datos históricos de visitas anteriores a la activación. Las solicitudes del CRM sin medición sí aparecen en Clientes.

- La medición empieza al aceptar en el portafolio. Se puede retirar en **Privacidad** al pie. El navegador recuerda la elección y conserva una sesión por pestaña hasta 30 minutos sin actividad medida. Una persona puede generar varias visitas.
- `POST /api/analitica` recibe una instantánea acumulativa sin nombres, campos, URLs ni teléfonos. Solo almacena en D1 el identificador aleatorio, los tiempos del servidor y los indicadores de interacción. Los bits 1, 2 y 4 identifican inventario, tienda y automatización. La tabla `web_visits` se crea con el esquema existente. Se depuran sesiones de más de 61 días al medir o consultar. La admisión de visitas nuevas por el endpoint público se limita a 180 por minuto.
- La apertura se mide al elegir la demo y el uso al reservar, agregar al carrito o simular un pedido. El primer clic hacia cotizar o la primera edición del formulario fija la atribución a la última demo probada. La revisión exige generar el resumen. Solo un primer guardado de la solicitud en el Hub confirma la conversión. La cabecera opcional `X-Synpla-Visit` se procesa por separado del contenido de la solicitud. Un fallo de medición no cancela el registro. Un clic en WhatsApp se cuenta aparte.
- El informe `GET /api/hub/analitica?days=7` o `days=30` devuelve agregados a los asesores. Las tasas se calculan por visitas medidas. Para las demos se usa el número de visitas que probaron cada una. El tráfico sin permiso, bloqueado, los fallos de red y las simulaciones ajenas pueden sesgar los resultados.

### Cómo excluir las visitas del equipo

En cada dispositivo y perfil de navegador, abre [SYNPLA Hub](https://synpla.pages.dev/hub/#analitica) con una cuenta aprobada antes de visitar el portafolio. Recarga las pestañas que ya tenías abiertas. En **Privacidad** al pie de la web puedes confirmar que el navegador está excluido.

El Hub guarda una marca local y renueva una cookie de exclusión de un año. Ambas carecen de datos de identidad y no conceden acceso. La exclusión continúa tras cerrar sesión y se aplica a todo ese perfil, incluso si lo comparte otra persona. Al borrar los datos del sitio, cambiar de perfil o iniciar una sesión privada, entra primero al Hub otra vez. Las visitas anteriores siguen en el informe.

Las visitas, las acciones en demos, los clics en WhatsApp y las conversiones internas quedan fuera de las estadísticas. El envío de un formulario sigue creando una solicitud real y activa los avisos habituales. Para probar envíos usa el entorno local con integraciones simuladas.

### Cómo decidir el siguiente cambio

Lee **Qué revisar**, contrasta los periodos y reproduce el paso señalado en español e inglés. Cambia una sola cosa, registra la fecha y el objetivo, y vuelve a comparar cuando ambos periodos tengan una base suficiente. Las caídas son indicios y también pueden incluir visitas en curso. Verifica los resultados localmente con datos ficticios y destinos externos simulados. Ejecuta `npm test` antes de publicar.

## Edición

- En `config.js` se definen la organización, los perfiles y el correo comercial. Usa solo datos públicos. Un correo válido activa el enlace de contacto y el botón que abre el cliente de correo. Si está vacío, el visitante puede copiar, descargar o compartir el resumen si el dispositivo lo permite.
- En `index.html` se editan los textos en español. Cada atributo `data-en` contiene la traducción de su elemento, que solo puede contener texto. Las etiquetas `<meta>` y `<link>` del encabezado usan `data-en-content` y `data-en-href`. La compilación genera `/en/` con esas traducciones para que los buscadores la indexen. Si agregas una página pública, añádela a `sitemap.xml`. Para añadir un proyecto, duplica un artículo de la galería con el mismo tipo, actualiza título, autoría, enlaces, etiquetas accesibles y vista ilustrativa. Usa `business` para encargos y `public` para aplicaciones y proyectos académicos.
- Los estilos están en `style.css`. La navegación, los formularios y las animaciones de acordeones, ventanas y filtros están en `app.js`. Las animaciones respetan la preferencia de movimiento reducido del sistema. La figura interactiva se dibuja en `sculpture.js`.
- Los recursos locales y la licencia de la tipografía Manrope se encuentran en `assets/`.

## Entrega

Para generar un HTML autónomo, ejecuta `node exportar.cjs`. El resultado aparece en `dist/Portafolio-SYNPLA.html`. Para alojamiento estático, también puedes usar el sitio original con sus archivos y la carpeta de recursos.

Antes de publicar, revisa el canal de contacto, los enlaces, la autorización para mostrar los proyectos, ambas traducciones y la navegación en móvil. Usa datos ficticios para probar el formulario.
