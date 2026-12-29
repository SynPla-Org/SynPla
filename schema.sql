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
