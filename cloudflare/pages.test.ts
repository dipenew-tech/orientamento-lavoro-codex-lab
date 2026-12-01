import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import pages from "./pages";
import { generateWordDocument } from "../src/lib/wordGenerator";

test("Pages handler persists a profession through D1 and exports the official agency contact", async t => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(readFileSync(new URL("./schema.sql", import.meta.url), "utf8"));
  const offer = "https://www.randstad.it/offerte-lavoro/termoidraulico_roma_11111111-1111-4111-8111-111111111111/";
  t.mock.method(globalThis, "fetch", async (url: string) => url.includes("randstad")
    ? new Response(`<a href="${offer}">Offerta fittizia</a>`)
    : new Response(null, { status: 503 }));
  const env = {
    ASSETS: { fetch: async () => new Response("indice statico") },
    PROFESSION_DB: {
      prepare(sql: string) {
        const statement = db.prepare(sql);
        const adapter = (values: (string | number)[]) => ({
          bind: (...values: (string | number)[]) => adapter(values),
          first: async <T>() => statement.get(...values) as T ?? null,
          all: async <T>() => ({ results: statement.all(...values) as T[] }),
        });
        return adapter([]);
      },
    },
  };
  const call = (path: string, input?: unknown) => pages.fetch(new Request("https://example.test" + path, input === undefined
    ? undefined
    : { method: "POST", body: JSON.stringify(input) }), env);
  assert.equal(await (await call("/")).text(), "indice statico");
  const input = {
    jobSought: "Idraulico", newProfession: true, recipientName: "Mario Prova", nationality: "Italia",
    italianLevel: "Buono", zoneResident: "Ostia", zoneJobSought: "Ostia",
  };
  const lookup = await call("/api/search-agencies", { profession: "Idraulico", zone: "Ostia" });
  assert.equal(lookup.status, 200);
  assert.equal((await lookup.json()).cooperatives[0].sourceUrl, "https://www.randstad.it/trova-filiale/");
  assert.deepEqual(await (await call("/api/professions")).json(), { professions: [] });
  assert.equal((await call("/api/search-agencies", { profession: "", zone: "Ostia" })).status, 400);

  const response = await call("/api/generate-letter", input);
  assert.equal(response.status, 200);
  const letter = await response.json();
  assert.equal(letter.savedProfession, "Idraulico");
  assert.equal(letter.cooperatives[0].sourceUrl, "https://www.randstad.it/trova-filiale/");
  assert.match(letter.professionNote, /temporaneamente/);
  assert.ok((await generateWordDocument(letter)).size > 1000);

  const repeated = await (await call("/api/generate-letter", { ...input, jobSought: "IDRAULICO", newProfession: false })).json();
  assert.equal(repeated.savedProfession, "Idraulico");
  assert.deepEqual(await (await call("/api/professions")).json(), { professions: ["Idraulico"] });
  const directory = await (await call("/api/search-database", { query: "idraulico" })).json();
  assert.equal(directory.dynamicResults[0].sourceUrl, "https://www.randstad.it/trova-filiale/");
  assert.equal((await call("/api/generate-letter", { ...input, jobSought: "Altro" })).status, 400);
  assert.equal((await (await call("/api/admin/send-stats-email", {})).json()).success, false);
});
