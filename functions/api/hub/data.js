import {reply} from '../../_contact.js';
import {requireHubUser} from '../../_hubauth.js';
import {dispatchCRM, hubData, readJSON, validateHubChange} from '../../_hubdata.js';
import {dispatchMail} from '../../_hubmail.js';
import {backupDaily} from '../../_digest.js';

export async function onRequest(ctx) {
  const {request, env} = ctx;
  const write = request.method === 'POST';
  if (!write && request.method !== 'GET')
    return reply(405, {error: 'method'}, {Allow: 'GET, POST'});
  const origin = request.headers.get('Origin');
  if (
    request.headers.get('Sec-Fetch-Site') === 'cross-site' ||
    ((origin !== null || write) && origin !== new URL(request.url).origin) ||
    (write && request.headers.get('X-Synpla-Hub') !== '1')
  ) {
    return reply(403, {error: 'origin'});
  }
  try {
    if (!(await requireHubUser(ctx))) return reply(401, {error: 'unauthorized'});
    let change;
    if (write) {
      const {body, error} = await readJSON(request, 32 * 1024);
      if (error) return error;
      change = validateHubChange(body ?? {});
      if (!change) return reply(400, {error: 'invalid'});
    }
    const response = await hubData(env.WA_DB, change);
    if (response.ok) await Promise.all([dispatchCRM(ctx), dispatchMail(ctx)]);
    if (!write && response.ok) backupDaily(ctx);
    return response;
  } catch {
    return reply(503, {error: 'unavailable'});
  }
}
