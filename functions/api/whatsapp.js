// Solo asignamos un turno. Los datos de la consulta nunca se envían a esta función.
import {advisorCookie, checkRequest, nextAdvisor, reply, savedAdvisor} from '../_contact.js';
import {ensureSchema} from '../_schema.js';

export async function onRequest({request, env}) {
  const error = checkRequest(request);
  if (error) return error;
  const phones = (env.WA_NUMBERS || '').split(',').map((n) => n.trim());
  if (
    phones.length !== 2 ||
    phones[0] === phones[1] ||
    !phones.every((n) => /^519[0-9]{8}$/.test(n))
  ) {
    return reply(503, {error: 'unavailable'});
  }
  const saved = savedAdvisor(request);
  if (saved !== null) return reply(200, {phone: phones[saved]});
  try {
    // En una base nueva crea la tabla de turnos antes del primer reparto.
    await ensureSchema(env.WA_DB);
    // Una única escritura atómica permite alternar incluso con clics simultáneos.
    const row = await env.WA_DB.prepare(nextAdvisor()).first();
    if (row?.advisor !== 0 && row?.advisor !== 1) return reply(503, {error: 'unavailable'});
    return reply(200, {phone: phones[row.advisor]}, advisorCookie(row.advisor));
  } catch {
    return reply(503, {error: 'unavailable'});
  }
}
