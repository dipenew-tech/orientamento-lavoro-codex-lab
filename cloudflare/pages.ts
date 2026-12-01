import { generateLocalFallback } from "../src/lib/fallbackGenerator";
import { normalizeSearchText, searchLocalDatabase } from "../src/lib/localDb";
import { standardProfessions } from "../src/lib/professionOptions";
import { cleanProfession, createAgencySearch, createPagesProfessionRefresh, searchProfessionRecords, type ProfessionRecord } from "../server/professionResearch";

interface Statement {
  bind(...values: (string | number)[]): Statement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
}

interface Environment {
  ASSETS: { fetch(request: Request): Promise<Response> };
  PROFESSION_DB: { prepare(sql: string): Statement };
}

const saveProfession = `INSERT INTO professions (profession_key, label, agencies, checked_at)
  VALUES (?, ?, ?, ?)
  ON CONFLICT(profession_key) DO UPDATE SET
    agencies = CASE WHEN ? AND excluded.checked_at >= professions.checked_at THEN excluded.agencies ELSE professions.agencies END,
    checked_at = CASE WHEN ? AND excluded.checked_at >= professions.checked_at THEN excluded.checked_at ELSE professions.checked_at END
  RETURNING label`;

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Caritas-Release": "v3.2.4-test" } });

async function readObject(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  let length = 0;
  let text = "";
  const decoder = new TextDecoder();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > 4096) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
  const input = JSON.parse(text + decoder.decode());
  return input && typeof input === "object" && !Array.isArray(input) ? input : null;
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 150;
}

export default {
  async fetch(request: Request, env: Environment) {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    if (pathname === "/api/admin/log-letter") return json({ storedOnDevice: true });
    if (pathname === "/api/admin/send-stats-email") return json({ success: false, message: "Invio email disattivato." });
    const db = env.PROFESSION_DB;

    try {
      if (pathname === "/api/professions" && request.method === "GET") {
        const { results } = await db.prepare("SELECT label FROM professions ORDER BY label COLLATE NOCASE").all<{ label: string }>();
        return json({ professions: results.map(row => row.label) });
      }
      if (!["/api/generate-letter", "/api/search-database", "/api/search-agencies"].includes(pathname) || request.method !== "POST") {
        return json({ error: "Risorsa non disponibile." }, 404);
      }

      const input = await readObject(request).catch(() => null);
      if (!input) return json({ error: "Richiesta non valida." }, 400);

      if (pathname === "/api/search-agencies") {
        const result = await createAgencySearch()(input);
        return result ? json(result) : json({ error: "Controlla professione e zona." }, 400);
      }

      if (pathname === "/api/search-database") {
        const query = typeof input.query === "string" ? input.query.slice(0, 100) : "";
        const category = typeof input.category === "string" ? input.category : undefined;
        const municipio = typeof input.municipio === "string" ? input.municipio : undefined;
        let dynamicResults = [];
        if ((!category || ["all", "cooperatives"].includes(category)) && (!municipio || municipio === "all")) {
          const { results } = await db.prepare(`SELECT label, agencies, checked_at FROM professions
            WHERE agencies <> '[]' ORDER BY checked_at DESC`).all<ProfessionRecord>();
          dynamicResults = searchProfessionRecords(results, query);
        }
        const results = [...searchLocalDatabase(query, category, municipio), ...dynamicResults];
        return json({ success: true, total: results.length, results, dynamicResults });
      }

      const { jobSought, nationality, italianLevel, zoneResident, zoneJobSought, recipientName } = input;
      if (![jobSought, nationality, italianLevel, zoneResident, zoneJobSought].every(isText)) {
        return json({ error: "Controlla professione, zone, nazionalità e livello di italiano." }, 400);
      }
      const profession = cleanProfession(jobSought);
      if (input.newProfession === true && !profession) {
        return json({ error: "Inserisci un nome valido per la professione." }, 400);
      }
      const key = normalizeSearchText(profession);
      const standard = standardProfessions.find(label => normalizeSearchText(label) === key);
      const fields = {
        gender: input.gender === "F" ? "F" : "M",
        officinaOpportunity: input.officinaOpportunity === true,
        recipientName: isText(recipientName) ? recipientName : "",
        nationality, italianLevel, zoneResident, zoneJobSought, jobSought: standard ?? jobSought,
      };
      const stored = profession && !standard && input.newProfession !== true
        ? await db.prepare("SELECT label FROM professions WHERE profession_key = ?").bind(key).first<{ label: string }>()
        : null;
      if (standard || (input.newProfession !== true && !stored)) return json(generateLocalFallback(fields));

      // Keep I/O request-scoped. An isolate can serve simultaneous requests.
      const refresh = createPagesProfessionRefresh(async (key, label, agencies, checkedAt, available) => {
        const row = await db.prepare(saveProfession)
          .bind(key, label, agencies, checkedAt, Number(available), Number(available)).first<{ label: string }>();
        if (!row) throw new Error("Professione non salvata");
        return row.label;
      });
      const result = await refresh(profession, zoneJobSought);
      return json({
        ...generateLocalFallback({ ...fields, jobSought: result.profession }, result.cooperatives),
        professionNote: result.note,
        savedProfession: result.profession,
      });
    } catch (error) {
      console.error("Richiesta repertorio non riuscita:", error);
      return json({ error: "Impossibile completare la richiesta. Riprova." }, 503);
    }
  },
};
