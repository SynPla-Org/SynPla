import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {accountsSchema} from '../functions/_hubaccounts.js';
import {onRequest as data} from '../functions/api/hub/data.js';
import {onRequest as github} from '../functions/api/hub/github.js';

const origin = 'https://synpla.pages.dev';
const client = () => ({
  id: randomUUID(),
  name: 'Empresa de prueba',
  phone: '',
  service: 'Web',
  budget: '',
  detail: '',
  advisor: 1,
  stage: 'quoted',
  followUp: '',
  nextAction: '',
  version: 0,
});
const quote = (clientId) => ({
  id: randomUUID(),
  clientId,
  title: 'Portal de clientes',
  description: 'Primera fase',
  currency: 'PEN',
  amount: 1000,
  status: 'sent',
  validUntil: '',
  version: 0,
});
const project = (clientId) => ({
  id: randomUUID(),
  clientId,
  quoteId: '',
  title: 'Proyecto manual',
  advisor: 0,
  status: 'active',
  due: '2028-02-29',
  repo: 'SynPla',
  tasks: [],
  version: 0,
});

function setup(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  function prepare(sql, args = []) {
    return {
      bind: (...values) => prepare(sql, values),
      first: async () => db.prepare(sql).get(...args),
      execute: () => ({results: db.prepare(sql).all(...args)}),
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
  const token = 'a'.repeat(64);
  db.exec(accountsSchema);
  db.exec("INSERT INTO hub_accounts(advisor,email,subject) VALUES (1,'test@example.org','100')");
  db.exec('CREATE TABLE hub_sessions (hash TEXT PRIMARY KEY, subject TEXT, expires INTEGER)');
  db.prepare("INSERT INTO hub_sessions VALUES(?,'100',?)").run(
    createHash('sha256').update(token).digest('hex'),
    Date.now() + 3600000,
  );
  const headers = {Cookie: '__Host-synpla-hub=' + token, 'X-Synpla-Hub': '1'};
  const save = (kind, item) =>
    data({
      env,
      request: new Request(origin + '/api/hub/data', {
        method: 'POST',
        headers: {...headers, Origin: origin, 'Content-Type': 'application/json'},
        body: JSON.stringify({kind, item}),
      }),
    });
  const read = async () =>
    (await data({env, request: new Request(origin + '/api/hub/data', {headers})})).json();
  const gh = (query = '', extra = {}, method = 'GET') =>
    github({
      env,
      request: new Request(origin + '/api/hub/github' + query, {
        headers: {...headers, ...extra},
        method,
      }),
    });
  return {db, save, read, gh};
}

test('Aceptar fotografía propone tareas de sesión sin compartir la ficha comercial', async (t) => {
  const {save, db} = setup(t);
  for (const service of ['Fotografía', 'Photography']) {
    const c = {...client(), service};
    await save('client', c);
    const result = await (
      await save('quote', {...quote(c.id), title: 'Evento', status: 'accepted'})
    ).json();
    const p = result.projects.find((x) => x.clientId === c.id);
    assert.ok(p.tasks.some((task) => task.title.includes('Fotografía')));
    assert.ok(p.tasks.every((task) => !task.title.includes('repositorio')));
  }
  assert.equal(db.prepare('SELECT count(*) AS n FROM hub_photo_assignments').get().n, 0);
});

test('La aceptación crea exactamente un proyecto y conserva sus cambios al reenviar o reaceptar', async (t) => {
  const {save, read} = setup(t);
  const c = client();
  await save('client', c);
  const sent = await (await save('quote', quote(c.id))).json();
  assert.deepEqual(sent.projects, []);
  const first = await (
    await save('quote', {...sent.quotes[0], status: 'accepted', terms: 'Dos entregas'})
  ).json();
  const p = first.projects[0];
  const q = first.quotes[0];
  assert.equal(first.projects.length, 1);
  assert.equal(p.clientId, c.id);
  assert.equal(p.quoteId, q.id);
  assert.equal(p.advisor, c.advisor);
  assert.equal(p.title, q.title);
  assert.equal(p.version, 1);
  assert.equal(p.status, 'planned');
  assert.equal(p.repo, '');
  assert.equal(p.due, '');
  assert.equal(q.terms, 'Dos entregas');
  assert.ok(p.tasks.length && p.tasks.every((task) => task.title && task.done === false));
  const revised = {
    ...p,
    tasks: [{title: 'Acordar fecha', done: true}],
    advisor: 0,
    title: 'Nombre nuevo',
    status: 'active',
    due: '2028-01-15',
    repo: 'app-test_1.0',
  };
  const updated = await (await save('project', revised)).json();
  assert.deepEqual(updated.projects, [{...revised, version: 2}]);
  assert.equal((await save('project', p)).status, 409);
  let current = q;
  for (const status of ['accepted', 'rejected', 'accepted']) {
    const next = await (await save('quote', {...current, title: 'Revisión', status})).json();
    assert.deepEqual(next.projects, updated.projects);
    current = next.quotes[0];
  }
  assert.deepEqual((await read()).projects, updated.projects);
});

test('Una escritura obsoleta no crea proyectos ni cambia los términos, incluso en cotizaciones antiguas', async (t) => {
  const {db, save, read} = setup(t);
  const c = client();
  await save('client', c);
  const old = {...quote(c.id), status: 'rejected', terms: '50 % por adelantado'};
  const rejected = await (await save('quote', old)).json();
  assert.equal(rejected.projects.length, 0);
  // Cotización aceptada antes de que existiese el módulo de proyectos.
  db.prepare("UPDATE hub_quotes SET status='accepted' WHERE id=?").run(old.id);
  const duplicate = await save('quote', {
    ...old,
    status: 'accepted',
    terms: 'Cambio sin versión vigente',
  });
  assert.equal(duplicate.status, 409);
  assert.deepEqual(await duplicate.json(), {error: 'stale'});
  const legacy = await read();
  assert.equal(legacy.quotes[0].terms, old.terms);
  assert.deepEqual(legacy.projects, []);
  const accepted = await (await save('quote', {...legacy.quotes[0], terms: undefined})).json();
  assert.equal(accepted.quotes[0].terms, old.terms);
  assert.equal(accepted.projects.length, 1);
  const cleared = await (await save('quote', {...accepted.quotes[0], terms: ''})).json();
  assert.equal(Object.hasOwn(cleared.quotes[0], 'terms'), false);
  assert.deepEqual(cleared.projects, accepted.projects);
  for (const terms of [null, {}, 'x'.repeat(2001)]) {
    assert.equal((await save('quote', {...cleared.quotes[0], terms})).status, 400);
  }
});

test('Aceptación inmediata, vínculo inmutable y reversión atómica ante errores en proyectos', async (t) => {
  const {db, save, read} = setup(t);
  const a = client(),
    b = client();
  await save('client', a);
  await save('client', b);
  const item = {...quote(a.id), status: 'accepted', terms: 'Entrega en dos semanas'};
  db.exec(
    "CREATE TRIGGER test_fail BEFORE INSERT ON hub_projects BEGIN SELECT RAISE(ABORT,'fail'); END",
  );
  assert.equal((await save('quote', item)).status, 503);
  assert.deepEqual((await read()).quotes, []);
  assert.equal(db.prepare('SELECT count(*) AS count FROM hub_quote_terms').get().count, 0);
  db.exec('DROP TRIGGER test_fail');
  const result = await (await save('quote', item)).json();
  const p = result.projects[0];
  assert.equal(p.quoteId, item.id);
  for (const [kind, update] of [
    ['quote', {...result.quotes[0], clientId: b.id}],
    ['project', {...p, clientId: b.id}],
    ['project', {...p, quoteId: ''}],
    ['project', {...p, quoteId: randomUUID()}],
  ]) {
    const res = await save(kind, update);
    assert.equal(res.status, 409);
    assert.deepEqual(await res.json(), {error: 'linked'});
  }
  assert.deepEqual(await read(), result);
});

test('Proyectos manuales independientes, reasignación y validación de fechas, tareas y repositorios', async (t) => {
  const {save, read} = setup(t);
  const a = client(),
    b = client();
  await save('client', a);
  await save('client', b);
  const base = project(a.id);
  for (const extra of [
    {title: ''},
    {title: 'x'.repeat(141)},
    {advisor: '1'},
    {status: 'closed'},
    {due: '2026-02-29'},
    {clientId: randomUUID()},
    {quoteId: randomUUID()},
    {quoteId: null},
    {repo: '../otro'},
    {repo: 'http://example.org'},
    {repo: 'x'.repeat(101)},
    {repo: '..'},
    {repo: 12},
    {tasks: [null]},
    {tasks: [{title: '', done: false}]},
    {tasks: [{title: 'a', done: 1}]},
    {tasks: [{title: 'x'.repeat(201), done: false}]},
    {tasks: Array(51).fill({title: 'a', done: false})},
  ])
    assert.equal((await save('project', {...base, ...extra})).status, 400, JSON.stringify(extra));
  const tasks = Array(50).fill({title: 'a'.repeat(200), done: false, ignored: 'dato'});
  const res = await (await save('project', {...base, tasks, createdAt: 'falso'})).json();
  const p = res.projects[0];
  assert.equal(p.quoteId, '');
  assert.equal(p.tasks.length, 50);
  assert.equal(p.tasks[0].ignored, undefined);
  assert.equal(new Date(p.createdAt).toISOString(), p.createdAt);
  assert.equal((await save('project', base)).status, 409);
  assert.equal((await save('project', {...p, clientId: b.id})).status, 200);
  assert.equal((await save('project', project(b.id))).status, 200);
  const {projects} = await read();
  assert.equal(projects.length, 2);
  assert.ok(projects.every((i) => i.clientId === b.id && i.quoteId === ''));
});

test('GitHub exige sesión, cabecera y rutas simples antes de efectuar cualquier consulta', async (t) => {
  const {gh, db} = setup(t);
  const mock = t.mock.method(globalThis, 'fetch', async () => {
    throw Error('unexpected');
  });
  for (const [headers, status] of [
    [{Cookie: ''}, 401],
    [{'X-Synpla-Hub': ''}, 403],
    [{Origin: 'https://example.org'}, 403],
    [{'Sec-Fetch-Site': 'cross-site'}, 403],
  ])
    assert.equal((await gh('', headers)).status, status);
  assert.equal((await gh('', {}, 'POST')).status, 405);
  for (const query of [
    '?a=b',
    '?repo=',
    '?repo=..',
    '?repo=.',
    '?repo=..%2Fprivate',
    '?repo=app%3Fa',
    '?repo=%252Ffoo',
    '?repo=abc&repo=def',
    '?repo=abc&x=1',
    '?repo=' + 'x'.repeat(101),
  ]) {
    assert.equal((await gh(query)).status, 400, query);
  }
  db.exec('UPDATE hub_accounts SET revoked=1');
  assert.equal((await gh('?repo=app')).status, 401);
  assert.equal(mock.mock.callCount(), 0);
});

test('GitHub limita los datos públicos, omite credenciales y comprueba la sesión incluso con caché', async (t) => {
  const {gh} = setup(t);
  const cache = new Map();
  const previous = globalThis.caches;
  t.after(() => {
    if (previous === undefined) delete globalThis.caches;
    else globalThis.caches = previous;
  });
  globalThis.caches = {
    open: async () => ({
      match: async (req) => cache.get(req.url)?.clone(),
      put: async (req, res) => {
        cache.set(req.url, res);
      },
    }),
  };
  const iso = '2026-01-11T00:00:00Z';
  const sha = 'a'.repeat(40);
  const mock = t.mock.method(globalThis, 'fetch', async (address) => {
    const path = new URL(address).pathname;
    if (path === '/orgs/SynPla-Org/repos')
      return Response.json([
        {
          private: false,
          name: 'app',
          owner: {login: 'SynPla-Org'},
          default_branch: 'main',
          pushed_at: iso,
        },
        {private: true, name: 'internal'},
        {private: false, name: 'elsewhere', owner: {login: 'another'}},
      ]);
    if (path === '/repos/SynPla-Org/app/commits')
      return Response.json([
        {
          sha,
          author: {email: 'private@example.org'},
          commit: {message: 'Cambio\nFirma privada', author: {name: 'Otra persona', date: iso}},
        },
      ]);
    if (path === '/repos/SynPla-Org/app/pulls')
      return Response.json([
        {number: 42, title: 'Revisar test@example.org', body: 'contenido privado'},
      ]);
    if (path === '/repos/SynPla-Org/app/actions/runs')
      return Response.json({
        workflow_runs: [
          {
            id: 7,
            name: 'Publicar',
            status: 'in_progress',
            conclusion: null,
            actor: {login: 'test'},
          },
        ],
      });
    throw Error('unexpected');
  });
  const list = await gh();
  assert.match(list.headers.get('Cache-Control'), /no-store/);
  assert.deepEqual(await list.json(), {repos: [{name: 'app', branch: 'main', pushedAt: iso}]});
  const activity = await gh('?repo=app');
  assert.deepEqual(await activity.json(), {
    commits: [{sha, message: 'Cambio', date: iso}],
    pulls: [{number: 42, title: 'Revisar …'}],
    runs: [{id: 7, name: 'Publicar', status: 'in_progress', conclusion: null}],
  });
  assert.equal((await gh('?repo=app', {Cookie: ''})).status, 401);
  assert.equal((await gh('?repo=APP')).status, 200);
  assert.equal(mock.mock.callCount(), 4);
  for (const call of mock.mock.calls) {
    const [url, options] = call.arguments;
    assert.equal(new URL(url).origin, 'https://api.github.com');
    assert.equal(options.method, 'GET');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    assert.equal(new Headers(options.headers).has('Cookie'), false);
    assert.equal(new Headers(options.headers).has('Authorization'), false);
  }
  for (const res of cache.values()) {
    assert.match(res.headers.get('Cache-Control'), /max-age=120/);
    assert.doesNotMatch(await res.text(), /example\.org|internal|private|Firma privada/);
  }
});

test('GitHub distingue repositorios faltantes, repositorios vacíos y fallos del proveedor', async (t) => {
  const {gh} = setup(t);
  const mock = t.mock.method(globalThis, 'fetch', async () => new Response('nada', {status: 404}));
  assert.equal((await gh('?repo=private')).status, 404);
  assert.equal(mock.mock.callCount(), 1);
  mock.mock.mockImplementation(
    async (url) => new Response(null, {status: url.includes('/commits') ? 409 : 404}),
  );
  assert.deepEqual(await (await gh('?repo=empty')).json(), {commits: [], pulls: [], runs: []});
  for (const status of [403, 429]) {
    mock.mock.mockImplementation(
      async () =>
        new Response(null, {status, headers: status === 403 ? {'X-RateLimit-Remaining': '0'} : {}}),
    );
    const res = await gh('?repo=app');
    assert.equal(res.status, 429);
    assert.deepEqual(await res.json(), {error: 'rate_limit'});
  }
  for (const failure of [
    async () => new Response('rate limit', {status: 403}),
    async () => new Response('bad json'),
    async () => {
      throw Error('timeout');
    },
  ]) {
    mock.mock.mockImplementation(failure);
    const res = await gh();
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), {error: 'unavailable'});
  }
});
