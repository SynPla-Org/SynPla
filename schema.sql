CREATE TABLE IF NOT EXISTS rotation (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  advisor INTEGER NOT NULL CHECK (advisor IN (0,1))
);

-- La función de cotizaciones también inicializa estas tablas en bases existentes.
CREATE TABLE IF NOT EXISTS crm_requests (
  id TEXT PRIMARY KEY,
  fingerprint TEXT NOT NULL,
  created INTEGER NOT NULL,
  advisor INTEGER CHECK (advisor IN (0,1)),
  attempt TEXT NOT NULL,
  locked_until INTEGER NOT NULL,
  confirmed INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS crm_attempts (
  source TEXT NOT NULL,
  created INTEGER NOT NULL
);

-- Solo los dos asesores autenticados pueden consultar los datos del Hub.
CREATE TABLE IF NOT EXISTS hub_clients (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL, service TEXT NOT NULL,
  budget TEXT NOT NULL, detail TEXT NOT NULL, advisor INTEGER NOT NULL CHECK(advisor IN (0,1)),
  stage TEXT NOT NULL CHECK(stage IN ('new','contacted','quoted','negotiation','won','lost')),
  followUp TEXT NOT NULL, nextAction TEXT NOT NULL, createdAt TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1, intake_hash TEXT, intake_advisor INTEGER
);

CREATE TABLE IF NOT EXISTS hub_quotes (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE,
  clientId TEXT NOT NULL REFERENCES hub_clients(id), title TEXT NOT NULL,
  description TEXT NOT NULL, currency TEXT NOT NULL CHECK(currency IN ('PEN','USD')),
  cents INTEGER NOT NULL CHECK(cents BETWEEN 1 AND 9999999999),
  status TEXT NOT NULL CHECK(status IN ('draft','sent','accepted','rejected')),
  validUntil TEXT NOT NULL, createdAt TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1
);

-- Conserva la solicitud original solo si sigue pendiente de confirmación en Sheets.
CREATE TABLE IF NOT EXISTS crm_outbox (
  id TEXT PRIMARY KEY REFERENCES hub_clients(id), payload TEXT NOT NULL,
  advisor INTEGER NOT NULL, created INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
  next_try INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS hub_quote_terms (
  quoteId TEXT PRIMARY KEY REFERENCES hub_quotes(id), terms TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS hub_projects (
  id TEXT PRIMARY KEY, clientId TEXT NOT NULL REFERENCES hub_clients(id),
  quoteId TEXT UNIQUE REFERENCES hub_quotes(id), title TEXT NOT NULL,
  advisor INTEGER NOT NULL CHECK(advisor IN (0,1)),
  status TEXT NOT NULL CHECK(status IN ('planned','active','paused','done')),
  due TEXT NOT NULL DEFAULT '', repo TEXT NOT NULL DEFAULT '', tasks TEXT NOT NULL,
  createdAt TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS hub_digests (
  day TEXT PRIMARY KEY, state TEXT NOT NULL, created INTEGER NOT NULL
);

-- Finanzas de SYNPLA. Montos en céntimos y porcentajes en puntos básicos.
CREATE TABLE IF NOT EXISTS hub_finance_plans (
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
  );

CREATE TABLE IF NOT EXISTS hub_finance_entries (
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
  );

CREATE INDEX IF NOT EXISTS hub_finance_active ON hub_finance_entries(projectId,currency)
    WHERE voidedAt='';
