import {advisorCookie, checkRequest, nextAdvisor, reply, savedAdvisor} from '../_contact.js';

const services = new Set([
  'Sistema empresarial', 'Business software',
  'Comercio electrónico', 'E-commerce',
  'Sitios web y aplicaciones', 'Websites and apps',
  'Automatización e integraciones', 'Automation and integrations',
  'Datos e inteligencia artificial', 'Data and AI',
  'Mantenimiento, correcciones y mejoras', 'Maintenance, fixes and upgrades',
  'Consultoría, pruebas y despliegue', 'Consulting, testing and deployment',
  'Otro servicio de software', 'Other software request',
  'Necesito orientación', 'I need advice'
]);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const maxBytes = 8192;
const minute = 60000;
const hour = 60 * minute;
const day = 24 * hour;
const unavailable = headers => reply(503, {error:'unavailable'}, headers);

// Limitar también las peticiones que no declaran Content-Length.
async function readBody(request) {
  const bytes = new Uint8Array(maxBytes);
  const reader = request.body.getReader();
  let size = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    if (size + value.length > maxBytes) {
      await reader.cancel();
      return null;
    }
    bytes.set(value, size);
    size += value.length;
  }
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,size)));
}

function validate(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return;
  const {id,nombre,tipo,presupuesto='',objetivo,telefono,idioma,consentimiento,web} = body;
  const validText = (text, limit) => typeof text === 'string' && text.length <= limit &&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text);
  if (consentimiento !== true || web !== '' || !['es','en'].includes(idioma) ||
      typeof id !== 'string' || !uuid.test(id) || !services.has(tipo) ||
      typeof telefono !== 'string' || !/^\+[1-9][0-9]{7,14}$/.test(telefono) ||
      !validText(nombre,100) || !nombre.trim() || !validText(presupuesto,65) ||
      !validText(objetivo,900) || !objetivo.trim()) return;
  // Sheets recibe texto literal. Proteger también exportaciones a CSV.
  const safe = text => text.trim().replace(/^[=+@-]/, "'$&");
  return {id:id.toLowerCase(), nombre:safe(nombre), tipo, presupuesto:safe(presupuesto),
    objetivo:safe(objetivo), telefono, idioma, consentimiento:true};
}

async function digests(key, ip, data) {
  const encoder = new TextEncoder();
  const hmac = await crypto.subtle.importKey('raw', encoder.encode(key),
    {name:'HMAC',hash:'SHA-256'}, false, ['sign']);
  async function sign(value) {
    const bytes = await crypto.subtle.sign('HMAC',hmac,encoder.encode(value));
    return btoa(String.fromCharCode(...new Uint8Array(bytes)));
  }
  return Promise.all([sign('ip:'+ip),sign('request:'+JSON.stringify(data))]);
}

// D1 ejecuta todo el lote en una transacción. Solo el intento que conserva la reserva
// puede asignar un turno y contactar con Activepieces. No guardamos el formulario ni la IP.
async function reserve(db, {id, fingerprint, source, saved, attempt, now}) {
  const sql = (statement,...args) => args.length ? db.prepare(statement).bind(...args) : db.prepare(statement);
  const result = await db.batch([
    sql(`CREATE TABLE IF NOT EXISTS rotation (
      id INTEGER PRIMARY KEY CHECK (id = 1), advisor INTEGER NOT NULL CHECK (advisor IN (0,1)))`),
    sql(`CREATE TABLE IF NOT EXISTS crm_requests (
      id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, created INTEGER NOT NULL,
      advisor INTEGER CHECK (advisor IN (0,1)), attempt TEXT NOT NULL,
      locked_until INTEGER NOT NULL, confirmed INTEGER NOT NULL DEFAULT 0)`),
    sql('CREATE TABLE IF NOT EXISTS crm_attempts (source TEXT NOT NULL, created INTEGER NOT NULL)'),
    sql('DELETE FROM crm_requests WHERE created <= ?', now-day),
    sql('DELETE FROM crm_attempts WHERE created <= ?', now-hour),
    sql(`INSERT INTO crm_requests (id,fingerprint,created,advisor,attempt,locked_until)
        SELECT ?,?,?,?,?,?
        WHERE (SELECT COUNT(*) FROM crm_attempts) < 30
          AND (SELECT COUNT(*) FROM crm_attempts WHERE source=? AND created>?) < 5
        ON CONFLICT(id) DO UPDATE SET attempt=excluded.attempt, locked_until=excluded.locked_until
        WHERE confirmed=0 AND fingerprint=excluded.fingerprint AND locked_until<=?`,
      id,fingerprint,now,saved,attempt,now+minute,source,now-15*minute,now),
    sql(`INSERT INTO crm_attempts (source,created)
        SELECT ?,? FROM crm_requests WHERE id=? AND attempt=?`,source,now,id,attempt),
    sql(nextAdvisor('EXISTS (SELECT 1 FROM crm_requests WHERE id=? AND attempt=? AND advisor IS NULL)'),
      id,attempt),
    sql(`UPDATE crm_requests SET advisor=(SELECT advisor FROM rotation WHERE id=1)
        WHERE id=? AND attempt=? AND advisor IS NULL`,id,attempt),
    sql('SELECT * FROM crm_requests WHERE id=?', id)
  ]);
  return result.at(-1).results[0];
}

const lima = new Intl.DateTimeFormat('en-GB', {
  timeZone:'America/Lima', year:'numeric', month:'2-digit', day:'2-digit',
  hour:'2-digit', minute:'2-digit', hourCycle:'h23'
});
function timestamp(time) {
  const part = Object.fromEntries(lima.formatToParts(time).map(({type,value})=>[type,value]));
  return part.year+'-'+part.month+'-'+part.day+' '+part.hour+':'+part.minute;
}

async function deliver(env, data, row) {
  const response = await fetch(env.CRM_WEBHOOK.replace(/\/$/,'')+'/sync', {
    method:'POST', redirect:'error', signal:AbortSignal.timeout(28000),
    headers:{'Content-Type':'application/json','X-Synpla-Key':env.CRM_KEY},
    body:JSON.stringify({...data, asesor:row.advisor, fecha:timestamp(row.created),
      seguimiento:timestamp(row.created + 3*day).slice(0,10)})
  });
  if (!response.ok) return false;
  const receipt = await response.json();
  return receipt?.ok === true && receipt.id === data.id;
}

export async function onRequest({request, env}) {
  const error = checkRequest(request);
  if (error) return error;
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return reply(415,{error:'type'});
  }
  if (Number(request.headers.get('Content-Length')) > maxBytes) return reply(413,{error:'size'});
  let data;
  try {
    const body = await readBody(request);
    if (body === null) return reply(413,{error:'size'});
    data = validate(body);
  } catch {
    return reply(400,{error:'invalid'});
  }
  if (!data) return reply(400,{error:'invalid'});
  if (!env.WA_DB || !/^https:\/\/cloud\.activepieces\.com\/api\/v1\/webhooks\/[\w-]+\/?$/.test(env.CRM_WEBHOOK) ||
      !/^[\x21-\x7e]{16,256}$/.test(env.CRM_KEY)) return unavailable();

  let headers = {};
  try {
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const [source,fingerprint] = await digests(env.CRM_KEY,ip,data);
    const now = Date.now();
    const saved = savedAdvisor(request);
    const attempt = crypto.randomUUID();
    const {id} = data;
    const row = await reserve(env.WA_DB,{id,fingerprint,source,saved,attempt,now});
    const limited = () => reply(429,{error:'limit'},{'Retry-After':'900'});
    if (!row) return limited();
    if (row.fingerprint !== fingerprint) return reply(409,{error:'conflict'});
    if (row.advisor !== 0 && row.advisor !== 1) return unavailable();
    if (row.advisor !== saved) headers = advisorCookie(row.advisor);
    if (row.confirmed) return reply(200,{ok:true,id},headers);
    if (row.attempt !== attempt) {
      return row.locked_until > now ? reply(409,{error:'pending'},headers) : limited();
    }
    const confirmed = await deliver(env,data,row).catch(()=>false);
    await env.WA_DB.prepare(`UPDATE crm_requests SET confirmed=?,locked_until=0
      WHERE id=? AND attempt=?`).bind(confirmed ? 1 : 0,id,attempt).run();
    return confirmed ? reply(200,{ok:true,id},headers) : unavailable(headers);
  } catch {
    return unavailable(headers);
  }
}
