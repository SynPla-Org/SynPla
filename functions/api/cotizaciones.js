import {advisorCookie, checkRequest, nextAdvisor, reply, savedAdvisor} from '../_contact.js';
import {configuredCRM, dispatchCRM, readJSON} from '../_hubdata.js';
import {batch} from '../_schema.js';
import {confirmVisit} from '../_analytics.js';
import {dispatchMail, reserveMail} from '../_hubmail.js';

const services = new Set([
  'Sistema empresarial',
  'Business software',
  'Comercio electrónico',
  'E-commerce',
  'Sitios web y aplicaciones',
  'Websites and apps',
  'Automatización e integraciones',
  'Automation and integrations',
  'Datos e inteligencia artificial',
  'Data and AI',
  'Mantenimiento, correcciones y mejoras',
  'Maintenance, fixes and upgrades',
  'Consultoría, pruebas y despliegue',
  'Consulting, testing and deployment',
  'Fotografía',
  'Photography',
  'Otro servicio de software',
  'Other software request',
  'Necesito orientación',
  'I need advice',
]);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const maxBytes = 8192;
const minute = 60000;
const hour = 60 * minute;
const day = 24 * hour;
const unavailable = (headers) => reply(503, {error: 'unavailable'}, headers);

function validate(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return;
  const {
    id,
    nombre,
    tipo,
    presupuesto = '',
    objetivo,
    telefono,
    idioma,
    consentimiento,
    web,
  } = body;
  const validText = (text, limit) =>
    typeof text === 'string' &&
    text.length <= limit &&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text);
  if (
    consentimiento !== true ||
    web !== '' ||
    !['es', 'en'].includes(idioma) ||
    typeof id !== 'string' ||
    !uuid.test(id) ||
    !services.has(tipo) ||
    typeof telefono !== 'string' ||
    !/^\+[1-9][0-9]{7,14}$/.test(telefono) ||
    !validText(nombre, 100) ||
    !nombre.trim() ||
    !validText(presupuesto, 65) ||
    !validText(objetivo, 900) ||
    !objetivo.trim()
  )
    return;
  return {
    id: id.toLowerCase(),
    nombre: nombre.trim(),
    tipo,
    presupuesto: presupuesto.trim(),
    objetivo: objetivo.trim(),
    telefono,
    idioma,
    consentimiento: true,
  };
}

function forSheets({id, nombre, tipo, presupuesto, objetivo, telefono, idioma}) {
  // Sheets recibe texto literal. Proteger también exportaciones a CSV.
  const safe = (text) => text.trim().replace(/^[=+@-]/, "'$&");
  return {
    id: id.toLowerCase(),
    nombre: safe(nombre),
    tipo,
    presupuesto: safe(presupuesto),
    objetivo: safe(objetivo),
    telefono,
    idioma,
    consentimiento: true,
  };
}

async function digests(key, ip, data) {
  const encoder = new TextEncoder();
  const hmac = await crypto.subtle.importKey(
    'raw',
    encoder.encode(key),
    {name: 'HMAC', hash: 'SHA-256'},
    false,
    ['sign'],
  );
  async function sign(value) {
    const bytes = await crypto.subtle.sign('HMAC', hmac, encoder.encode(value));
    return btoa(String.fromCharCode(...new Uint8Array(bytes)));
  }
  return Promise.all([sign('ip:' + ip), sign('request:' + JSON.stringify(data))]);
}

// D1 ejecuta todo el lote en una transacción. Solo el intento que conserva la reserva
// asigna un turno y registra el cliente y su envío pendiente. La IP nunca se almacena en claro.
async function reserve(env, {id, fingerprint, source, saved, attempt, now, data, payload}) {
  const db = env.WA_DB;
  const sql = (statement, ...args) =>
    args.length ? db.prepare(statement).bind(...args) : db.prepare(statement);
  const result = await batch(db, [
    sql('DELETE FROM crm_requests WHERE created <= ?', now - day),
    sql('DELETE FROM crm_attempts WHERE created <= ?', now - hour),
    sql(
      `INSERT INTO crm_requests (id,fingerprint,created,advisor,attempt,locked_until)
        SELECT ?,?,?,?,?,?
        WHERE NOT EXISTS (SELECT 1 FROM hub_clients WHERE id=?)
          AND (SELECT COUNT(*) FROM crm_attempts) < 30
          AND (SELECT COUNT(*) FROM crm_attempts WHERE source=? AND created>?) < 5
        ON CONFLICT(id) DO UPDATE SET attempt=excluded.attempt, locked_until=excluded.locked_until
        WHERE confirmed=0 AND fingerprint=excluded.fingerprint AND locked_until<=?`,
      id,
      fingerprint,
      now,
      saved,
      attempt,
      now + minute,
      id,
      source,
      now - 15 * minute,
      now,
    ),
    sql(
      `INSERT INTO crm_attempts (source,created)
        SELECT ?,? FROM crm_requests WHERE id=? AND attempt=?`,
      source,
      now,
      id,
      attempt,
    ),
    sql(
      nextAdvisor(
        'EXISTS (SELECT 1 FROM crm_requests WHERE id=? AND attempt=? AND advisor IS NULL)',
      ),
      id,
      attempt,
    ),
    sql(
      `UPDATE crm_requests SET advisor=(SELECT advisor FROM rotation WHERE id=1)
        WHERE id=? AND attempt=? AND advisor IS NULL`,
      id,
      attempt,
    ),
    // Hora de Lima (UTC-5). Un reintento no sustituye cambios hechos por un asesor.
    sql(
      `INSERT INTO hub_clients
        (id,name,phone,service,budget,detail,advisor,stage,followUp,nextAction,createdAt,intake_hash,intake_advisor)
        SELECT id,?,?,?,?,?,advisor,'new',date(created/1000,'unixepoch','-5 hours','+3 days'),
          'Contactar por WhatsApp',strftime('%Y-%m-%dT%H:%M:%fZ',created/1000.0,'unixepoch'),fingerprint,advisor
        FROM crm_requests WHERE id=? AND fingerprint=? AND (attempt=? OR confirmed=1)
        ON CONFLICT(id) DO NOTHING RETURNING id AS insertedClient`,
      data.nombre,
      data.telefono,
      data.tipo,
      data.presupuesto,
      data.objetivo,
      id,
      fingerprint,
      attempt,
    ),
    sql(
      `INSERT INTO crm_outbox (id,payload,advisor,created)
        SELECT id,?,advisor,created FROM crm_requests WHERE id=? AND attempt=? AND confirmed=0`,
      JSON.stringify(payload),
      id,
      attempt,
    ),
    ...reserveMail(env, {id, attempt, tipo: data.tipo}),
    sql(
      `SELECT intake_hash AS fingerprint,intake_advisor AS advisor,1 AS registered
        FROM hub_clients WHERE id=?
        UNION ALL SELECT fingerprint,advisor,0 AS registered FROM crm_requests WHERE id=?
        ORDER BY registered DESC LIMIT 1`,
      id,
      id,
    ),
  ]);
  const inserted = result.some((item) => item.results?.[0]?.insertedClient === id);
  return {row: result.at(-1).results[0], inserted};
}

export async function onRequest(ctx) {
  const {request, env} = ctx;
  const error = checkRequest(request);
  if (error) return error;
  const input = await readJSON(request, maxBytes);
  if (input.error) return input.error;
  const data = validate(input.body);
  if (!data) return reply(400, {error: 'invalid'});
  if (!env.WA_DB || !configuredCRM(env)) return unavailable();

  let headers = {};
  try {
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const payload = forSheets(data);
    const [source, fingerprint] = await digests(env.CRM_KEY, ip, payload);
    const now = Date.now();
    const saved = savedAdvisor(request);
    const attempt = crypto.randomUUID();
    const {id} = data;
    const {row, inserted} = await reserve(env, {
      id,
      fingerprint,
      source,
      saved,
      attempt,
      now,
      data,
      payload,
    });
    const limited = () => reply(429, {error: 'limit'}, {'Retry-After': '900'});
    if (!row) return limited();
    if (row.fingerprint !== fingerprint) return reply(409, {error: 'conflict'});
    if (!row.registered) return reply(409, {error: 'pending'});
    if (row.advisor !== 0 && row.advisor !== 1) return unavailable();
    if (row.advisor !== saved) headers = advisorCookie(row.advisor);
    if (inserted) await confirmVisit(ctx, now);
    // El acuse público corresponde al guardado duradero en el Hub.
    await Promise.all([dispatchCRM(ctx, id), dispatchMail(ctx, id)]);
    return reply(200, {ok: true, id}, headers);
  } catch {
    return unavailable(headers);
  }
}
