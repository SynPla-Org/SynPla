import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {exportJWK, generateKeyPair, SignJWT} from 'jose';
import {onRequest} from '../functions/api/hub/auth.js';
import {requireHubUser, requireStaffUser} from '../functions/_hubauth.js';
import {onRequest as data} from '../functions/api/hub/data.js';
import {onRequest as finance} from '../functions/api/hub/finance.js';
import {onRequest as analytics} from '../functions/api/hub/analitica.js';
import {onRequest as github} from '../functions/api/hub/github.js';
import {onRequest as mail} from '../functions/api/hub/mail.js';

const origin = 'https://synpla.pages.dev';
const clientId = '123-hub.apps.googleusercontent.com';
const owner = 'owner@example.org';
const guest = 'invited@example.org';
const keys = await generateKeyPair('RS256');
const jwk = {...(await exportJWK(keys.publicKey)), kid: 'local-test', alg: 'RS256', use: 'sig'};

function fixture(t, allow = [null, owner]) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  function prepare(sql, args = []) {
    return {
      bind: (...values) => prepare(sql, values),
      first: async () => db.prepare(sql).get(...args),
      run: async () => db.prepare(sql).run(...args),
      all: () => ({results: db.prepare(sql).all(...args)}),
    };
  }
  const env = {
    HUB_USERS: JSON.stringify(allow),
    HUB_GOOGLE_CLIENT_ID: clientId,
    WA_DB: {
      prepare,
      async batch(statements) {
        db.exec('BEGIN');
        try {
          const result = statements.map((s) => s.all());
          db.exec('COMMIT');
          return result;
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      },
    },
  };
  t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(String(url), 'https://www.googleapis.com/oauth2/v3/certs');
    return Response.json({keys: [jwk]});
  });
  const ctx = (method = 'GET', cookie = '', body, headers = {}) => ({
    env,
    request: new Request(origin + '/api/hub/auth', {
      method,
      headers: {
        Origin: origin,
        'Content-Type': 'application/json',
        'X-Synpla-Hub': '1',
        Cookie: cookie,
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  });
  const call = (...args) => onRequest(ctx(...args));
  const browser = async () => {
    const response = await call();
    assert.equal(response.status, 200);
    assert.match(response.headers.get('Cache-Control'), /no-store/);
    const body = await response.json();
    assert.deepEqual(Object.keys(body).sort(), ['clientId', 'nonce', 'user']);
    assert.equal(body.user, null);
    assert.equal(body.clientId, clientId);
    const cookie = getCookie(response, 'nonce');
    assert.ok(!cookie.includes(body.nonce));
    const token = (email = owner, claims = {}, key = keys.privateKey) => {
      const now = Math.floor(Date.now() / 1000);
      return new SignJWT({
        sub: 'test-' + email,
        iss: 'https://accounts.google.com',
        aud: clientId,
        exp: now + 3600,
        iat: now,
        email,
        email_verified: true,
        nonce: body.nonce,
        ...claims,
      })
        .setProtectedHeader({alg: 'RS256', kid: 'local-test'})
        .sign(key);
    };
    const login = (credential, requestAccess = false, staff) =>
      call('POST', cookie, {credential, requestAccess, staff});
    return {token, login, cookie};
  };
  const session = async (email = owner) => {
    const browser1 = await browser();
    const res = await browser1.login(await browser1.token(email));
    assert.equal(res.status, 200);
    return getCookie(res, 'hub');
  };
  const access = async (email, staff = false) => {
    const user = await browser();
    const credential = await user.token(email);
    const req = await user.login(credential, true, staff);
    assert.equal(req.status, 202);
    assert.doesNotMatch(req.headers.get('Set-Cookie'), /__Host-synpla-team=/);
    assert.deepEqual(await req.json(), {pending: true});
    assert.equal(
      db.prepare('SELECT COUNT(*) AS count FROM hub_sessions WHERE subject=?').get('test-' + email)
        .count,
      0,
    );
    const table = staff ? 'hub_staff_requests' : 'hub_requests';
    return db.prepare('SELECT id FROM ' + table + ' WHERE email=?').get(email).id;
  };
  return {env, db, call, ctx, browser, session, access};
}

function getCookie(response, name) {
  const value = response.headers
    .getSetCookie()
    .find((v) => v.startsWith('__Host-synpla-' + name + '='));
  assert.match(value, /; Path=\/; Secure; HttpOnly; SameSite=Strict/);
  assert.doesNotMatch(value, /Domain=/i);
  return value.split(';')[0];
}

test('Cada cuenta aprobada activa y renueva la exclusión del navegador, que persiste sin dar acceso', async (t) => {
  const {call, ctx, browser} = fixture(t, [guest, owner]);
  const marker = '__Host-synpla-team=1';
  const expected = [marker + '; Max-Age=31536000; Path=/; Secure; SameSite=Strict'];
  const marks = (res) =>
    res.headers.getSetCookie().filter((v) => v.startsWith('__Host-synpla-team='));
  assert.equal(await requireHubUser(ctx('GET', marker)), null);
  assert.deepEqual(marks(await call('GET', marker)), []);
  for (const email of [guest, owner]) {
    const b = await browser();
    const response = await b.login(await b.token(email));
    const session = getCookie(response, 'hub');
    assert.deepEqual(marks(response), expected);
    assert.deepEqual(marks(await call('GET', session)), expected);
    const cookies = session + '; ' + marker;
    const out = await call('DELETE', cookies);
    assert.equal(out.status, 200);
    assert.deepEqual(marks(out), []);
    assert.equal(await requireHubUser(ctx('GET', cookies)), null);
  }
});

test('Vincula el correo a Google, guarda solo el hash y revoca al cerrar sesión', async (t) => {
  const {call, ctx, db, browser, env} = fixture(t);
  const login = await browser();
  const credential = await login.token(owner, {iss: 'accounts.google.com'});
  const response = await login.login(credential);
  assert.equal(response.status, 200);
  const user = {name: 'Darío', advisor: 1, email: owner};
  assert.deepEqual(await response.json(), {
    user,
    partner: null,
    requests: [],
    staff: [],
    staffRequests: [],
  });
  const cookie = getCookie(response, 'hub');
  assert.match(response.headers.get('Set-Cookie'), /Max-Age=43200/);
  assert.notEqual(db.prepare('SELECT hash FROM hub_sessions').get().hash, cookie.split('=')[1]);
  assert.equal((await login.login(credential)).status, 403);
  assert.deepEqual(await requireHubUser(ctx('GET', cookie)), user);
  assert.deepEqual(await (await call('GET', cookie)).json(), {
    user,
    clientId,
    nonce: '',
    partner: null,
    requests: [],
    staff: [],
    staffRequests: [],
  });
  env.HUB_USERS = JSON.stringify([null, 'changed@example.org']);
  assert.equal(await requireHubUser(ctx('GET', cookie)), null);
  env.HUB_USERS = JSON.stringify([null, owner]);
  assert.equal((await call('DELETE', cookie)).status, 200);
  assert.equal(await requireHubUser(ctx('GET', cookie)), null);
  const next = await browser();
  assert.equal((await next.login(await next.token(owner, {sub: 'replacement'}))).status, 403);
});

test('Comprueba firma, emisor, audiencia, fecha, correo, sujeto y desafío de un solo uso', async (t) => {
  const {browser, call, db} = fixture(t);
  const a = await browser();
  const b = await browser();
  const credential = await a.token();
  assert.equal((await call('POST', '', {credential})).status, 403);
  assert.equal((await b.login(credential)).status, 403);
  assert.equal(
    (await a.login(await a.token(owner, {}, (await generateKeyPair('RS256')).privateKey))).status,
    403,
  );
  for (const change of [
    {iss: 'https://example.org'},
    {aud: 'other'},
    {aud: [clientId, 'other']},
    {azp: 'other'},
    {email_verified: false},
    {email_verified: 'true'},
    {sub: ''},
    {sub: undefined},
    {nonce: 'invalid'},
    {exp: 0},
    {exp: undefined},
    {iat: undefined},
    {iat: 1},
    {iat: Math.floor(Date.now() / 1000) + 3600},
  ])
    assert.equal((await a.login(await a.token(owner, change))).status, 403);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM hub_sessions').get().n, 0);
  assert.equal((await a.login(credential)).status, 200);
  assert.equal((await a.login(credential)).status, 403);
});

test('Solicitar acceso es voluntario y solo el propietario puede aprobar o revocar al socio', async (t) => {
  const {call, ctx, db, browser, session} = fixture(t);
  const first = await browser();
  const credential = await first.token(guest);
  const notInvited = await first.login(credential);
  assert.equal(notInvited.status, 403);
  assert.deepEqual(await notInvited.json(), {
    error: 'not_invited',
    requestable: true,
    staffOnly: false,
    email: guest,
  });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM hub_requests').get().n, 0);
  assert.equal((await first.login(credential, true)).status, 202);
  assert.equal(await requireHubUser(ctx('GET', first.cookie)), null);
  const pending = await browser();
  assert.deepEqual(await (await pending.login(await pending.token(guest))).json(), {
    error: 'pending',
    email: guest,
  });
  const admin = await session();
  const getProfile = async () => (await call('GET', admin)).json();
  const {requests} = await getProfile();
  assert.equal(requests.length, 1);
  const [{id, email}] = requests;
  assert.equal(email, guest);
  assert.equal((await call('PATCH', '', {action: 'approve', id})).status, 403);
  assert.equal((await call('PATCH', admin, {action: 'approve', id})).status, 200);
  assert.equal((await call('PATCH', admin, {action: 'approve', id})).status, 409);
  assert.equal((await getProfile()).partner, guest);
  const partner = await session(guest);
  const second = await session(guest);
  const partnerUser = {name: 'Ian', email: guest, advisor: 0};
  assert.deepEqual(await (await call('GET', partner)).json(), {
    user: partnerUser,
    clientId,
    nonce: '',
  });
  assert.equal((await call('PATCH', partner, {action: 'revoke', id: guest})).status, 403);
  assert.equal(
    (await call('PATCH', admin, {action: 'revoke', id: 'other@example.org'})).status,
    409,
  );
  const blocked = await browser();
  assert.equal((await blocked.login(await blocked.token(guest, {sub: 'another-sub'}))).status, 403);
  assert.equal((await blocked.login(await blocked.token('other@example.org'), true)).status, 403);
  assert.equal((await call('PATCH', admin, {action: 'revoke', id: guest})).status, 200);
  assert.equal(await requireHubUser(ctx('GET', partner)), null);
  assert.equal(await requireHubUser(ctx('GET', second)), null);
  assert.equal((await getProfile()).partner, null);
});

test('Declinar o caducar solicitudes impide que se aprueben más adelante', async (t) => {
  const {call, access, db, session, ctx} = fixture(t);
  const admin = await session();
  const id = await access(guest);
  assert.equal((await call('PATCH', admin, {action: 'decline', id})).status, 200);
  assert.equal((await call('PATCH', admin, {action: 'approve', id})).status, 409);
  const expired = await access(guest);
  db.prepare('UPDATE hub_requests SET expires=1').run();
  assert.equal((await call('PATCH', admin, {action: 'approve', id: expired})).status, 409);
  db.prepare('UPDATE hub_sessions SET expires=1').run();
  assert.equal(await requireHubUser(ctx('GET', admin)), null);
  assert.equal((await call('PATCH', admin, {action: 'decline', id: expired})).status, 403);
});

test('Requiere origen, cabecera y configuración válidos, limita el tamaño y los intentos', async (t) => {
  const {env, call, browser, db} = fixture(t);
  for (const method of ['POST', 'PATCH', 'DELETE']) {
    for (const override of [{Origin: ''}, {Origin: 'https://example.org'}, {'X-Synpla-Hub': ''}])
      assert.equal((await call(method, '', {}, override)).status, 403);
  }
  assert.equal((await call('POST', '', {credential: 'x'.repeat(17000)})).status, 413);
  assert.equal((await call('POST', '', {}, {'Content-Type': 'text/plain'})).status, 415);
  assert.equal((await call('PUT')).status, 405);
  const anon = await browser();
  db.prepare('UPDATE hub_challenges SET expires=1').run();
  assert.equal((await anon.login(await anon.token())).status, 403);
  const a = await browser();
  for (let i = 0; i < 30; i++) assert.equal((await a.login('invalid')).status, 403);
  assert.equal((await a.login('invalid')).status, 429);
  for (const config of [undefined, 'broken', [], [null, null], [owner, owner], ['wrong', owner]]) {
    env.HUB_USERS = JSON.stringify(config);
    assert.equal((await call()).status, 503);
  }
  env.HUB_USERS = JSON.stringify([null, owner]);
  env.HUB_GOOGLE_CLIENT_ID = '';
  assert.equal((await call()).status, 503);
});

test('Con los dos correos preconfigurados solo se admiten los dos sujetos vinculados', async (t) => {
  const {session, ctx, browser} = fixture(t, [guest, owner]);
  assert.equal((await requireHubUser(ctx('GET', await session(guest)))).advisor, 0);
  assert.equal((await requireHubUser(ctx('GET', await session(owner)))).advisor, 1);
  const other = await browser();
  assert.deepEqual(await (await other.login(await other.token('other@example.org'), true)).json(), {
    error: 'forbidden',
  });
});

const photo = 'photo@example.org';

test('Con el socio activo, Fotografía requiere petición expresa y aprobación del administrador', async (t) => {
  const {browser, call, db, session, ctx, access} = fixture(t);
  const admin = await session();
  const partnerId = await access(guest);
  assert.equal((await call('PATCH', admin, {action: 'approve', id: partnerId})).status, 200);
  const partner = await session(guest);
  const b = await browser();
  const credential = await b.token(photo);
  assert.deepEqual(await (await b.login(credential)).json(), {
    error: 'not_invited',
    email: photo,
    requestable: true,
    staffOnly: true,
  });
  assert.equal((await b.login(credential, true)).status, 403);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM hub_staff_requests').get().n, 0);
  const pending = await b.login(credential, true, true);
  assert.equal(pending.status, 202);
  assert.deepEqual(await pending.json(), {pending: true});
  assert.equal((await b.login(credential, true, true)).status, 403);
  const next = await browser();
  const jwt = await next.token(photo);
  assert.deepEqual(await (await next.login(jwt)).json(), {error: 'pending', email: photo});
  const profile = async () => (await call('GET', admin)).json();
  const before = await profile();
  assert.equal(before.partner, guest);
  assert.deepEqual(before.requests, []);
  const [{id}] = before.staffRequests;
  assert.deepEqual(before.staffRequests, [{id, email: photo}]);
  const change = {action: 'approveStaff', id, name: '  Artista  '};
  for (const cookie of ['', partner, b.cookie])
    assert.equal((await call('PATCH', cookie, change)).status, 403);
  for (const name of [null, '', '   ', 'a'.repeat(61), 'a\nb'])
    assert.equal((await call('PATCH', admin, {...change, name})).status, 400);
  const approvals = await Promise.all([call('PATCH', admin, change), call('PATCH', admin, change)]);
  assert.deepEqual(approvals.map((r) => r.status).sort(), [200, 409]);
  const after = await profile();
  const [{id: staffId}] = after.staff;
  assert.deepEqual(after.staffRequests, []);
  assert.deepEqual(after.staff, [{id: staffId, email: photo, name: 'Artista'}]);
  assert.notEqual(staffId, id);
  const signed = await Promise.all([next.login(jwt), next.login(jwt)]);
  assert.deepEqual(signed.map((r) => r.status).sort(), [200, 403]);
  const res = signed.find((r) => r.ok);
  const cookie = getCookie(res, 'hub');
  const user = {id: staffId, role: 'staff', name: 'Artista', email: photo};
  assert.deepEqual(await res.json(), {user});
  assert.match(res.headers.get('Set-Cookie'), /__Host-synpla-team=1/);
  assert.deepEqual(await requireStaffUser(ctx('GET', cookie)), user);
  assert.equal(await requireHubUser(ctx('GET', cookie)), null);
  assert.equal(await requireStaffUser(ctx('GET', partner)), null);
  const me = await call('GET', cookie);
  assert.deepEqual(await me.json(), {user, clientId, nonce: ''});
  assert.match(me.headers.get('Set-Cookie'), /__Host-synpla-team=1/);
  assert.notEqual(
    db.prepare('SELECT hash FROM hub_staff_sessions').get().hash,
    cookie.split('=')[1],
  );
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM hub_accounts').get().n, 2);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM hub_sessions').get().n, 2);
  for (const handler of [data, finance, analytics, github, mail]) {
    const response = await handler(ctx(handler === mail ? 'POST' : 'GET', cookie));
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), {error: 'unauthorized'});
  }
  for (const action of [
    'revokeStaff',
    'approveStaff',
    'declineStaff',
    'revoke',
    'approve',
    'decline',
  ])
    assert.equal((await call('PATCH', cookie, {action, id: staffId})).status, 403);
  assert.equal((await call('DELETE', cookie)).status, 200);
  assert.equal(await requireStaffUser(ctx('GET', cookie)), null);
  assert.equal((await requireHubUser(ctx('GET', partner))).advisor, 0);
});

test('Fotografía no hereda sesiones ni encargos tras una baja y una nueva aprobación', async (t) => {
  const {access, session, db, call, ctx, browser} = fixture(t, [guest, owner]);
  const b = await browser();
  assert.equal((await (await b.login(await b.token(photo))).json()).staffOnly, true);
  const admin = await session();
  async function register() {
    const id = await access(photo, true);
    assert.equal(
      (await call('PATCH', admin, {action: 'approveStaff', id, name: 'Artista'})).status,
      200,
    );
    const sessionCookie = await session(photo);
    return {sessionCookie, member: await requireStaffUser(ctx('GET', sessionCookie))};
  }
  const {member, sessionCookie} = await register();
  const another = await session(photo);
  db.prepare(
    "INSERT INTO hub_photo_assignments(id,staffId,title,brief,due,status) VALUES ('1',?,'Sesión','','','pending')",
  ).run(member.id);
  const changed = await browser();
  assert.equal((await changed.login(await changed.token(photo, {sub: 'replacement'}))).status, 403);
  assert.equal(
    (await changed.login(await changed.token(guest, {sub: 'test-' + photo}))).status,
    403,
  );
  const revoke = {action: 'revokeStaff', id: member.id};
  assert.equal((await call('PATCH', await session(guest), revoke)).status, 403);
  assert.equal((await call('PATCH', admin, revoke)).status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM hub_staff_sessions').get().n, 0);
  const replacement = await register();
  assert.notEqual(replacement.member.id, member.id);
  assert.equal(db.prepare('SELECT staffId FROM hub_photo_assignments').get().staffId, member.id);
  for (const old of [sessionCookie, another]) {
    assert.equal(await requireStaffUser(ctx('GET', old)), null);
    assert.equal(await requireHubUser(ctx('GET', old)), null);
  }
  db.exec('UPDATE hub_staff_sessions SET expires=1');
  assert.equal(await requireStaffUser(ctx('GET', replacement.sessionCookie)), null);
});

test('Las solicitudes de Fotografía caducan, se pueden rechazar y nunca se aprueban como socio', async (t) => {
  const {session, access, call, db} = fixture(t);
  const admin = await session();
  const request = (action, id) => call('PATCH', admin, {action, id, name: 'Artista'});
  const id = await access(photo, true);
  assert.equal((await request('approve', id)).status, 409);
  assert.equal((await request('declineStaff', id)).status, 200);
  assert.equal((await request('approveStaff', id)).status, 409);
  const stale = await access(photo, true);
  db.exec('UPDATE hub_staff_requests SET expires=1');
  assert.equal((await request('approveStaff', stale)).status, 409);
  const staffId = await access(photo, true);
  assert.equal((await request('approveStaff', staffId)).status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM hub_accounts').get().n, 1);
});

test('Aprobar al socio conserva las otras peticiones de Fotografía', async (t) => {
  const {session, access, call, browser, db} = fixture(t);
  const admin = await session();
  const id = await access(guest);
  const staffId = await access(photo, true);
  assert.equal(
    (await call('PATCH', admin, {action: 'approveStaff', id, name: 'Artista'})).status,
    409,
  );
  const b = await browser();
  assert.equal((await b.login(await b.token(photo), true)).status, 403);
  assert.equal((await call('PATCH', admin, {action: 'approve', id})).status, 200);
  assert.equal(
    (await call('PATCH', admin, {action: 'approveStaff', id: staffId, name: 'Artista'})).status,
    200,
  );
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM hub_staff').get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM hub_accounts').get().n, 2);
});

test('Dos inicios simultáneos no reutilizan el desafío y dos aprobaciones no crean un tercer usuario', async (t) => {
  const {browser, call, access, db} = fixture(t);
  const manager = await browser();
  const credential = await manager.token();
  const login = await Promise.all([manager.login(credential), manager.login(credential)]);
  assert.deepEqual(login.map((r) => r.status).sort(), [200, 403]);
  const admin = getCookie(
    login.find((r) => r.ok),
    'hub',
  );
  const first = await access(guest);
  const second = await access('another@example.org');
  const results = await Promise.all(
    [first, second].map((id) => call('PATCH', admin, {action: 'approve', id})),
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM hub_accounts').get().n, 2);
  const profile = await (await call('GET', admin)).json();
  assert.equal(profile.requests.length, 0);
  assert.equal((await call('PATCH', admin, {action: 'revoke', id: profile.partner})).status, 200);
  const replacement = await access('replacement@example.org');
  assert.equal((await call('PATCH', admin, {action: 'approve', id: replacement})).status, 200);
  assert.equal((await (await call('GET', admin)).json()).partner, 'replacement@example.org');
});
