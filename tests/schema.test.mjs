import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {batch, ensureSchema, schema} from '../functions/_schema.js';
import {onRequest as whatsapp} from '../functions/api/whatsapp.js';

function d1() {
  const db = new DatabaseSync(':memory:');
  const batches = [];
  const prepare = (sql, args = []) => ({
    bind: (...values) => prepare(sql, values),
    first: async () => db.prepare(sql).get(...args),
    execute: () => ({results: db.prepare(sql).all(...args)}),
  });
  const binding = {
    prepare,
    async batch(statements) {
      batches.push(statements.length);
      db.exec('BEGIN');
      try {
        const results = statements.map((s) => s.execute());
        db.exec('COMMIT');
        return results;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
  };
  return {db, binding, batches};
}

test('El esquema se crea completo y en orden sobre una base vacía', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  for (const sql of schema) db.exec(sql);
  for (const sql of schema) db.exec(sql);
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    .all();
  assert.equal(tables.length, schema.filter((sql) => sql.includes('CREATE TABLE')).length);
});

test('El lote antepone el esquema solo la primera vez y devuelve los resultados del llamador', async () => {
  const {binding, batches} = d1();
  const [first] = await batch(binding, [binding.prepare('SELECT COUNT(*) AS n FROM hub_clients')]);
  assert.equal(first.results[0].n, 0);
  const [second] = await batch(binding, [binding.prepare('SELECT 2 AS n')]);
  assert.equal(second.results[0].n, 2);
  await ensureSchema(binding);
  assert.deepEqual(batches, [schema.length + 1, 1]);
});

test('Si el lote falla, el esquema se vuelve a intentar en el siguiente', async () => {
  const {binding, batches} = d1();
  await assert.rejects(batch(binding, [binding.prepare('SELECT * FROM tabla_inexistente')]));
  await batch(binding, []);
  assert.deepEqual(batches, [schema.length + 1, schema.length]);
});

test('WhatsApp reparte turnos en una base nueva sin preparación manual', async () => {
  const {db, binding} = d1();
  const origin = 'https://synpla.pages.dev';
  const res = await whatsapp({
    env: {WA_NUMBERS: '51900000001,51900000002', WA_DB: binding},
    request: new Request(origin + '/api/whatsapp', {
      method: 'POST',
      headers: {Origin: origin, 'X-Synpla-Contact': '1'},
    }),
  });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {phone: '51900000001'});
  assert.equal(db.prepare('SELECT advisor FROM rotation').get().advisor, 0);
});
