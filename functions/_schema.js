// Única definición del esquema de D1 (vinculación WA_DB). Las funciones lo aplican solas
// en el primer lote de cada base, así que una base nueva no necesita preparación manual.
// Todas las sentencias usan IF NOT EXISTS: añadir una tabla es seguro, pero cambiar una
// existente requiere una migración explícita, porque SQLite no altera tablas creadas.
// Para revisar el SQL completo: npm run db:schema

// Turnos de WhatsApp y control de solicitudes del portafolio.
const contact = [
  `CREATE TABLE IF NOT EXISTS rotation (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  advisor INTEGER NOT NULL CHECK (advisor IN (0,1))
)`,
  `CREATE TABLE IF NOT EXISTS crm_requests (
  id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, created INTEGER NOT NULL,
  advisor INTEGER CHECK (advisor IN (0,1)), attempt TEXT NOT NULL,
  locked_until INTEGER NOT NULL, confirmed INTEGER NOT NULL DEFAULT 0
)`,
  `CREATE TABLE IF NOT EXISTS crm_attempts (
  source TEXT NOT NULL, created INTEGER NOT NULL
)`,
];

// Clientes, cotizaciones y proyectos del Hub.
const hub = [
  `CREATE TABLE IF NOT EXISTS hub_clients (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL, service TEXT NOT NULL,
  budget TEXT NOT NULL, detail TEXT NOT NULL, advisor INTEGER NOT NULL CHECK(advisor IN (0,1)),
  stage TEXT NOT NULL CHECK(stage IN ('new','contacted','quoted','negotiation','won','lost')),
  followUp TEXT NOT NULL, nextAction TEXT NOT NULL, createdAt TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1, intake_hash TEXT, intake_advisor INTEGER
)`,
  `CREATE TABLE IF NOT EXISTS hub_quotes (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE,
  clientId TEXT NOT NULL REFERENCES hub_clients(id), title TEXT NOT NULL,
  description TEXT NOT NULL, currency TEXT NOT NULL CHECK(currency IN ('PEN','USD')),
  cents INTEGER NOT NULL CHECK(cents BETWEEN 1 AND 9999999999),
  status TEXT NOT NULL CHECK(status IN ('draft','sent','accepted','rejected')),
  validUntil TEXT NOT NULL, createdAt TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1
)`,
  // Conserva la solicitud original solo mientras siga pendiente de confirmación en Sheets.
  `CREATE TABLE IF NOT EXISTS crm_outbox (
  id TEXT PRIMARY KEY REFERENCES hub_clients(id), payload TEXT NOT NULL,
  advisor INTEGER NOT NULL, created INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
  next_try INTEGER NOT NULL DEFAULT 0
)`,
  `CREATE TABLE IF NOT EXISTS hub_quote_terms (
  quoteId TEXT PRIMARY KEY REFERENCES hub_quotes(id), terms TEXT NOT NULL
)`,
  // En SQLite, NULL permite varios proyectos manuales con la misma restricción UNIQUE.
  `CREATE TABLE IF NOT EXISTS hub_projects (
  id TEXT PRIMARY KEY, clientId TEXT NOT NULL REFERENCES hub_clients(id),
  quoteId TEXT UNIQUE REFERENCES hub_quotes(id), title TEXT NOT NULL,
  advisor INTEGER NOT NULL CHECK(advisor IN (0,1)),
  status TEXT NOT NULL CHECK(status IN ('planned','active','paused','done')),
  due TEXT NOT NULL DEFAULT '', repo TEXT NOT NULL DEFAULT '', tasks TEXT NOT NULL,
  createdAt TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1
)`,
];

// Acceso con Google. Las sesiones y desafíos guardan solo hashes.
export const accountsSchema = `CREATE TABLE IF NOT EXISTS hub_accounts (
  advisor INTEGER PRIMARY KEY CHECK(advisor IN (0,1)), email TEXT NOT NULL UNIQUE,
  subject TEXT NOT NULL UNIQUE, revoked INTEGER NOT NULL DEFAULT 0
)`;
const auth = [
  accountsSchema,
  `CREATE TABLE IF NOT EXISTS hub_sessions (
  hash TEXT PRIMARY KEY, subject TEXT NOT NULL, expires INTEGER NOT NULL
)`,
  `CREATE TABLE IF NOT EXISTS hub_challenges (
  nonce TEXT PRIMARY KEY, expires INTEGER NOT NULL
)`,
  `CREATE TABLE IF NOT EXISTS hub_requests (
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, subject TEXT NOT NULL UNIQUE,
  expires INTEGER NOT NULL
)`,
  // Fotografía: una baja retira el identificador para siempre. Los encargos
  // antiguos conservan su referencia sin pasar a una futura alta del mismo correo.
  `CREATE TABLE IF NOT EXISTS hub_staff (
  id TEXT PRIMARY KEY NOT NULL, email TEXT UNIQUE, subject TEXT UNIQUE, name TEXT NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0 CHECK(revoked IN (0,1)),
  CHECK(revoked=1 OR (email IS NOT NULL AND subject IS NOT NULL))
)`,
  `CREATE TABLE IF NOT EXISTS hub_photo_assignments (
  id TEXT PRIMARY KEY, staffId TEXT NOT NULL REFERENCES hub_staff(id), title TEXT NOT NULL,
  brief TEXT NOT NULL, due TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('pending','active','done')),
  version INTEGER NOT NULL DEFAULT 1
)`,
  `CREATE INDEX IF NOT EXISTS hub_photo_by_staff ON hub_photo_assignments(staffId,due)`,
  `CREATE TABLE IF NOT EXISTS hub_staff_sessions (
  hash TEXT PRIMARY KEY, staffId TEXT NOT NULL REFERENCES hub_staff(id), expires INTEGER NOT NULL
)`,
  `CREATE TABLE IF NOT EXISTS hub_staff_requests (
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, subject TEXT NOT NULL UNIQUE,
  expires INTEGER NOT NULL
)`,
  `CREATE TABLE IF NOT EXISTS hub_limits (
  bucket TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires INTEGER NOT NULL
)`,
];

// Avisos por correo y resumen diario.
const notices = [
  `CREATE TABLE IF NOT EXISTS hub_mail (
  id TEXT PRIMARY KEY REFERENCES hub_clients(id) ON DELETE CASCADE,
  owner_sub TEXT NOT NULL, partner_sub TEXT, service TEXT NOT NULL,
  advisor INTEGER NOT NULL, created INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'pending', claimed_at INTEGER
)`,
  `CREATE INDEX IF NOT EXISTS hub_mail_pending ON hub_mail(created) WHERE state='pending'`,
  `CREATE TABLE IF NOT EXISTS hub_digests (
  day TEXT PRIMARY KEY, state TEXT NOT NULL, created INTEGER NOT NULL
)`,
];

// Finanzas. Montos en céntimos y porcentajes en puntos básicos. Cada revisión del plan
// es inmutable y los movimientos conservan la revisión vigente al registrarse.
const finance = [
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
  WHERE voidedAt=''`,
];

// Cohortes del portafolio. Sin datos del formulario ni vínculo con fichas del Hub.
// Los bits de opened y tried corresponden a inventario (1), tienda (2) y flujo (4).
const analytics = [
  `CREATE TABLE IF NOT EXISTS web_visits (
  sid TEXT PRIMARY KEY, created INTEGER NOT NULL, lastSeen INTEGER NOT NULL,
  opened INTEGER NOT NULL CHECK(opened BETWEEN 0 AND 7),
  tried INTEGER NOT NULL CHECK(tried BETWEEN 0 AND 7 AND (tried & opened)=tried),
  started INTEGER NOT NULL CHECK(started IN (0,1)),
  reviewed INTEGER NOT NULL CHECK(reviewed IN (0,1) AND reviewed<=started),
  confirmed INTEGER NOT NULL CHECK(confirmed IN (0,1) AND confirmed<=reviewed),
  demo INTEGER NOT NULL CHECK(demo IN (0,1,2,4) AND (demo & tried)=demo AND (demo=0 OR started=1)),
  whatsapp INTEGER NOT NULL CHECK(whatsapp IN (0,1))
)`,
  `CREATE INDEX IF NOT EXISTS web_visits_created ON web_visits(created)`,
];

// Ordenado para que cada tabla se cree después de las que referencia.
export const schema = [...contact, ...hub, ...auth, ...notices, ...finance, ...analytics];

// Bases que ya recibieron el esquema en este proceso. Si Cloudflare entrega otro objeto
// de vinculación, el esquema se vuelve a aplicar: es idempotente y solo cuesta un lote.
const ready = new WeakSet();

/**
 * Ejecuta un lote de D1 y antepone el esquema la primera vez que se usa la base.
 * Esquema y sentencias van en la misma transacción. Devuelve solo los resultados de
 * `statements`, en el mismo orden.
 */
export async function batch(db, statements) {
  const fresh = !ready.has(db);
  const prefix = fresh ? schema.map((sql) => db.prepare(sql)) : [];
  const results = await db.batch([...prefix, ...statements]);
  if (fresh) ready.add(db);
  return results.slice(prefix.length);
}

/** Asegura el esquema antes de una consulta suelta con prepare(). */
export async function ensureSchema(db) {
  if (!ready.has(db)) await batch(db, []);
}
