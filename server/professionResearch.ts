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

const reviewedOffers = [
  {
    agency: "Randstad Italia",
    title: "Manutentore termoidraulico",
    url: "https://www.randstad.it/offerte-lavoro/manutentore-termoidraulico_roma_d5480187-7c4e-479c-b2b5-f245b8362187/",
    validUntil: "2026-12-20",
  },
  {
    agency: "Manpower Italia",
    title: "Termoidraulico manutentore e installatore",
    url: "https://www.manpower.it/it/annuncio-lavoro/engineering/manutenzione-e-riparazione/termoidraulico-manutentore-ed-installatore/1066424",
    validUntil: "2026-12-31",
  },
];

function romeDate(date: Date): string {
  return Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(date);
}

export function recentReviewedOffers(profession: string, date: Date) {
  const day = romeDate(date);
  return reviewedOffers.filter(offer => day >= "2026-12-01" && day <= offer.validUntil &&
    matchesProfession(normalizeSearchText(offer.title), profession));
}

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

export interface ProfessionRecord {
  label: string;
  agencies: string;
  checked_at: string;
}

export function searchProfessionRecords(rows: Iterable<ProfessionRecord>, query: string): DatabaseSearchResult[] {
  const terms = normalizeSearchText(query).split(" ").filter(Boolean);
  const matches = new Map<string, DatabaseSearchResult>();
  for (const { label, agencies, checked_at } of rows) {
    for (const agency of JSON.parse(String(agencies)) as Cooperative[]) {
      if (agency.sourceValidUntil && romeDate(new Date()) > agency.sourceValidUntil) continue;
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
}

export function createProfessionRefresh(saveProfession: (
  key: string, label: string, agencies: string, checkedAt: string, available: boolean,
) => string | Promise<string>, fetchSource = fetch) {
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

  return async function refresh(label: string, zone: string) {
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
    const reviewed = !agencies.length ? recentReviewedOffers(key, new Date(checkedAt)) : [];
    const cooperatives: Cooperative[] = agencies.map(offer => ({
      name: offer.agency,
      address: "",
      phone: "",
      hours: "",
      description: `Annuncio pertinente nel repertorio ufficiale per Roma: ${offer.title}. Verifica sul sito sede, disponibilità e condizioni di candidatura.`,
      sourceUrl: offer.url,
    }));
    for (const offer of reviewed) {
      cooperatives.push({
        name: offer.agency,
        address: "",
        phone: "",
        hours: "",
        description: `Annuncio per Roma e dintorni: ${offer.title}. Verificato sulla fonte ufficiale il 01/12/2026. Controlla se è ancora aperto prima di candidarti.`,
        sourceUrl: offer.url,
        sourceValidUntil: offer.validUntil,
      });
    }
    const canonical = await saveProfession(key, label, JSON.stringify(cooperatives), checkedAt, available || reviewed.length > 0);
    return {
      profession: canonical,
      cooperatives,
      note: [
        reviewed.length ? "La lettera include annunci ufficiali verificati il 01/12/2026. Controlla la disponibilità sul sito dell’agenzia." :
          cooperatives.length ? "Fonti ufficiali delle agenzie consultate per Roma. La disponibilità delle singole offerte va controllata sul sito." :
          "Nessuna agenzia pertinente verificata nelle fonti disponibili per Roma. La lettera include i riferimenti territoriali generali.",
        incomplete ? "Una o più fonti risultano temporaneamente non consultabili." : "",
      ].filter(Boolean).join(" "),
    };
  };
}
