// Construir desde una carpeta nueva para evitar publicar borradores o archivos locales.
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const root = __dirname;
const out = path.join(root,'dist','site');
const files = ['index.html','style.css','config.js','app.js','whatsapp.js','sculpture.js',
  'assets/logo.svg','assets/logo-navy.svg','assets/catalogo.svg','assets/favicon.svg',
  'assets/manrope.woff2','assets/Manrope-LICENSE.txt','assets/synpla.png'];
const html = fs.readFileSync(path.join(root,'index.html'),'utf8');
for (const match of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
  const ref = match[1];
  if (ref.startsWith('#')) {
    if (!html.includes('id="'+ref.slice(1)+'"')) throw Error('Sección inexistente '+ref);
  } else if (!/^[a-z]+:/i.test(ref) && !files.includes(ref.split(/[?#]/)[0])) {
    throw Error('Recurso sin incluir '+ref);
  }
}
for (const name of files) {
  const file = path.join(root,name);
  const info = fs.lstatSync(file);
  if (!info.isFile() || !info.size) throw Error('Archivo inválido '+name);
  if (name.endsWith('.js')) execFileSync(process.execPath,['--check',file],{stdio:'inherit'});
}
fs.rmSync(out,{recursive:true,force:true});
for (const name of files) {
  fs.mkdirSync(path.dirname(path.join(out,name)),{recursive:true});
  fs.copyFileSync(path.join(root,name),path.join(out,name));
}
fs.writeFileSync(path.join(out,'_routes.json'), JSON.stringify({
  version:1, include:['/api/whatsapp','/api/cotizaciones'], exclude:[]
}));
console.log(files.length+' archivos preparados en dist/site');
