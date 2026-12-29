import {reply} from './_contact.js';
import {hubSchema} from './_hubdata.js';
import {projectSchema} from './_projects.js';

// Cada revisión del plan es inmutable. Los movimientos conservan la revisión
// vigente al registrarse aunque después cambien el presupuesto o el reparto.
export const financeSchema = [
  `CREATE TABLE IF NOT EXISTS hub_finance_plans (
    projectId TEXT NOT NULL REFERENCES hub_projects(id),
    version INTEGER NOT NULL CHECK(version>0),
    currency TEXT NOT NULL CHECK(currency IN ('PEN','USD')),
    budget INTEGER CHECK(budget BETWEEN 0 AND 9999999999),
    darioBps INTEGER, companyBps INTEGER,
    author INTEGER NOT NULL CHECK(author IN (0,1)), createdAt TEXT NOT NULL,
    CHECK ((darioBps IS NULL AND companyBps IS NULL) OR
      (typeof(darioBps)='integer' AND typeof(companyBps)='integer'
      AND darioBps>=0 AND companyBps>=0 AND darioBps+companyBps<=10000)),
    PRIMARY KEY (projectId,version)
  )`,
  `CREATE TABLE IF NOT EXISTS hub_finance_entries (
    id TEXT PRIMARY KEY, projectId TEXT, planVersion INTEGER,
    currency TEXT NOT NULL CHECK(currency IN ('PEN','USD')),
    kind TEXT NOT NULL CHECK(kind IN ('advance','income','expense','payout','refund')),
    cents INTEGER NOT NULL CHECK(cents BETWEEN 1 AND 9999999999),
    date TEXT NOT NULL, note TEXT NOT NULL,
    party TEXT NOT NULL CHECK(party IN ('company','dario','ian')),
    author INTEGER NOT NULL CHECK(author IN (0,1)), createdAt TEXT NOT NULL,
    voidedAt TEXT NOT NULL DEFAULT '', voidedBy INTEGER CHECK(voidedBy IN (0,1)),
    FOREIGN KEY (projectId,planVersion) REFERENCES hub_finance_plans(projectId,version),
    CHECK ((projectId IS NULL)=(planVersion IS NULL)),
    CHECK (projectId IS NOT NULL OR (kind IN ('income','expense') AND party='company')),
    CHECK (kind='expense' OR (kind='payout' AND party<>'company')
      OR (kind IN ('advance','income','refund') AND party='company')),
    CHECK ((voidedAt='')=(voidedBy IS NULL))
  )`,
  `CREATE INDEX IF NOT EXISTS hub_finance_active ON hub_finance_entries(projectId,currency)
    WHERE voidedAt=''`
];

const uuid=value=>typeof value==='string' &&
  /^[a-f\d]{8}-[a-f\d]{4}-[1-8][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(value);
const integer=(value,min,max)=>Number.isSafeInteger(value) && value>=min && value<=max;
const exact=(value,keys)=>value!==null && typeof value==='object' && !Array.isArray(value) &&
  Object.keys(value).length===keys.length && keys.every(key=>Object.hasOwn(value,key));
const planKeys=['projectId','currency','budget','darioBps','companyBps','version'];
const entryKeys=['id','projectId','currency','kind','cents','date','note','party'];
const parties=['company','dario','ian'];

function validDay(value,now) {
  if (typeof value!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const stamp=Date.parse(value+'T00:00:00Z');
  const today=new Date(now-5*3600000).toISOString().slice(0,10);
  return Number.isFinite(stamp) && value===new Date(stamp).toISOString().slice(0,10) && value<=today;
}

function validParty({kind,party,projectId}) {
  if (!parties.includes(party)) return false;
  if (projectId==='') return party==='company' && ['income','expense'].includes(kind);
  if (kind==='expense') return true;
  if (kind==='payout') return party!=='company';
  return party==='company' && ['advance','income','refund'].includes(kind);
}

export function financeChange(body,now) {
  if (body?.kind==='void') {
    if (exact(body,['kind','id']) && uuid(body.id)) return {kind:'void',id:body.id.toLowerCase()};
    return;
  }
  if (!exact(body,['kind','item'])) return;
  const {kind,item}=body;
  if (!['PEN','USD'].includes(item?.currency)) return;
  if (kind==='plan') {
    // Los formularios anteriores al fondo de SYNPLA solo indicaban la parte de Darío.
    const {darioBps,companyBps=darioBps===null?null:0}=item;
    const undefinedSplit=darioBps===null && companyBps===null;
    if (!exact({...item,companyBps},planKeys) || !uuid(item.projectId) ||
        !integer(item.version,0,Number.MAX_SAFE_INTEGER-1) ||
        (item.budget!==null && !integer(item.budget,0,9999999999)) ||
        (!undefinedSplit && (!integer(darioBps,0,10000) || !integer(companyBps,0,10000-darioBps)))) return;
    return {kind,item:{...item,companyBps,projectId:item.projectId.toLowerCase()}};
  }
  if (kind==='entry') {
    if (!exact(item,entryKeys) || !uuid(item.id) || (item.projectId!=='' && !uuid(item.projectId)) ||
        !validParty(item) || !integer(item.cents,1,9999999999) || !validDay(item.date,now) ||
        typeof item.note!=='string' || !item.note.trim() || item.note.length>180 ||
        /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(item.note)) return;
    return {kind,item:{...item,id:item.id.toLowerCase(),projectId:item.projectId.toLowerCase(),
      note:item.note.trim()}};
  }
}

function write(db,change,author,stamp) {
  if (change.kind==='void') {
    return db.prepare(`UPDATE hub_finance_entries SET voidedBy=?,voidedAt=?
      WHERE id=? AND voidedAt='' RETURNING id`).bind(author,stamp,change.id);
  }
  const {item}=change;
  const {projectId,currency}=item;
  if (change.kind==='plan') {
    return db.prepare(`INSERT INTO hub_finance_plans
        (projectId,version,currency,budget,darioBps,companyBps,author,createdAt)
      SELECT p.id,?,?,?,?,?,?,? FROM hub_projects p WHERE p.id=?
        AND COALESCE((SELECT MAX(version) FROM hub_finance_plans WHERE projectId=p.id),0)=?
        AND NOT EXISTS (SELECT 1 FROM hub_finance_entries
          WHERE projectId=p.id AND voidedAt='' AND currency<>?)
      RETURNING version`).bind(item.version+1,currency,item.budget,item.darioBps,item.companyBps,author,stamp,
        projectId,item.version,currency);
  }
  // Primero se identifica la versión más reciente y después se compara su moneda.
  // Una revisión antigua en esa moneda nunca habilita un movimiento nuevo.
  return db.prepare(`INSERT INTO hub_finance_entries
      (id,projectId,planVersion,currency,kind,cents,date,note,party,author,createdAt)
    SELECT ?,r.projectId,p.version,?,?,?,?,?,?,?,?
    FROM (SELECT ? AS projectId) r
    LEFT JOIN hub_finance_plans p ON p.projectId=r.projectId AND p.version=(
      SELECT MAX(version) FROM hub_finance_plans WHERE projectId=r.projectId)
    WHERE r.projectId IS NULL OR p.currency=?
    ON CONFLICT(id) DO NOTHING RETURNING id`)
    .bind(item.id,currency,item.kind,item.cents,item.date,item.note,item.party,author,stamp,
      projectId || null,currency);
}

function conflict(change,author,plans,entries) {
  if (change.kind==='void') return entries.some(e=>e.id===change.id)?'already_void':'stale';
  const {item}=change;
  const plan=plans.find(p=>p.projectId===item.projectId);
  if (change.kind==='plan') {
    if (!plan && item.version===0) return 'project';
    return plan?.version===item.version?'currency':'stale';
  }
  const existing=entries.find(e=>e.id===item.id);
  if (existing) {
    if (existing.author===author && entryKeys.every(key=>existing[key]===item[key])) return;
    return 'duplicate';
  }
  return plan?'currency':'missing_plan';
}

// D1 ejecuta el cambio y ambas lecturas en un lote transaccional. Cada respuesta
// refleja el mismo instante, incluso si los dos asesores editan a la vez.
export async function financeData(db,change,author,now) {
  const batch=[...hubSchema(db),db.prepare(projectSchema),...financeSchema.map(sql=>db.prepare(sql))];
  if (change) batch.push(write(db,change,author,new Date(now).toISOString()));
  batch.push(
    db.prepare(`SELECT projectId,currency,budget,darioBps,companyBps,version FROM hub_finance_plans p
      WHERE version=(SELECT MAX(version) FROM hub_finance_plans WHERE projectId=p.projectId)
      ORDER BY projectId`),
    db.prepare(`SELECT id,COALESCE(projectId,'') AS projectId,currency,kind,cents,date,note,party,
      author,createdAt,voidedAt,voidedBy FROM hub_finance_entries ORDER BY date DESC,createdAt DESC,id`)
  );
  const results=await db.batch(batch);
  const plans=results.at(-2).results, entries=results.at(-1).results;
  if (change && !results.at(-3).results.length) {
    const error=conflict(change,author,plans,entries);
    if (error) return reply(error==='project'?400:409,{error});
  }
  return reply(200,{plans,entries});
}
