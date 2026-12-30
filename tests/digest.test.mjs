import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {exportJWK, generateKeyPair, SignJWT} from 'jose';
import {eventMode, onRequest} from '../functions/api/hub/digest.js';
import {backupDaily, sendDaily} from '../functions/_digest.js';
import {accountsSchema} from '../functions/_hubaccounts.js';
import {schema} from '../functions/_schema.js';

const issuer = 'https://token.actions.githubusercontent.com';
const audience = 'https://synpla.pages.dev/api/hub/digest';
const scheduled = {
  repository_id: '1515711582',
  repository_owner_id: '374868613',
  repository: 'SynPla-Org/SynPla',
  ref: 'refs/heads/main',
  event_name: 'schedule',
  workflow_ref: 'SynPla-Org/SynPla/.github/workflows/digest.yml@refs/heads/main',
};
const manual = {...scheduled, event_name: 'workflow_dispatch', actor_id: '187235237'};
const keys = await generateKeyPair('RS256');
const jwk = {...(await exportJWK(keys.publicKey)), kid: 'digest-test', alg: 'RS256', use: 'sig'};
const token = (claims, privateKey = keys.privateKey) => {
  const iat = Math.floor(Date.now() / 1000);
  return new SignJWT({iss: issuer, aud: audience, iat, exp: iat + 300, ...claims})
    .setProtectedHeader({alg: 'RS256', kid: jwk.kid})
    .sign(privateKey);
};

const owner = 'owner@example.org',
  partner = 'partner@example.org';
const base = 'https://cloud.activepieces.com/api/v1/webhooks/';
const day = '2026-12-31',
  ms = 86400000;
const lima = (time = '08:15') => Date.parse(day + 'T' + time + ':00-05:00');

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
    HUB_GOOGLE_CLIENT_ID: 'test.apps.googleusercontent.com',
    HUB_USERS: JSON.stringify([null, owner]),
    CRM_WEBHOOK: base + 'crm',
    MAIL_WEBHOOK: base + 'mail',
    MAIL_KEY: 'example-notification-key',
    DIGEST_WEBHOOK: base + 'digest/',
    DIGEST_KEY: 'fake-digest-key-000',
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
  db.exec(accountsSchema);
  for (const [advisor, email] of [
    [0, partner],
    [1, owner],
  ]) {
    db.prepare('INSERT INTO hub_accounts(advisor,email,subject) VALUES(?,?,?)').run(
      advisor,
      email,
      'fake-subject-' + advisor,
    );
  }
  const sent = [],
    unexpected = [],
    state = {};
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (String(url) === issuer + '/.well-known/jwks') return Response.json({keys: [jwk]});
    if (String(url) !== base + 'digest/sync') {
      unexpected.push(String(url));
      throw Error('Destino imprevisto');
    }
    const body = JSON.parse(init.body);
    sent.push({body, init});
    return state.respond ? state.respond(body) : Response.json({ok: true, id: body.id});
  });
  t.after(() => assert.deepEqual(unexpected, []));
  const call = (jwt, {method = 'POST', url = audience, body} = {}) =>
    onRequest({
      env,
      request: new Request(url, {
        method,
        body,
        headers: jwt ? {Authorization: 'Bearer ' + jwt} : {},
      }),
    });
  const status = (key = day) =>
    db.prepare('SELECT state FROM hub_digests WHERE day=?').get(key)?.state;
  const pending = [];
  const backup = async () => {
    backupDaily({env, waitUntil: (p) => pending.push(p)});
    await Promise.all(pending);
  };

  function client(advisor = 1, followUp = day, stage = 'new') {
    for (const sql of schema) db.exec(sql);
    const id = randomUUID();
    db.prepare(
      'INSERT INTO hub_clients(id,name,phone,service,budget,detail,advisor,stage,followUp,nextAction,createdAt) ' +
        "VALUES(?,'Cliente privado','+12025550123','Servicio privado','S/ 500','Objetivo privado',?,?,?,'Llamar',?)",
    ).run(id, advisor, stage, followUp, day);
    return id;
  }
  const quote = (clientId, validUntil, status = 'sent') =>
    db
      .prepare(
        'INSERT INTO hub_quotes(id,clientId,title,description,currency,cents,status,validUntil,createdAt) ' +
          "VALUES(?,?,'Título privado','Datos privados','PEN',50000,?,?,?)",
      )
      .run(randomUUID(), clientId, status, validUntil, day);
  const project = (clientId, advisor, due, status = 'active') =>
    db
      .prepare(
        'INSERT INTO hub_projects(id,clientId,title,advisor,status,due,tasks,createdAt) ' +
          "VALUES(?,?,'Proyecto privado',?,?,?,'[]',?)",
      )
      .run(randomUUID(), clientId, advisor, status, due, day);
  return {env, db, sent, state, status, client, quote, project, call, backup, pending};
}

test('Solo el flujo y la rama autorizados pueden iniciar el resumen o la prueba manual', () => {
  assert.equal(eventMode(scheduled), 'daily');
  assert.equal(eventMode(manual), 'test');
  for (const changes of [
    {repository_id: '1'},
    {repository_owner_id: '1'},
    {repository: 'Other/SynPla'},
    {ref: 'refs/heads/test'},
    {workflow_ref: scheduled.workflow_ref.replace('digest', 'pages')},
    {event_name: 'pull_request'},
    {event_name: 'push'},
    {event_name: 'workflow_dispatch', actor_id: '1'},
    {event_name: 'workflow_dispatch', actor_id: undefined},
  ])
    assert.equal(eventMode({...scheduled, ...changes}), undefined);
  const workflow = readFileSync(
    new URL('../.github/workflows/digest.yml', import.meta.url),
    'utf8',
  );
  assert.match(workflow, /cron:\s*['"]15 13 \* \* \*['"]/);
  assert.ok(workflow.includes(audience));
});

test('El endpoint rechaza solicitudes sin credenciales o con identidad GitHub incorrecta', async (t) => {
  const {call, sent} = setup(t);
  const signed = await token(manual);
  assert.equal((await call(null, {method: 'GET'})).status, 405);
  assert.equal((await call()).status, 403);
  assert.equal((await call(signed, {url: audience + '?test=true'})).status, 403);
  const now = Math.floor(Date.now() / 1000);
  for (const override of [
    {iss: 'https://example.org'},
    {aud: 'other'},
    {iat: now - 600},
    {exp: now - 1},
    {exp: undefined},
    {actor_id: '99'},
    {ref: 'refs/heads/other'},
  ])
    assert.equal((await call(await token({...manual, ...override}))).status, 403);
  const wrong = (await generateKeyPair('RS256')).privateKey;
  assert.equal((await call(await token(manual, wrong))).status, 403);
  assert.equal(sent.length, 0);
});

test('No envía ni reserva ante configuración incompleta o destinos de otros flujos', async (t) => {
  const {env, db, sent} = setup(t);
  for (const config of [
    {DIGEST_KEY: undefined},
    {DIGEST_KEY: 'x'},
    {DIGEST_WEBHOOK: undefined},
    {DIGEST_WEBHOOK: 'https://example.org/test'},
    {DIGEST_WEBHOOK: env.CRM_WEBHOOK + '/'},
    {DIGEST_WEBHOOK: env.MAIL_WEBHOOK + '/'},
    {HUB_USERS: '[]'},
    {WA_DB: undefined},
  ])
    assert.equal(await sendDaily({...env, ...config}, false, lima()), 'unconfigured');
  assert.equal(
    db.prepare("SELECT name FROM sqlite_master WHERE name='hub_digests'").get(),
    undefined,
  );
  assert.equal(sent.length, 0);
});

test('A las 08:15 de Lima agrupa pendientes por asesor y limita vigencias a dos días sin enviar datos de clientes', async (t) => {
  const {client, quote, project, env, sent, status} = setup(t);
  const a = client(0, '2026-12-30', 'negotiation');
  client(0, day, 'quoted');
  const b = client(1);
  client(1, day, 'contacted');
  client(1, '2027-01-01');
  client(0, '');
  client(1, day, 'won');
  client(0, '2026-12-29', 'lost');
  quote(a, day);
  quote(a, '2027-01-02');
  quote(b, '2027-01-01');
  quote(b, '2026-12-30');
  quote(b, '2027-01-03');
  quote(b, '');
  for (const s of ['accepted', 'rejected', 'draft']) quote(b, day, s);
  project(a, 1, day);
  project(a, 1, '2027-01-02', 'planned');
  project(b, 0, '2026-12-29');
  project(a, 1, '2027-01-03');
  project(b, 0, '');
  for (const s of ['paused', 'done']) project(b, 0, day, s);
  assert.equal(await sendDaily(env, false, lima('08:14') + 59999), 'early');
  assert.equal(sent.length, 0);
  assert.equal(await sendDaily(env, false, lima()), 'sent');
  assert.equal(status(), 'sent');
  assert.equal(sent.length, 1);
  const {body, init} = sent[0];
  assert.equal(init.method, 'POST');
  assert.equal(init.redirect, 'error');
  assert.equal(init.headers['X-Synpla-Key'], env.DIGEST_KEY);
  assert.ok(init.signal instanceof AbortSignal);
  assert.match(body.id, /^[a-f0-9-]{36}$/);
  assert.deepEqual(
    {...body, rows: body.rows.sort((x, y) => x.advisor - y.advisor)},
    {
      id: body.id,
      owner,
      partner,
      fecha: '31/12/2026',
      prueba: false,
      rows: [
        {advisor: 0, late: 1, due: 1, offers: 2, deliveries: 1},
        {advisor: 1, late: 0, due: 2, offers: 2, deliveries: 2},
      ],
    },
  );
  assert.ok(!init.body.includes(a) && !init.body.includes(b));
  assert.doesNotMatch(init.body, /privado|12025550123|Llamar|S\/ 500/);
});

test('Una prueba manual simula datos solo para el administrador y no consume el resumen real', async (t) => {
  t.mock.timers.enable({apis: ['Date'], now: lima('23:59')});
  const {call, client, sent, status} = setup(t);
  client(0);
  const testToken = await token(manual);
  const res = await call(testToken, {
    body: JSON.stringify({owner: 'other@example.org', partner, prueba: false}),
  });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {ok: true});
  assert.match(res.headers.get('Cache-Control'), /no-store/);
  assert.equal(status('test-' + day), 'sent');
  assert.equal(status(), undefined);
  assert.deepEqual(sent[0].body, {
    id: sent[0].body.id,
    owner,
    partner: '',
    prueba: true,
    fecha: '31/12/2026',
    rows: [
      {advisor: 1, due: 2, late: 1, offers: 1, deliveries: 0},
      {advisor: 0, due: 1, late: 0, offers: 0, deliveries: 1},
    ],
  });
  assert.equal((await call(testToken)).status, 200);
  assert.equal(sent.length, 1);
  const daily = await call(await token(scheduled));
  assert.equal(daily.status, 200);
  assert.equal(status(), 'sent');
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[1].body, {
    id: sent[1].body.id,
    owner,
    partner,
    prueba: false,
    fecha: '31/12/2026',
    rows: [{advisor: 0, due: 1, late: 0, offers: 0, deliveries: 0}],
  });
});

test('Una cuenta revocada o sustituida deja de recibir el resumen', async (t) => {
  const {db, client, env, sent} = setup(t);
  client();
  db.exec('UPDATE hub_accounts SET revoked=1 WHERE advisor=0');
  assert.equal(await sendDaily(env, false, lima()), 'sent');
  db.exec('UPDATE hub_accounts SET revoked=0 WHERE advisor=0');
  env.HUB_USERS = JSON.stringify(['other@example.org', owner]);
  assert.equal(await sendDaily(env, false, lima() + ms), 'sent');
  env.HUB_USERS = JSON.stringify([null, owner]);
  db.exec("UPDATE hub_accounts SET email='other,third@example.org' WHERE advisor=0");
  assert.equal(await sendDaily(env, false, lima() + 2 * ms), 'sent');
  db.exec('UPDATE hub_accounts SET revoked=1 WHERE advisor=1');
  assert.equal(await sendDaily(env, false, lima() + 3 * ms), 'missing');
  assert.equal(sent.length, 3);
  assert.ok(sent.every(({body}) => body.owner === owner && body.partner === ''));
});

test('Un día sin pendientes queda marcado como vacío y no genera envíos posteriores', async (t) => {
  let now = lima();
  t.mock.method(Date, 'now', () => now);
  const {env, sent, status, client, backup} = setup(t);
  assert.equal(await sendDaily(env), 'empty');
  assert.equal(status(), 'empty');
  client();
  now = lima('10:30');
  await backup();
  assert.equal(await sendDaily(env), 'already');
  assert.equal(sent.length, 0);
  now = lima() + ms;
  assert.equal(await sendDaily(env), 'sent');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body.fecha, '01/01/2027');
});

test('La reserva diaria impide duplicar un envío en curso o con acuse ambiguo', async (t) => {
  let now = lima();
  t.mock.method(Date, 'now', () => now);
  const {client, env, sent, state, status, backup} = setup(t);
  client();
  const start = Promise.withResolvers(),
    end = Promise.withResolvers();
  state.respond = () => {
    start.resolve();
    return end.promise;
  };
  const first = sendDaily(env);
  await start.promise;
  assert.equal(status(), 'unconfirmed');
  assert.equal(await sendDaily(env), 'already');
  now = lima('09:30');
  await backup();
  end.reject(Error('Tiempo de espera agotado'));
  assert.equal(await first, 'unconfirmed');
  await backup();
  assert.equal(await sendDaily(env), 'already');
  assert.equal(sent.length, 1);
  for (const respond of [
    () => new Response('error', {status: 503}),
    () => new Response('no es JSON'),
    ({id}) => Response.json({ok: 'true', id}),
    () => Response.json({ok: true, id: randomUUID()}),
  ]) {
    now += ms;
    state.respond = respond;
    assert.equal(await sendDaily(env), 'unconfirmed');
    assert.equal(await sendDaily(env), 'already');
    await backup();
  }
  assert.equal(sent.length, 5);
});

test('El respaldo del Hub actúa desde las 09:30 hasta antes del mediodía, una vez por día', async (t) => {
  let now = lima('09:29') + 59999;
  t.mock.method(Date, 'now', () => now);
  const {env, client, backup, pending, sent, status} = setup(t);
  client();
  await backup();
  assert.equal(pending.length, 0);
  now = lima('09:30');
  backupDaily({env});
  backupDaily({env: {...env, DIGEST_KEY: undefined}, waitUntil: (p) => pending.push(p)});
  assert.equal(pending.length, 0);
  await Promise.all([backup(), backup()]);
  assert.equal(sent.length, 1);
  assert.equal(status(), 'sent');
  assert.equal(await sendDaily(env), 'already');
  now = lima('12:00') + ms;
  await backup();
  assert.equal(sent.length, 1);
  now = lima('11:59') + 59999 + 2 * ms;
  await backup();
  assert.equal(sent.length, 2);
  assert.equal(sent[1].body.fecha, '02/01/2027');
});

test('Una solicitud autorizada sin conexión de resumen devuelve un error genérico', async (t) => {
  const {env, call, sent} = setup(t);
  delete env.DIGEST_KEY;
  const res = await call(await token(manual));
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), {error: 'unavailable'});
  assert.equal(sent.length, 0);
});
