// Genera /en/index.html a partir de index.html. Las traducciones siguen en los atributos
// data-en de cada elemento, así que no hay una segunda copia del portafolio que mantener.
// Así los buscadores indexan la versión en inglés sin depender de JavaScript.

const withEnglishText = /<(\w+)((?:\s[^>]*?)?\sdata-en="([^"]*)"[^>]*)>([^<]*)<\/\1>/g;

function english(html) {
  // app.js reemplaza textContent, así que un elemento con data-en solo puede contener texto.
  const expected = (html.match(/\sdata-en="/g) || []).length;
  let swapped = 0;
  let page = html.replace(withEnglishText, (_, tag, attrs, en, es) => {
    swapped++;
    // data-es permite volver al español en la misma página sin recargar.
    return `<${tag}${attrs} data-es="${es.replace(/"/g, '&quot;')}">${en}</${tag}>`;
  });
  if (swapped !== expected) {
    throw Error(`Hay ${expected - swapped} elementos con data-en que contienen otras etiquetas`);
  }

  page = page
    .replace('<html lang="es">', '<html lang="en">')
    .replace(
      '<button id="lang" aria-label="Switch to English">EN</button>',
      '<button id="lang" aria-label="Cambiar a español">ES</button>',
    )
    // Metadatos del encabezado: content y href tienen su versión en data-en-*.
    .replace(
      /<meta ([^>]*?)content="[^"]*"([^>]*?) data-en-content="([^"]*)">/g,
      '<meta $1content="$3"$2>',
    )
    .replace(/<link ([^>]*?)href="[^"]*"([^>]*?) data-en-href="([^"]*)">/g, '<link $1href="$3"$2>')
    // La página vive un nivel más abajo: las rutas relativas suben a la raíz.
    .replace(/(src|href)="(?!#|[a-z]+:|\/)([^"]+)"/gi, '$1="../$2"');

  if (!page.includes('<html lang="en">') || /data-en-(content|href)=/.test(page)) {
    throw Error('No se pudo preparar el encabezado en inglés');
  }
  return page;
}

module.exports = {english};
