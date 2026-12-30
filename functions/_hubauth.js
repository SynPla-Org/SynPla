import {createRemoteJWKSet, jwtVerify} from 'jose';
import {readJSON} from './_hubdata.js';
import {configuration, validEmail} from './_hubaccounts.js';
import {batch, ensureSchema} from './_schema.js';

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
    ...[
      'hub_challenges',
      'hub_limits',
      'hub_requests',
      'hub_sessions',
      'hub_staff_requests',
      'hub_staff_sessions',
    ].map((table) => db.prepare('DELETE FROM ' + table + ' WHERE expires<=?').bind(now)),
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

// Las rutas de negocio siguen exigiendo requireHubUser. Una sesión de Fotografía
// nunca aparece en hub_sessions, aunque ambas usen la misma cookie del navegador.
export async function requireStaffUser({env, request}) {
  const token = cookie(request, sessionCookie);
  const config = configuration(env);
  if (!token || !config) return null;
  const member = await env.WA_DB.prepare(
    'SELECT a.id,a.email,a.name FROM hub_staff_sessions s JOIN hub_staff a ON a.id=s.staffId ' +
      'WHERE s.hash=? AND s.expires>? AND a.revoked=0',
  )
    .bind(await hash(token), Date.now())
    .first();
  return member && !config.emails.includes(member.email) ? {role: 'staff', ...member} : null;
}

async function profile(db, user) {
  if (user.advisor !== 1) return {user};
  const now = Date.now();
  const [partners, requests, staff, staffRequests] = await db.batch([
    db.prepare('SELECT email FROM hub_accounts WHERE advisor=0 AND revoked=0'),
    db.prepare('SELECT id,email FROM hub_requests WHERE expires>? ORDER BY expires DESC').bind(now),
    db.prepare('SELECT id,name,email FROM hub_staff WHERE revoked=0 ORDER BY name,email'),
    db
      .prepare('SELECT id,email FROM hub_staff_requests WHERE expires>? ORDER BY expires DESC')
      .bind(now),
  ]);
  const partner = partners.results[0]?.email ?? null;
  return {
    user,
    partner,
    requests: partner ? [] : requests.results,
    staff: staff.results,
    staffRequests: staffRequests.results,
  };
}

async function start(ctx, config) {
  const db = ctx.env.WA_DB;
  await prepare(db);
  const user = (await requireHubUser(ctx)) ?? (await requireStaffUser(ctx));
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

async function invite(ctx, {email, subject}, nonce, body, configuredPartner) {
  const db = ctx.env.WA_DB;
  const now = Date.now();
  const {blocked, pending, partner} = await db
    .prepare(
      `SELECT
      EXISTS(SELECT 1 FROM hub_accounts WHERE revoked=0 AND (email=? OR subject=?)) AS blocked,
      EXISTS(SELECT 1 FROM hub_accounts WHERE revoked=0 AND advisor=0) AS partner,
      EXISTS(SELECT 1 FROM hub_requests WHERE email=? AND subject=? AND expires>?
        UNION ALL SELECT 1 FROM hub_staff_requests WHERE email=? AND subject=? AND expires>?) AS pending`,
    )
    .bind(email, subject, email, subject, now, email, subject, now)
    .first();
  if (blocked) return denied();
  if (pending) return json(403, {error: 'pending', email});
  const staffOnly = !!(configuredPartner || partner);
  if (body.requestAccess !== true)
    return json(403, {error: 'not_invited', email, requestable: true, staffOnly});
  const staff = body.staff === true;
  if (!staff && (staffOnly || (body.staff !== undefined && body.staff !== false))) return denied();
  if (!(await permit(ctx, 'invitation', 3))) return limited();
  // El tipo de solicitud queda fijado aquí. Una aprobación de socio no puede
  // consumir una petición de Fotografía ni viceversa, incluso con dos pestañas.
  const target = staff ? 'hub_staff_requests' : 'hub_requests';
  const other = staff ? 'hub_requests' : 'hub_staff_requests';
  const [insert] = await db.batch([
    db
      .prepare(
        `INSERT OR IGNORE INTO ${target}(id,email,subject,expires)
         SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM hub_challenges WHERE nonce=? AND expires>?)
         AND NOT EXISTS(SELECT 1 FROM hub_accounts WHERE revoked=0 AND (email=? OR subject=? OR (advisor=0 AND ?=0)))
         AND NOT EXISTS(SELECT 1 FROM hub_staff WHERE revoked=0 AND (email=? OR subject=?))
         AND NOT EXISTS(SELECT 1 FROM ${other} WHERE email=? OR subject=?)
         AND (SELECT COUNT(*) FROM ${target})<20 RETURNING id`,
      )
      .bind(
        crypto.randomUUID(),
        email,
        subject,
        now + invitationTTL,
        nonce,
        now,
        email,
        subject,
        Number(staff),
        email,
        subject,
        email,
        subject,
      ),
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
  const member = await db
    .prepare(
      'SELECT id,email,subject,name FROM hub_staff WHERE revoked=0 AND (email=? OR subject=?)',
    )
    .bind(email, subject)
    .first();
  if (member) {
    if (slot >= 0 || member.email !== email || member.subject !== subject) return denied();
  } else if (slot < 0) {
    const approved =
      config.emails[0] === null &&
      (await db
        .prepare(
          'SELECT 1 FROM hub_accounts WHERE advisor=0 AND email=? AND subject=? AND revoked=0',
        )
        .bind(email, subject)
        .first());
    if (!approved) return invite(ctx, id, nonce, body, config.emails[0]);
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
            'WHERE EXISTS (SELECT 1 FROM hub_challenges WHERE nonce=? AND expires>?) ' +
            'AND NOT EXISTS(SELECT 1 FROM hub_staff WHERE revoked=0 AND (email=? OR subject=?))',
        )
        .bind(advisor, email, subject, nonce, now, email, subject),
    );
  // La comprobación y consumo del desafío son atómicos, incluso con dos envíos simultáneos.
  writes.push(
    member
      ? db
          .prepare(
            `INSERT INTO hub_staff_sessions(hash,staffId,expires)
            SELECT ?,id,? FROM hub_staff WHERE id=? AND email=? AND subject=? AND revoked=0
            AND EXISTS(SELECT 1 FROM hub_challenges WHERE nonce=? AND expires>?) RETURNING staffId`,
          )
          .bind(await hash(token), now + sessionTTL, member.id, email, subject, nonce, now)
      : db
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
  const user = member
    ? {role: 'staff', id: member.id, name: member.name, email}
    : publicUser({advisor, email});
  return json(200, await profile(db, user), [
    serialize(sessionCookie, token, sessionTTL),
    serialize(nonceCookie, '', 0),
    teamCookie,
  ]);
}

async function manage(ctx, {action, id, name}, config) {
  const user = await requireHubUser(ctx);
  if (user?.advisor !== 1) return denied();
  const db = ctx.env.WA_DB;
  if (typeof id !== 'string' || !id || id.length > 254) return json(400, {error: 'invalid'});
  const ok = (row) => (row ? json(200, {ok: true}) : conflict());
  if (action === 'declineStaff') {
    return ok(
      await db.prepare('DELETE FROM hub_staff_requests WHERE id=? RETURNING id').bind(id).first(),
    );
  }
  if (action === 'approveStaff') {
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.trim().length > 60 ||
      /[\p{Cc}\p{Cf}]/u.test(name)
    )
      return json(400, {error: 'invalid'});
    const staffId = crypto.randomUUID();
    const [approved] = await db.batch([
      db
        .prepare(
          `INSERT OR IGNORE INTO hub_staff(id,email,subject,name)
          SELECT ?,email,subject,? FROM hub_staff_requests r
          WHERE id=? AND expires>? AND email NOT IN (?,?)
          AND NOT EXISTS(SELECT 1 FROM hub_accounts a WHERE a.revoked=0 AND (a.email=r.email OR a.subject=r.subject)) RETURNING id`,
        )
        .bind(staffId, name.trim(), id, Date.now(), config.emails[0] ?? '', config.emails[1]),
      db
        .prepare(
          'DELETE FROM hub_staff_requests WHERE id=? AND EXISTS(SELECT 1 FROM hub_staff WHERE id=?)',
        )
        .bind(id, staffId),
    ]);
    return ok(approved.results[0]);
  }
  if (action === 'revokeStaff') {
    const [revoked] = await db.batch([
      db
        .prepare(
          'UPDATE hub_staff SET revoked=1,email=NULL,subject=NULL WHERE id=? AND revoked=0 RETURNING id',
        )
        .bind(id),
      db.prepare('DELETE FROM hub_staff_sessions WHERE staffId=?').bind(id),
    ]);
    return ok(revoked.results[0]);
  }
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
          'AND NOT EXISTS(SELECT 1 FROM hub_staff a WHERE a.revoked=0 AND (a.email=r.email OR a.subject=r.subject)) ' +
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
  if (token) {
    const digest = await hash(token);
    await db.batch([
      db.prepare('DELETE FROM hub_sessions WHERE hash=?').bind(digest),
      db.prepare('DELETE FROM hub_staff_sessions WHERE hash=?').bind(digest),
    ]);
  }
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
    await ensureSchema(env.WA_DB);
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
