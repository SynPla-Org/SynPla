import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {onRequest} from '../functions/api/cotizaciones.js';
import {onRequest as whatsapp} from '../functions/api/whatsapp.js';
import {schema} from '../functions/_schema.js';
import {report, saveVisit} from '../functions/_analytics.js';

const origin = 'https://synpla.pages.dev';
const webhook = 'https://cloud.activepieces.com/api/v1/webhooks/demo';
const ip = '192.0.2.1';
const fields = {
  nombre: 'Cliente de prueba',
  tipo: 'Sistema empresarial',
  presupuesto: '3000 USD',
  objetivo: 'Organizar pedidos',
  telefono: '+51900000003',
  consentimiento: true,
  idioma: 'es',
  web: '',
};
const makeId = () => crypto.randomUUID();
const cookie = (res) => res.headers.get('set-cookie')?.split(';')[0];

// Ejecuta el mismo SQL de D1, incluidos los lotes transaccionales, en SQLite en memoria.
function setup(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  function prepare(sql, args = []) {
    return {
      bind: (...values) => prepare(sql, values),
      first: async () => db.prepare(sql).get(...args),
      run: async () => db.prepare(sql).run(...args),
      execute: () => ({results: db.prepare(sql).all(...args)}),
    };
  }
  const env = {
    CRM_KEY: 'fake-test-secret-000',
    CRM_WEBHOOK: webhook,
    WA_NUMBERS: '51900000001,51900000002',
    WA_DB: {
      prepare,
      async batch(statements) {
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
    },
  };
  const mock = t.mock.method(globalThis, 'fetch', async (url, init) => {
    const {id} = JSON.parse(init.body);
    return Response.json({ok: true, id});
  });
  const route = (input = {}, options = {}) => {
    const {method = 'POST', headers = {}, raw, chat = false} = options;
    const request = new Request(origin + (chat ? '/api/whatsapp' : '/api/cotizaciones'), {
      method,
      headers: {
        Origin: origin,
        'X-Synpla-Contact': '1',
        'Content-Type': 'application/json; charset=UTF-8',
        'CF-Connecting-IP': ip,
        ...headers,
      },
      body:
        chat || method === 'GET'
          ? undefined
          : (raw ?? JSON.stringify({...fields, id: makeId(), ...input})),
    });
    return (chat ? whatsapp : onRequest)({request, env, waitUntil: options.waitUntil});
  };
  return {
    db,
    env,
    route,
    mock,
    payload: (i = 0) => JSON.parse(mock.mock.calls[i].arguments[1].body),
  };
}

test('Crea el esquema, envía solo datos autorizados y calcula las fechas de Lima', async (t) => {
  const {db, env, route, mock, payload} = setup(t);
  t.mock.method(Date, 'now', () => Date.parse('2026-01-01T04:15:00Z'));
  const id = makeId();
  const res = await route({id, nombre: '  ' + fields.nombre + ' ', asesor: 1, token: 'dato extra'});
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {ok: true, id});
  assert.match(res.headers.get('set-cookie'), /HttpOnly; SameSite=Lax/);
  assert.match(res.headers.get('cache-control'), /no-store/);
  const [url, init] = mock.mock.calls[0].arguments;
  assert.equal(url, webhook + '/sync');
  assert.equal(init.headers['X-Synpla-Key'], env.CRM_KEY);
  assert.equal(init.redirect, 'error');
  assert.ok(init.signal instanceof AbortSignal);
  const {web, ...expected} = fields;
  assert.deepEqual(payload(), {
    ...expected,
    id,
    asesor: 0,
    fecha: '2025-12-31 23:15',
    seguimiento: '2026-01-03',
  });
  const client = db.prepare('SELECT * FROM hub_clients WHERE id=?').get(id);
  assert.equal(client.name, fields.nombre);
  assert.equal(client.detail, fields.objetivo);
  assert.equal(client.advisor, payload().asesor);
  assert.equal(client.createdAt, '2026-01-01T04:15:00.000Z');
  assert.equal(client.followUp, payload().seguimiento);
  assert.equal(client.stage, 'new');
  assert.equal(client.version, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM crm_outbox').get().n, 0);
  const metadata = JSON.stringify(
    ['crm_attempts', 'crm_requests'].map((table) => db.prepare('SELECT * FROM ' + table).all()),
  );
  for (const value of [
    ip,
    fields.nombre,
    fields.telefono,
    fields.objetivo,
    fields.presupuesto,
    env.CRM_KEY,
  ]) {
    assert.ok(!metadata.includes(value));
  }
});

test('Mantiene el turno entre WhatsApp y CRM en ambos sentidos sin alternar sesiones existentes', async (t) => {
  const {db, route, payload} = setup(t);
  for (const sql of schema) db.exec(sql);
  const contact = await route({}, {chat: true});
  const res = await route({}, {headers: {Cookie: cookie(contact)}});
  assert.equal(payload().asesor, 0);
  assert.equal(cookie(res), undefined);
  const next = await route({
    nombre: 'Empresa',
    tipo: 'Websites and apps',
    idioma: 'en',
    presupuesto: undefined,
  });
  assert.equal(payload(1).asesor, 1);
  assert.equal(payload(1).presupuesto, '');
  const chat = await route({}, {chat: true, headers: {Cookie: 'other=1; ' + cookie(next)}});
  assert.deepEqual(await chat.json(), {phone: '51900000002'});
  assert.deepEqual(await (await route({}, {chat: true})).json(), {phone: '51900000001'});
});

test('Rechaza peticiones inválidas o sin consentimiento antes de contactar el CRM', async (t) => {
  const {route, mock, db} = setup(t);
  for (const [options, status] of [
    [{method: 'GET'}, 405],
    [{headers: {Origin: 'https://example.org'}}, 403],
    [{headers: {'X-Synpla-Contact': ''}}, 403],
    [{headers: {'Content-Type': 'text/plain'}}, 415],
    [{raw: '{'}, 400],
    [{raw: '[]'}, 400],
    [{raw: 'x'.repeat(8193)}, 413],
    [{headers: {'Content-Length': '8200'}}, 413],
  ])
    assert.equal((await route({}, options)).status, status);
  for (const input of [
    {id: 'x'},
    {id: '00000000-0000-0000-0000-000000000000'},
    {nombre: ' '},
    {nombre: 'x'.repeat(101)},
    {objetivo: 'x'.repeat(901)},
    {objetivo: ''},
    {objetivo: 'b\u0000c'},
    {presupuesto: 'x'.repeat(66)},
    {nombre: 2},
    {idioma: 'zh'},
    {tipo: 'inexistente'},
    {telefono: '123456789'},
    {telefono: '+000000000'},
    {telefono: '+1234567'},
    {telefono: '+1234567890123456'},
    {telefono: 123},
    {web: 'spam'},
    {web: undefined},
    {consentimiento: false},
    {consentimiento: 'true'},
    {consentimiento: undefined},
  ])
    assert.equal((await route(input)).status, 400, JSON.stringify(input));
  assert.equal(mock.mock.callCount(), 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sqlite_master').get().n, 0);
});

const browserVisit = (changes = {}) => ({
  sid: makeId(),
  opened: 7,
  tried: 3,
  started: 1,
  reviewed: 1,
  demo: 2,
  whatsapp: 0,
  ...changes,
});
const withVisit = (visit) => ({headers: {'X-Synpla-Visit': JSON.stringify(visit)}});

test('La exclusión interna evita atribuir conversiones sin impedir altas ni réplicas del CRM', async (t) => {
  const {db, env, route, mock} = setup(t);
  const original = browserVisit();
  await saveVisit(env.WA_DB, original, Date.now());
  for (const Cookie of ['__Host-synpla-team=1', '__Host-synpla-hub=' + 'ab'.repeat(32)]) {
    for (const visit of [original, browserVisit()]) {
      const id = makeId();
      const res = await route({id}, {headers: {...withVisit(visit).headers, Cookie}});
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), {ok: true, id});
    }
  }
  assert.equal(db.prepare('SELECT count(*) n FROM hub_clients').get().n, 4);
  assert.equal(mock.mock.callCount(), 4);
  assert.equal(db.prepare('SELECT count(*) n FROM web_visits').get().n, 1);
  assert.equal(db.prepare('SELECT confirmed FROM web_visits').get().confirmed, 0);
});

test('Confirma una sesión por alta duradera sin reenviar el identificador ni contar reintentos en otra visita', async (t) => {
  const {db, env, route, mock, payload} = setup(t);
  t.mock.method(Date, 'now', () => Date.parse('2026-03-01T05:00:00Z'));
  const id = makeId();
  const original = browserVisit();
  const second = browserVisit();
  const now = Date.now();
  await saveVisit(env.WA_DB, original, now);
  mock.mock.mockImplementation(async () => {
    throw Error('falló la réplica');
  });
  const works = [];
  const res = await route({id}, {...withVisit(original), waitUntil: (p) => works.push(p)});
  assert.equal(res.status, 200);
  await Promise.all(works);
  assert.ok(!JSON.stringify(payload()).includes(original.sid));
  assert.equal(db.prepare('SELECT confirmed FROM crm_requests').get().confirmed, 0);
  assert.equal((await route({id}, withVisit(second))).status, 200);
  assert.equal((await route({id, nombre: 'Otro cliente'}, withVisit(second))).status, 409);
  assert.equal((await route({}, withVisit(original))).status, 200);
  assert.equal(db.prepare('SELECT count(*) n FROM hub_clients').get().n, 2);
  await saveVisit(env.WA_DB, original, now);
  const daily = (await report(env.WA_DB, 7, now)).current.at(-1);
  assert.equal(daily.visits, 1);
  assert.equal(daily.confirmed, 1);
  assert.deepEqual(daily.demos, {
    stock: {opened: 1, tried: 1, confirmed: 0},
    store: {opened: 1, tried: 1, confirmed: 1},
    flow: {opened: 1, tried: 0, confirmed: 0},
  });
});

test('Medición opcional, directa o averiada conserva el flujo habitual del CRM', async (t) => {
  const {db, env, route, mock} = setup(t);
  const noDemo = browserVisit({opened: 0, tried: 0, demo: 0, started: 0, reviewed: 0});
  for (const options of [
    {},
    {headers: {'X-Synpla-Visit': '{'}},
    withVisit(browserVisit({confirmed: 1})),
    withVisit(noDemo),
  ]) {
    assert.equal((await route({}, options)).status, 200);
  }
  db.exec(
    "CREATE TRIGGER offline BEFORE INSERT ON web_visits BEGIN SELECT RAISE(ABORT,'fallo de métricas'); END",
  );
  assert.equal((await route({}, withVisit(browserVisit()))).status, 200);
  assert.equal(mock.mock.callCount(), 5);
  assert.equal(db.prepare('SELECT count(*) n FROM hub_clients').get().n, 5);
  const row = (await report(env.WA_DB, 7, Date.now())).current.at(-1);
  assert.equal(row.visits, 1);
  assert.equal(row.started, 1);
  assert.equal(row.reviewed, 1);
  assert.equal(row.confirmed, 1);
  assert.equal(row.tried, 0);
  assert.ok(Object.values(row.demos).every((d) => d.confirmed === 0));
});

test('Si la transacción del CRM se revierte, no hay conversión aunque llegue una visita válida', async (t) => {
  const {db, env, route} = setup(t);
  const snapshot = browserVisit();
  await saveVisit(env.WA_DB, snapshot, Date.now());
  db.exec(
    "CREATE TRIGGER fail BEFORE INSERT ON crm_outbox BEGIN SELECT RAISE(ABORT,'fallo del CRM'); END",
  );
  assert.equal((await route({}, withVisit(snapshot))).status, 503);
  assert.equal(db.prepare('SELECT confirmed FROM web_visits').get().confirmed, 0);
});

test('El servidor reconoce todas las opciones de servicio de la web en ambos idiomas', async (t) => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const select = html.match(/<select name="tipo">([\s\S]*?)<\/select>/)?.[1];
  assert.ok(select);
  const options = [...select.matchAll(/<option\b[^>]*data-en="([^"]+)"[^>]*>([^<]+)<\/option>/g)];
  assert.ok(options.length > 0);
  assert.equal(options.length, select.match(/<option\b/g).length);
  for (const [index, idioma] of [
    [2, 'es'],
    [1, 'en'],
  ]) {
    const {route} = setup(t);
    for (const [i, option] of options.entries()) {
      const tipo = option[index];
      const res = await route(
        {tipo, idioma},
        {headers: {'CF-Connecting-IP': '192.0.2.' + (i + 1)}},
      );
      assert.equal(res.status, 200, tipo);
    }
  }
});

test('Protege los textos que pueden interpretarse como fórmulas sin alterar el teléfono', async (t) => {
  const {route, payload} = setup(t);
  await route({nombre: '  =1+1', presupuesto: '+1', objetivo: '@ejemplo'});
  assert.equal(payload().nombre, "'=1+1");
  assert.equal(payload().presupuesto, "'+1");
  assert.equal(payload().objetivo, "'@ejemplo");
  assert.equal(payload().telefono, fields.telefono);
});

test('Confirma el Hub, conserva la cola hasta un acuse exacto y respeta las esperas', async (t) => {
  const {route, mock, payload, db} = setup(t);
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const id = makeId();
  mock.mock.mockImplementationOnce(async () => new Response('falló', {status: 503}), 0);
  mock.mock.mockImplementationOnce(async () => Response.json({ok: true, id: makeId()}), 1);
  mock.mock.mockImplementationOnce(async () => Response.json({id, ok: 'true'}), 2);
  mock.mock.mockImplementationOnce(async () => {
    throw new Error('timeout');
  }, 3);
  const first = await route({id});
  assert.equal(first.status, 200);
  assert.ok(cookie(first));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM hub_clients').get().n, 1);
  db.prepare("UPDATE hub_clients SET advisor=1,name='Cambio interno',version=2 WHERE id=?").run(id);
  const chat = await route({}, {chat: true, headers: {Cookie: cookie(first)}});
  assert.equal((await chat.json()).phone, '51900000001');
  for (const [i, minutes] of [1, 5, 30, 180].entries()) {
    assert.equal(db.prepare('SELECT attempts FROM crm_outbox').get().attempts, i + 1);
    now += minutes * 60000 - 1;
    assert.equal((await route({id})).status, 200);
    assert.equal(mock.mock.callCount(), i + 1);
    now++;
    assert.equal((await route({id})).status, 200);
  }
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM crm_outbox').get().n, 0);
  now += 86400000;
  assert.equal((await route({id})).status, 200);
  assert.equal(db.prepare('SELECT name FROM hub_clients').get().name, 'Cambio interno');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM hub_clients').get().n, 1);
  assert.equal((await route({id, nombre: 'Cambio'})).status, 409);
  assert.equal(mock.mock.callCount(), 5);
  for (let i = 1; i < 5; i++) assert.deepEqual(payload(i), payload());
  assert.equal((await (await route({}, {chat: true})).json()).phone, '51900000002');
});

test('Responde al guardar en D1 sin esperar a Sheets y evita dos envíos simultáneos', async (t) => {
  const {route, mock, db} = setup(t);
  const id = makeId();
  const gate = Promise.withResolvers();
  const entered = Promise.withResolvers();
  mock.mock.mockImplementationOnce(async () => {
    entered.resolve();
    await gate.promise;
    return Response.json({ok: true, id});
  });
  let work;
  const first = await route(
    {id},
    {
      waitUntil: (p) => {
        work = p;
      },
    },
  );
  assert.equal(first.status, 200);
  await entered.promise;
  assert.equal((await route({id})).status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM crm_outbox').get().n, 1);
  gate.resolve();
  await work;
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM crm_outbox').get().n, 0);
  assert.equal((await route({id})).status, 200);
  assert.equal(mock.mock.callCount(), 1);
});

test('Detiene los reintentos a los cinco fallos sin perder el original', async (t) => {
  const {route, mock, db} = setup(t);
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  mock.mock.mockImplementation(async () => {
    throw Error('timeout');
  });
  const id = makeId();
  for (let i = 0; i < 8; i++) {
    assert.equal((await route({id})).status, 200);
    now += 86400000;
  }
  assert.equal(mock.mock.callCount(), 5);
  const pending = db.prepare('SELECT * FROM crm_outbox').get();
  assert.equal(pending.attempts, 5);
  assert.equal(JSON.parse(pending.payload).id, id);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM hub_clients').get().n, 1);
});

test('Si el lote D1 falla no confirma, no consume turno ni envía a Sheets', async (t) => {
  const {route, mock, db} = setup(t);
  for (const sql of schema) db.exec(sql);
  db.exec("CREATE TRIGGER fail BEFORE INSERT ON crm_outbox BEGIN SELECT RAISE(ABORT,'error'); END");
  const id = makeId();
  const res = await route({id});
  assert.equal(res.status, 503);
  assert.equal(cookie(res), undefined);
  assert.equal(mock.mock.callCount(), 0);
  for (const table of ['hub_clients', 'crm_outbox', 'rotation', 'crm_requests', 'crm_attempts']) {
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ' + table).get().n, 0);
  }
  db.exec('DROP TRIGGER fail');
  assert.equal((await route({id})).status, 200);
});

test('Los topes por IP y globales no consumen otros turnos. Caducan los metadatos', async (t) => {
  const {route, mock, db} = setup(t);
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  for (let i = 0; i < 5; i++) assert.equal((await route()).status, 200);
  assert.equal((await route()).status, 429);
  now += 15 * 60000;
  assert.equal((await route()).status, 200);
  for (let i = 2; i < 26; i++) {
    assert.equal((await route({}, {headers: {'CF-Connecting-IP': '192.0.2.' + i}})).status, 200);
  }
  assert.equal((await route()).status, 429);
  assert.equal(mock.mock.callCount(), 30);
  assert.equal(db.prepare('SELECT advisor FROM rotation').get().advisor, 1);
  now += 24 * 60 * 60000;
  assert.equal((await route()).status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM crm_requests').get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM crm_attempts').get().n, 1);
});

test('Bloquea desvíos del webhook y rechaza configuración o almacenamiento no disponibles', async (t) => {
  const {env, route, mock} = setup(t);
  for (const url of [
    'https://example.org/api/v1/webhooks/x',
    webhook + '/test',
    webhook + '?x',
    undefined,
  ]) {
    env.CRM_WEBHOOK = url;
    assert.equal((await route()).status, 503);
  }
  env.CRM_WEBHOOK = webhook;
  const key = env.CRM_KEY;
  env.CRM_KEY = undefined;
  assert.equal((await route()).status, 503);
  env.CRM_KEY = key;
  env.WA_DB = {};
  assert.equal((await route()).status, 503);
  assert.equal(mock.mock.callCount(), 0);
});
