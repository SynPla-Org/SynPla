# SYNPLA · Portafolio del estudio

[Ver el portafolio en español e inglés](https://synpla.pages.dev/)

Abre `index.html` en el navegador. El sitio funciona sin instalación ni servicios externos. Incluye textos en español e inglés, filtros de proyectos, un ejemplo interactivo de entregas parciales y un generador de consultas.

## Publicación

La rama de producción es `main` de [SynPla-Org/SynPla](https://github.com/SynPla-Org/SynPla). Cada push a esa rama activa [el flujo de Cloudflare Pages](https://github.com/SynPla-Org/SynPla/actions/workflows/pages.yml). Para trabajar en equipo, creen una rama, revisen la vista local y fusionen el cambio a main. También pueden iniciar el flujo manualmente desde Actions.

Ejecuta `node build.cjs` para comprobar la sintaxis y las referencias internas y generar `dist/site/`. Si agregas recursos nuevos, inclúyelos en la lista de archivos de build.cjs. Solo esa carpeta se despliega. El HTML autónomo para compartir sin conexión se genera por separado con `node exportar.cjs`.

El entorno de GitHub `production` está limitado a main. Usa los secretos `CLOUDFLARE_ACCOUNT_ID` y `CLOUDFLARE_API_TOKEN` de ese entorno. Para renovar el acceso, usa un token con permiso de edición de Cloudflare Pages en la cuenta de SYNPLA. Nunca pegues el valor en el código, las incidencias o los registros. Para revertir una entrega, revierte el commit en main y comprueba el despliegue en Actions.

## Sincronización del portafolio

Después de publicar, GitHub Actions avisa a Activepieces mediante un webhook autenticado. El entorno `production` guarda la URL de producción en `SYNPLA_AP_WEBHOOK` y la clave de la cabecera `X-Synpla-Key` en `SYNPLA_AP_KEY`. El aviso solo incluye el tipo de evento y la revisión publicada. Si Git puede confirmar que `index.html` no cambió, omite el aviso para ahorrar créditos. Un despliegue manual siempre envía el aviso.

El flujo lee la web pública y compara los proyectos y servicios con un documento dedicado de Google Docs que NotebookLM usa como fuente. Edita los textos en la web. Mantén las notas privadas fuera del documento sincronizado. Si cambia la estructura del HTML o se reducen las secciones, revisa el paso de validación en Activepieces. Comprueba el resultado en el historial de ejecuciones antes de repetir un despliegue desde Actions.

## Contacto por WhatsApp

La primera apertura de WhatsApp de cada navegador alterna los destinos. Una cookie de 30 días conserva el turno. No hay confirmación del envío en WhatsApp. El sitio prepara el mensaje en el navegador y la función solo recibe una solicitud vacía para asignar el turno. Los dos destinatarios deben saber que cualquier visitante puede obtener su teléfono al usar el botón.

En Cloudflare Pages, la configuración de producción utiliza la vinculación D1 `WA_DB` y el secreto `WA_NUMBERS` con dos números peruanos de WhatsApp separados por una coma, con código de país y sin signos ni espacios. No incluir esos datos en Git. Para preparar una base nueva, ejecutar `schema.sql` una vez. El contador solo guarda la última asignación. Las pruebas locales se ejecutan con `node --test tests/whatsapp.test.mjs` y usan datos ficticios. En la copia HTML autónoma el contacto abre la web en línea.

El envío automático a los dos correos queda pendiente. La opción de correo de config.js solo abre un cliente de correo y no distribuye cotizaciones.

## Edición

- En `config.js` se definen la organización, los perfiles y el correo comercial. Usa solo datos públicos. Un correo válido activa el enlace de contacto y el botón que abre el cliente de correo. Si está vacío, el visitante puede copiar, descargar o compartir el resumen si el dispositivo lo permite.
- En `index.html` se editan los textos en español. Cada atributo `data-en` contiene la traducción de su elemento. Para añadir un proyecto, duplica un artículo de la galería con el mismo tipo, actualiza título, autoría, enlaces, etiquetas accesibles y vista ilustrativa. Usa `business` para encargos y `public` para aplicaciones y proyectos académicos.
- Los estilos están en `style.css`. La navegación y los formularios están en `app.js`. La figura interactiva se dibuja en `sculpture.js`.
- Los recursos locales y la licencia de la tipografía Manrope se encuentran en `assets/`.

## Entrega

Para generar un HTML autónomo, ejecuta `node exportar.cjs`. El resultado aparece en `dist/Portafolio-SYNPLA.html`. Para alojamiento estático, también puedes usar el sitio original con sus archivos y la carpeta de recursos.

Antes de publicar, revisa el canal de contacto, los enlaces, la autorización para mostrar los proyectos, ambas traducciones y la navegación en móvil. El sitio no guarda datos del formulario en un servidor.
