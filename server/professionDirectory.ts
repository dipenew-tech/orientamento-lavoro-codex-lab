import { DatabaseSync } from "node:sqlite";
import { normalizeSearchText } from "../src/lib/localDb";
import { createProfessionRefresh, searchProfessionRecords, type ProfessionRecord } from "./professionResearch";

export { cleanProfession } from "./professionResearch";

export function createProfessionDirectory(filename: string, fetchSource = fetch) {
  const db = new DatabaseSync(filename);
  db.exec(`PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS professions (
      profession_key TEXT PRIMARY KEY, label TEXT NOT NULL, agencies TEXT NOT NULL,
      checked_at TEXT NOT NULL
    )`);
  const entries = db.prepare("SELECT label, agencies, checked_at FROM professions ORDER BY checked_at DESC");
  const labels = db.prepare("SELECT label FROM professions ORDER BY label COLLATE NOCASE");
  const labelByKey = db.prepare("SELECT label FROM professions WHERE profession_key = ?");
  const save = db.prepare(`INSERT INTO professions VALUES (?, ?, ?, ?)
    ON CONFLICT(profession_key) DO UPDATE SET agencies = excluded.agencies, checked_at = excluded.checked_at`);

  return {
    list: () => labels.all().map(row => row.label as string),
    has: (label: string) => Boolean(labelByKey.get(normalizeSearchText(label))),
    close: () => db.close(),
    search(query: string, category?: string, municipio?: string) {
      if (category && category !== "all" && category !== "cooperatives") return [];
      if (municipio && municipio !== "all") return [];
      return searchProfessionRecords(entries.iterate() as Iterable<ProfessionRecord>, query);
    },
    refresh: createProfessionRefresh((key, label, agencies, checkedAt, available) => {
      const canonical = labelByKey.get(key)?.label as string | undefined;
      if (!canonical || available) save.run(key, label, agencies, checkedAt);
      return canonical ?? label;
    }, fetchSource),
  };
}
