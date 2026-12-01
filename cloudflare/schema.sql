CREATE TABLE IF NOT EXISTS professions (
  profession_key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  agencies TEXT NOT NULL,
  checked_at TEXT NOT NULL
);
