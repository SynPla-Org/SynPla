import test from 'node:test';
import assert from 'node:assert/strict';
import {PDFDocument} from 'pdf-lib';
import {createProposal} from '../hub/quotePdf.ts';

const quote = {
  id: 'private-id',
  clientId: 'private-client',
  number: 'COT-0042',
  title: 'Tienda en línea',
  description: 'Catálogo · S/ 1200.00\nGestión de stock · S/ 125.50',
  terms: 'Dos semanas tras la reunión inicial.',
  amount: 1325.5,
  currency: 'PEN',
  createdAt: '2026-01-01T04:59:00Z',
  validUntil: '2026-01-21',
  status: 'draft',
  version: 1,
};
const client = 'Café de Ejemplo S.A.C.';
const texts = (page) => page.filter((shape) => shape.kind === 'text').map((s) => s.value);

test('PDF A4 descargable con marca vectorial, alcance, vigencia de Lima e importes por funcionalidad', async () => {
  const {bytes, pages, filename} = await createProposal(quote, client);
  assert.equal(filename, 'SYNPLA-COT-0042.pdf');
  assert.equal(Buffer.from(bytes.slice(0, 5)).toString(), '%PDF-');
  const pdf = await PDFDocument.load(bytes);
  assert.equal(pdf.getPageCount(), 1);
  assert.deepEqual(pdf.getPage(0).getSize(), {width: 595, height: 842});
  assert.equal(pdf.getAuthor(), 'SYNPLA');
  const [page] = pages;
  assert.ok(page.filter((item) => item.kind === 'path').length >= 7);
  const values = texts(page);
  for (const value of [
    'COT-0042',
    client,
    quote.title,
    'Catálogo',
    'Gestión de stock',
    'S/ 1,200.00',
    'S/ 125.50',
    'Plazos y condiciones',
    quote.terms,
    'S/ 1,325.50',
    'Página 1 de 1',
  ])
    assert.ok(values.includes(value), value);
  assert.match(values.join(' '), /31 dic 2025.*21 ene 2026/);
  assert.doesNotMatch(values.join(' '), /private|draft|precios ficticios/);
  const prices = page.filter((item) => item.value?.startsWith('S/ '));
  assert.equal(prices[0].x + prices[0].width, prices[1].x + prices[1].width);
});

test('No inventa vigencias, condiciones ni datos de pago y etiqueta los ejemplos', async () => {
  const {pages} = await createProposal(
    {...quote, terms: undefined, validUntil: '', description: '', currency: 'USD'},
    client,
    true,
  );
  const content = texts(pages[0]).join(' ');
  assert.doesNotMatch(content, /VÁLIDA HASTA|Alcance|condiciones|pago/i);
  assert.match(content, /COTIZACIÓN DE EJEMPLO/);
  assert.match(content, /Datos y precios ficticios/);
  assert.match(content, /US\$ 1,325.50/);
});

test('Distribuye el contenido extenso en páginas sin ocultar conceptos ni superponer el total', async () => {
  const description = Array.from(
    {length: 57},
    (_, i) => 'Funcionalidad específica número ' + (i + 1) + ' · US$ 100.00',
  ).join('\n');
  const terms = 'Entregas y revisiones del proyecto. '.repeat(55).trim();
  const {pages, bytes} = await createProposal(
    {...quote, title: 'W'.repeat(140), description, terms, currency: 'USD', amount: 5700},
    'W'.repeat(100),
  );
  assert.ok(pages.length >= 3);
  assert.equal((await PDFDocument.load(bytes)).getPageCount(), pages.length);
  const values = pages.flatMap(texts);
  assert.equal(values.filter((s) => s === 'US$ 100.00').length, 57);
  assert.equal(values.filter((s) => s === 'US$ 5,700.00').length, 1);
  assert.ok(
    texts(pages.at(-1)).includes('Plazos y condiciones (continuación)') ||
      texts(pages.at(-1)).includes('Plazos y condiciones'),
  );
  for (const [index, page] of pages.entries()) {
    const total = page.find((item) => item.kind === 'rect' && item.height === 78);
    assert.ok(texts(page).includes('Página ' + (index + 1) + ' de ' + pages.length));
    for (const item of page.filter((s) => s.kind === 'text')) {
      assert.ok(item.x >= 43.99 && item.x + item.width <= 551.01, item.value);
      assert.ok(item.y >= 34 && (item.y < 775 || item.y === 801), item.value);
      if (total && item.y < 778 && item.size < 14 && item.color === '#283853')
        assert.ok(item.y < total.y, item.value);
    }
  }
});

test('Parte cadenas sin espacios y conserva los extremos del texto antes y después del salto', async () => {
  const {pages} = await createProposal(
    {
      ...quote,
      description: 'A'.repeat(4000),
      terms: 'B'.repeat(2000),
      amount: 99999999.99,
      currency: 'USD',
    },
    client,
  );
  const values = pages.flatMap(texts);
  assert.equal(values.filter((v) => /^A+$/.test(v)).join('').length, 4000);
  assert.equal(values.filter((v) => /^B+$/.test(v)).join('').length, 2000);
  assert.ok(texts(pages.at(-1)).includes('US$ 99,999,999.99'));
  assert.ok(texts(pages.at(-1)).some((v) => /^B+$/.test(v)));
});
