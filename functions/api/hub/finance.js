import {reply} from '../../_contact.js';
import {requireHubUser} from '../../_hubauth.js';
import {readJSON} from '../../_hubdata.js';
import {financeChange, financeData} from '../../_finance.js';

export async function onRequest(ctx) {
  const {request, env} = ctx;
  const write = request.method === 'POST';
  if (!write && request.method !== 'GET')
    return reply(405, {error: 'method'}, {Allow: 'GET, POST'});
  const origin = request.headers.get('Origin');
  if (
    request.headers.get('X-Synpla-Hub') !== '1' ||
    request.headers.get('Sec-Fetch-Site') === 'cross-site' ||
    ((origin !== null || write) && origin !== new URL(request.url).origin)
  ) {
    return reply(403, {error: 'origin'});
  }
  try {
    const user = await requireHubUser(ctx);
    if (!user) return reply(401, {error: 'unauthorized'});
    const now = Date.now();
    let change;
    if (write) {
      const {body, error} = await readJSON(request, 4096);
      if (error) return error;
      change = financeChange(body, now);
      if (!change) return reply(400, {error: 'invalid'});
    }
    return await financeData(env.WA_DB, change, user.advisor, now);
  } catch {
    return reply(503, {error: 'unavailable'});
  }
}
