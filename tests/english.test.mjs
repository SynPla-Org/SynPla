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

test('Fotografía conserva la autoría, los archivos y la ruta de cotización en ambos idiomas', () => {
  for (const [page, base, service] of [
    [html, '', 'Fotografía'],
    [english(html), '../', 'Photography'],
  ]) {
    const section = page.match(/<section id="fotografia"[\s\S]+?<\/section>/)?.[0];
    assert.ok(section?.includes('Leonardo Romero'));
    assert.match(
      section,
      /href="https:\/\/leonardoromero\.pages\.dev\/" target="_blank" rel="noopener noreferrer"/,
    );
    assert.match(section, /id="photoQuote" href="#cotizar"/);
    const files = [...section.matchAll(/<img src="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(
      files,
      ['02', '16', '21'].map((file) => base + 'assets/fotografia/' + file + '.jpg'),
    );
    assert.equal(page.match(/<option id="photoService"[^>]*>([^<]+)/)?.[1], service);
  }
});

test('Rechaza un elemento traducible que contenga otras etiquetas', () => {
  assert.throws(
    () => english('<html lang="es"><p data-en="Hi">Hola <b>mundo</b></p></html>'),
    /data-en/,
  );
});
