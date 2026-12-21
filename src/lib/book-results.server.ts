/**
 * Slutresultat från de svenska spelsidorna.
 *
 * Sista utvägen när varken TheSportsDB, ESPN, API-Football, LiveScore eller
 * webbsöket hittar slutresultatet för en avslutad match (vanligt för matcher
 * som lagts in från en bokmakarsida eller från "egen källa"-tabellen).
 * Resultatsidorna hos de svenska bolagen listar avslutade matcher med
 * slutsiffror, och de läses via samma Firecrawl-hämtning som schemasidorna.
 */

import type { UpcomingEvent } from "./sports-types";
import { scrape, similarity } from "./betmgm.server";

/** Resultatsidor hos de svenska licensierade spelbolagen. */
const RESULT_PAGES = [
  "https://www.unibet.se/betting/sports/results",
  "https://www.betsson.se/sv/odds/resultat",
  "https://spela.svenskaspel.se/resultat",
  "https://www.nordicbet.com/sv/odds/resultat",
  "https://www.expekt.se/sport/resultat",
  "https://www.coolbet.se/sv/results",
  "https://www.leovegas.com/sv-se/sport/resultat",
  "https://www.atg.se/sport/resultat",
  "https://www.betmgm.se/sv/sports/results",
];

type ParsedResult = { home: string; away: string; homeScore: number; awayScore: number };

const cache = new Map<string, { rows: ParsedResult[]; at: number }>();
const TTL_MS = 10 * 60_000;

function cleanName(value: string) {
  return value
    .replace(/\[|\]|\(|\)/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[*_>#|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const NOISE = /^(odds|resultat|results|live|spela|betting|meny|logga|sport|mer|visa|alla)\b/i;

function plausibleName(value: string) {
  if (value.length < 3 || value.length > 60) return false;
  if (NOISE.test(value)) return false;
  return /[a-zA-ZåäöÅÄÖ]{3}/.test(value);
}

/**
 * Sidorna renderas till markdown av olika motorer men slutresultatet skrivs
 * alltid som "Lag A 2 - 1 Lag B" på en rad, eller som tre rader efter varandra
 * (lag, siffra, lag). Båda formerna plockas upp här.
 */
export function parseResultPage(markdown: string): ParsedResult[] {
  const rows: ParsedResult[] = [];
  const lines = markdown
    .split(/\r?\n/)
    .map(cleanName)
    .filter(Boolean);

  for (const line of lines) {
    const inline = line.match(
      /^(.{3,60}?)\s+(\d{1,3})\s*[-–:]\s*(\d{1,3})\s+(.{3,60})$/,
    );
    if (!inline) continue;
    const home = cleanName(inline[1] ?? "");
    const away = cleanName(inline[4] ?? "");
    if (!plausibleName(home) || !plausibleName(away)) continue;
    rows.push({
      home,
      away,
      homeScore: Number(inline[2]),
      awayScore: Number(inline[3]),
    });
  }

  for (let index = 0; index + 2 < lines.length; index += 1) {
    const home = lines[index] ?? "";
    const middle = lines[index + 1] ?? "";
    const away = lines[index + 2] ?? "";
    const scoreLine = middle.match(/^(\d{1,3})\s*[-–:]\s*(\d{1,3})$/);
    if (!scoreLine) continue;
    if (!plausibleName(home) || !plausibleName(away)) continue;
    rows.push({
      home,
      away,
      homeScore: Number(scoreLine[1]),
      awayScore: Number(scoreLine[2]),
    });
  }

  return rows.filter(
    (row) => Number.isFinite(row.homeScore) && Number.isFinite(row.awayScore) && row.homeScore < 200,
  );
}

async function fetchPage(url: string): Promise<ParsedResult[]> {
  const cached = cache.get(url);
  if (cached && Date.now() - cached.at < TTL_MS) return cached.rows;
  const markdown = await scrape(url).catch(() => null);
  if (!markdown) return cached?.rows ?? [];
  const rows = parseResultPage(markdown);
  if (rows.length) cache.set(url, { rows, at: Date.now() });
  return rows.length ? rows : (cached?.rows ?? []);
}

export type BookResultLookup = {
  externalId: string;
  home: string;
  away: string;
  timestamp: string;
  league?: string | null;
  sport?: string | null;
};

/**
 * Slår upp slutresultat för matcher som ingen annan källa kunde avgöra.
 * Alla sidor sveps parallellt en gång och delas mellan matcherna i anropet.
 */
export async function fetchSwedishBookResults(
  matches: BookResultLookup[],
): Promise<UpcomingEvent[]> {
  if (!matches.length) return [];
  const pages = await Promise.all(RESULT_PAGES.map((url) => fetchPage(url).catch(() => [])));
  const rows = pages.flat();
  if (!rows.length) return [];

  const out: UpcomingEvent[] = [];
  for (const match of matches) {
    let best: { row: ParsedResult; score: number; flipped: boolean } | null = null;
    for (const row of rows) {
      const straight =
        (similarity(match.home, row.home) + similarity(match.away, row.away)) / 2;
      const reversed =
        (similarity(match.home, row.away) + similarity(match.away, row.home)) / 2;
      const flipped = reversed > straight;
      const score = Math.max(straight, reversed);
      if (score < 0.78) continue;
      if (!best || score > best.score) best = { row, score, flipped };
    }
    if (!best) continue;
    out.push({
      external_id: match.externalId,
      event_name: `${match.home} vs ${match.away}`,
      home: match.home,
      away: match.away,
      home_score: best.flipped ? best.row.awayScore : best.row.homeScore,
      away_score: best.flipped ? best.row.homeScore : best.row.awayScore,
      status: "Match Finished",
      league: match.league ?? undefined,
      sport: match.sport ?? undefined,
      timestamp: match.timestamp,
    });
  }
  return out;
}
