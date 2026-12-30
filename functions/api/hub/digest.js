import {createRemoteJWKSet, jwtVerify} from 'jose';
import {sendDaily} from '../../_digest.js';
import {reply} from '../../_contact.js';

const issuer = 'https://token.actions.githubusercontent.com';
const keys = createRemoteJWKSet(new URL(issuer + '/.well-known/jwks'));
const audience = 'https://synpla.pages.dev/api/hub/digest';
export function eventMode(claims) {
  if (
    claims.repository_id !== '1515711582' ||
    claims.repository_owner_id !== '374868613' ||
    claims.repository !== 'SynPla-Org/SynPla' ||
    claims.ref !== 'refs/heads/main' ||
    claims.workflow_ref !== 'SynPla-Org/SynPla/.github/workflows/digest.yml@refs/heads/main'
  )
    return;
  if (claims.event_name === 'schedule') return 'daily';
  if (claims.event_name === 'workflow_dispatch' && claims.actor_id === '187235237') return 'test';
}
export async function onRequest({request, env}) {
  if (request.method !== 'POST') return reply(405, {error: 'method'}, {Allow: 'POST'});
  const token = request.headers.get('Authorization')?.match(/^Bearer ([\w.-]{50,8192})$/)?.[1];
  const reject = () => reply(403, {error: 'forbidden'});
  if (!token || request.url !== audience) return reject();
  let mode;
  try {
    const {payload} = await jwtVerify(token, keys, {
      issuer,
      audience,
      algorithms: ['RS256'],
      maxTokenAge: '5m',
      requiredClaims: ['exp', 'iat'],
    });
    mode = eventMode(payload);
  } catch {
    return reject();
  }
  if (!mode) return reject();
  try {
    const result = await sendDaily(env, mode === 'test');
    if (['empty', 'already', 'sent'].includes(result)) return reply(200, {ok: true});
  } catch {}
  return reply(503, {error: 'unavailable'});
}
