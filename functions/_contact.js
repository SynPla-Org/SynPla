const cookie = '__Host-synpla-turn';

export function reply(status, body, headers = {}) {
  return Response.json(body, {status, headers: {'Cache-Control': 'private, no-store', ...headers}});
}

export function checkRequest(request) {
  if (request.method !== 'POST') return reply(405, {error: 'method'}, {Allow: 'POST'});
  if (
    request.headers.get('Origin') !== new URL(request.url).origin ||
    request.headers.get('X-Synpla-Contact') !== '1'
  ) {
    return reply(403, {error: 'origin'});
  }
}

export function savedAdvisor(request) {
  const saved = (request.headers.get('Cookie') || '')
    .split(';')
    .map((s) => s.trim())
    .find((s) => s.startsWith(cookie + '='))
    ?.slice(cookie.length + 1);
  return saved === '0' || saved === '1' ? Number(saved) : null;
}

export function advisorCookie(advisor) {
  return {
    'Set-Cookie':
      cookie + '=' + advisor + '; Max-Age=2592000; Path=/; Secure; HttpOnly; SameSite=Lax',
  };
}

// Ambos canales consumen el mismo turno. La condición evita rotar en reintentos.
export const nextAdvisor = (condition = '1') => `
  INSERT INTO rotation (id, advisor) SELECT 1, 0 WHERE ${condition}
  ON CONFLICT(id) DO UPDATE SET advisor = 1 - advisor
  RETURNING advisor
`;
