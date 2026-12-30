// Construir desde una carpeta nueva para evitar publicar borradores o archivos locales.
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const {english} = require('./scripts/english.cjs');
const root = __dirname;
const out = path.join(root, 'dist', 'site');
const files = [
  'index.html',
  'style.css',
  'config.js',
  'app.js',
  'whatsapp.js',
  'analitica.js',
  'sculpture.js',
  'demos.js',
  'assets/logo.svg',
  'assets/logo-navy.svg',
  'assets/favicon.svg',
  'assets/manrope.woff2',
  'assets/Manrope-LICENSE.txt',
  'assets/synpla.png',
  'assets/fotografia/02.jpg',
  'assets/fotografia/16.jpg',
  'assets/fotografia/21.jpg',
  'assets/proyectos/pilecola.webp',
  'assets/proyectos/quimicorp-escritorio.jpg',
  'assets/proyectos/quimicorp-movil.jpg',
  'assets/proyectos/origen360-escritorio.jpg',
  'assets/proyectos/origen360-movil.jpg',
  'assets/proyectos/portafolio-diseno.webp',
  'assets/proyectos/reportes-escritorio.webp',
  'assets/proyectos/reportes-movil.webp',
  'assets/proyectos/clases-escritorio.webp',
  'assets/proyectos/clases-movil.webp',
  'assets/proyectos/ecomarket-escritorio.webp',
  'assets/proyectos/ecomarket-movil.webp',
  'assets/proyectos/kuraq-inicio.webp',
  'assets/proyectos/kuraq-orientacion.webp',
  'assets/proyectos/kuraq-historial.webp',
  'robots.txt',
  'sitemap.xml',
];
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
for (const match of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
  const ref = match[1];
  if (ref.startsWith('#')) {
    if (!html.includes('id="' + ref.slice(1) + '"')) throw Error('Sección inexistente ' + ref);
  } else if (!/^[a-z]+:/i.test(ref) && !files.includes(ref.split(/[?#]/)[0])) {
    throw Error('Recurso sin incluir ' + ref);
  }
}
for (const name of files) {
  const file = path.join(root, name);
  const info = fs.lstatSync(file);
  if (!info.isFile() || !info.size) throw Error('Archivo inválido ' + name);
  if (name.endsWith('.js')) execFileSync(process.execPath, ['--check', file], {stdio: 'inherit'});
}
// Cada cambio de estilos o JavaScript usa una URL nueva en ambos idiomas.
// Conservamos los archivos originales para los visitantes con el HTML anterior.
const versioned = new Map();
let publicHtml = html;
for (const name of files.filter((file) => /\.(css|js)$/.test(file))) {
  const bytes = fs.readFileSync(path.join(root, name));
  const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 12);
  const ext = path.extname(name);
  const target = name.slice(0, -ext.length) + '-' + hash + ext;
  versioned.set(target, bytes);
  publicHtml = publicHtml.replaceAll('="' + name + '"', '="/' + target + '"');
}
// La versión en inglés se valida antes de tocar la compilación anterior.
// Las capturas y el favicon deben seguir accesibles al cambiar de idioma sin recargar.
publicHtml = publicHtml.replace(/\b(src|href)="assets\//g, '$1="/assets/');
const englishHtml = english(publicHtml);
// Preparar el Hub en memoria antes de reemplazar la última compilación.
const hubOut = path.join(out, 'hub');
const {outputFiles} = require('esbuild').buildSync({
  absWorkingDir: root,
  entryPoints: ['hub/main.tsx'],
  outdir: hubOut,
  entryNames: 'app-[hash]',
  tsconfig: 'tsconfig.json',
  jsx: 'automatic',
  bundle: true,
  splitting: true,
  format: 'esm',
  target: 'es2022',
  minify: true,
  write: false,
  legalComments: 'eof',
  external: ['/assets/*'],
  define: {'process.env.NODE_ENV': '"production"'},
});
function hubAsset(extension) {
  const asset = outputFiles.find(
    (file) => path.basename(file.path).startsWith('app-') && path.extname(file.path) === extension,
  );
  if (!asset?.contents.length) throw Error('Falta el archivo ' + extension + ' de SYNPLA Hub');
  return path.basename(asset.path);
}
const hubHtml = fs
  .readFileSync(path.join(root, 'hub', 'index.html'), 'utf8')
  .replace('{{script}}', hubAsset('.js'))
  .replace('{{style}}', hubAsset('.css'));

fs.rmSync(out, {recursive: true, force: true});
for (const name of files) {
  fs.mkdirSync(path.dirname(path.join(out, name)), {recursive: true});
  fs.copyFileSync(path.join(root, name), path.join(out, name));
}
for (const [name, bytes] of versioned) fs.writeFileSync(path.join(out, name), bytes);
fs.writeFileSync(path.join(out, 'index.html'), publicHtml);
fs.mkdirSync(hubOut, {recursive: true});
for (const file of outputFiles) fs.writeFileSync(file.path, file.contents);
fs.writeFileSync(path.join(hubOut, 'index.html'), hubHtml);
fs.mkdirSync(path.join(out, 'en'), {recursive: true});
fs.writeFileSync(path.join(out, 'en', 'index.html'), englishHtml);
fs.copyFileSync(path.join(root, '_headers'), path.join(out, '_headers'));
fs.writeFileSync(
  path.join(out, '_routes.json'),
  JSON.stringify({
    version: 1,
    include: ['/api/analitica', '/api/whatsapp', '/api/cotizaciones', '/api/hub/*'],
    exclude: [],
  }),
);
console.log(files.length + ' archivos del portafolio y SYNPLA Hub preparados en dist/site');
