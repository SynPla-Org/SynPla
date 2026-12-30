import {reply} from '../../_contact.js';
import {requireHubUser} from '../../_hubauth.js';
import {validRepo} from '../../_projects.js';

const org = 'SynPla-Org';
const pageSize = 5;
const missing = () => reply(404, {error: 'missing'});
const unavailable = () => reply(503, {error: 'unavailable'});
class RateLimit extends Error {}

// Solo se usa la primera línea pública. Omitimos firmas, cuerpo, autor y avatares.
const headline = (value) =>
  typeof value !== 'string'
    ? ''
    : value
        .split(/[\r\n]/, 1)[0]
        .replace(/https?:\/\/\S+|[\w.%+-]*@[\w.-]+|\+?\b\d(?:[ ()-]*\d){8,14}\b/gi, '…')
        .trim()
        .slice(0, 200);
const date = (value) =>
  typeof value === 'string' &&
  /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(value) &&
  Number.isFinite(Date.parse(value))
    ? value
    : '';
const state = (value) => (typeof value === 'string' && /^[a-z_]{1,32}$/.test(value) ? value : null);
const rows = (value) => {
  if (!Array.isArray(value)) throw Error('format');
  return value;
};

async function github(path, signal, emptyStatus) {
  const response = await fetch('https://api.github.com' + path, {
    method: 'GET',
    redirect: 'error',
    credentials: 'omit',
    signal,
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'SynPla-Hub',
      'X-GitHub-Api-Version': '2026-03-10',
    },
  });
  if (response.status === emptyStatus) return [];
  if (response.status === 404) return null;
  if (
    response.status === 429 ||
    (response.status === 403 && response.headers.get('X-RateLimit-Remaining') === '0')
  ) {
    throw new RateLimit();
  }
  if (!response.ok) throw Error('upstream');
  return response.json();
}

async function repositories(signal) {
  const list = await github('/orgs/' + org + '/repos?type=public&sort=pushed&per_page=100', signal);
  if (!list) return null;
  const repos = rows(list)
    .filter(
      (r) =>
        r?.private === false &&
        validRepo(r.name) &&
        (!r.owner || r.owner.login?.toLowerCase() === org.toLowerCase()),
    )
    .map((r) => ({name: r.name, branch: headline(r.default_branch), pushedAt: date(r.pushed_at)}));
  return {repos};
}

async function activity(repo, signal) {
  const root = '/repos/' + org + '/' + encodeURIComponent(repo);
  const changes = await github(root + '/commits?per_page=' + pageSize, signal, 409);
  if (!changes) return null;
  const [open, actions] = await Promise.all([
    github(root + '/pulls?state=open&per_page=' + pageSize, signal),
    github(root + '/actions/runs?per_page=' + pageSize, signal),
  ]);
  const commits = rows(changes)
    .slice(0, pageSize)
    .filter((c) => typeof c?.sha === 'string' && /^[a-f0-9]{7,64}$/i.test(c.sha))
    .map((c) => ({
      sha: c.sha,
      message: headline(c.commit?.message),
      date: date(c.commit?.committer?.date) || date(c.commit?.author?.date),
    }));
  const pulls = rows(open ?? [])
    .slice(0, pageSize)
    .filter((p) => Number.isSafeInteger(p?.number))
    .map((p) => ({number: p.number, title: headline(p.title)}));
  const runs = rows(actions === null ? [] : actions.workflow_runs)
    .slice(0, pageSize)
    .filter((r) => Number.isSafeInteger(r?.id))
    .map((r) => ({
      id: r.id,
      name: headline(r.name),
      status: state(r.status) || 'unknown',
      conclusion: state(r.conclusion),
    }));
  return {commits, pulls, runs};
}

// La caché interna solo contiene los campos públicos ya filtrados. Se consulta
// después de validar la sesión, sin copiar la cookie ni la URL original.
async function load(ctx, origin, repo) {
  const key = new Request(origin + '/_github/' + (repo ? 'repos/' + repo.toLowerCase() : 'org'));
  const cache = await globalThis.caches?.open('synpla-github-v1').catch(() => null);
  if (cache) {
    const hit = await cache.match(key).catch(() => null);
    if (hit) return hit.json();
  }
  const signal = AbortSignal.timeout(8000);
  const data = repo ? await activity(repo, signal) : await repositories(signal);
  if (cache && data) {
    const work = cache
      .put(key, Response.json(data, {headers: {'Cache-Control': 'public, max-age=120'}}))
      .catch(() => {});
    if (ctx.waitUntil) ctx.waitUntil(work);
    else await work;
  }
  return data;
}

export async function onRequest(ctx) {
  const {request} = ctx;
  if (request.method !== 'GET') return reply(405, {error: 'method'}, {Allow: 'GET'});
  const {origin, searchParams} = new URL(request.url);
  const headers = request.headers;
  if (
    headers.get('X-Synpla-Hub') !== '1' ||
    headers.get('Sec-Fetch-Site') === 'cross-site' ||
    (headers.has('Origin') && headers.get('Origin') !== origin)
  )
    return reply(403, {error: 'origin'});
  try {
    if (!(await requireHubUser(ctx))) return reply(401, {error: 'unauthorized'});
    const repo = searchParams.get('repo');
    if (
      (repo !== null && !validRepo(repo)) ||
      [...searchParams].length !== (repo === null ? 0 : 1)
    ) {
      return reply(400, {error: 'repo'});
    }
    const data = await load(ctx, origin, repo);
    return data ? reply(200, data) : missing();
  } catch (err) {
    if (err instanceof RateLimit) return reply(429, {error: 'rate_limit'});
    return unavailable();
  }
}
