import type { Cooperative } from "../src/types";
import { type DatabaseSearchResult, normalizeSearchText } from "../src/lib/localDb";

const sources = [
  {
    name: "Randstad Italia",
    contact: "https://www.randstad.it/trova-filiale/",
    listing: "https://www.randstad.it/offerte-lavoro/re-lazio/ci-roma/",
    offer: /^\/offerte-lavoro\/([^/_]+)_roma_[a-f0-9-]{36}\/$/i,
  },
  {
    name: "Manpower Italia",
    contact: "https://www.manpower.it/it/chi-siamo/cerca-filiale",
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

function agencyContact(name: string, profession: string, evidence: Partial<Cooperative> = {}): Cooperative {
  return {
    ...evidence,
    name,
    address: "",
    phone: "",
    hours: "",
    description: `Agenzia con attività di selezione documentata per ${profession} nell’area di Roma. Usa il sito ufficiale per trovare la filiale e chiedere come candidarti.`,
    sourceUrl: sources.find(source => source.name === name)?.contact,
  };
}

export interface ProfessionRecord {
  label: string;
  agencies: string;
  checked_at: string;
}

export function searchProfessionRecords(rows: Iterable<ProfessionRecord>, query: string): DatabaseSearchResult[] {
  const terms = normalizeSearchText(query).split(" ").filter(Boolean);
  const matches = new Map<string, DatabaseSearchResult>();
  const now = new Date();
  const today = romeDate(now);
  for (const { label, agencies, checked_at } of rows) {
    for (const recorded of JSON.parse(String(agencies)) as Cooperative[]) {
      const agency = sources.some(source => source.name === recorded.name)
        ? agencyContact(recorded.name, label, recorded)
        : recorded;
      if (agency.sourceValidUntil && today > agency.sourceValidUntil) continue;
      if (agency.sourceExpiresAt && now.getTime() > Date.parse(agency.sourceExpiresAt)) continue;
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

export async function collectAgencyOffers(fetchSource = fetch) {
  const results = await Promise.allSettled(sources.map(async source => {
    const response = await fetchSource(source.listing, {
      signal: AbortSignal.timeout(6500),
      redirect: "manual",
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


const snapshotUrl = "https://raw.githubusercontent.com/dipenew-tech/orientamento-lavoro-codex-lab/caritas-offers/offers.json";
const snapshotLifetime = 12 * 60 * 60 * 1000;

async function readPublishedOffers(fetchSource: typeof fetch, url: string) {
  const response = await fetchSource(url, { signal: AbortSignal.timeout(6500), redirect: "manual" });
  if (!response.ok) return null;
  const snapshot = await response.json();
  const checkedAt = new Date(snapshot.checkedAt);
  const age = Date.now() - checkedAt.getTime();
  if (!(age >= 0 && age <= snapshotLifetime) || !Array.isArray(snapshot.offers)) return null;
  const offers: Offer[] = [];
  for (const value of snapshot.offers.slice(0, 250)) {
    if (typeof value?.url !== "string") continue;
    const url = URL.parse(value.url);
    if (!url || url.search || url.hash || url.username || url.password) continue;
    const source = sources.find(item => new URL(item.listing).origin === url.origin);
    const match = source?.offer.exec(url.pathname);
    if (source && match) offers.push({ agency: source.name, title: normalizeSearchText(match[1]), url: url.href });
  }
  return offers.length ? { checkedAt, offers } : null;
}

export function createPagesProfessionRefresh(save: Parameters<typeof createProfessionRefresh>[0], fetchSource = fetch) {
  return createProfessionRefresh(save, fetchSource, snapshotUrl);
}

export function createProfessionRefresh(saveProfession: (
  key: string, label: string, agencies: string, checkedAt: string, available: boolean,
) => string | Promise<string>, fetchSource = fetch, publishedUrl?: string) {

  let cache: { expires: number; value: ReturnType<typeof collectAgencyOffers> } | undefined;

  return async function refresh(label: string, zone: string) {
    const key = normalizeSearchText(label);
    if (!cache || cache.expires <= Date.now()) {
      cache = { expires: Date.now() + refreshInterval, value: collectAgencyOffers(fetchSource) };
      const current = cache;
      void current.value.then(result => {
        if (result.incomplete) current.expires = Math.min(current.expires, Date.now() + 60_000);
      });
    }
    const index = publishedUrl ? readPublishedOffers(fetchSource, publishedUrl).catch(() => null) : null;
    const [{ offers, checkedAt, available, incomplete }, recentIndex] = await Promise.all([cache.value, index]);
    const zoneKey = normalizeSearchText(zone);
    const inRequestedZone = (offer: Offer) => zoneKey && ` ${offer.title} `.includes(` ${zoneKey} `) ? 1 : 0;
    const matches = offers.filter(offer => matchesProfession(offer.title, key));
    const published = !matches.length ? recentIndex : null;
    const publishedMatches = published?.offers.filter(offer => matchesProfession(offer.title, key)) ?? [];
    matches.push(...publishedMatches);
    matches.sort((a, b) => inRequestedZone(b) - inRequestedZone(a));
    const byAgency = new Map<string, Offer>();
    for (const offer of matches) {
      if (!byAgency.has(offer.agency)) byAgency.set(offer.agency, offer);
    }
    const agencies = [...byAgency.values()];
    const reviewed = !agencies.length ? recentReviewedOffers(key, new Date(checkedAt)) : [];
    const cooperatives = agencies.map(offer => agencyContact(offer.agency, label,
      publishedMatches.length && published
        ? { sourceExpiresAt: new Date(published.checkedAt.getTime() + snapshotLifetime).toISOString() }
        : {}));
    for (const offer of reviewed) {
      cooperatives.push(agencyContact(offer.agency, label, { sourceValidUntil: offer.validUntil }));
    }
    const canonical = await saveProfession(key, label, JSON.stringify(cooperatives), checkedAt, available || cooperatives.length > 0);
    return {
      profession: canonical,
      cooperatives,
      note: [
        cooperatives.length ? "Agenzie pertinenti individuate da fonti ufficiali per l’area di Roma." :
          "Nessuna agenzia pertinente verificata nelle fonti disponibili per Roma. La lettera include i riferimenti territoriali generali.",
        incomplete ? "Una o più fonti risultano temporaneamente non consultabili." : "",
      ].filter(Boolean).join(" "),
    };
  };
}

export function createAgencySearch() {
  const refresh = createPagesProfessionRefresh((_key, label) => label);
  return async (input: { profession?: unknown; zone?: unknown }) => {
    const profession = cleanProfession(input.profession);
    if (!profession || typeof input.zone !== "string" || !input.zone.trim() || input.zone.length > 150) return null;
    const { cooperatives } = await refresh(profession, input.zone);
    return {
      cooperatives,
      note: cooperatives.length ? "Agenzie pertinenti individuate per l’area di Roma." :
        "Nessuna agenzia specifica verificata nelle fonti disponibili.",
    };
  };
}
