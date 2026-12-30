import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash, randomUUID} from 'node:crypto';
import {onRequest as auth} from '../functions/api/hub/auth.js';
import {onRequest as lead} from '../functions/api/cotizaciones.js';
import {onRequest as mail} from '../functions/api/hub/mail.js';
import {onRequest as data} from '../functions/api/hub/data.js';

const origin = 'https://synpla.pages.dev';
const owner = 'admin@example.org',
  partner = 'partner@example.org';
const base = 'https://cloud.activepieces.com/api/v1/webhooks/';
const cookie = (advisor) => '__Host-synpla-hub=' + String(advisor).repeat(64);
const input = {
  nombre: 'Ejemplo',
  tipo: 'Data and AI',
  presupuesto: '200 USD',
  objetivo: 'Analizar ventas',
  telefono: '+12025550123',
  idioma: 'en',
  consentimiento: true,
  web: '',
};

async function setup(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const state = {pause: false};
  function prepare(sql, args = []) {
    return {
      bind: (...values) => prepare(sql, values),
      first: async () => {
        if (state.pause && sql.startsWith('UPDATE hub_mail'))
          throw Error('interrupción antes del envío');
        return db.prepare(sql).get(...args);
      },
      run: async () => db.prepare(sql).run(...args),
      execute: () => ({results: db.prepare(sql).all(...args)}),
    };
  }
  const env = {
    HUB_GOOGLE_CLIENT_ID: 'test.apps.googleusercontent.com',
    HUB_USERS: JSON.stringify([null, owner]),
    CRM_WEBHOOK: base + 'crm',
    CRM_KEY: 'fake-test-crm-key',
    MAIL_WEBHOOK: base + 'mail/',
    MAIL_KEY: 'fake-test-mail-key',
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
  const sent = [],
    sheets = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const body = JSON.parse(init.body);
    const isMail = url !== base + 'crm/sync';
    (isMail ? sent : sheets).push({url, init, body});
    const responder = isMail ? state.mail : state.sheets;
    return responder ? responder(body) : Response.json({ok: true, id: body.id});
  });
  const session = await auth({env, request: new Request(origin + '/api/hub/auth')});
  assert.equal(session.status, 200);
  for (const [advisor, email] of [
    [1, owner],
    [0, partner],
  ]) {
    const subject = 'test-' + advisor;
    db.prepare('INSERT INTO hub_accounts(advisor,email,subject) VALUES(?,?,?)').run(
      advisor,
      email,
      subject,
    );
    db.prepare('INSERT INTO hub_sessions(hash,subject,expires) VALUES(?,?,?)').run(
      createHash('sha256').update(String(advisor).repeat(64)).digest('hex'),
      subject,
      Date.now() + 3600000,
    );
  }
  const request = (path, headers, body, method = 'POST') =>
    new Request(origin + '/api/' + path, {
      method,
      headers: {Origin: origin, 'Content-Type': 'application/json', ...headers},
      body: method === 'GET' ? undefined : JSON.stringify(body),
    });
  const submit = (extra = {}, waitUntil) =>
    lead({
      env,
      waitUntil,
      request: request(
        'cotizaciones',
        {'X-Synpla-Contact': '1'},
        {...input, id: randomUUID(), ...extra},
      ),
    });
  const probe = (body = {}, headers = {}, method) =>
    mail({
      env,
      request: request(
        'hub/mail',
        {Cookie: cookie(1), 'X-Synpla-Hub': '1', ...headers},
        body,
        method,
      ),
    });
  const read = () => data({env, request: request('hub/data', {Cookie: cookie(1)}, null, 'GET')});
  const status = () => db.prepare('SELECT state FROM hub_mail').get()?.state;
  return {db, env, sent, sheets, state, submit, probe, read, status};
}

test('Solo envía los campos permitidos y las dos identidades aprobadas, con fechas de Lima', async (t) => {
  t.mock.method(Date, 'now', () => Date.parse('2026-01-01T04:15:00Z'));
  const {submit, sent, sheets, env, status} = await setup(t);
  const id = randomUUID();
  const response = await submit({
    id,
    owner: 'other@example.org',
    partner: 'external@example.org',
    asesor: 'Darío',
    prueba: true,
    fecha: 'enero',
    seguimiento: 'hoy',
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {ok: true, id});
  assert.equal(sent.length, 1);
  const {url, body, init} = sent[0];
  assert.equal(url, base + 'mail/sync');
  assert.equal(init.method, 'POST');
  assert.equal(init.redirect, 'error');
  assert.equal(init.headers['X-Synpla-Key'], env.MAIL_KEY);
  assert.ok(init.signal instanceof AbortSignal);
  assert.deepEqual(body, {
    id,
    owner,
    partner,
    tipo: input.tipo,
    asesor: 'Ian',
    fecha: '31/12/2025 23:15',
    seguimiento: '03/01/2026',
    prueba: false,
  });
  assert.equal(status(), 'sent');
  assert.equal(sheets.length, 1);
  assert.equal(sheets[0].body.nombre, input.nombre);
  assert.equal(sheets[0].body.owner, undefined);
  assert.equal(sheets[0].body.partner, undefined);
  await submit();
  assert.equal(sent[1].body.asesor, 'Darío');
});

test('Un fallo de Sheets no bloquea correo ni genera avisos repetidos', async (t) => {
  const {submit, db, sent, sheets, state, read} = await setup(t);
  state.sheets = () => {
    throw Error('timeout');
  };
  const id = randomUUID();
  assert.equal((await submit({id})).status, 200);
  assert.equal(sent.length, 1);
  assert.equal(db.prepare('SELECT attempts FROM crm_outbox').get().attempts, 1);
  state.sheets = null;
  db.exec('UPDATE crm_outbox SET next_try=0');
  assert.equal((await read()).status, 200);
  assert.equal((await submit({id})).status, 200);
  assert.equal(sheets.length, 2);
  assert.equal(sent.length, 1);
});

test('La reserva previa al POST impide otro envío incluso con la primera petición en curso', async (t) => {
  const {submit, sent, state, read, status} = await setup(t);
  const gate = Promise.withResolvers();
  state.mail = () => gate.promise;
  const id = randomUUID(),
    work = [];
  assert.equal((await submit({id}, (p) => work.push(p))).status, 200);
  assert.equal(status(), 'unconfirmed');
  assert.equal((await submit({id})).status, 200);
  await read();
  assert.equal(sent.length, 1);
  gate.resolve(Response.json({ok: true, id}));
  await Promise.all(work);
  assert.equal(status(), 'sent');
});

test('Sin acuse exacto, el aviso queda para revisión sin reenviarse ni afectar al CRM', async (t) => {
  const {submit, read, sent, sheets, state, db} = await setup(t);
  for (const handler of [
    () => {
      throw Error('timeout');
    },
    () => new Response('error', {status: 503}),
    () => Response.json({ok: true, id: randomUUID()}),
    ({id}) => Response.json({ok: 'true', id}),
    () => new Response('respuesta inválida'),
  ]) {
    state.mail = handler;
    const id = randomUUID();
    assert.equal((await submit({id})).status, 200);
    assert.equal((await submit({id})).status, 200);
    await read();
    assert.equal(db.prepare('SELECT state FROM hub_mail WHERE id=?').get(id).state, 'unconfirmed');
  }
  assert.equal(sent.length, 5);
  assert.equal(sheets.length, 5);
  assert.equal(db.prepare('SELECT count(*) AS n FROM crm_outbox').get().n, 0);
});

test('Con o sin Ian, solo se incluyen cuentas activas al registrar la solicitud', async (t) => {
  const {db, state, submit, read, sent, sheets} = await setup(t);
  db.exec('DELETE FROM hub_accounts WHERE advisor=0');
  db.prepare("INSERT INTO hub_requests VALUES('pending',?,'pending-sub',?)").run(
    partner,
    Date.now() + 600000,
  );
  state.pause = true;
  assert.equal((await submit()).status, 200);
  db.prepare("INSERT INTO hub_accounts(advisor,email,subject) VALUES(0,?,'pending-sub')").run(
    partner,
  );
  state.pause = false;
  await read();
  assert.equal(sent[0].body.owner, owner);
  assert.equal(sent[0].body.partner, '');
  db.exec('UPDATE hub_accounts SET revoked=1 WHERE advisor=0');
  await submit();
  assert.equal(sent[1].body.partner, '');
  db.exec('UPDATE hub_accounts SET revoked=1 WHERE advisor=1');
  assert.equal((await submit()).status, 200);
  assert.equal(sent.length, 2);
  assert.equal(sheets.length, 3);
});

test('La recuperación comprueba otra vez el acceso y no envía datos editados ni a cuentas sustitutas', async (t) => {
  const {db, state, submit, read, sent, env} = await setup(t);
  for (const change of [
    () => db.exec('UPDATE hub_accounts SET revoked=1 WHERE advisor=0'),
    () => db.exec("UPDATE hub_accounts SET subject='nuevo' WHERE advisor=0"),
    () => {
      env.HUB_USERS = JSON.stringify(['different@example.org', owner]);
    },
    () => db.exec("UPDATE hub_accounts SET email='other,third@example.org' WHERE advisor=0"),
  ]) {
    state.pause = true;
    assert.equal((await submit()).status, 200);
    db.exec("UPDATE hub_clients SET service='Datos privados',advisor=1-advisor");
    change();
    state.pause = false;
    assert.equal((await read()).status, 200);
    env.HUB_USERS = JSON.stringify([null, owner]);
    db.prepare("UPDATE hub_accounts SET revoked=0,subject='test-0',email=? WHERE advisor=0").run(
      partner,
    );
  }
  assert.equal(sent.length, 4);
  assert.ok(
    sent.every(({body}) => body.partner === '' && body.tipo === input.tipo && body.owner === owner),
  );
  assert.deepEqual(
    sent.map(({body}) => body.asesor),
    ['Ian', 'Darío', 'Ian', 'Darío'],
  );
  state.pause = true;
  const id = randomUUID();
  await submit({id});
  db.exec("UPDATE hub_accounts SET subject='sustituto' WHERE advisor=1");
  state.pause = false;
  await submit({id});
  assert.equal(sent.length, 4);
  assert.equal(db.prepare('SELECT state FROM hub_mail WHERE id=?').get(id).state, 'skipped');
});

test('El correo es opcional y su activación no reenvía solicitudes históricas', async (t) => {
  const {db, env, submit, sent, sheets, read} = await setup(t);
  assert.equal((await read()).status, 200);
  assert.equal(db.prepare('SELECT count(*) AS n FROM hub_mail').get().n, 0);
  const original = {...env};
  for (const settings of [
    {MAIL_WEBHOOK: undefined},
    {MAIL_WEBHOOK: 'https://unknown.example.org/'},
    {MAIL_WEBHOOK: env.CRM_WEBHOOK + '/'},
    {MAIL_KEY: 'débil'},
    {HUB_USERS: 'invalid'},
  ]) {
    const id = randomUUID();
    Object.assign(env, settings);
    assert.equal((await submit({id})).status, 200);
    Object.assign(env, original);
    assert.equal((await submit({id})).status, 200);
  }
  assert.equal(sent.length, 0);
  assert.equal(sheets.length, 5);
  assert.equal(db.prepare('SELECT count(*) AS n FROM hub_mail').get().n, 0);
  assert.equal((await submit()).status, 429);
  assert.equal(sent.length, 0);
});

test('Exige administrador, origen, cabeceras y objeto vacío para la prueba', async (t) => {
  const {probe, sent, env, db} = await setup(t);
  for (const [headers, status] of [
    [{Origin: 'https://unknown.example.org'}, 403],
    [{'Sec-Fetch-Site': 'cross-site'}, 403],
    [{'X-Synpla-Hub': ''}, 403],
    [{'Content-Type': 'text/plain'}, 415],
    [{Cookie: ''}, 401],
    [{Cookie: cookie(0)}, 403],
  ])
    assert.equal((await probe({}, headers)).status, status);
  for (const body of [null, [], {owner: partner}, {partner}, {prueba: false}])
    assert.equal((await probe(body)).status, 400);
  assert.equal((await probe({}, {}, 'GET')).status, 405);
  const key = env.MAIL_KEY;
  delete env.MAIL_KEY;
  assert.equal((await probe()).status, 503);
  env.MAIL_KEY = key;
  db.exec('UPDATE hub_accounts SET revoked=1 WHERE advisor=1');
  assert.equal((await probe()).status, 401);
  assert.equal(sent.length, 0);
});

test('La prueba solo llega al administrador, no crea ventas y comparte el límite entre IP', async (t) => {
  let now = Date.parse('2026-01-01T04:15:00Z');
  t.mock.method(Date, 'now', () => now);
  const {probe, db, sent, sheets, state} = await setup(t);
  const replies = await Promise.all([probe(), probe({}, {'CF-Connecting-IP': '192.0.2.54'})]);
  assert.deepEqual(replies.map((r) => r.status).sort(), [200, 429]);
  assert.deepEqual(await replies.find((r) => r.ok).json(), {ok: true});
  assert.equal(sent.length, 1);
  const {id, ...payload} = sent[0].body;
  assert.match(id, /^[a-f0-9-]{36}$/);
  assert.deepEqual(payload, {
    owner,
    partner: '',
    tipo: 'Sistema empresarial',
    asesor: 'Darío',
    fecha: '31/12/2025 23:15',
    seguimiento: '03/01/2026',
    prueba: true,
  });
  assert.equal(sheets.length, 0);
  for (const table of ['hub_clients', 'hub_quotes', 'hub_mail'])
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ' + table).get().n, 0);
  now += 599999;
  assert.equal((await probe()).status, 429);
  now++;
  state.mail = () => Response.json({ok: true, id});
  const failed = await probe();
  assert.equal(failed.status, 502);
  assert.deepEqual(await failed.json(), {error: 'unconfirmed'});
  assert.equal((await probe()).status, 429);
  assert.equal(sent.length, 2);
});
