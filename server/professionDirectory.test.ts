import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createProfessionDirectory, cleanProfession } from "./professionDirectory";
import { createPagesProfessionRefresh, recentReviewedOffers } from "./professionResearch";
import { generateLocalFallback } from "../src/lib/fallbackGenerator";
import { generateWordDocument } from "../src/lib/wordGenerator";

const romeOffer = "/offerte-lavoro/termoidraulico_roma_11111111-1111-4111-8111-111111111111/";
const ostiaOffer = "/offerte-lavoro/termoidraulico-ostia_roma_22222222-2222-4222-8222-222222222222/";
const manpowerOffer = "/it/annuncio-lavoro/engineering/manutenzione/idraulico/123456";
const link = (href: string) => `<a href="${href}">Offerta di prova</a>`;

test("profession refresh verifies official links, deduplicates and persists", async () => {
  const directory = mkdtempSync(path.join(tmpdir(), "caritas-profession-"));
  const filename = path.join(directory, "repertorio.sqlite");
  let requests = 0;
  const fixtureFetch: typeof fetch = async input => {
    requests++;
    const url = new URL(String(input));
    assert.equal(url.search, "");
    return new Response(url.hostname === "www.randstad.it"
      ? [romeOffer, ostiaOffer, ostiaOffer, "https://example.org" + ostiaOffer].map(link).join("")
      : link(manpowerOffer));
  };

  try {
    const db = createProfessionDirectory(filename, fixtureFetch);
    try {
      const [result, duplicate] = await Promise.all([
        db.refresh("Idraulico", "Ostia"),
        db.refresh("IDRAULICO", "Ostia"),
      ]);
      assert.equal(requests, 2);
      assert.equal(duplicate.profession, "Idraulico");
      assert.deepEqual(db.list(), ["Idraulico"]);
      assert.deepEqual(result.cooperatives.map(agency => agency.sourceUrl), [
        "https://www.randstad.it/trova-filiale/",
        "https://www.manpower.it/it/chi-siamo/cerca-filiale",
      ]);

      const letter = generateLocalFallback({
        recipientName: "Mario Prova",
        nationality: "Italia",
        italianLevel: "Buono",
        jobSought: result.profession,
        zoneResident: "Ostia",
        zoneJobSought: "Ostia",
      }, result.cooperatives);
      assert.match(letter.subject, /Idraulico/);
      assert.equal(letter.cooperatives.length, 2);
      assert.ok(letter.publicOffices.some(office => /Ostia/.test(office.name)));
      assert.ok((await generateWordDocument(letter)).size > 0);
    } finally {
      db.close();
    }

    const reopened = createProfessionDirectory(filename, fixtureFetch);
    try {
      assert.ok(reopened.has("IDRAULICO"));
      assert.deepEqual(reopened.list(), ["Idraulico"]);
      assert.equal(reopened.search("idraulico", "cooperatives").length, 2);
      assert.deepEqual(reopened.search("idraulico", "schools"), []);
    } finally {
      reopened.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("a partial outage preserves valid matches and an unmatched profession stays selectable", async () => {
  const db = createProfessionDirectory(":memory:", async input => String(input).includes("randstad")
    ? new Response(link(romeOffer))
    : new Response(null, { status: 503 }));
  try {
    const match = await db.refresh("Idraulico", "Ostia");
    assert.equal(match.cooperatives.length, 1);
    assert.match(match.note, /temporaneamente/);
    const missing = await db.refresh("Orologiaio", "Ostia");
    assert.deepEqual(missing.cooperatives, []);
    assert.match(missing.note, /Nessuna agenzia pertinente/);
    assert.ok(db.has("Orologiaio"));
    assert.equal(cleanProfession("  tecnico   CAD "), "tecnico CAD");
    assert.equal(cleanProfession(" <script> "), "");
    assert.equal(cleanProfession("Altro"), "");
  } finally {
    db.close();
  }
});

test("reviewed agency links match the profession and expire after the stated Rome date", () => {
  assert.equal(recentReviewedOffers("idraulico", new Date("2026-12-01T10:00:00Z")).length, 2);
  assert.equal(recentReviewedOffers("orologiaio", new Date("2026-12-01T10:00:00Z")).length, 0);
  assert.equal(recentReviewedOffers("idraulico", new Date("2026-12-20T23:00:00Z")).length, 1);
  assert.equal(recentReviewedOffers("idraulico", new Date("2026-12-31T23:00:00Z")).length, 0);
});

test("Pages uses a fresh official index for professions without manually reviewed offers", async () => {
  const valid = "https://www.randstad.it/offerte-lavoro/addetto-mensa_roma_11111111-1111-4111-8111-111111111111/";
  const invalid = valid.replace("www.randstad.it", "example.org").replace("addetto-mensa", "falegname");
  const check = (checkedAt: string) => createPagesProfessionRefresh(
    (_key, label) => label,
    async (input, options) => {
      assert.equal(options?.redirect, "manual");
      return String(input).includes("raw.githubusercontent.com")
        ? Response.json({ checkedAt, offers: [{ url: valid }, { url: invalid }] })
        : new Response(null, { status: 503 });
    },
  );
  const fresh = new Date().toISOString();
  const result = await check(fresh)("Addetto mensa", "Ostia");
  assert.deepEqual(result.cooperatives.map(agency => agency.sourceUrl), ["https://www.randstad.it/trova-filiale/"]);
  assert.match(result.note, /Agenzie pertinenti/);
  assert.deepEqual((await check(fresh)("Falegname", "Ostia")).cooperatives, []);
  assert.deepEqual((await check("2020-01-01T00:00:00Z")("Addetto mensa", "Ostia")).cooperatives, []);
});
