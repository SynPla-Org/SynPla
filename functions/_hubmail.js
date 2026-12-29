import {accountsSchema,configuration,validEmail} from './_hubaccounts.js';

const minute = 60000;
const mailSchema = `CREATE TABLE IF NOT EXISTS hub_mail (
  id TEXT PRIMARY KEY REFERENCES hub_clients(id) ON DELETE CASCADE,
  owner_sub TEXT NOT NULL, partner_sub TEXT, service TEXT NOT NULL,
  advisor INTEGER NOT NULL, created INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'pending', claimed_at INTEGER
)`;
// Una única dirección por campo. El flujo de correo nunca acepta listas ni nombres para mostrar.
export const mailbox = value => validEmail(value) && /^[a-z0-9._%+-]+@[a-z0-9.-]+$/i.test(value);

export function mailConfiguration(env) {
  const account = configuration(env);
  if (!account || !mailbox(account.emails[1]) ||
      typeof env.MAIL_WEBHOOK !== 'string' || typeof env.MAIL_KEY !== 'string' ||
      !/^https:\/\/cloud\.activepieces\.com\/api\/v1\/webhooks\/[\w-]+\/?$/.test(env.MAIL_WEBHOOK) ||
      !/^[\x21-\x7e]{16,256}$/.test(env.MAIL_KEY)) return;
  const base = env.MAIL_WEBHOOK.replace(/\/$/,'');
  if (base===String(env.CRM_WEBHOOK).replace(/\/$/,'')) return;
  return {url:base+'/sync',key:env.MAIL_KEY,emails:account.emails};
}

// El lote de alta solo guarda identidades ya aprobadas y los datos originales del aviso.
// No se reconstruyen avisos a partir del historial del Hub ni de la cola de Sheets.
export function reserveMail(env,{id,attempt,tipo}) {
  const config=mailConfiguration(env);
  if (!config) return [];
  const db=env.WA_DB;
  const [partner,owner]=config.emails;
  return [
    db.prepare(accountsSchema),
    db.prepare(mailSchema),
    db.prepare("CREATE INDEX IF NOT EXISTS hub_mail_pending ON hub_mail(created) WHERE state='pending'"),
    db.prepare(`INSERT INTO hub_mail(id,owner_sub,partner_sub,service,advisor,created)
      SELECT r.id,o.subject,p.subject,?,r.advisor,r.created FROM crm_requests r
      JOIN hub_accounts o ON o.advisor=1 AND o.revoked=0 AND o.email=?
      LEFT JOIN hub_accounts p ON p.advisor=0 AND p.revoked=0 AND (? IS NULL OR p.email=?)
      WHERE r.id=? AND r.attempt=? AND r.confirmed=0
      ON CONFLICT(id) DO NOTHING`).bind(tipo,owner,partner,partner,id,attempt)
  ];
}

export async function postMail(config,{id,owner,partner='',service,advisor,created},prueba=false) {
  // La fecha límite sigue el mismo calendario de Lima (UTC-5) que el alta en D1.
  const lima=created-5*60*minute;
  const date=ms=>new Date(ms).toISOString().slice(0,10).split('-').reverse().join('/');
  const fecha=date(lima)+' '+new Date(lima).toISOString().slice(11,16);
  const seguimiento=date(lima+3*24*60*minute);
  try {
    const response=await fetch(config.url,{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(28000),
      headers:{'Content-Type':'application/json','X-Synpla-Key':config.key},
      body:JSON.stringify({id,owner,partner,tipo:service,asesor:advisor===1?'Darío':'Ian',fecha,seguimiento,prueba})
    });
    if (!response.ok) return false;
    const receipt=await response.json();
    return receipt?.ok===true && receipt.id===id;
  } catch {
    return false;
  }
}

async function deliverOne(env,preferredId) {
  const config=mailConfiguration(env);
  if (!config) return;
  const db=env.WA_DB;
  // Un envío podría haberse completado aun perdiendo su acuse. Antes de contactar
  // con Activepieces, retirar definitivamente la fila de la selección automática.
  const claim=db.prepare(`UPDATE hub_mail SET state='unconfirmed',claimed_at=?
    WHERE state='pending' AND id=(SELECT id FROM hub_mail WHERE state='pending'
      ORDER BY (id=?) DESC,created LIMIT 1)
    RETURNING id,owner_sub,partner_sub,service,advisor,created`)
    .bind(Date.now(),preferredId);
  // El Hub puede abrirse antes de recibir la primera solicitud con avisos activos.
  const row=preferredId ? await claim.first() :
    (await db.batch([db.prepare(mailSchema),claim]))[1].results[0];
  if (!row) return;
  const [partner,owner]=config.emails;
  const accounts=await db.prepare(`SELECT o.email AS owner,p.email AS partner FROM hub_accounts o
    LEFT JOIN hub_accounts p ON p.advisor=0 AND p.revoked=0 AND p.subject=? AND (? IS NULL OR p.email=?)
    WHERE o.advisor=1 AND o.revoked=0 AND o.subject=? AND o.email=?`)
    .bind(row.partner_sub,partner,partner,row.owner_sub,owner).first();
  const finish=state=>db.prepare('UPDATE hub_mail SET state=? WHERE id=?').bind(state,row.id).run();
  if (!accounts) return finish('skipped');
  const address=mailbox(accounts.partner) && accounts.partner.toLowerCase()!==owner ? accounts.partner : '';
  if (await postMail(config,{...row,owner,partner:address})) await finish('sent');
}

export async function dispatchMail(ctx,preferredId='') {
  if (!ctx.env.MAIL_WEBHOOK) return;
  const work=deliverOne(ctx.env,preferredId).catch(()=>{});
  if (ctx.waitUntil) ctx.waitUntil(work);
  else await work;
}
