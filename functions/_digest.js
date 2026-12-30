import {mailConfiguration, mailbox} from './_hubmail.js';
import {batch, ensureSchema} from './_schema.js';

const local = (now) => new Date(now - 5 * 3600000).toISOString();
const iso = (now) => local(now).slice(0, 10);

function connection(env) {
  const config = mailConfiguration({
    ...env,
    MAIL_WEBHOOK: env.DIGEST_WEBHOOK,
    MAIL_KEY: env.DIGEST_KEY,
  });
  if (!config || config.url === mailConfiguration(env)?.url) return;
  return config;
}
export async function sendDaily(env, prueba = false, now = Date.now()) {
  const config = connection(env);
  if (!config) return 'unconfigured';
  const db = env.WA_DB;
  const date = iso(now),
    soon = iso(now + 172800000);
  const key = prueba ? 'test-' + date : date;
  if (!prueba && local(now).slice(11, 16) < '08:15') return 'early';
  const [partner, owner] = config.emails;
  const result = await batch(db, [
    db
      .prepare(
        `SELECT o.email AS owner, p.email AS partner FROM hub_accounts o
      LEFT JOIN hub_accounts p ON p.advisor=0 AND p.revoked=0 AND (? IS NULL OR p.email=?)
      WHERE o.advisor=1 AND o.revoked=0 AND o.email=?`,
      )
      .bind(partner, partner, owner),
    db
      .prepare(
        `SELECT advisor, SUM(late) AS late, SUM(due) AS due, SUM(offers) AS offers, SUM(deliveries) AS deliveries FROM (
      SELECT advisor,followUp<? AS late,followUp=? AS due,0 AS offers,0 AS deliveries
        FROM hub_clients WHERE stage NOT IN ('won','lost') AND followUp<>'' AND followUp<=?
      UNION ALL
      SELECT c.advisor,0,0,1,0 FROM hub_quotes q JOIN hub_clients c ON c.id=q.clientId
        WHERE q.status='sent' AND q.validUntil<>'' AND q.validUntil<=?
      UNION ALL
      SELECT advisor,0,0,0,1 FROM hub_projects
        WHERE status IN ('planned','active') AND due<>'' AND due<=?
    ) GROUP BY advisor`,
      )
      .bind(date, date, date, soon, soon),
  ]);
  const recipients = result.at(-2).results[0];
  if (!recipients) return 'missing';
  const rows = prueba
    ? [
        {advisor: 1, due: 2, late: 1, offers: 1, deliveries: 0},
        {advisor: 0, due: 1, late: 0, offers: 0, deliveries: 1},
      ]
    : result.at(-1).results;
  const id = crypto.randomUUID();
  // La reserva diaria incluye días sin actividad para que una visita posterior no duplique avisos.
  const claim = await db
    .prepare('INSERT OR IGNORE INTO hub_digests(day,state,created) VALUES (?,?,?) RETURNING day')
    .bind(key, rows.length ? 'unconfirmed' : 'empty', now)
    .first();
  if (!claim) return 'already';
  if (!rows.length) return 'empty';
  const bcc =
    !prueba && mailbox(recipients.partner) && recipients.partner !== owner
      ? recipients.partner
      : '';
  try {
    const res = await fetch(config.url, {
      method: 'POST',
      signal: AbortSignal.timeout(27000),
      redirect: 'error',
      headers: {'Content-Type': 'application/json', 'X-Synpla-Key': config.key},
      body: JSON.stringify({
        id,
        owner,
        partner: bcc,
        prueba,
        fecha: date.split('-').reverse().join('/'),
        rows,
      }),
    });
    const receipt = res.ok && (await res.json());
    if (receipt?.ok === true && receipt.id === id) {
      await db.prepare("UPDATE hub_digests SET state='sent' WHERE day=?").bind(key).run();
      return 'sent';
    }
  } catch {}
  return 'unconfirmed';
}

// Respaldo en días en que Actions se retrase o esté pausado por inactividad del repositorio.
export function backupDaily(ctx) {
  const now = Date.now(),
    hour = local(now).slice(11, 16);
  if (!ctx.waitUntil || !connection(ctx.env) || hour < '09:30' || hour >= '12:00') return;
  const db = ctx.env.WA_DB;
  ctx.waitUntil(
    (async () => {
      await ensureSchema(db);
      const seen = await db
        .prepare('SELECT day FROM hub_digests WHERE day=?')
        .bind(iso(now))
        .first();
      if (!seen) await sendDaily(ctx.env, false, now);
    })().catch(() => {}),
  );
}
