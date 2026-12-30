import {reply} from '../../_contact.js';
import {requireHubUser} from '../../_hubauth.js';
import {report} from '../../_analytics.js';

export async function onRequest(ctx) {
  const {request, env} = ctx;
  if (request.method !== 'GET') return reply(405, {error: 'method'}, {Allow: 'GET'});
  const origin = request.headers.get('Origin');
  const url = new URL(request.url);
  if (
    request.headers.get('X-Synpla-Hub') !== '1' ||
    request.headers.get('Sec-Fetch-Site') === 'cross-site' ||
    (origin !== null && origin !== url.origin)
  )
    return reply(403, {error: 'origin'});
  try {
    if (!(await requireHubUser(ctx))) return reply(401, {error: 'unauthorized'});
    const days = url.searchParams.get('days');
    if ([...url.searchParams].length !== 1 || !['7', '30'].includes(days))
      return reply(400, {error: 'invalid'});
    return reply(200, await report(env.WA_DB, Number(days), Date.now()));
  } catch {
    return reply(503, {error: 'unavailable'});
  }
}
