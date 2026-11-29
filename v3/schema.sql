PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS professions (
 id TEXT PRIMARY KEY, label TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS agencies (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, address TEXT NOT NULL, municipio TEXT NOT NULL,
 phone TEXT, email TEXT, hours TEXT, UNIQUE(name,address)
);
CREATE TABLE IF NOT EXISTS matches (
 profession_id TEXT NOT NULL REFERENCES professions(id),
 agency_id TEXT NOT NULL REFERENCES agencies(id),
 evidence TEXT NOT NULL, sources_json TEXT NOT NULL, verified_at TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('candidate','verified','rejected')),
 PRIMARY KEY(profession_id,agency_id)
);
CREATE TABLE IF NOT EXISTS research_jobs (
 id TEXT PRIMARY KEY, profession_id TEXT NOT NULL REFERENCES professions(id),
 municipio TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('queued','running','completed','failed')),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_job ON research_jobs(profession_id,municipio) WHERE status IN ('queued','running');
