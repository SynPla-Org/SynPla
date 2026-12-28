// Solo asignamos un turno. Los datos de la consulta nunca se envían a esta función.
const nextAdvisor = `
  INSERT INTO rotation (id, advisor) VALUES (1, 0)
  ON CONFLICT(id) DO UPDATE SET advisor = 1 - advisor
  RETURNING advisor
`;
const cookie = '__Host-synpla-turn';
const reply = (code, body, headers = {}) => Response.json(body, {
  status: code, headers: {'Cache-Control':'private, no-store', ...headers}
});

export async function onRequest({request, env}) {
  if (request.method !== 'POST') return reply(405, {error:'method'}, {Allow:'POST'});
  if (request.headers.get('Origin') !== new URL(request.url).origin ||
      request.headers.get('X-Synpla-Contact') !== '1') {
    return reply(403, {error:'origin'});
  }
  const phones = (env.WA_NUMBERS || '').split(',').map(n => n.trim());
  if (phones.length !== 2 || phones[0] === phones[1] ||
      !phones.every(n => /^519[0-9]{8}$/.test(n))) {
    return reply(503, {error:'unavailable'});
  }
  const saved = (request.headers.get('Cookie') || '').split(';')
    .map(s => s.trim()).find(s => s.startsWith(cookie+'='))?.slice(cookie.length+1);
  if (saved === '0' || saved === '1') return reply(200, {phone:phones[saved]});
  try {
    // Una única escritura atómica permite alternar incluso con clics simultáneos.
    const row = await env.WA_DB.prepare(nextAdvisor).first();
    if (row?.advisor !== 0 && row?.advisor !== 1) return reply(503, {error:'unavailable'});
    return reply(200, {phone:phones[row.advisor]}, {
      'Set-Cookie':cookie+'='+row.advisor+'; Max-Age=2592000; Path=/; Secure; HttpOnly; SameSite=Lax'
    });
  } catch {
    return reply(503, {error:'unavailable'});
  }
}
