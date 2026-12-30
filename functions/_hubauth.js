import {createRemoteJWKSet, jwtVerify} from 'jose';
import {readJSON} from './_hubdata.js';
import {configuration, validEmail} from './_hubaccounts.js';
import {batch} from './_schema.js';

const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const sessionCookie = '__Host-synpla-hub';
const nonceCookie = '__Host-synpla-nonce';
// Preferencia de medición legible por el portafolio. No contiene identidad ni da acceso al Hub.
const teamMarker = '__Host-synpla-team=1';
const teamCookie = teamMarker + '; Max-Age=31536000; Path=/; Secure; SameSite=Strict';
const minute = 60000;
const challengeTTL = 15 * minute;
const sessionTTL = 12 * 60 * minute;
const invitationTTL = 72 * 60 * minute;

function cookie(request, name) {
  const pair = (request.headers.get('Cookie') || '')
    .split(';')
    .map((s) => s.trim())
    .find((s) => s.startsWith(name + '='));
  const value = pair?.slice(name.length + 1);
  return value && /^[a-f0-9]{64}$/.test(value) ? value : null;
}

// Para sesiones anteriores a la marca basta la presencia de la cookie. Las rutas
// públicas no consultan ni revelan si una sesión existe, caducó o fue revocada.
export function excludeTeamVisit(request) {
  return (
    (request.headers.get('Cookie') || '').split(';').some((pair) => pair.trim() === teamMarker) ||
    !!cookie(request, sessionCookie)
  );
}

const serialize = (name, value, ttl) =>
  name + '=' + value + '; Max-Age=' + ttl / 1000 + '; Path=/; Secure; HttpOnly; SameSite=Strict';
const hex = (bytes) => Array.from(bytes, (v) => v.toString(16).padStart(2, '0')).join('');
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const hash = async (value) =>
  hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))));

function json(status, body, cookies = []) {
  const headers = new Headers({
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  for (const value of cookies) headers.append('Set-Cookie', value);
  return Response.json(body, {status, headers});
}
const denied = () => json(403, {error: 'forbidden'});
const limited = () => json(429, {error: 'limit'});
const conflict = () => json(409, {error: 'conflict'});

async function prepare(db) {
  const now = Date.now();
  await batch(db, [
    ...['hub_challenges', 'hub_limits', 'hub_requests', 'hub_sessions'].map((table) =>
      db.prepare('DELETE FROM ' + table + ' WHERE expires<=?').bind(now),
    ),
  ]);
}

async function permit(ctx, action, limit) {
  const source = ctx.request.headers.get('CF-Connecting-IP') || 'unknown';
  const key = await hash(action + ':' + source);
  const now = Date.now();
  return !!(await ctx.env.WA_DB.prepare(
    'INSERT INTO hub_limits(bucket,attempts,expires) VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE SET ' +
      'attempts=CASE WHEN expires<=? THEN 1 ELSE attempts+1 END, ' +
      'expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END ' +
      'WHERE attempts<? OR expires<=? RETURNING attempts',
  )
    .bind(key, now + challengeTTL, now, now, limit, now)
    .first());
}

function publicUser({advisor, email}) {
  return {advisor, email, name: advisor === 1 ? 'Darío' : 'Ian'};
}

export async function requireHubUser({env, request}) {
  const token = cookie(request, sessionCookie);
  const config = configuration(env);
  if (!token || !config) return null;
  const account = await env.WA_DB.prepare(
    'SELECT a.advisor,a.email FROM hub_sessions s JOIN hub_accounts a ON a.subject=s.subject ' +
      'WHERE s.hash=? AND s.expires>? AND a.revoked=0',
  )
    .bind(await hash(token), Date.now())
    .first();
  if (!account) return null;
  const expected = config.emails[account.advisor];
  if (
    (expected !== null && expected !== account.email) ||
    (account.advisor === 0 && account.email === config.emails[1])
  )
    return null;
  return publicUser(account);
}

async function profile(db, user) {
  if (user.advisor !== 1) return {user};
  const partner = await db
    .prepare('SELECT email FROM hub_accounts WHERE advisor=0 AND revoked=0')
    .first();
  const requests = partner
    ? []
    : (
        await db
          .prepare('SELECT id,email FROM hub_requests WHERE expires>? ORDER BY expires DESC')
          .bind(Date.now())
          .all()
      ).results;
  return {user, partner: partner?.email ?? null, requests};
}

async function start(ctx, config) {
  const db = ctx.env.WA_DB;
  await prepare(db);
  const user = await requireHubUser(ctx);
  if (user)
    return json(200, {...(await profile(db, user)), clientId: config.clientId, nonce: ''}, [
      teamCookie,
    ]);
  const previous = cookie(ctx.request, nonceCookie);
  if (previous) {
    const nonce = await hash(previous);
    const valid = await db
      .prepare('SELECT nonce FROM hub_challenges WHERE nonce=? AND expires>?')
      .bind(nonce, Date.now() + minute)
      .first();
    if (valid) return json(200, {user: null, clientId: config.clientId, nonce});
  }
  if (!(await permit(ctx, 'challenge', 40))) return limited();
  const secret = random();
  const nonce = await hash(secret);
  await db
    .prepare('INSERT INTO hub_challenges(nonce,expires) VALUES (?,?)')
    .bind(nonce, Date.now() + challengeTTL)
    .run();
  return json(200, {user: null, clientId: config.clientId, nonce}, [
    serialize(nonceCookie, secret, challengeTTL),
  ]);
}

// El correo sirve para la invitación. Al aprobar vinculamos el "sub" inmutable de Google.
async function identity(credential, nonce, clientId) {
  try {
    const {payload: p} = await jwtVerify(credential, googleKeys, {
      algorithms: ['RS256'],
      issuer: ['https://accounts.google.com', 'accounts.google.com'],
      audience: clientId,
      maxTokenAge: '15m',
      requiredClaims: ['iat', 'exp', 'sub', 'nonce', 'email', 'email_verified'],
    });
    if (
      p.aud !== clientId ||
      (p.azp !== undefined && p.azp !== clientId) ||
      p.nonce !== nonce ||
      p.email_verified !== true ||
      !validEmail(p.email) ||
      typeof p.sub !== 'string' ||
      !/^[!-~]{1,255}$/.test(p.sub)
    )
      return null;
    return {email: p.email.toLowerCase(), subject: p.sub};
  } catch {
    return null;
  }
}

async function invite(ctx, {email, subject}, nonce, requestAccess) {
  const db = ctx.env.WA_DB;
  const now = Date.now();
  const unavailable = await db
    .prepare('SELECT 1 FROM hub_accounts WHERE revoked=0 AND (advisor=0 OR email=? OR subject=?)')
    .bind(email, subject)
    .first();
  if (unavailable) return denied();
  const pending = await db
    .prepare('SELECT 1 FROM hub_requests WHERE email=? AND subject=? AND expires>?')
    .bind(email, subject, now)
    .first();
  if (pending) return json(403, {error: 'pending', email});
  if (requestAccess !== true) return json(403, {error: 'not_invited', email, requestable: true});
  if (!(await permit(ctx, 'invitation', 3))) return limited();
  const [insert] = await db.batch([
    db
      .prepare(
        'INSERT OR IGNORE INTO hub_requests(id,email,subject,expires) ' +
          'SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM hub_challenges WHERE nonce=? AND expires>?) ' +
          'AND NOT EXISTS(SELECT 1 FROM hub_accounts WHERE advisor=0 AND revoked=0) ' +
          'AND (SELECT COUNT(*) FROM hub_requests)<20 RETURNING id',
      )
      .bind(crypto.randomUUID(), email, subject, now + invitationTTL, nonce, now),
    db.prepare('DELETE FROM hub_challenges WHERE nonce=?').bind(nonce),
  ]);
  if (!insert.results.length) return conflict();
  return json(202, {pending: true}, [serialize(nonceCookie, '', 0)]);
}

async function signIn(ctx, config, body) {
  const db = ctx.env.WA_DB;
  const secret = cookie(ctx.request, nonceCookie);
  if (!secret || typeof body.credential !== 'string') return denied();
  const nonce = await hash(secret);
  if (
    !(await db
      .prepare('SELECT 1 FROM hub_challenges WHERE nonce=? AND expires>?')
      .bind(nonce, Date.now())
      .first())
  )
    return denied();
  if (!(await permit(ctx, 'login', 30))) return limited();
  const id = await identity(body.credential, nonce, config.clientId);
  if (!id) return denied();

  const {email, subject} = id;
  const slot = config.emails.indexOf(email);
  if (slot < 0) {
    if (config.emails[0] !== null) return denied();
    const approved = await db
      .prepare('SELECT 1 FROM hub_accounts WHERE advisor=0 AND email=? AND subject=? AND revoked=0')
      .bind(email, subject)
      .first();
    if (!approved) return invite(ctx, id, nonce, body.requestAccess);
  }
  const token = random();
  const now = Date.now();
  const advisor = slot < 0 ? 0 : slot;
  const writes = [];
  if (slot >= 0)
    writes.push(
      db
        .prepare(
          'INSERT OR IGNORE INTO hub_accounts(advisor,email,subject) SELECT ?,?,? ' +
            'WHERE EXISTS (SELECT 1 FROM hub_challenges WHERE nonce=? AND expires>?)',
        )
        .bind(advisor, email, subject, nonce, now),
    );
  // La comprobación y consumo del desafío son atómicos, incluso con dos envíos simultáneos.
  writes.push(
    db
      .prepare(
        'INSERT INTO hub_sessions(hash,subject,expires) ' +
          'SELECT ?,subject,? FROM hub_accounts WHERE advisor=? AND email=? AND subject=? AND revoked=0 ' +
          'AND EXISTS(SELECT 1 FROM hub_challenges WHERE nonce=? AND expires>?) RETURNING subject',
      )
      .bind(await hash(token), now + sessionTTL, advisor, email, subject, nonce, now),
    db.prepare('DELETE FROM hub_challenges WHERE nonce=?').bind(nonce),
  );
  const result = await db.batch(writes);
  if (!result.at(-2).results.length) return denied();
  return json(200, await profile(db, publicUser({advisor, email})), [
    serialize(sessionCookie, token, sessionTTL),
    serialize(nonceCookie, '', 0),
    teamCookie,
  ]);
}

async function manage(ctx, {action, id}, config) {
  const user = await requireHubUser(ctx);
  if (user?.advisor !== 1) return denied();
  const db = ctx.env.WA_DB;
  if (typeof id !== 'string' || !id || id.length > 254) return json(400, {error: 'invalid'});
  const ok = (row) => (row ? json(200, {ok: true}) : conflict());
  if (action === 'decline') {
    return ok(
      await db.prepare('DELETE FROM hub_requests WHERE id=? RETURNING id').bind(id).first(),
    );
  }
  if (action === 'revoke') {
    const results = await db.batch([
      db
        .prepare(
          'DELETE FROM hub_sessions WHERE subject IN (SELECT subject FROM hub_accounts WHERE advisor=0 AND email=?)',
        )
        .bind(id),
      db
        .prepare(
          'UPDATE hub_accounts SET revoked=1 WHERE advisor=0 AND email=? AND revoked=0 RETURNING advisor',
        )
        .bind(id),
    ]);
    return ok(results[1].results[0]);
  }
  if (action !== 'approve' || config.emails[0] !== null) return json(400, {error: 'invalid'});
  const [approved] = await db.batch([
    db
      .prepare(
        'INSERT INTO hub_accounts(advisor,email,subject) ' +
          'SELECT 0,email,subject FROM hub_requests r WHERE id=? AND expires>? AND email<>? ' +
          'AND NOT EXISTS(SELECT 1 FROM hub_accounts a WHERE a.advisor=1 AND a.subject=r.subject) ' +
          'ON CONFLICT(advisor) DO UPDATE SET email=excluded.email,subject=excluded.subject,revoked=0 ' +
          'WHERE revoked=1 RETURNING email',
      )
      .bind(id, Date.now(), config.emails[1]),
    db.prepare(
      'DELETE FROM hub_requests WHERE EXISTS(SELECT 1 FROM hub_accounts WHERE advisor=0 AND revoked=0)',
    ),
  ]);
  return ok(approved.results[0]);
}

async function signOut(ctx) {
  const token = cookie(ctx.request, sessionCookie);
  const nonce = cookie(ctx.request, nonceCookie);
  const db = ctx.env.WA_DB;
  if (token)
    await db
      .prepare('DELETE FROM hub_sessions WHERE hash=?')
      .bind(await hash(token))
      .run();
  if (nonce)
    await db
      .prepare('DELETE FROM hub_challenges WHERE nonce=?')
      .bind(await hash(nonce))
      .run();
  return json(200, {ok: true}, [serialize(sessionCookie, '', 0), serialize(nonceCookie, '', 0)]);
}

export async function hubAuth(ctx) {
  const {request, env} = ctx;
  const method = request.method;
  if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(method)) return json(405, {error: 'method'});
  const origin = request.headers.get('Origin');
  if ((origin !== null || method !== 'GET') && origin !== new URL(request.url).origin)
    return denied();
  if (method !== 'GET' && request.headers.get('X-Synpla-Hub') !== '1') return denied();
  if (request.headers.get('Sec-Fetch-Site') === 'cross-site') return denied();
  const config = configuration(env);
  if (!config) return json(503, {error: 'unavailable'});
  try {
    if (method === 'GET') return await start(ctx, config);
    if (method === 'DELETE') return await signOut(ctx);
    const {body, error} = await readJSON(request, 16 * 1024);
    if (error) return error;
    if (!body || typeof body !== 'object' || Array.isArray(body))
      return json(400, {error: 'invalid'});
    if (method === 'PATCH') return await manage(ctx, body, config);
    return await signIn(ctx, config, body);
  } catch {
    return json(503, {error: 'unavailable'});
  }
}
