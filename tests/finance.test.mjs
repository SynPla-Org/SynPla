import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {accountsSchema} from '../functions/_hubaccounts.js';
import {hubData, validateHubChange} from '../functions/_hubdata.js';
import {onRequest} from '../functions/api/hub/finance.js';

const origin = 'https://synpla.pages.dev';
const endpoint = origin + '/api/hub/finance';
const stamp = '2028-03-01T04:59:59.999Z'; // Último milisegundo del 29 de febrero en Lima.
const cookie = (advisor) => '__Host-synpla-hub=' + String(advisor).repeat(64);
const plan = (projectId) => ({
  projectId,
  currency: 'PEN',
  budget: 150000,
  darioBps: 4000,
  companyBps: 2000,
  version: 0,
});
const entry = (projectId = '') => ({
  id: randomUUID(),
  projectId,
  currency: 'PEN',
  kind: 'income',
  cents: 1055,
  date: '2028-02-29',
  note: 'Prueba sin transferencia',
  party: 'company',
});

function setup(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const clock = {now: Date.parse(stamp)};
  t.mock.method(Date, 'now', () => clock.now);
  const network = t.mock.method(globalThis, 'fetch', async () => {
    throw Error('Sin red');
  });
  t.after(() => assert.equal(network.mock.callCount(), 0));
  const fault = {read: false};
  function prepare(sql, args = []) {
    return {
      bind: (...values) => prepare(sql, values),
      first: async () => db.prepare(sql).get(...args),
      execute: () => {
        if (fault.read && sql.startsWith('SELECT') && sql.includes('FROM hub_finance_entries')) {
          throw Error('Lectura interrumpida');
        }
        return {results: db.prepare(sql).all(...args)};
      },
    };
  }
  const env = {
    HUB_GOOGLE_CLIENT_ID: 'test.apps.googleusercontent.com',
    HUB_USERS: JSON.stringify([null, 'admin@example.org']),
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
  db.exec(accountsSchema);
  db.exec('CREATE TABLE hub_sessions (hash TEXT PRIMARY KEY,subject TEXT,expires INTEGER)');
  for (const [advisor, email] of [
    [1, 'admin@example.org'],
    [0, 'partner@example.org'],
  ]) {
    const subject = 'test-' + advisor;
    db.prepare('INSERT INTO hub_accounts(advisor,email,subject) VALUES (?,?,?)').run(
      advisor,
      email,
      subject,
    );
    db.prepare('INSERT INTO hub_sessions(hash,subject,expires) VALUES (?,?,?)').run(
      createHash('sha256').update(String(advisor).repeat(64)).digest('hex'),
      subject,
      clock.now + 3600000,
    );
  }
  const send = (method, body, headers = {}, advisor = 1) =>
    onRequest({
      env,
      request: new Request(endpoint, {
        method,
        body,
        headers: {Cookie: cookie(advisor), 'X-Synpla-Hub': '1', ...headers},
      }),
    });
  const read = (advisor = 1) => send('GET', undefined, {}, advisor);
  const post = (body, advisor = 1) =>
    send(
      'POST',
      JSON.stringify(body),
      {Origin: origin, 'Content-Type': 'application/json; charset=UTF-8'},
      advisor,
    );
  const save = (item, advisor) => post({kind: 'plan', item}, advisor);
  const add = (item, advisor) => post({kind: 'entry', item}, advisor);
  const cancel = (id, advisor) => post({kind: 'void', id}, advisor);
  const hub = async (kind, item) => {
    const change = validateHubChange({kind, item});
    assert.ok(change);
    const response = await hubData(env.WA_DB, change);
    assert.equal(response.status, 200);
    return response.json();
  };
  const project = async () => {
    const clientId = randomUUID();
    await hub('client', {
      id: clientId,
      name: 'Cuenta de prueba',
      phone: '',
      service: 'Sistema',
      budget: '',
      detail: '',
      advisor: 0,
      stage: 'won',
      followUp: '',
      nextAction: '',
      version: 0,
    });
    const id = randomUUID();
    const {projects, quotes} = await hub('quote', {
      id,
      clientId,
      title: 'Tienda de prueba',
      description: '',
      currency: 'PEN',
      amount: 1500,
      status: 'accepted',
      validUntil: '',
      version: 0,
    });
    return {id: projects.find((p) => p.quoteId === id).id, quote: quotes.find((q) => q.id === id)};
  };
  return {db, clock, fault, send, read, post, save, add, cancel, hub, project};
}

async function failure(res, error, status = 409) {
  assert.equal(res.status, status);
  assert.deepEqual(await res.json(), {error});
  assert.match(res.headers.get('Cache-Control'), /no-store/);
}

test('El libro requiere sesión, cabecera y origen válidos. Las respuestas son privadas', async (t) => {
  const {db, send, read, post} = setup(t);
  const body = JSON.stringify({kind: 'entry', item: entry()});
  const headers = {Origin: origin, 'Content-Type': 'application/json'};
  for (const [method, raw, extra, status] of [
    ['DELETE', undefined, {}, 405],
    ['GET', undefined, {Cookie: ''}, 401],
    ['GET', undefined, {'X-Synpla-Hub': ''}, 403],
    ['GET', undefined, {'Sec-Fetch-Site': 'cross-site'}, 403],
    ['GET', undefined, {Origin: 'https://example.org'}, 403],
    ['POST', body, {...headers, Cookie: ''}, 401],
    ['POST', body, {...headers, 'X-Synpla-Hub': '0'}, 403],
    ['POST', body, {'Content-Type': 'application/json'}, 403],
    ['POST', body, {...headers, Origin: 'https://example.org'}, 403],
    ['POST', body, {...headers, 'Content-Type': 'text/plain'}, 415],
    ['POST', body, {...headers, 'Content-Length': '5000'}, 413],
    ['POST', 'x'.repeat(4097), headers, 413],
    ['POST', '{', headers, 400],
  ]) {
    const res = await send(method, raw, extra);
    assert.equal(res.status, status);
    assert.match(res.headers.get('Cache-Control'), /no-store/);
  }
  for (const input of [
    null,
    [],
    42,
    {},
    'x',
    {kind: 'void'},
    {kind: 'unknown', item: entry()},
    {kind: 'entry', item: entry(), author: 0},
    {kind: 'void', id: randomUUID(), voidedBy: 0},
  ]) {
    await failure(await post(input), 'invalid', 400);
  }
  for (const user of [0, 1]) {
    const response = await read(user);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('Cache-Control'), /private, no-store/);
    assert.deepEqual(await response.json(), {plans: [], entries: []});
  }
  db.exec('UPDATE hub_accounts SET revoked=1 WHERE advisor=0');
  assert.equal((await read(0)).status, 401);
  assert.equal((await post({kind: 'entry', item: entry()}, 0)).status, 401);
  db.exec('UPDATE hub_sessions SET expires=0');
  assert.equal((await read(1)).status, 401);
});

test('El presupuesto es independiente de la propuesta. Cada cambio conserva autor, fecha y versión', async (t) => {
  const {db, project, save, read, hub, clock} = setup(t);
  const {id, quote} = await project();
  const initial = plan(id);
  await failure(await save(plan(randomUUID())), 'project', 400);
  const first = await save(initial, 0);
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), {plans: [{...initial, version: 1}], entries: []});
  await hub('quote', {...quote, currency: 'USD', amount: 700});
  const original = (await (await read()).json()).plans[0];
  assert.deepEqual(original, {...initial, version: 1});
  await failure(await save(initial), 'stale');
  clock.now++;
  const updated = {...original, budget: 0, darioBps: 0, companyBps: 10000};
  const result = await save(updated, 1);
  assert.deepEqual((await result.json()).plans, [{...updated, version: 2}]);
  await failure(await save({...original, budget: 10}), 'stale');
  const revisions = db
    .prepare(
      'SELECT version,budget,darioBps,companyBps,author,createdAt FROM hub_finance_plans ORDER BY version',
    )
    .all();
  assert.deepEqual(
    revisions.map((row) => ({...row})),
    [
      {version: 1, budget: 150000, darioBps: 4000, companyBps: 2000, author: 0, createdAt: stamp},
      {
        version: 2,
        budget: 0,
        darioBps: 0,
        companyBps: 10000,
        author: 1,
        createdAt: new Date(clock.now).toISOString(),
      },
    ],
  );
});

test('El fondo de SYNPLA y Darío dejan el resto para Ian. Los formularios antiguos no reservan fondo', async (t) => {
  const {project, save, read, db} = setup(t);
  const {id} = await project();
  const {companyBps, ...legacy} = plan(id);
  assert.equal((await save(legacy)).status, 200);
  assert.deepEqual((await (await read()).json()).plans, [{...legacy, companyBps: 0, version: 1}]);
  const noSplit = await save({...legacy, darioBps: null, version: 1});
  assert.deepEqual((await noSplit.json()).plans, [
    {...legacy, darioBps: null, companyBps: null, version: 2},
  ]);
  const current = {...legacy, darioBps: 3333, companyBps: 1234, version: 2};
  for (const extra of [
    {companyBps: null},
    {darioBps: null},
    {companyBps: -1},
    {companyBps: 10001, darioBps: 0},
    {companyBps: 1.5},
    {companyBps: '1234'},
    {companyBps: true},
    {companyBps: 6668},
    {ianBps: 5433},
  ])
    await failure(await save({...current, ...extra}), 'invalid', 400);
  assert.equal((await save(current)).status, 200);
  const [saved] = (await (await read()).json()).plans;
  assert.deepEqual(saved, {...current, version: 3});
  assert.equal(10000 - saved.companyBps - saved.darioBps, 5433);
  assert.equal((await save({...saved, companyBps: 6667})).status, 200);
  const sql = db.prepare('UPDATE hub_finance_plans SET darioBps=?,companyBps=? WHERE projectId=?');
  for (const [a, b] of [
    [null, 0],
    [0, null],
    [1.5, 3000],
    [5000, 5001],
    [0, -1],
  ]) {
    assert.throws(() => sql.run(a, b, id), /CHECK constraint/);
  }
  assert.deepEqual((await (await read()).json()).plans, [{...saved, companyBps: 6667, version: 4}]);
});

test('Valida importes y porcentajes enteros, fechas en Lima y campos reservados del servidor', async (t) => {
  const {project, save, add, clock, read, cancel} = setup(t);
  const {id} = await project();
  const initial = plan(id);
  for (const change of [
    {projectId: ''},
    {projectId: 'abc'},
    {currency: 'EUR'},
    {version: '0'},
    {version: -1},
    {version: 1.5},
    {budget: 10000000000},
    {budget: -1},
    {budget: 0.01},
    {budget: '100'},
    {darioBps: 10001},
    {darioBps: 1.5},
    {darioBps: -1},
    {darioBps: '5000'},
    {author: 1},
  ])
    await failure(await save({...initial, ...change}), 'invalid', 400);
  assert.equal(
    (await save({...initial, budget: null, darioBps: null, companyBps: null})).status,
    200,
  );
  assert.equal(
    (await save({...initial, budget: 9999999999, darioBps: 10000, companyBps: 0, version: 1}))
      .status,
    200,
  );
  for (const change of [
    {id: 'bad'},
    {projectId: 'x'},
    {currency: 'PEN '},
    {kind: 'payment'},
    {party: 'other'},
    {date: '2028-03-01'},
    {date: '2027-02-29'},
    {date: '2028-02-30'},
    {date: '0000-01-01'},
    {date: ''},
    {note: '  '},
    {note: 'a\0b'},
    {note: 'a'.repeat(181)},
    {note: 1},
    {author: 0},
    {voidedBy: 1},
    {createdAt: stamp},
    {voidedAt: ''},
    {planVersion: 3},
    ...[0, -1, '10', 0.5, 10000000000, null, true].map((cents) => ({cents})),
  ])
    await failure(await add({...entry(id), ...change}), 'invalid', 400);
  await failure(await cancel('not-uuid'), 'invalid', 400);
  assert.equal((await (await read()).json()).entries.length, 0);
  assert.equal((await add({...entry(), cents: 1, note: 'a'.repeat(180)})).status, 200);
  clock.now++;
  assert.equal((await add({...entry(id), cents: 9999999999, date: '2028-03-01'})).status, 200);
});

test('Las categorías generales y de proyecto solo admiten las partes correspondientes', async (t) => {
  const {project, save, add, read} = setup(t);
  const {id} = await project();
  await save(plan(id));
  const allowed = {
    advance: ['company'],
    income: ['company'],
    expense: ['company', 'dario', 'ian'],
    payout: ['dario', 'ian'],
    refund: ['company'],
  };
  for (const projectId of ['', id]) {
    for (const [kind, parties] of Object.entries(allowed)) {
      for (const party of ['company', 'dario', 'ian']) {
        const ok = projectId
          ? parties.includes(party)
          : party === 'company' && ['income', 'expense'].includes(kind);
        const res = await add({...entry(projectId), kind, party});
        assert.equal(res.status, ok ? 200 : 400, [projectId, kind, party].join(' '));
      }
    }
  }
  const {entries} = await (await read()).json();
  assert.equal(entries.filter((e) => !e.projectId).length, 2);
  assert.equal(entries.filter((e) => e.projectId === id).length, 8);
});

test('La moneda activa bloquea cambios hasta anular y los movimientos conservan su plan original', async (t) => {
  const {db, project, save, add, read, cancel, clock} = setup(t);
  const {id} = await project();
  const p = plan(id),
    item = entry(id);
  await failure(await add(item), 'missing_plan');
  await failure(await add(entry(randomUUID())), 'missing_plan');
  await save(p);
  await failure(await add({...item, currency: 'USD'}), 'currency');
  assert.equal((await add(item, 0)).status, 200);
  await failure(await save({...p, version: 1, currency: 'USD'}), 'currency');
  const revised = {...p, version: 1, budget: 110000, darioBps: 3500, companyBps: 3000};
  assert.equal((await save(revised)).status, 200);
  const other = entry(id);
  assert.equal((await add(other)).status, 200);
  clock.now += 1000;
  assert.equal((await cancel(item.id, 1)).status, 200);
  await failure(await cancel(item.id, 0), 'already_void');
  await failure(await cancel(randomUUID()), 'stale');
  const usd = {...revised, version: 2, currency: 'USD'};
  await failure(await save(usd), 'currency');
  assert.equal((await cancel(other.id, 0)).status, 200);
  assert.equal((await save(usd)).status, 200);
  await failure(await add(entry(id)), 'currency');
  const last = {...entry(id), currency: 'USD'};
  assert.equal((await add(last)).status, 200);
  const {plans, entries} = await (await read()).json();
  assert.deepEqual(plans, [{...usd, version: 3}]);
  assert.deepEqual(
    entries.find((e) => e.id === item.id),
    {
      ...item,
      author: 0,
      createdAt: stamp,
      voidedBy: 1,
      voidedAt: new Date(clock.now).toISOString(),
    },
  );
  assert.equal(entries.find((e) => e.id === other.id).voidedBy, 0);
  assert.equal(entries.find((e) => e.id === last.id).voidedBy, null);
  const version = db.prepare('SELECT planVersion FROM hub_finance_entries WHERE id=?');
  assert.deepEqual(
    [item, other, last].map((e) => version.get(e.id).planVersion),
    [1, 2, 3],
  );
  const fund = db.prepare(
    'SELECT companyBps FROM hub_finance_entries e JOIN hub_finance_plans p ' +
      'ON p.projectId=e.projectId AND p.version=e.planVersion WHERE e.id=?',
  );
  assert.deepEqual(
    [item, other, last].map((e) => fund.get(e.id).companyBps),
    [2000, 3000, 3000],
  );
});

test('La misma operación es idempotente incluso si se reintenta después de anularla', async (t) => {
  const {add, cancel, read} = setup(t);
  const item = entry();
  const results = await Promise.all([add(item, 0), add({...item, id: item.id.toUpperCase()}, 0)]);
  assert.deepEqual(
    results.map((r) => r.status),
    [200, 200],
  );
  const expected = {...item, author: 0, createdAt: stamp, voidedAt: '', voidedBy: null};
  for (const result of results) assert.deepEqual((await result.json()).entries, [expected]);
  await failure(await add(item, 1), 'duplicate');
  await failure(await add({...item, note: 'Cambio'}, 0), 'duplicate');
  await failure(await add({...item, cents: item.cents + 1}, 0), 'duplicate');
  assert.equal((await cancel(item.id)).status, 200);
  assert.equal((await add(item, 0)).status, 200);
  const after = await (await read()).json();
  assert.deepEqual(after.entries, [{...expected, voidedAt: stamp, voidedBy: 1}]);
});

test('Las ediciones simultáneas no pierden versiones ni admiten otra divisa entre lecturas', async (t) => {
  const {project, save, add, read, db} = setup(t);
  const {id} = await project();
  const p = plan(id);
  await save(p);
  const replies = await Promise.all([
    save({...p, budget: 123, version: 1}),
    save({...p, budget: 456, version: 1}, 0),
  ]);
  assert.deepEqual(replies.map((r) => r.status).sort(), [200, 409]);
  const race = await Promise.all([add(entry(id)), save({...p, currency: 'USD', version: 2}, 0)]);
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
  await failure(
    race.find((r) => r.status === 409),
    'currency',
  );
  const {plans, entries} = await (await read()).json();
  assert.equal(plans.length, 1);
  assert.equal(entries.length, plans[0].currency === 'PEN' ? 1 : 0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM hub_finance_plans').get().n, plans[0].version);
});

test('Un error en la lectura final revierte todo el lote de D1', async (t) => {
  const {project, save, add, cancel, read, fault} = setup(t);
  const {id} = await project();
  const p = plan(id),
    item = entry(id);
  fault.read = true;
  await failure(await save(p), 'unavailable', 503);
  fault.read = false;
  assert.deepEqual(await (await read()).json(), {plans: [], entries: []});
  await save(p);
  fault.read = true;
  await failure(await add(item), 'unavailable', 503);
  fault.read = false;
  assert.equal((await (await read()).json()).entries.length, 0);
  await add(item);
  fault.read = true;
  await failure(await cancel(item.id), 'unavailable', 503);
  fault.read = false;
  assert.equal((await (await read()).json()).entries[0].voidedAt, '');
});
