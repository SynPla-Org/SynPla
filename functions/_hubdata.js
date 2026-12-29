import {reply} from './_contact.js';
import {acceptedProject,projectFields,projectSchema,readProjects} from './_projects.js';

// La tabla complementaria funciona también sobre cotizaciones ya registradas en D1.
export const termsSchema = `CREATE TABLE IF NOT EXISTS hub_quote_terms (
  quoteId TEXT PRIMARY KEY REFERENCES hub_quotes(id), terms TEXT NOT NULL
)`;

export function hubSchema(db) {
  return [
    db.prepare(`CREATE TABLE IF NOT EXISTS hub_clients (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL, service TEXT NOT NULL,
  budget TEXT NOT NULL, detail TEXT NOT NULL, advisor INTEGER NOT NULL CHECK(advisor IN (0,1)),
  stage TEXT NOT NULL CHECK(stage IN ('new','contacted','quoted','negotiation','won','lost')),
  followUp TEXT NOT NULL, nextAction TEXT NOT NULL, createdAt TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1, intake_hash TEXT, intake_advisor INTEGER
)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS hub_quotes (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE,
  clientId TEXT NOT NULL REFERENCES hub_clients(id), title TEXT NOT NULL,
  description TEXT NOT NULL, currency TEXT NOT NULL CHECK(currency IN ('PEN','USD')),
  cents INTEGER NOT NULL CHECK(cents BETWEEN 1 AND 9999999999),
  status TEXT NOT NULL CHECK(status IN ('draft','sent','accepted','rejected')),
  validUntil TEXT NOT NULL, createdAt TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1
)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS crm_outbox (
  id TEXT PRIMARY KEY REFERENCES hub_clients(id), payload TEXT NOT NULL,
  advisor INTEGER NOT NULL, created INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
  next_try INTEGER NOT NULL DEFAULT 0
)`)
  ];
}

// El límite se aplica al flujo real incluso si no se declara Content-Length.
export async function readJSON(request, maxBytes) {
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return {error:reply(415,{error:'type'})};
  }
  const tooLarge = () => ({error:reply(413,{error:'size'})});
  if (Number(request.headers.get('Content-Length')) > maxBytes) return tooLarge();
  try {
    const bytes = new Uint8Array(maxBytes);
    const reader = request.body.getReader();
    let size = 0;
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      if (size + value.length > maxBytes) {
        await reader.cancel();
        return tooLarge();
      }
      bytes.set(value, size);
      size += value.length;
    }
    return {body:JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,size)))};
  } catch {
    return {error:reply(400,{error:'invalid'})};
  }
}

const uuid = value => typeof value==='string' &&
  /^[a-f\d]{8}-[a-f\d]{4}-[1-8][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(value);
const text = (value,limit) => typeof value==='string' && value.length<=limit &&
  !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value);
function date(value) {
  if (value==='') return true;
  if (typeof value!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(value+'T00:00:00Z');
  return Number.isFinite(day.getTime()) && day.toISOString().slice(0,10)===value;
}

export function validateHubChange({kind,item}={}) {
  if (!uuid(item?.id) || !Number.isSafeInteger(item.version) || item.version<0) return;
  const {version} = item;
  const id = item.id.toLowerCase();
  if (kind==='client') {
    const {name,phone,service,budget,detail,advisor,stage,followUp,nextAction} = item;
    if (!text(name,100) || !name.trim() || typeof phone!=='string' ||
        (phone!=='' && !/^\+[1-9]\d{7,14}$/.test(phone)) || !text(service,120) ||
        !text(budget,65) || !text(detail,2000) || ![0,1].includes(advisor) ||
        !['new','contacted','quoted','negotiation','won','lost'].includes(stage) ||
        !date(followUp) || !text(nextAction,300)) return;
    return {kind,id,version,fields:{name:name.trim(),phone,service:service.trim(),
      budget:budget.trim(),detail:detail.trim(),advisor,stage,followUp,nextAction:nextAction.trim()}};
  }
  if (kind==='quote') {
    const {clientId,title,description,currency,amount,status,validUntil,terms} = item;
    if (!uuid(clientId) || !text(title,140) || !title.trim() || !text(description,4000) ||
        (terms!==undefined && !text(terms,2000)) ||
        !['PEN','USD'].includes(currency) || !Number.isFinite(amount) || amount<=0 ||
        amount>99999999.99 || Math.round(amount*100)/100!==amount ||
        !['draft','sent','accepted','rejected'].includes(status) || !date(validUntil)) return;
    return {kind,id,version,terms:terms?.trim(),fields:{clientId:clientId.toLowerCase(),title:title.trim(),
      description:description.trim(),currency,cents:Math.round(amount*100),status,validUntil}};
  }
  if (kind==='project') {
    const fields=projectFields(item,{uuid,text,date});
    if (fields) return {kind,id,version,fields};
  }
}

// Las claves de fields se construyen arriba. Los valores del navegador se enlazan aparte.
function writeStatement(db,{kind,id,version,fields}) {
  const table = {client:'hub_clients',quote:'hub_quotes',project:'hub_projects'}[kind];
  const names = Object.keys(fields);
  const values = Object.values(fields);
  let guard = fields.clientId ? 'EXISTS (SELECT 1 FROM hub_clients WHERE id=?)' : '1';
  const check = fields.clientId ? [fields.clientId] : [];
  if (version===0) {
    return db.prepare(`INSERT INTO ${table} (id,createdAt,${names.join(',')})
      SELECT ?,?,${names.map(()=>'?').join(',')} WHERE ${guard}
      AND NOT EXISTS (SELECT 1 FROM ${table} WHERE id=?) RETURNING id`)
      .bind(id,new Date().toISOString(),...values,...check,id);
  }
  // Una vinculación por aceptación es permanente. Los proyectos manuales sí se
  // pueden reasignar a otro cliente, pero nunca apropiarse de una cotización.
  if (kind==='quote') {
    guard+=' AND NOT EXISTS (SELECT 1 FROM hub_projects WHERE quoteId=? AND clientId<>?)';
    check.push(id,fields.clientId);
  }
  if (kind==='project') {
    guard+=' AND quoteId IS ? AND (quoteId IS NULL OR clientId=?)';
    check.push(fields.quoteId,fields.clientId);
  }
  return db.prepare(`UPDATE ${table} SET ${names.map(key=>key+'=?').join(',')},version=version+1
    WHERE id=? AND version=? AND ${guard} RETURNING id`)
    .bind(...values,id,version,...check);
}

// Una sola transacción para comprobar versión, aplicar el cambio y devolver la vista resultante.
export async function hubData(db, change) {
  const batch = [...hubSchema(db),db.prepare(projectSchema),db.prepare(termsSchema)];
  const writeIndex = batch.length;
  if (change) batch.push(writeStatement(db,change));
  if (change?.kind==='quote') {
    const {id,version,fields,terms} = change;
    // El cliente antiguo puede omitir terms sin borrar los datos de una propuesta.
    if (terms!==undefined) {
      batch.push(db.prepare(`INSERT INTO hub_quote_terms (quoteId,terms)
        SELECT id,? FROM hub_quotes WHERE changes()=1 AND id=? AND version=?
        ON CONFLICT(quoteId) DO UPDATE SET terms=excluded.terms`).bind(terms,id,version+1));
    }
    if (fields.status==='accepted') batch.push(acceptedProject(db,id,version+1));
  }
  batch.push(
    db.prepare(`SELECT id,name,phone,service,budget,detail,advisor,stage,followUp,nextAction,createdAt,version
      FROM hub_clients ORDER BY createdAt DESC,id`),
    db.prepare(`SELECT id,clientId,printf('COT-%04d',seq) AS number,title,description,currency,
      cents/100.0 AS amount,status,validUntil,createdAt,version,NULLIF(terms,'') AS terms
      FROM hub_quotes q LEFT JOIN hub_quote_terms t ON t.quoteId=q.id ORDER BY seq DESC`),
    db.prepare(readProjects)
  );
  const results = await db.batch(batch);
  const clients = results.at(-3).results;
  const quotes = results.at(-2).results.map(({terms,...q})=>terms ? {...q,terms} : q);
  const projects = results.at(-1).results.map(p=>({...p,tasks:JSON.parse(p.tasks)}));
  if (change && !results[writeIndex].results.length) {
    if (change.fields.clientId && !clients.some(c=>c.id===change.fields.clientId)) {
      return reply(400,{error:'client'});
    }
    const items=change.kind==='project'?projects:quotes;
    if (change.kind!=='client' && items.some(i=>i.id===change.id && i.version===change.version)) {
      return reply(409,{error:'linked'});
    }
    return reply(409,{error:'stale'});
  }
  return reply(200,{clients,quotes,projects});
}

export function configuredCRM(env) {
  return /^https:\/\/cloud\.activepieces\.com\/api\/v1\/webhooks\/[\w-]+\/?$/.test(env.CRM_WEBHOOK) &&
    /^[\x21-\x7e]{16,256}$/.test(env.CRM_KEY);
}

// Se reserva como máximo un envío por visita. El UPDATE atómico también evita que dos
// instancias envíen la misma fila. Tras cinco intentos se conserva para revisión manual.
async function deliverOne(env, preferredId) {
  const now = Date.now();
  const row = await env.WA_DB.prepare(`UPDATE crm_outbox
    SET next_try=? + 60000 * CASE attempts WHEN 0 THEN 1 WHEN 1 THEN 5 WHEN 2 THEN 30 ELSE 180 END,
        attempts=attempts+1
    WHERE id=(SELECT id FROM crm_outbox WHERE attempts<5 AND next_try<=?
      ORDER BY (id=?) DESC,created ASC LIMIT 1)
    RETURNING id,payload,advisor,
      strftime('%Y-%m-%d %H:%M',created/1000,'unixepoch','-5 hours') AS fecha,
      date(created/1000,'unixepoch','-5 hours','+3 days') AS seguimiento`)
    .bind(now,now,preferredId).first();
  if (!row) return;
  const response = await fetch(env.CRM_WEBHOOK.replace(/\/$/,'')+'/sync', {
    method:'POST',redirect:'error',signal:AbortSignal.timeout(28000),
    headers:{'Content-Type':'application/json','X-Synpla-Key':env.CRM_KEY},
    body:JSON.stringify({...JSON.parse(row.payload),asesor:row.advisor,
      fecha:row.fecha,seguimiento:row.seguimiento})
  });
  if (!response.ok) return;
  const receipt = await response.json();
  if (receipt?.ok!==true || receipt.id!==row.id) return;
  await env.WA_DB.batch([
    env.WA_DB.prepare('UPDATE crm_requests SET confirmed=1,locked_until=0 WHERE id=?').bind(row.id),
    env.WA_DB.prepare('DELETE FROM crm_outbox WHERE id=?').bind(row.id)
  ]);
}

export async function dispatchCRM(ctx, preferredId='') {
  if (!configuredCRM(ctx.env)) return;
  // En caso de fallo la solicitud original permanece en D1 para el siguiente intento.
  const work = deliverOne(ctx.env,preferredId).catch(()=>{});
  if (ctx.waitUntil) ctx.waitUntil(work);
  else await work;
}
