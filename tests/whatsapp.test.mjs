import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {onRequest} from '../functions/api/whatsapp.js';
import {schema} from '../functions/_schema.js';

const origin = 'https://synpla.pages.dev';
const db = new DatabaseSync(':memory:');
for (const sql of schema) db.exec(sql);
const makeEnv = () => ({
  WA_NUMBERS: '51900000001,51900000002',
  WA_DB: {
    prepare: (sql) => ({
      first: async () => db.prepare(sql).get(),
      execute: () => db.prepare(sql).run(),
    }),
    batch: async (statements) => statements.map((s) => s.execute()),
  },
});
function route(cookie = '', method = 'POST', from = origin, env = makeEnv()) {
  return onRequest({
    env,
    request: new Request(origin + '/api/whatsapp', {
      method,
      headers: {Origin: from, Cookie: cookie, 'X-Synpla-Contact': '1'},
    }),
  });
}
test('Alterna solicitudes nuevas y mantiene el asesor en el mismo navegador', async () => {
  const first = await route();
  const cookie = first.headers.get('set-cookie').split(';')[0];
  assert.match(first.headers.get('set-cookie'), /HttpOnly/);
  assert.match(first.headers.get('cache-control'), /no-store/);
  assert.equal((await first.json()).phone, '51900000001');
  assert.equal((await (await route(cookie)).json()).phone, '51900000001');
  assert.equal((await (await route()).json()).phone, '51900000002');
  assert.equal((await (await route(cookie)).json()).phone, '51900000001');
  const batch = await Promise.all(
    Array.from({length: 20}, async () => (await (await route()).json()).phone),
  );
  assert.equal(batch.filter((n) => n === '51900000001').length, 10);
  assert.equal(db.prepare('SELECT COUNT(*) AS total FROM rotation').get().total, 1);
});
test('No asigna turnos en vistas previas, solicitudes externas o errores de configuración', async () => {
  const before = db.prepare('SELECT advisor FROM rotation').get();
  assert.equal((await route('', 'GET')).status, 405);
  assert.equal((await route('', 'POST', 'https://example.org')).status, 403);
  assert.equal((await route('', 'POST', origin, {})).status, 503);
  const env = makeEnv();
  env.WA_DB = null;
  assert.equal((await route('', 'POST', origin, env)).status, 503);
  assert.deepEqual(db.prepare('SELECT advisor FROM rotation').get(), before);
});
