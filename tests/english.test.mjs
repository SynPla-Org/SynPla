import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';

const {english} = createRequire(import.meta.url)('../scripts/english.cjs');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('La versión en inglés traduce todos los textos y conserva el español para volver', () => {
  const page = english(html);
  assert.match(page, /<html lang="en">/);
  assert.equal(page.match(/\sdata-es="/g).length, html.match(/\sdata-en="/g).length);
  assert.match(
    page,
    /<h1><span data-en="Custom software" data-es="Software a medida">Custom software<\/span>/,
  );
  assert.match(page, /<link rel="canonical" href="https:\/\/synpla.pages.dev\/en\/">/);
  assert.match(page, /<button id="lang" aria-label="Cambiar a español">ES<\/button>/);
  assert.doesNotMatch(page, /data-en-(content|href)=/);
});

test('Las rutas locales suben a la raíz y los anclajes y enlaces externos no cambian', () => {
  const page = english(html);
  assert.match(page, /<link rel="stylesheet" href="\.\.\/style\.css">/);
  assert.match(page, /<script src="\.\.\/app\.js"><\/script>/);
  assert.match(page, /href="#contacto"/);
  assert.match(page, /href="https:\/\/github\.com\/SynPla-Org"/);
  assert.doesNotMatch(page, /(src|href)="(?!#|https?:|mailto:|\.\.\/)/);
});

test('Rechaza un elemento traducible que contenga otras etiquetas', () => {
  assert.throws(
    () => english('<html lang="es"><p data-en="Hi">Hola <b>mundo</b></p></html>'),
    /data-en/,
  );
});
