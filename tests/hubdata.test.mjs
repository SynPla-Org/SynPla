import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {onRequest as auth} from '../functions/api/hub/auth.js';
import {onRequest as data} from '../functions/api/hub/data.js';
import {onRequest as lead} from '../functions/api/cotizaciones.js';
import {schema} from '../functions/_schema.js';

const origin = 'https://synpla.pages.dev';
const client = () => ({
  id: randomUUID(),
  name: 'Empresa de prueba',
  phone: '',
  service: 'Web',
  budget: '',
  detail: '',
  advisor: 0,
  stage: 'new',
  followUp: '',
  nextAction: '',
  createdAt: '',
  version: 0,
});
const quote = (clientId) => ({
  id: randomUUID(),
  clientId,
  number: 'externo',
  title: 'Tienda de prueba',
  description: 'Primera fase',
  currency: 'PEN',
  amount: 10.55,
  status: 'draft',
  validUntil: '2028-02-29',
  createdAt: '',
  version: 0,
});

async function setup(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  function prepare(sql, args = []) {
    return {
      bind: (...values) => prepare(sql, values),
      first: async () => db.prepare(sql).get(...args),
      run: async () => db.prepare(sql).run(...args),
      all: async () => ({results: db.prepare(sql).all(...args)}),
    };
  }
  const env = {
    HUB_GOOGLE_CLIENT_ID: 'test.apps.googleusercontent.com',
    HUB_USERS: JSON.stringify([null, 'test@example.org']),
    WA_DB: {
      prepare,
      async batch(statements) {
        db.exec('BEGIN');
        try {
          const results = await Promise.all(statements.map((s) => s.all()));
          db.exec('COMMIT');
          return results;
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }
      },
    },
  };
  const session = await auth({request: new Request(origin + '/api/hub/auth'), env});
  assert.equal(session.status, 200);
  const token = 'a'.repeat(64);
  db.exec("INSERT INTO hub_accounts(advisor,email,subject) VALUES(1,'test@example.org','1234')");
  db.prepare("INSERT INTO hub_sessions(hash,subject,expires) VALUES(?,'1234',?)").run(
    createHash('sha256').update(token).digest('hex'),
    Date.now() + 3600000,
  );
  const send = (method = 'GET', body, headers = {}) =>
    data({
      env,
      request: new Request(origin + '/api/hub/data', {
        method,
        body,
        headers: {
          Cookie: '__Host-synpla-hub=' + token,
          ...(method === 'POST'
            ? {
                Origin: origin,
                'X-Synpla-Hub': '1',
                'Content-Type': 'application/json',
              }
            : {}),
          ...headers,
        },
      }),
    });
  const save = (kind, item) => send('POST', JSON.stringify({kind, item}));
  return {db, env, send, save};
}

test('Exige sesión activa y origen válido. Ninguna respuesta se guarda en caché', async (t) => {
  const {db, send} = await setup(t);
  const body = JSON.stringify({kind: 'client', item: client()});
  for (const [method, raw, headers, status] of [
    ['GET', undefined, {Cookie: ''}, 401],
    ['GET', undefined, {Origin: 'https://example.org'}, 403],
    ['GET', undefined, {'Sec-Fetch-Site': 'cross-site'}, 403],
    ['DELETE', undefined, {}, 405],
    ['POST', body, {Cookie: ''}, 401],
    ['POST', body, {Origin: ''}, 403],
    ['POST', body, {'X-Synpla-Hub': ''}, 403],
    ['POST', body, {'Content-Type': 'text/plain'}, 415],
    ['POST', 'x'.repeat(33000), {}, 413],
    ['POST', '{', {}, 400],
    ['POST', 'null', {}, 400],
  ]) {
    const res = await send(method, raw, headers);
    assert.equal(res.status, status);
    assert.match(res.headers.get('Cache-Control'), /no-store/);
  }
  const read = await send();
  assert.equal(read.status, 200);
  assert.match(read.headers.get('Cache-Control'), /no-store/);
  assert.deepEqual(await read.json(), {clients: [], quotes: [], projects: []});
  db.exec('UPDATE hub_accounts SET revoked=1');
  assert.equal((await send()).status, 401);
  assert.equal((await send('POST', body)).status, 401);
});

test('Crea y edita clientes sin sobrescribir versiones nuevas ni aceptar metadatos externos', async (t) => {
  const {db, send, save} = await setup(t);
  const item = client();
  const res = await save('client', {...item, createdAt: '2000-01-01', intake_hash: 'falso'});
  assert.equal(res.status, 200);
  const saved = (await res.json()).clients[0];
  assert.deepEqual(saved, {...item, version: 1, createdAt: saved.createdAt});
  assert.equal(new Date(saved.createdAt).toISOString(), saved.createdAt);
  assert.equal(db.prepare('SELECT intake_hash FROM hub_clients').get().intake_hash, null);
  assert.equal((await save('client', item)).status, 409);
  assert.equal((await save('client', {...client(), version: 1})).status, 409);
  const edit = {
    ...saved,
    advisor: 1,
    stage: 'negotiation',
    nextAction: 'Llamar',
    phone: '+12025550123',
    followUp: '2028-02-29',
  };
  assert.equal((await save('client', {...edit, createdAt: 'alterado'})).status, 200);
  const stale = await save('client', {...saved, stage: 'won'});
  assert.equal(stale.status, 409);
  assert.deepEqual(await stale.json(), {error: 'stale'});
  assert.deepEqual(await (await send()).json(), {
    clients: [{...edit, version: 2}],
    quotes: [],
    projects: [],
  });
});

test('Numeración correlativa en servidor, importes en céntimos y cotizaciones vinculadas', async (t) => {
  const {db, save} = await setup(t);
  for (const sql of schema) db.exec(sql);
  const customer = client();
  assert.equal((await save('quote', quote(customer.id))).status, 400);
  await save('client', customer);
  const original = quote(customer.id);
  const initial = await save('quote', original);
  assert.equal(initial.status, 200);
  const q = (await initial.json()).quotes[0];
  assert.deepEqual(q, {...original, version: 1, createdAt: q.createdAt, number: 'COT-0001'});
  assert.equal(new Date(q.createdAt).toISOString(), q.createdAt);
  assert.equal(db.prepare('SELECT cents FROM hub_quotes').get().cents, 1055);
  assert.equal((await save('quote', original)).status, 409);
  assert.equal((await save('quote', {...q, clientId: randomUUID()})).status, 400);
  const update = {...q, amount: 99999999.99, currency: 'USD', status: 'sent', validUntil: ''};
  const edited = await save('quote', {...update, number: 'cambiado', createdAt: 'falso'});
  assert.deepEqual((await edited.json()).quotes, [{...update, version: 2}]);
  assert.equal((await save('quote', q)).status, 409);
  const second = await save('quote', {...quote(customer.id), amount: 0.01});
  assert.deepEqual(
    (await second.json()).quotes.map((q) => q.number),
    ['COT-0002', 'COT-0001'],
  );
});

test('Rechaza identificadores, fechas imposibles, importes imprecisos y campos fuera de límites', async (t) => {
  const {save, send} = await setup(t);
  const item = client();
  for (const fields of [
    {id: 'no'},
    {version: '0'},
    {version: -1},
    {version: 0.1},
    {name: '  '},
    {name: 'x'.repeat(101)},
    {phone: '912345678'},
    {phone: 123},
    {phone: '+1234567890123456'},
    {phone: '+02345678'},
    {service: 'x'.repeat(121)},
    {budget: 'x'.repeat(66)},
    {detail: 'x'.repeat(2001)},
    {advisor: '1'},
    {advisor: 2},
    {stage: 'closed'},
    {followUp: '2027-02-29'},
    {followUp: null},
    {nextAction: 'x'.repeat(301)},
    {detail: 'a\0b'},
  ])
    assert.equal((await save('client', {...item, ...fields})).status, 400, JSON.stringify(fields));
  assert.equal((await save('unknown', item)).status, 400);
  assert.equal((await save('client', item)).status, 200);
  const q = quote(item.id);
  for (const fields of [
    {clientId: 42},
    {title: ''},
    {title: 'x'.repeat(141)},
    {description: 'x'.repeat(4001)},
    {status: 'closed'},
    {currency: 'EUR'},
    {validUntil: '10-01-2026'},
    ...[0, -1, '12', null, 0.001, 1.005, 100000000].map((amount) => ({amount})),
  ])
    assert.equal((await save('quote', {...q, ...fields})).status, 400, JSON.stringify(fields));
  assert.equal((await (await send()).json()).quotes.length, 0);
});

test('Hub lee la solicitud pública y recupera un envío pendiente sin reenviar datos editados', async (t) => {
  const {send, save, env, db} = await setup(t);
  env.CRM_KEY = 'fake-test-secret-000';
  env.CRM_WEBHOOK = 'https://cloud.activepieces.com/api/v1/webhooks/demo';
  const input = {
    id: randomUUID(),
    nombre: 'Cuenta de prueba',
    telefono: '+12025550123',
    tipo: 'Sistema empresarial',
    presupuesto: '',
    objetivo: '=1+1',
    idioma: 'es',
    consentimiento: true,
    web: '',
  };
  const post = () =>
    lead({
      env,
      request: new Request(origin + '/api/cotizaciones', {
        method: 'POST',
        headers: {
          Origin: origin,
          'X-Synpla-Contact': '1',
          'Content-Type': 'application/json',
          Cookie: '__Host-synpla-turn=1',
        },
        body: JSON.stringify(input),
      }),
    });
  const mock = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ok: true, id: input.id}),
  );
  mock.mock.mockImplementationOnce(async () => new Response('', {status: 502}));
  assert.deepEqual(await (await post()).json(), {ok: true, id: input.id});
  const c = (await (await send()).json()).clients[0];
  assert.equal(c.id, input.id);
  assert.equal(c.advisor, 1);
  assert.equal(c.detail, input.objetivo);
  assert.equal(c.phone, input.telefono);
  assert.equal(c.intake_hash, undefined);
  await save('client', {...c, stage: 'contacted', advisor: 0, name: 'Nuevo nombre'});
  assert.equal(mock.mock.callCount(), 1);
  db.exec('UPDATE crm_outbox SET next_try=0');
  await send();
  assert.equal(mock.mock.callCount(), 2);
  assert.equal(mock.mock.calls[0].arguments[1].body, mock.mock.calls[1].arguments[1].body);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM crm_outbox').get().n, 0);
  assert.equal((await post()).status, 200);
  const {clients} = await (await send()).json();
  assert.equal(clients.length, 1);
  assert.equal(clients[0].stage, 'contacted');
  assert.equal(clients[0].advisor, 0);
});
