-- Cluster Threeads telemetry (Cloudflare D1). Apply: npx wrangler d1 execute cluster-threeads --remote --file=schema.sql
CREATE TABLE IF NOT EXISTS installs (
  id TEXT PRIMARY KEY,          -- the random id the app made (not derived from the car)
  first_seen INTEGER NOT NULL,  -- ms, server time
  last_seen INTEGER NOT NULL,
  version TEXT,
  units TEXT,
  vin TEXT,
  vin_from INTEGER,             -- the control unit that answered (0x40 BDC, 0x12 DME, 0x60 KOMBI)
  ecus TEXT                     -- JSON [{a, idx}]
);
CREATE TABLE IF NOT EXISTS reports (
  install TEXT NOT NULL,
  at INTEGER NOT NULL,          -- ms, the car's clock
  received INTEGER NOT NULL,
  version TEXT,
  signs INTEGER NOT NULL,
  incidents INTEGER NOT NULL,
  PRIMARY KEY (install, at)
);
CREATE INDEX IF NOT EXISTS reports_received ON reports (install, received);
CREATE TABLE IF NOT EXISTS signs (
  install TEXT NOT NULL,
  t INTEGER NOT NULL,
  type TEXT NOT NULL,
  value INTEGER,
  sup TEXT,
  sup2 TEXT,
  info TEXT,
  side TEXT,
  x REAL,                       -- metres ahead of the car
  y REAL,                       -- metres to the side
  speed INTEGER                 -- km/h
);
CREATE INDEX IF NOT EXISTS signs_type ON signs (type, value);
CREATE TABLE IF NOT EXISTS incidents (
  install TEXT NOT NULL,
  t INTEGER NOT NULL,
  version TEXT,
  level TEXT,
  msg TEXT,
  log TEXT                      -- JSON array of the log lines before it
);
CREATE INDEX IF NOT EXISTS incidents_t ON incidents (t);
