import { DatabaseSync } from "node:sqlite";
import type { Cooperative } from "../src/types";
import { type DatabaseSearchResult, normalizeSearchText } from "../src/lib/localDb";

const sources = [
  {
    name: "Randstad Italia",
    listing: "https://www.randstad.it/offerte-lavoro/re-lazio/ci-roma/",
    offer: /^\/offerte-lavoro\/([^/_]+)_roma_[a-f0-9-]{36}\/$/i,
  },
  {
    name: "Manpower Italia",
    listing: "https://www.manpower.it/it/trova-lavoro/citta/roma",
    offer: /^\/it\/annuncio-lavoro\/[^/]+\/[^/]+\/([^/]+)\/\d+\/?$/i,
  },
];

const refreshInterval = 15 * 60 * 1000;

export function cleanProfession(value: unknown): string {
  if (typeof value !== "string") return "";
  const label = value.trim().replace(/\s+/g, " ");
  return label.length >= 2 && label.length <= 80 &&
    /^[\p{L}][\p{L}\p{M}0-9 '\u2019()./+-]*$/u.test(label) &&
    !["altro", "nuova professione"].includes(normalizeSearchText(label)) ? label : "";
}

type Offer = { agency: string; title: string; url: string };

function readOffers(source: typeof sources[number], html: string): Offer[] {
  const listing = new URL(source.listing);
  const offers = new Map<string, Offer>();
  for (const link of html.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"'<>]+)["']/gi)) {
    const url = URL.parse(link[1], listing);
    if (!url || url.origin !== listing.origin) continue;
    const match = source.offer.exec(url.pathname);
    if (!match) continue;
    const title = normalizeSearchText(match[1]);
    offers.set(url.pathname, { agency: source.name, title, url: listing.origin + url.pathname });
  }
  return [...offers.values()];
}

function matchesProfession(title: string, profession: string): boolean {
  const words = ` ${title} `;
  if (words.includes(` ${profession} `)) return true;
  return /^(?:idraulic[oaie]|termoidraulic[oaie])$/.test(profession) &&
    /\b(?:idraulic[oaie]|termoidraulic[oaie])\b/.test(title);
}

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

  async function loadOffers() {
    const results = await Promise.allSettled(sources.map(async source => {
      const response = await fetchSource(source.listing, {
        signal: AbortSignal.timeout(6500),
        redirect: "error",
      });
      if (!response.ok) throw new Error("Fonte non disponibile");
      const html = await response.text();
      const offers = readOffers(source, html);
      if (!offers.length) throw new Error("Nessun link leggibile nella fonte");
      return offers;
    }));
    return {
      offers: results.flatMap(result => result.status === "fulfilled" ? result.value : []),
      checkedAt: new Date().toISOString(),
      available: results.some(result => result.status === "fulfilled"),
      incomplete: results.some(result => result.status === "rejected"),
    };
  }

  let cache: { expires: number; value: ReturnType<typeof loadOffers> } | undefined;

  return {
    list: () => labels.all().map(row => row.label as string),
    has: (label: string) => Boolean(labelByKey.get(normalizeSearchText(label))),
    close: () => db.close(),
    search(query: string, category?: string, municipio?: string): DatabaseSearchResult[] {
      if (category && category !== "all" && category !== "cooperatives") return [];
      if (municipio && municipio !== "all") return [];

      const terms = normalizeSearchText(query).split(" ").filter(Boolean);
      const matches = new Map<string, DatabaseSearchResult>();
      for (const { label, agencies, checked_at } of entries.iterate()) {
        for (const agency of JSON.parse(String(agencies)) as Cooperative[]) {
          const searchable = normalizeSearchText(`${label} ${agency.name} ${agency.description}`);
          if (!agency.sourceUrl || matches.has(agency.sourceUrl) || !terms.every(term => searchable.includes(term))) continue;
          matches.set(agency.sourceUrl, {
            ...agency,
            email: agency.email ?? "",
            category: "Cooperativa / Agenzia",
            municipio: "Roma",
            profession: String(label),
            checkedAt: String(checked_at),
          });
        }
      }
      return [...matches.values()];
    },
    async refresh(label: string, zone: string) {
      const key = normalizeSearchText(label);
      if (!cache || cache.expires <= Date.now()) {
        cache = { expires: Date.now() + refreshInterval, value: loadOffers() };
        const current = cache;
        void current.value.then(result => {
          if (result.incomplete) current.expires = Math.min(current.expires, Date.now() + 60_000);
        });
      }
      const { offers, checkedAt, available, incomplete } = await cache.value;
      const zoneKey = normalizeSearchText(zone);
      const inRequestedZone = (offer: Offer) => zoneKey && ` ${offer.title} `.includes(` ${zoneKey} `) ? 1 : 0;
      const matches = offers.filter(offer => matchesProfession(offer.title, key))
        .sort((a, b) => inRequestedZone(b) - inRequestedZone(a));
      const byAgency = new Map<string, Offer>();
      for (const offer of matches) {
        if (!byAgency.has(offer.agency)) byAgency.set(offer.agency, offer);
      }
      const agencies = [...byAgency.values()];
      const cooperatives: Cooperative[] = agencies.map(offer => ({
        name: offer.agency,
        address: "",
        phone: "",
        hours: "",
        description: `Annuncio pertinente nel repertorio ufficiale per Roma: ${offer.title}. Verifica sul sito sede, disponibilità e condizioni di candidatura.`,
        sourceUrl: offer.url,
      }));
      const canonical = labelByKey.get(key)?.label as string | undefined;
      // Preserve the last evidence through a total outage, but only return current matches.
      if (!canonical || available) save.run(key, label, JSON.stringify(cooperatives), checkedAt);
      return {
        profession: canonical ?? label,
        cooperatives,
        note: [
          cooperatives.length ? "Fonti ufficiali delle agenzie consultate per Roma. La disponibilità delle singole offerte va controllata sul sito." :
            "Nessuna agenzia pertinente verificata nelle fonti disponibili per Roma. La lettera include i riferimenti territoriali generali.",
          incomplete ? "Una o più fonti risultano temporaneamente non consultabili." : "",
        ].filter(Boolean).join(" "),
      };
    },
  };
}
