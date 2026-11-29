import { createHash } from "node:crypto";
import { localDb, municipioOffices, municipioSchools, normalizeSearchText } from "../src/lib/localDb";

const sql = (value?: string) => value === undefined ? "NULL" : "'" + value.replaceAll("'", "''") + "'";
const location = (value: string) => value.replace(/^Municipio\s+/i, "").trim().toUpperCase();
const key = (name: string, address: string) => createHash("sha256")
  .update(JSON.stringify([normalizeSearchText(name), normalizeSearchText(address)]))
  .digest("hex");

console.log(`CREATE TABLE IF NOT EXISTS directory_entries (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  municipio TEXT NOT NULL,
  entry_json TEXT NOT NULL CHECK(json_valid(entry_json)),
  UNIQUE(kind, municipio, id)
);
CREATE INDEX IF NOT EXISTS directory_entries_location ON directory_entries(municipio, kind);`);

for (const [kind, catalog] of [
  ["sportello", municipioOffices],
  ["scuola", municipioSchools],
  ["lavoro", localDb],
] as const) {
  for (const [group, entries] of Object.entries(catalog)) {
    for (const entry of entries) {
      const municipio = location(entry.municipio || (kind === "lavoro" ? "" : group));
      // Retain the original group so existing profession and zone mappings can be reproduced.
      const id = key(kind + " " + group + " " + entry.name, entry.address);
      console.log(`INSERT INTO directory_entries VALUES (${[id, kind, municipio, JSON.stringify({ group, ...entry })].map(sql).join(", ")})
ON CONFLICT(id) DO UPDATE SET municipio=excluded.municipio, entry_json=excluded.entry_json;`);
    }
  }
}
