# SYNPLA · Portafolio del estudio

[Ver el portafolio en español e inglés](https://synpla-org.github.io/)

Abre `index.html` en el navegador. El sitio funciona sin instalación ni servicios externos. Incluye textos en español e inglés, filtros de proyectos, un ejemplo interactivo de entregas parciales y un generador de consultas.

## Edición

- En `config.js` se definen la organización, los perfiles y el correo comercial. Usa solo datos públicos. Un correo válido activa el enlace de contacto y el botón que abre el cliente de correo. Si está vacío, el visitante puede copiar, descargar o compartir el resumen si el dispositivo lo permite.
- En `index.html` se editan los textos en español. Cada atributo `data-en` contiene la traducción de su elemento. Para añadir un proyecto, duplica un artículo de la galería con el mismo tipo, actualiza título, autoría, enlaces, etiquetas accesibles y vista ilustrativa. Usa `business` para encargos y `public` para aplicaciones y proyectos académicos.
- Los estilos están en `style.css`. La navegación y los formularios están en `app.js`. La figura interactiva se dibuja en `sculpture.js`.
- Los recursos locales y la licencia de la tipografía Manrope se encuentran en `assets/`.

## Entrega

Para generar un HTML autónomo, ejecuta `node exportar.cjs`. El resultado aparece en `dist/Portafolio-SYNPLA.html`. Para alojamiento estático, también puedes usar el sitio original con sus archivos y la carpeta de recursos.

Antes de publicar, revisa el canal de contacto, los enlaces, la autorización para mostrar los proyectos, ambas traducciones y la navegación en móvil. El sitio no guarda datos del formulario en un servidor.