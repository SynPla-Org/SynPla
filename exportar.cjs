// Genera el archivo autónomo desde la versión editable del sitio.
const fs = require('node:fs');
const path = require('node:path');
const read = (file) => fs.readFileSync(path.join(__dirname, file), 'utf8');
const asset = (_, name) => {
  const types = {
    '.woff2': 'font/woff2',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
  };
  const mime = types[path.extname(name)];
  return (
    'data:' + mime + ';base64,' + fs.readFileSync(path.join(__dirname, name)).toString('base64')
  );
};
const html = read('index.html')
  .replace(
    '<link rel="stylesheet" href="style.css">',
    () =>
      '<style>\n/*\n' +
      read('assets/Manrope-LICENSE.txt') +
      '\n*/\n' +
      read('style.css') +
      '</style>',
  )
  .replace(/(assets\/(?:[\w/-]+\.(?:svg|woff2|webp)|proyectos\/quimicorp\.png))/g, asset)
  .replace(
    /<script src="([\w-]+\.js)"><\/script>/g,
    (_, name) => '<script>\n' + read(name).replace(/<\/script/gi, '<\\/script') + '\n</script>',
  );
const folder = path.join(__dirname, 'dist');
fs.mkdirSync(folder, {recursive: true});
fs.writeFileSync(path.join(folder, 'Portafolio-SYNPLA.html'), html);
