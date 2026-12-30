import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {schema} from '../functions/_schema.js';
import {onRequest as staff} from '../functions/api/hub/staff.js';
import {onRequest as auth} from '../functions/api/hub/auth.js';

const origin = 'https://synpla.test';
const photo = (staffId, title = 'Catálogo') => ({
  id: randomUUID(),
  staffId,
  title,
  brief: 'Dos tomas por producto',
  due: '2028-02-29',
  status: 'pending',
  version: 0,
});
const advance = ({id}, version = 1, status = 'active') => ({id, version, status});

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec('PRAGMA foreign_keys=ON');
  for (const sql of schema) db.exec(sql);
  function prepare(sql, args = []) {
    return {
      bind: (...values) => prepare(sql, values),
      first: async () => db.prepare(sql).get(...args),
      all: () => ({results: db.prepare(sql).all(...args)}),
    };
  }
  const env = {
    HUB_GOOGLE_CLIENT_ID: 'test.apps.googleusercontent.com',
    HUB_USERS: JSON.stringify([null, 'owner@example.org']),
    WA_DB: {
      prepare,
      async batch(statements) {
        db.exec('BEGIN');
        try {
          const result = statements.map((s) => s.all());
          db.exec('COMMIT');
          return result;
        } catch (e) {
          db.exec('ROLLBACK');
          throw e;
        }
      },
    },
  };
  const token = (key) => key.repeat(64);
  const hash = (key) => createHash('sha256').update(token(key)).digest('hex');
  const expires = Date.now() + 3600000;
  for (const [advisor, email] of [
    [1, 'owner@example.org'],
    [0, 'partner@example.org'],
  ]) {
    const key = String(advisor);
    db.prepare('INSERT INTO hub_accounts(advisor,email,subject) VALUES (?,?,?)').run(
      advisor,
      email,
      key,
    );
    db.prepare('INSERT INTO hub_sessions(hash,subject,expires) VALUES (?,?,?)').run(
      hash(key),
      key,
      expires,
    );
  }
  const add = (key, name) => {
    const member = {id: randomUUID(), name};
    db.prepare('INSERT INTO hub_staff(id,name,email,subject) VALUES (?,?,?,?)').run(
      member.id,
      name,
      name + '@example.org',
      'test-' + name,
    );
    db.prepare('INSERT INTO hub_staff_sessions(hash,staffId,expires) VALUES (?,?,?)').run(
      hash(key),
      member.id,
      expires,
    );
    return member;
  };
  const a = add('a', 'Alex');
  const b = add('b', 'Blanca');
  const call = (key, method = 'GET', body, overrides = {}, handler = staff) =>
    handler({
      env,
      request: new Request(origin + '/api/hub/' + (handler === staff ? 'staff' : 'auth'), {
        method,
        headers: {
          Origin: origin,
          'X-Synpla-Hub': '1',
          'Content-Type': 'application/json',
          Cookie: key ? '__Host-synpla-hub=' + token(key) : '',
          ...overrides,
        },
        body: JSON.stringify(body),
      }),
    });
  const list = async (key) => {
    const response = await call(key);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('Cache-Control'), /private, no-store/);
    return response.json();
  };
  return {db, a, b, call, list, add};
}

test('Los dos asesores gestionan encargos. Cada integrante ve solo los propios y edita solo el avance', async (t) => {
  const {call, list, a, b} = fixture(t);
  const first = photo(a.id);
  const second = {...photo(b.id, 'Sesión interna'), due: ''};
  assert.deepEqual(await list('a'), {members: [], assignments: []});
  assert.equal((await call('1', 'POST', first)).status, 200);
  assert.equal((await call('0', 'POST', second)).status, 200);
  const saved = {...first, version: 1};
  const other = {...second, version: 1};
  const all = {members: [a, b], assignments: [saved, other]};
  assert.deepEqual(await list('1'), all);
  assert.deepEqual(await list('0'), all);
  assert.deepEqual(await list('a'), {members: [], assignments: [saved]});
  assert.deepEqual(await list('b'), {members: [], assignments: [other]});
  for (const attempt of [photo(a.id), {...saved, title: 'Edición indebida'}])
    assert.equal((await call('a', 'POST', attempt)).status, 403);
  for (const key of ['0', '1'])
    assert.equal((await call(key, 'PATCH', advance(first))).status, 403);
  for (const item of [second, photo(b.id)]) {
    const res = await call('a', 'PATCH', advance(item));
    assert.equal(res.status, 409);
    assert.deepEqual(await res.json(), {error: 'conflict'});
  }
  assert.deepEqual(await list('1'), all);
  assert.equal((await call('a', 'PATCH', advance(first))).status, 200);
  assert.equal((await call('a', 'PATCH', advance(first, 2, 'done'))).status, 200);
  assert.deepEqual(await list('a'), {
    members: [],
    assignments: [{...first, status: 'done', version: 3}],
  });
  assert.deepEqual(await list('b'), {members: [], assignments: [other]});
});

test('Reasignar retira el acceso anterior y la versión impide que un reintento sobrescriba cambios', async (t) => {
  const {call, list, a, b} = fixture(t);
  const item = photo(a.id);
  assert.equal((await call('0', 'POST', item)).status, 200);
  assert.equal((await call('1', 'POST', item)).status, 409);
  assert.equal(
    (await call('1', 'POST', {...item, id: item.id.toUpperCase(), staffId: a.id.toUpperCase()}))
      .status,
    409,
  );
  const results = await Promise.all(
    ['active', 'done'].map((status) => call('a', 'PATCH', advance(item, 1, status))),
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const edited = {...item, staffId: b.id, title: 'Catálogo nuevo', version: 2};
  assert.equal((await call('0', 'POST', {...edited, version: 1})).status, 409);
  assert.equal((await call('1', 'POST', edited)).status, 200);
  assert.deepEqual(await list('a'), {members: [], assignments: []});
  assert.equal((await call('a', 'PATCH', advance(item, 3))).status, 409);
  assert.equal((await call('b', 'PATCH', advance(item, 2))).status, 409);
  assert.equal((await call('b', 'PATCH', advance({id: item.id.toUpperCase()}, 3))).status, 200);
  assert.deepEqual(await list('b'), {
    members: [],
    assignments: [{...edited, status: 'active', version: 4}],
  });
});

test('La baja corta la sesión. Un nuevo ingreso del mismo correo requiere una asignación explícita', async (t) => {
  const {a, b, list, call, add} = fixture(t);
  const item = photo(a.id);
  assert.equal((await call('1', 'POST', item)).status, 200);
  assert.equal((await call('1', 'PATCH', {action: 'revokeStaff', id: a.id}, {}, auth)).status, 200);
  assert.equal((await call('a')).status, 401);
  assert.equal((await call('a', 'PATCH', advance(item))).status, 401);
  assert.equal((await call('1', 'POST', photo(a.id))).status, 409);
  assert.equal((await call('1', 'POST', {...item, version: 1})).status, 409);
  assert.deepEqual(await list('1'), {members: [b], assignments: [{...item, version: 1}]});
  const again = add('c', a.name);
  assert.deepEqual(await list('c'), {members: [], assignments: []});
  assert.equal((await call('c', 'PATCH', advance(item))).status, 409);
  assert.equal((await call('1', 'POST', {...item, staffId: again.id, version: 1})).status, 200);
  assert.equal((await call('c', 'PATCH', advance(item, 2))).status, 200);
  assert.equal((await call('a')).status, 401);
});

test('Fotografía exige sesión vigente, cabecera, método permitido y origen del Hub', async (t) => {
  const {call, db, a} = fixture(t);
  const original = photo(a.id);
  for (const [method, body] of [
    ['GET', undefined],
    ['POST', original],
    ['PATCH', advance(original)],
  ]) {
    for (const key of ['', 'f']) assert.equal((await call(key, method, body)).status, 401);
    for (const headers of [
      {Origin: 'https://otro.test'},
      {'X-Synpla-Hub': ''},
      {'Sec-Fetch-Site': 'cross-site'},
    ])
      assert.equal((await call('1', method, body, headers)).status, 403);
  }
  for (const method of ['PUT', 'DELETE']) {
    const response = await call('1', method);
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('Allow'), 'GET, POST, PATCH');
  }
  db.exec('UPDATE hub_staff_sessions SET expires=1; UPDATE hub_sessions SET expires=1');
  assert.equal((await call('a')).status, 401);
  assert.equal((await call('1', 'POST', original)).status, 401);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM hub_photo_assignments').get().n, 0);
});

test('Las dos operaciones rechazan campos privados, formatos inválidos y tamaños excesivos sin guardar cambios', async (t) => {
  const {call, list, a} = fixture(t);
  const item = photo(a.id);
  for (const change of [
    {staffId: 'invalid'},
    {title: '  '},
    {title: 'x'.repeat(101)},
    {brief: 'x'.repeat(901)},
    {brief: 17},
    {due: '2027-02-29'},
    {due: '31/12/2026'},
    {clientId: randomUUID()},
    {cents: 1000},
    {repo: 'test'},
    {id: 'bad'},
    {status: 'ready'},
    {version: -1},
    {version: '0'},
  ])
    assert.equal((await call('1', 'POST', {...item, ...change})).status, 400);
  assert.equal((await call('1', 'POST', item, {'Content-Type': 'text/plain'})).status, 415);
  assert.equal((await call('1', 'POST', {...item, brief: 'x'.repeat(8300)})).status, 413);
  assert.equal((await call('1', 'POST', photo(randomUUID()))).status, 409);
  assert.deepEqual((await list('1')).assignments, []);
  assert.equal((await call('1', 'POST', item)).status, 200);
  for (const change of [
    {staffId: a.id},
    {title: 'otro'},
    {brief: ''},
    {due: ''},
    {version: 0},
    {version: 1.2},
    {id: 42},
    {status: 'finished'},
  ])
    assert.equal((await call('a', 'PATCH', {...advance(item), ...change})).status, 400);
  assert.deepEqual(await list('a'), {members: [], assignments: [{...item, version: 1}]});
});
