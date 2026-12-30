import {batch} from './_schema.js';
import {excludeTeamVisit} from './_hubauth.js';

const minute = 60000;
const day = 1440 * minute;
const limaOffset = 5 * 60 * minute;
const idle = 30 * minute;
export const maxBytes = 512;
const sidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const mask = (n) => Number.isInteger(n) && n >= 0 && n <= 7;
const flag = (n) => n === 0 || n === 1;

// Contrato cerrado para el POST y la cabecera opcional de la solicitud.
// Solo el alta duradera en cotizaciones.js puede confirmar una visita.
export function parseVisit(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 7)
    return;
  const {sid, opened, tried, started, reviewed, demo, whatsapp} = body;
  if (
    typeof sid !== 'string' ||
    !sidPattern.test(sid) ||
    !mask(opened) ||
    !mask(tried) ||
    (tried & opened) !== tried ||
    !flag(started) ||
    !flag(reviewed) ||
    reviewed > started ||
    !flag(whatsapp) ||
    ![0, 1, 2, 4].includes(demo) ||
    (demo && (!started || !(tried & demo)))
  )
    return;
  return {sid: sid.toLowerCase(), opened, tried, started, reviewed, demo, whatsapp};
}

const purge = (db, now) =>
  db.prepare('DELETE FROM web_visits WHERE created<=?').bind(now - 61 * day);

// Las instantáneas pueden llegar repetidas o desordenadas. El primer inicio congela
// el origen incluso cuando es directo (0). El servidor controla el tiempo y el cierre.
// Limitar las altas públicas a 180 por minuto sin guardar IP ni afectar a las ya
// iniciadas. Las altas del CRM ya tienen sus propios límites y no compiten por el cupo.
async function merge(db, visit, now, confirmed) {
  const {sid, opened, tried, started, reviewed, demo, whatsapp} = visit;
  const write = db
    .prepare(
      `INSERT INTO web_visits(sid,created,lastSeen,opened,tried,started,reviewed,confirmed,demo,whatsapp)
     SELECT ?,?,?,?,?,?,?,?,?,?
     WHERE ?=1 OR EXISTS (SELECT 1 FROM web_visits WHERE sid=?)
       OR NOT EXISTS (SELECT 1 FROM web_visits WHERE created>? LIMIT 1 OFFSET 179)
     ON CONFLICT(sid) DO UPDATE SET
       lastSeen=max(lastSeen,excluded.lastSeen),
       opened=opened | excluded.opened, tried=tried | excluded.tried,
       demo=CASE WHEN started=0 THEN excluded.demo ELSE demo END,
       started=started | excluded.started, reviewed=reviewed | excluded.reviewed,
       confirmed=confirmed | excluded.confirmed, whatsapp=whatsapp | excluded.whatsapp
     WHERE lastSeen>?
     RETURNING 1 AS accepted`,
    )
    .bind(
      sid,
      now,
      now,
      opened,
      tried,
      started | confirmed,
      reviewed | confirmed,
      confirmed,
      demo,
      whatsapp,
      confirmed,
      sid,
      now - minute,
      now - idle,
    );
  const [, result] = await batch(db, [purge(db, now), write]);
  return !!result.results.length;
}

export const saveVisit = (db, visit, now) => merge(db, visit, now, 0);

// La medición es opcional e independiente de los reintentos, avisos y datos del CRM.
// Si una visita no llega hasta el envío, el alta también acredita los pasos anteriores.
export async function confirmVisit(ctx, now) {
  try {
    const value = ctx.request.headers.get('X-Synpla-Visit');
    if (!value || value.length > maxBytes) return;
    const visit = parseVisit(JSON.parse(value));
    if (!visit || excludeTeamVisit(ctx.request)) return;
    const work = merge(ctx.env.WA_DB, visit, now, 1).catch(() => {});
    if (ctx.waitUntil) ctx.waitUntil(work);
    else await work;
  } catch {
    // Una cabecera malformada no debe afectar la confirmación del registro.
  }
}

const demos = {stock: 1, store: 2, flow: 4};
const totals = Object.entries(demos)
  .map(
    ([name, bit]) =>
      `sum((opened & ${bit}) != 0) AS ${name}Opened,
    sum((tried & ${bit}) != 0) AS ${name}Tried,
    sum(confirmed=1 AND demo=${bit}) AS ${name}Confirmed`,
  )
  .join(', ');

// Se atribuye todo el recorrido al inicio de la sesión, incluso si cruza medianoche.
export async function report(db, days, now) {
  const end = (Math.floor((now - limaOffset) / day) + 1) * day + limaOffset;
  const start = end - 2 * days * day;
  const query = db
    .prepare(
      `SELECT date(created/1000,'unixepoch','-5 hours') AS date, count(*) AS visits,
       sum(tried != 0) AS tried, sum(started) AS started, sum(reviewed) AS reviewed,
       sum(confirmed) AS confirmed, sum(whatsapp) AS whatsapp, ${totals}
     FROM web_visits WHERE created>=? AND created<? GROUP BY date`,
    )
    .bind(start, end);
  const [, result] = await batch(db, [purge(db, now), query]);
  const rows = new Map(result.results.map((r) => [r.date, r]));
  const series = Array.from({length: 2 * days}, (_, i) => {
    const date = new Date(start + i * day - limaOffset).toISOString().slice(0, 10);
    const r = rows.get(date) || {};
    return {
      date,
      visits: r.visits ?? 0,
      tried: r.tried ?? 0,
      started: r.started ?? 0,
      reviewed: r.reviewed ?? 0,
      confirmed: r.confirmed ?? 0,
      whatsapp: r.whatsapp ?? 0,
      demos: Object.fromEntries(
        Object.keys(demos).map((name) => [
          name,
          {
            opened: r[name + 'Opened'] ?? 0,
            tried: r[name + 'Tried'] ?? 0,
            confirmed: r[name + 'Confirmed'] ?? 0,
          },
        ]),
      ),
    };
  });
  return {days, current: series.slice(days), previous: series.slice(0, days)};
}
