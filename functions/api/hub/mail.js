import {reply} from '../../_contact.js';
import {requireHubUser} from '../../_hubauth.js';
import {readJSON} from '../../_hubdata.js';
import {mailConfiguration, postMail} from '../../_hubmail.js';

export async function onRequest(ctx) {
  const {request, env} = ctx;
  if (request.method !== 'POST') return reply(405, {error: 'method'}, {Allow: 'POST'});
  if (
    request.headers.get('Sec-Fetch-Site') === 'cross-site' ||
    request.headers.get('Origin') !== new URL(request.url).origin ||
    request.headers.get('X-Synpla-Hub') !== '1'
  )
    return reply(403, {error: 'origin'});
  try {
    const user = await requireHubUser(ctx);
    if (!user) return reply(401, {error: 'unauthorized'});
    if (user.advisor !== 1) return reply(403, {error: 'forbidden'});
    const {body, error} = await readJSON(request, 1024);
    if (error) return error;
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length)
      return reply(400, {error: 'invalid'});
    const config = mailConfiguration(env);
    if (!config || config.emails[1] !== user.email) return reply(503, {error: 'unavailable'});

    // Un solo cupo por administrador, compartido entre sesiones y direcciones IP.
    const created = Date.now();
    const permit = await env.WA_DB.prepare(
      `INSERT INTO hub_limits(bucket,attempts,expires)
      VALUES ('mail-test',1,?) ON CONFLICT(bucket) DO UPDATE SET expires=excluded.expires
      WHERE expires<=? RETURNING expires`,
    )
      .bind(created + 600000, created)
      .first();
    if (!permit) return reply(429, {error: 'limit'}, {'Retry-After': '600'});
    const sent = await postMail(
      config,
      {
        id: crypto.randomUUID(),
        owner: user.email,
        service: 'Sistema empresarial',
        advisor: 1,
        created,
      },
      true,
    );
    return sent ? reply(200, {ok: true}) : reply(502, {error: 'unconfirmed'});
  } catch {
    return reply(503, {error: 'unavailable'});
  }
}
