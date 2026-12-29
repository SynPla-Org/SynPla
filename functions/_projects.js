// En SQLite, NULL permite varios proyectos manuales con la misma restricción UNIQUE.
export const projectSchema = `CREATE TABLE IF NOT EXISTS hub_projects (
  id TEXT PRIMARY KEY, clientId TEXT NOT NULL REFERENCES hub_clients(id),
  quoteId TEXT UNIQUE REFERENCES hub_quotes(id), title TEXT NOT NULL,
  advisor INTEGER NOT NULL CHECK(advisor IN (0,1)),
  status TEXT NOT NULL CHECK(status IN ('planned','active','paused','done')),
  due TEXT NOT NULL DEFAULT '', repo TEXT NOT NULL DEFAULT '', tasks TEXT NOT NULL,
  createdAt TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1
)`;

export const validRepo = value => typeof value==='string' && value!=='.' && value!=='..' &&
  /^[A-Za-z0-9_.-]{1,100}$/.test(value);

export function projectFields(item,{uuid,text,date}) {
  const {clientId,quoteId,title,advisor,status,due,repo,tasks,version}=item;
  if (!uuid(clientId) || (quoteId!=='' && (!version || !uuid(quoteId))) ||
      !text(title,140) || !title.trim() || ![0,1].includes(advisor) ||
      !['planned','active','paused','done'].includes(status) || !date(due) ||
      (repo!=='' && !validRepo(repo)) || !Array.isArray(tasks) || tasks.length>50 ||
      !tasks.every(t=>text(t?.title,200) && t.title.trim() && typeof t.done==='boolean')) return;
  return {clientId:clientId.toLowerCase(),quoteId:quoteId.toLowerCase() || null,title:title.trim(),
    advisor,status,due,repo,tasks:JSON.stringify(tasks.map(t=>({title:t.title.trim(),done:t.done})))};
}

const kickoff = JSON.stringify([
  'Confirmar alcance y entregables con el cliente',
  'Acordar fechas y responsables',
  'Preparar el repositorio y los accesos'
].map(title=>({title,done:false})));

// En el lote de D1, changes() solo permite continuar si la escritura anterior afectó
// una fila. La versión por sí sola no distingue un reintento de una actualización real.
export function acceptedProject(db,id,version) {
  return db.prepare(`INSERT INTO hub_projects
      (id,clientId,quoteId,title,advisor,status,tasks,createdAt)
    SELECT ?,q.clientId,q.id,q.title,c.advisor,'planned',?,?
    FROM hub_quotes q JOIN hub_clients c ON q.clientId=c.id
    WHERE changes()=1 AND q.id=? AND q.version=? AND q.status='accepted'
    ON CONFLICT(quoteId) DO NOTHING`)
    .bind(crypto.randomUUID(),kickoff,new Date().toISOString(),id,version);
}

export const readProjects = `SELECT id,clientId,COALESCE(quoteId,'') AS quoteId,title,
  advisor,status,due,repo,tasks,createdAt,version
  FROM hub_projects ORDER BY createdAt DESC,id`;
