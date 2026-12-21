import type { SearchResult } from "./sports-types";

/**
 * Internationell personsökning. Matcherna hämtas alltid från de svenska
 * spelsidorna (Hajper/Stake/BetMGM + övriga svenska bookmakers) via
 * reliable-schedule — den här modulen används enbart för att *hitta* rätt
 * person/lag/gala i världen så att bevakningen får rätt namn och sport.
 */

export const INTL_PREFIX = "intl:";

function slugify(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export function makeIntlId(name: string, sport?: string | null) {
  return `${INTL_PREFIX}${slugify(`${name} ${sport ?? ""}`) || "entity"}`;
}

async function getJson<T>(url: string, ms = 7000): Promise<T | null> {
  const ctl = new AbortController();
  const to = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, {
      signal: ctl.signal,
      headers: {
        accept: "application/json",
        "user-agent": "MatchPing/1.0 (sports watchlist)",
      },
    });
    clearTimeout(to);
    if (!res.ok) return null;
    return (await res.json().catch(() => null)) as T | null;
  } catch {
    clearTimeout(to);
    return null;
  }
}

/* -------------------------------------------------------------- ESPN ----- */

type EspnSearch = {
  results?: {
    type?: string;
    contents?: {
      uid?: string;
      displayName?: string;
      description?: string;
      subtitle?: string;
      sport?: string;
      image?: { default?: string };
    }[];
  }[];
};

const ESPN_SPORT_LABEL: Record<string, string> = {
  mma: "MMA",
  boxing: "Boxing",
  tennis: "Tennis",
  soccer: "Soccer",
  football: "American Football",
  basketball: "Basketball",
  baseball: "Baseball",
  hockey: "Ice Hockey",
  golf: "Golf",
  racing: "Motorsport",
};

async function espnQuery(query: string): Promise<EspnSearch | null> {
  return getJson<EspnSearch>(
    `https://site.web.api.espn.com/apis/search/v2?query=${encodeURIComponent(query)}&limit=30`,
  );
}

async function espnPeople(query: string): Promise<SearchResult[]> {
  // Sök på hela frasen och på varje namndel – många spelare finns bara
  // registrerade under en del av sitt namn ("Gabriel Vinicius" -> "Vinicius").
  const tokens = query.split(/\s+/).filter((t) => t.length >= 3).slice(0, 3);
  const terms = Array.from(new Set([query, ...tokens]));
  const jsons = await Promise.all(terms.map((t) => espnQuery(t).catch(() => null)));
  const groups = jsons.flatMap((j) => j?.results ?? []);
  const out: SearchResult[] = [];
  for (const group of groups) {
    if (group.type !== "player" && group.type !== "team") continue;
    for (const item of group.contents ?? []) {
      if (!item.displayName) continue;
      const sport = ESPN_SPORT_LABEL[item.sport ?? ""] ?? item.sport ?? undefined;
      out.push({
        entity_type: group.type === "team" ? "team" : "player",
        external_id: makeIntlId(item.displayName, sport),
        name: item.displayName,
        display_subtitle: [item.description, item.subtitle, sport]
          .filter(Boolean)
          .join(" · ")
          .slice(0, 90),
        sport,
        league: item.subtitle ?? undefined,
        thumb_url: item.image?.default ?? undefined,
      });
    }
  }
  const seen = new Set<string>();
  const deduped = out.filter((r) => {
    const key = `${r.entity_type}:${normalize(r.name)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return deduped.slice(0, 30);
}

/* ---------------------------------------------------------- Wikidata ----- */

type WdSearch = {
  search?: { id?: string; label?: string; description?: string }[];
};

const SPORT_WORDS: Array<[RegExp, string]> = [
  [/mixed martial|mma|ufc/i, "MMA"],
  [/box(er|ing|are|ning)/i, "Boxing"],
  [/tennis/i, "Tennis"],
  [/(association )?football|soccer|fotboll/i, "Soccer"],
  [/basketball|basket/i, "Basketball"],
  [/ice hockey|hockey/i, "Ice Hockey"],
  [/handball/i, "Handball"],
  [/golf/i, "Golf"],
  [/cricket/i, "Cricket"],
  [/baseball/i, "Baseball"],
  [/darts/i, "Darts"],
  [/snooker/i, "Snooker"],
  [/kickbox/i, "Kickboxing"],
  [/wrestl|brottare/i, "Wrestling"],
  [/motorsport|formula|racing/i, "Motorsport"],
];

function sportFromText(text: string): string | undefined {
  for (const [re, label] of SPORT_WORDS) if (re.test(text)) return label;
  return undefined;
}

const ATHLETE_HINT =
  /(fighter|boxer|player|athlete|footballer|tennis|wrestler|sportsperson|sports? ?(man|woman)|mixed martial|racing driver|golfer|club|team|f\.c\.|fc )/i;

async function wikidataPeople(query: string): Promise<SearchResult[]> {
  const langs = ["en", "sv"];
  const lists = await Promise.all(
    langs.map((lang) =>
      getJson<WdSearch>(
        `https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&origin=*&limit=20&language=${lang}&uselang=${lang}&type=item&search=${encodeURIComponent(query)}`,
      ),
    ),
  );
  const seen = new Set<string>();
  const out: SearchResult[] = [];
  for (const list of lists) {
    for (const item of list?.search ?? []) {
      const name = item.label?.trim();
      const desc = item.description?.trim() ?? "";
      if (!name || seen.has(name.toLowerCase())) continue;
      // Wikidata returnerar samma person på flera skriftspråk – behåll latinska namn.
      if (!/[a-z]/i.test(name.normalize("NFKD").replace(/[\u0300-\u036f]/g, ""))) continue;
      if (!ATHLETE_HINT.test(desc)) continue;
      seen.add(name.toLowerCase());
      const sport = sportFromText(desc);
      const isTeam = /(club|team|f\.c\.|fc )/i.test(desc);
      out.push({
        entity_type: isTeam ? "team" : "player",
        external_id: makeIntlId(name, sport),
        name,
        display_subtitle: desc.slice(0, 90) || sport || "Internationell källa",
        sport,
      });
    }
  }
  return out.slice(0, 20);
}

/* -------------------------------------------------- Galor & serier ------- */

/**
 * Galor/serier som sällan finns i sportdatabaserna men som går att bevaka:
 * matcherna hämtas sedan från de svenska spelsidorna.
 */
export const PROMOTIONS: Array<{ name: string; sport: string; subtitle: string; aliases: string[] }> = [
  {
    name: "Dana White's Contender Series",
    sport: "MMA",
    subtitle: "MMA · UFC:s talangserie (DWCS)",
    aliases: ["dana whites contender series", "dwcs", "contender series", "dana white contender", "lfa contender"],
  },
  { name: "UFC", sport: "MMA", subtitle: "MMA · Ultimate Fighting Championship", aliases: ["ufc", "ultimate fighting"] },
  { name: "UFC Fight Night", sport: "MMA", subtitle: "MMA · UFC Fight Night", aliases: ["ufc fight night", "fight night"] },
  { name: "PFL", sport: "MMA", subtitle: "MMA · Professional Fighters League", aliases: ["pfl", "professional fighters league"] },
  { name: "Bellator", sport: "MMA", subtitle: "MMA · Bellator MMA", aliases: ["bellator"] },
  { name: "ONE Championship", sport: "MMA", subtitle: "MMA · ONE Championship", aliases: ["one championship", "one fc"] },
  { name: "Cage Warriors", sport: "MMA", subtitle: "MMA · Cage Warriors", aliases: ["cage warriors"] },
  { name: "KSW", sport: "MMA", subtitle: "MMA · KSW", aliases: ["ksw"] },
  { name: "Oktagon MMA", sport: "MMA", subtitle: "MMA · Oktagon", aliases: ["oktagon"] },
  { name: "Matchroom Boxing", sport: "Boxing", subtitle: "Boxning · Matchroom", aliases: ["matchroom"] },
  { name: "Top Rank Boxing", sport: "Boxing", subtitle: "Boxning · Top Rank", aliases: ["top rank"] },
  { name: "Queensberry Promotions", sport: "Boxing", subtitle: "Boxning · Queensberry", aliases: ["queensberry"] },
];

/**
 * Kända boxare/fighters som ibland saknas i sportdatabaserna (ESPN har t.ex.
 * ingen boxningsdatabas). De ligger här så att de alltid går att söka fram och
 * bevaka — matcherna hämtas sedan som vanligt från de svenska spelsidorna.
 */
export const ATHLETES: Array<{ name: string; sport: string; subtitle: string; aliases?: string[] }> = [
  { name: "Anthony Joshua", sport: "Boxing", subtitle: "Boxning · Tungvikt (GBR)", aliases: ["aj", "joshua"] },
  { name: "Tyson Fury", sport: "Boxing", subtitle: "Boxning · Tungvikt (GBR)", aliases: ["fury"] },
  { name: "Oleksandr Usyk", sport: "Boxing", subtitle: "Boxning · Tungvikt (UKR)", aliases: ["usyk"] },
  { name: "Deontay Wilder", sport: "Boxing", subtitle: "Boxning · Tungvikt (USA)", aliases: ["wilder"] },
  { name: "Daniel Dubois", sport: "Boxing", subtitle: "Boxning · Tungvikt (GBR)", aliases: ["dubois"] },
  { name: "Joseph Parker", sport: "Boxing", subtitle: "Boxning · Tungvikt (NZL)" },
  { name: "Zhilei Zhang", sport: "Boxing", subtitle: "Boxning · Tungvikt (CHN)", aliases: ["zhang"] },
  { name: "Filip Hrgovic", sport: "Boxing", subtitle: "Boxning · Tungvikt (CRO)", aliases: ["hrgovic"] },
  { name: "Canelo Álvarez", sport: "Boxing", subtitle: "Boxning · Supermellanvikt (MEX)", aliases: ["canelo", "saul alvarez", "canelo alvarez"] },
  { name: "Terence Crawford", sport: "Boxing", subtitle: "Boxning · Weltervikt (USA)", aliases: ["crawford", "bud crawford"] },
  { name: "Errol Spence Jr", sport: "Boxing", subtitle: "Boxning · Weltervikt (USA)", aliases: ["errol spence"] },
  { name: "Gervonta Davis", sport: "Boxing", subtitle: "Boxning · Lättvikt (USA)", aliases: ["tank davis", "gervonta"] },
  { name: "Devin Haney", sport: "Boxing", subtitle: "Boxning · Lättvikt (USA)", aliases: ["haney"] },
  { name: "Shakur Stevenson", sport: "Boxing", subtitle: "Boxning · Lättvikt (USA)", aliases: ["shakur"] },
  { name: "Ryan Garcia", sport: "Boxing", subtitle: "Boxning · Lättvikt (USA)", aliases: ["kingry"] },
  { name: "Naoya Inoue", sport: "Boxing", subtitle: "Boxning · Supbantamvikt (JPN)", aliases: ["monster inoue", "inoue"] },
  { name: "Dmitry Bivol", sport: "Boxing", subtitle: "Boxning · Lätt tungvikt (RUS)", aliases: ["bivol"] },
  { name: "Artur Beterbiev", sport: "Boxing", subtitle: "Boxning · Lätt tungvikt (CAN)", aliases: ["beterbiev"] },
  { name: "David Benavidez", sport: "Boxing", subtitle: "Boxning · Supermellanvikt (USA)", aliases: ["benavidez"] },
  { name: "Jaime Munguia", sport: "Boxing", subtitle: "Boxning · Mellanvikt (MEX)", aliases: ["munguia"] },
  { name: "Otto Wallin", sport: "Boxing", subtitle: "Boxning · Tungvikt (SWE)", aliases: ["wallin"] },
  { name: "Anthony Yarde", sport: "Boxing", subtitle: "Boxning · Lätt tungvikt (GBR)", aliases: ["yarde"] },
  { name: "Chris Eubank Jr", sport: "Boxing", subtitle: "Boxning · Mellanvikt (GBR)", aliases: ["eubank"] },
  { name: "Conor Benn", sport: "Boxing", subtitle: "Boxning · Weltervikt (GBR)", aliases: ["benn"] },
  { name: "Jai Opetaia", sport: "Boxing", subtitle: "Boxning · Cruiservikt (AUS)", aliases: ["opetaia"] },
  { name: "Moses Itauma", sport: "Boxing", subtitle: "Boxning · Tungvikt (GBR)", aliases: ["itauma"] },
];

function athleteResults(query: string): SearchResult[] {
  const q = normalize(query);
  if (q.length < 2) return [];
  return ATHLETES.filter((athlete) => {
    const keys = [normalize(athlete.name), ...(athlete.aliases ?? []).map(normalize)];
    return keys.some((key) => key.includes(q) || q.includes(key));
  }).map((athlete) => ({
    entity_type: "player" as const,
    external_id: makeIntlId(athlete.name, athlete.sport),
    name: athlete.name,
    display_subtitle: athlete.subtitle,
    sport: athlete.sport,
  }));
}


function normalize(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function promotionResults(query: string): SearchResult[] {
  const q = normalize(query);
  if (q.length < 2) return [];
  return PROMOTIONS.filter((promo) => {
    const keys = [normalize(promo.name), ...promo.aliases.map(normalize)];
    return keys.some((key) => key.includes(q) || q.includes(key));
  }).map((promo) => ({
    entity_type: "league" as const,
    external_id: makeIntlId(promo.name, promo.sport),
    name: promo.name,
    display_subtitle: promo.subtitle,
    sport: promo.sport,
    league: promo.name,
  }));
}

/* ------------------------------------------------------------ export ----- */

export async function searchInternational(query: string): Promise<SearchResult[]> {
  const term = query.trim();
  if (term.length < 2) return [];
  const [espn, wikidata] = await Promise.all([
    espnPeople(term).catch(() => [] as SearchResult[]),
    wikidataPeople(term).catch(() => [] as SearchResult[]),
  ]);

  const seen = new Set<string>();
  const out: SearchResult[] = [];
  for (const result of [...athleteResults(term), ...promotionResults(term), ...espn, ...wikidata]) {
    const key = `${result.entity_type}:${normalize(result.name)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(result);
  }
  return out.slice(0, 40);
}
