# SYNPLA · Portafolio del estudio

[Ver el portafolio en español e inglés](https://synpla.pages.dev/)

Abre `index.html` en el navegador. El sitio funciona sin instalación ni servicios externos. Incluye textos en español e inglés, filtros de proyectos, un ejemplo interactivo de entregas parciales y un generador de consultas.

## Publicación

La rama de producción es `main` de [SynPla-Org/SynPla](https://github.com/SynPla-Org/SynPla). Cada push a esa rama activa [el flujo de Cloudflare Pages](https://github.com/SynPla-Org/SynPla/actions/workflows/pages.yml). Para trabajar en equipo, creen una rama, revisen la vista local y fusionen el cambio a main. También pueden iniciar el flujo manualmente desde Actions.

Ejecuta `node build.cjs` para comprobar la sintaxis y las referencias internas y generar `dist/site/`. Si agregas recursos nuevos, inclúyelos en la lista de archivos de build.cjs. Solo esa carpeta se despliega. El HTML autónomo para compartir sin conexión se genera por separado con `node exportar.cjs`.

El entorno de GitHub `production` está limitado a main. Usa los secretos `CLOUDFLARE_ACCOUNT_ID` y `CLOUDFLARE_API_TOKEN` de ese entorno. Para renovar el acceso, usa un token con permiso de edición de Cloudflare Pages en la cuenta de SYNPLA. Nunca pegues el valor en el código, las incidencias o los registros. Para revertir una entrega, revierte el commit en main y comprueba el despliegue en Actions.

## Edición

- En `config.js` se definen la organización, los perfiles y el correo comercial. Usa solo datos públicos. Un correo válido activa el enlace de contacto y el botón que abre el cliente de correo. Si está vacío, el visitante puede copiar, descargar o compartir el resumen si el dispositivo lo permite.
- En `index.html` se editan los textos en español. Cada atributo `data-en` contiene la traducción de su elemento. Para añadir un proyecto, duplica un artículo de la galería con el mismo tipo, actualiza título, autoría, enlaces, etiquetas accesibles y vista ilustrativa. Usa `business` para encargos y `public` para aplicaciones y proyectos académicos.
- Los estilos están en `style.css`. La navegación y los formularios están en `app.js`. La figura interactiva se dibuja en `sculpture.js`.
- Los recursos locales y la licencia de la tipografía Manrope se encuentran en `assets/`.

## Entrega

Para generar un HTML autónomo, ejecuta `node exportar.cjs`. El resultado aparece en `dist/Portafolio-SYNPLA.html`. Para alojamiento estático, también puedes usar el sitio original con sus archivos y la carpeta de recursos.

Antes de publicar, revisa el canal de contacto, los enlaces, la autorización para mostrar los proyectos, ambas traducciones y la navegación en móvil. El sitio no guarda datos del formulario en un servidor.