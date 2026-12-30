import {checkRequest, reply} from '../_contact.js';
import {readJSON} from '../_hubdata.js';
import {excludeTeamVisit} from '../_hubauth.js';
import {maxBytes, parseVisit, saveVisit} from '../_analytics.js';

export async function onRequest({request, env}) {
  const error = checkRequest(request);
  if (error) return error;
  if (request.headers.get('Sec-Fetch-Site') === 'cross-site') return reply(403, {error: 'origin'});
  const input = await readJSON(request, maxBytes);
  if (input.error) return input.error;
  const visit = parseVisit(input.body);
  if (!visit) return reply(400, {error: 'invalid'});
  try {
    if (!excludeTeamVisit(request) && !(await saveVisit(env.WA_DB, visit, Date.now())))
      return reply(429, {error: 'limit'}, {'Retry-After': '60'});
    return reply(200, {ok: true});
  } catch {
    return reply(503, {error: 'unavailable'});
  }
}
