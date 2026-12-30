import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {onRequest as visit} from '../functions/api/analitica.js';
import {onRequest as dashboard} from '../functions/api/hub/analitica.js';
import {schema} from '../functions/_schema.js';

const origin = 'https://synpla.pages.dev';
const minute = 60000;
const day = 1440 * minute;
const user = 'prueba@example.org';
const token = 'ab'.repeat(32);
const snapshot = (changes = {}) => ({
  sid: crypto.randomUUID(),
  opened: 0,
  tried: 0,
  started: 0,
  reviewed: 0,
  demo: 0,
  whatsapp: 0,
  ...changes,
});

function setup(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  let now = Date.parse('2026-03-01T05:00:00Z');
  t.mock.method(Date, 'now', () => now);
  const prepare = (sql, args = []) => ({
    bind: (...values) => prepare(sql, values),
    first: async () => db.prepare(sql).get(...args),
    execute: () => ({results: db.prepare(sql).all(...args)}),
  });
  const env = {
    HUB_GOOGLE_CLIENT_ID: 'local.apps.googleusercontent.com',
    HUB_USERS: JSON.stringify([null, 'owner@example.org']),
    WA_DB: {
      prepare,
      async batch(statements) {
        db.exec('BEGIN');
        try {
          const result = statements.map((s) => s.execute());
          db.exec('COMMIT');
          return result;
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      },
    },
  };
  const login = () => {
    for (const statement of schema) db.exec(statement);
    db.prepare('INSERT INTO hub_accounts(advisor,email,subject) VALUES (0,?,?)').run(user, 'test');
    db.prepare('INSERT INTO hub_sessions(hash,subject,expires) VALUES (?,?,?)').run(
      createHash('sha256').update(token).digest('hex'),
      'test',
      now + 12 * 60 * minute,
    );
  };
  const post = (body, headers = {}, method = 'POST') =>
    visit({
      env,
      request: new Request(origin + '/api/analitica', {
        method,
        headers: {
          Origin: origin,
          'X-Synpla-Contact': '1',
          'Content-Type': 'application/json',
          ...headers,
        },
        body: method === 'GET' ? undefined : JSON.stringify(body),
      }),
    });
  const get = (days = '7', headers = {}, method = 'GET') =>
    dashboard({
      env,
      request: new Request(origin + '/api/hub/analitica?days=' + days, {
        method,
        headers: {'X-Synpla-Hub': '1', Cookie: '__Host-synpla-hub=' + token, ...headers},
      }),
    });
  return {
    db,
    env,
    post,
    get,
    login,
    tick: (ms) => {
      now += ms;
    },
  };
}

test('Solo admite instantáneas acotadas del sitio, sin campos de contacto ni confirmaciones públicas', async (t) => {
  const {post, db, env} = setup(t);
  assert.equal((await post({}, {}, 'GET')).status, 405);
  assert.equal((await post(snapshot(), {Origin: 'https://example.org'})).status, 403);
  assert.equal((await post(snapshot(), {'Sec-Fetch-Site': 'cross-site'})).status, 403);
  assert.equal((await post(snapshot(), {'X-Synpla-Contact': ''})).status, 403);
  assert.equal((await post(snapshot(), {'Content-Type': 'text/plain'})).status, 415);
  assert.equal((await post('a'.repeat(513))).status, 413);
  for (const body of [
    null,
    [],
    'abc',
    {},
    ...[
      {sid: '00000000-0000-0000-0000-000000000000'},
      {sid: undefined},
      {opened: 8},
      {tried: 1},
      {opened: 3, tried: 4},
      {started: true},
      {started: 2},
      {reviewed: 1},
      {demo: 1, opened: 1, tried: 1},
      {demo: 2, started: 1, opened: 1, tried: 1},
      {demo: 3, started: 1, opened: 3, tried: 3},
      {whatsapp: '1'},
      {whatsapp: -1},
      {confirmed: 1},
      {email: user},
    ].map(snapshot),
  ])
    assert.equal((await post(body)).status, 400, JSON.stringify(body));
  assert.equal(db.prepare('SELECT count(*) n FROM sqlite_master').get().n, 0);
  env.WA_DB = undefined;
  assert.equal((await post(snapshot())).status, 503);
});

test('El equipo no modifica visitas ni consulta D1 y recibe la misma respuesta pública', async (t) => {
  const {post, login, get, db, env} = setup(t);
  login();
  const marker = '__Host-synpla-team=1';
  const session = '__Host-synpla-hub=' + token;
  const original = snapshot();
  const external = await post(original);
  assert.equal(external.status, 200);
  const prepare = t.mock.method(env.WA_DB, 'prepare');
  for (const Cookie of [
    'a=1; ' + marker + '; b=2',
    session,
    '__Host-synpla-hub=' + 'cd'.repeat(32),
  ]) {
    const res = await post(snapshot({opened: 7, tried: 7, whatsapp: 1}), {Cookie});
    assert.equal(res.status, external.status);
    assert.deepEqual([...res.headers], [...external.headers]);
    assert.deepEqual(await res.json(), {ok: true});
    await post({...original, opened: 1, tried: 1}, {Cookie});
    assert.equal((await post({invalid: true}, {Cookie})).status, 400);
  }
  assert.equal(prepare.mock.callCount(), 0);
  assert.equal(db.prepare('SELECT sum(tried) n FROM web_visits').get().n, 0);
  assert.equal((await get(7, {Cookie: marker})).status, 401);
  for (const Cookie of [marker + '0', 'x' + marker, '__Host-synpla-hub=invalid']) {
    assert.equal((await post(snapshot(), {Cookie})).status, 200);
  }
  assert.equal(db.prepare('SELECT count(*) n FROM web_visits').get().n, 4);
});

test('El panel requiere cuenta aprobada, incluso tras revocar su sesión. Solo entrega agregados', async (t) => {
  const {get, login, db} = setup(t);
  assert.equal((await get(7, {Cookie: ''})).status, 401);
  login();
  assert.equal((await get(7, {}, 'POST')).status, 405);
  for (const header of [
    {'X-Synpla-Hub': ''},
    {Origin: 'https://example.org'},
    {'Sec-Fetch-Site': 'cross-site'},
  ])
    assert.equal((await get(7, header)).status, 403);
  for (const value of ['', '07', '14', '7&days=7', '30&sid=foo'])
    assert.equal((await get(value)).status, 400);
  const res = await get(30);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('cache-control'), /private, no-store/);
  const {current, previous, days} = await res.json();
  assert.equal(days, 30);
  assert.equal(previous.length, 30);
  assert.equal(current.length, 30);
  assert.equal(previous[0].date, '2026-01-01');
  assert.equal(previous.at(-1).date, '2026-01-30');
  assert.equal(current[0].date, '2026-01-31');
  assert.equal(current.at(-1).date, '2026-03-01');
  assert.ok([...previous, ...current].every((r) => r.visits === 0));
  db.exec('UPDATE hub_accounts SET revoked=1 WHERE advisor=0');
  assert.equal((await get()).status, 401);
});

test('Recarga, eventos atrasados y varias demos conservan una visita y la atribución inicial', async (t) => {
  const {login, post, get, db} = setup(t);
  login();
  const original = snapshot({opened: 3, tried: 3, started: 1, demo: 2});
  const {sid} = original;
  assert.deepEqual(await (await post(original)).json(), {ok: true});
  await post(original);
  await post(snapshot({sid: sid.toUpperCase(), opened: 1}));
  await post(snapshot({sid, opened: 7, tried: 7, started: 1, reviewed: 1, demo: 4, whatsapp: 1}));
  await post(snapshot({opened: 1}));
  await post(snapshot({started: 1}));
  assert.equal(db.prepare('SELECT demo FROM web_visits WHERE sid=?').get(sid).demo, 2);
  const report = await (await get()).json();
  assert.deepEqual(Object.keys(report).sort(), ['current', 'days', 'previous']);
  assert.equal(report.days, 7);
  assert.equal(report.current.length, 7);
  assert.equal(report.previous.length, 7);
  assert.deepEqual(report.current.at(-1), {
    date: '2026-03-01',
    visits: 3,
    tried: 1,
    started: 2,
    reviewed: 1,
    confirmed: 0,
    whatsapp: 1,
    demos: {
      stock: {opened: 2, tried: 1, confirmed: 0},
      store: {opened: 1, tried: 1, confirmed: 0},
      flow: {opened: 1, tried: 1, confirmed: 0},
    },
  });
  assert.ok(!JSON.stringify(report).includes(sid));
});

test('Las cohortes respetan medianoche de Lima, caducidad deslizante y retención de 61 días', async (t) => {
  const {db, login, post, get, tick} = setup(t);
  tick(-61 * day);
  const oldest = snapshot();
  await post(oldest);
  tick(54 * day);
  await post(snapshot());
  tick(7 * day - 1);
  const end = snapshot();
  await post(end);
  tick(1);
  login();
  const update = {...end, opened: 1, tried: 1};
  await post(update);
  assert.equal(db.prepare('SELECT count(*) n FROM web_visits WHERE sid=?').get(oldest.sid).n, 0);
  tick(29 * minute);
  assert.equal((await post({...update, started: 1})).status, 200);
  tick(29 * minute);
  assert.equal((await post({...update, started: 1, reviewed: 1})).status, 200);
  tick(30 * minute);
  assert.equal((await post({...update, whatsapp: 1})).status, 429);
  await post(snapshot({whatsapp: 1}));
  const {previous, current} = await (await get()).json();
  assert.equal(previous.at(-1).visits, 1);
  assert.equal(current.at(-2).date, '2026-02-28');
  assert.equal(current.at(-2).reviewed, 1);
  assert.equal(current.at(-2).whatsapp, 0);
  assert.equal(current.at(-1).visits, 1);
  assert.equal(current.at(-1).whatsapp, 1);
  tick(61 * day);
  db.exec('UPDATE hub_sessions SET expires=expires+61*86400000');
  assert.equal((await get()).status, 200);
  assert.equal(db.prepare('SELECT count(*) n FROM web_visits').get().n, 0);
});

test('Limita altas públicas sin bloquear visitas en curso y libera cupo al minuto', async (t) => {
  const {post, tick} = setup(t);
  const current = snapshot();
  await post(current);
  for (let i = 1; i < 180; i++) assert.equal((await post(snapshot())).status, 200);
  assert.equal((await post(snapshot())).status, 429);
  assert.equal((await post({...current, opened: 4})).status, 200);
  tick(minute);
  assert.equal((await post(snapshot())).status, 200);
});
