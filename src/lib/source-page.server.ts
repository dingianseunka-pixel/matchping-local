import type { UpcomingEvent } from "./sports-types";

const FIRECRAWL_GATEWAY = "https://connector-gateway.lovable.dev/firecrawl/v2";
const AI_URL = "https://ai.gateway.lovable.dev/v1/chat/completions";

export type SourceStandingRow = {
  position: number | null;
  team: string;
  played: number | null;
  points: number | null;
};

export type SourcePageData = {
  title: string | null;
  events: UpcomingEvent[];
  standings: SourceStandingRow[];
  error: string | null;
};

const cache = new Map<string, { data: SourcePageData; at: number }>();
const TTL_MS = 4 * 60_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#\d+;/g, " ")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function scrapeOnce(
  url: string,
  opts: { formats: string[]; onlyMainContent: boolean; waitFor?: number },
): Promise<{ markdown: string | null; title: string | null }> {
  const lovableKey = process.env.LOVABLE_API_KEY;
  const firecrawlKey = process.env.FIRECRAWL_API_KEY;
  if (!lovableKey || !firecrawlKey) return { markdown: null, title: null };

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 45_000);
  try {
    const res = await fetch(`${FIRECRAWL_GATEWAY}/scrape`, {
      method: "POST",
      signal: ctl.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${lovableKey}`,
        "X-Connection-Api-Key": firecrawlKey,
      },
      body: JSON.stringify({
        url,
        formats: opts.formats,
        onlyMainContent: opts.onlyMainContent,
        ...(opts.waitFor ? { waitFor: opts.waitFor } : {}),
      }),
    });
    if (!res.ok) {
      console.error(`Källsida scrape misslyckades [${res.status}]: ${await res.text()}`);
      return { markdown: null, title: null };
    }
    const json = (await res.json()) as {
      markdown?: string;
      html?: string;
      rawHtml?: string;
      metadata?: { title?: string };
      data?: {
        markdown?: string;
        html?: string;
        rawHtml?: string;
        metadata?: { title?: string };
      };
    };
    const d = json.data ?? json;
    const html = d.html ?? d.rawHtml ?? null;
    const markdown = d.markdown ?? (html ? htmlToText(html) : null);
    return {
      markdown: markdown && markdown.trim().length > 40 ? markdown : null,
      title: json.metadata?.title ?? json.data?.metadata?.title ?? null,
    };
  } catch {
    return { markdown: null, title: null };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Enkel direkthämtning utan Firecrawl. Klarar de flesta serverrenderade sidor
 * (t.ex. ufc.com) och används som både snabbspår och sista utväg.
 */
async function directFetch(url: string): Promise<{ markdown: string | null; title: string | null }> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 25_000);
  try {
    const res = await fetch(url, {
      signal: ctl.signal,
      redirect: "follow",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "sv-SE,sv;q=0.9,en;q=0.8",
      },
    });
    if (!res.ok) return { markdown: null, title: null };
    const html = await res.text();
    const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim() ?? null;
    const text = htmlToText(html);
    return { markdown: text.length > 400 ? text : null, title };
  } catch {
    return { markdown: null, title: null };
  } finally {
    clearTimeout(timer);
  }
}

function decodeHtml(value: string): string {
  return value
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stripTags(value: string): string {
  return decodeHtml(value);
}

/**
 * Hämtar hörnets namn ur UFC:s markup. Vissa rader har namnet uppdelat i
 * given/family-spans, andra bara som ren text – vi läser hela elementets text.
 */
/**
 * UFC:s fight card märker varje hörn med "Win"/"Loss"/"Draw" så fort galan är
 * avgjord. Läs det direkt ur matchblocket – då får tabellen "egen källa" alltid
 * resultatet även när resultatartikeln saknas och ESPN inte hittar fighten.
 */
function ufcCornerOutcome(block: string): { home: number; away: number } | null {
  const marks: Array<{ index: number; corner: "red" | "blue" | null; outcome: string | null }> = [];
  for (const match of block.matchAll(
    /corner-body--(red|blue)|c-listing-fight__outcome--(win|loss|draw|nc)/gi,
  )) {
    if (typeof match.index !== "number") continue;
    marks.push({
      index: match.index,
      corner: (match[1]?.toLowerCase() as "red" | "blue") ?? null,
      outcome: match[2]?.toLowerCase() ?? null,
    });
  }
  let current: "red" | "blue" | null = null;
  const byCorner: Record<"red" | "blue", string | null> = { red: null, blue: null };
  for (const mark of marks) {
    if (mark.corner) current = mark.corner;
    else if (mark.outcome && current && !byCorner[current]) byCorner[current] = mark.outcome;
  }
  const red = byCorner.red;
  const blue = byCorner.blue;
  if (!red && !blue) return null;
  if (red === "win" || blue === "loss") return { home: 1, away: 0 };
  if (blue === "win" || red === "loss") return { home: 0, away: 1 };
  if (red === "draw" || blue === "draw") return { home: 0, away: 0 };
  return null;
}

function ufcCornerName(block: string, corner: "red" | "blue"): string | null {
  const patterns = [
    new RegExp(`details-content__name--${corner}"[^>]*>([\\s\\S]{0,400}?)<\\/div>`, "i"),
    new RegExp(`corner-name--${corner}"[^>]*>([\\s\\S]{0,400}?)<\\/div>`, "i"),
  ];
  for (const pattern of patterns) {
    const match = block.match(pattern);
    if (!match) continue;
    const text = stripTags(match[1] ?? "");
    if (text) return text;
  }
  return null;
}

function titleCaseSlug(value: string): string {
  return decodeURIComponent(value)
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function ufcAthletesFromLinks(block: string): string[] {
  const athletes: string[] = [];
  const seen = new Set<string>();
  for (const match of block.matchAll(/href="https?:\/\/(?:www\.)?ufc\.com\/athlete\/([^"?#/]+)[^"#]*"/gi)) {
    const slugValue = match[1];
    if (!slugValue || seen.has(slugValue)) continue;
    seen.add(slugValue);
    athletes.push(titleCaseSlug(slugValue));
  }
  return athletes;
}

function normalizeUfcName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function sameUfcAthlete(left: string, right: string): boolean {
  const a = normalizeUfcName(left).split(" ").filter(Boolean);
  const b = normalizeUfcName(right).split(" ").filter(Boolean);
  if (!a.length || !b.length) return false;
  if (a.join(" ") === b.join(" ")) return true;
  return a.length >= 2 && b.length >= 2 && a[0] === b[0] && a.at(-1) === b.at(-1);
}

type UfcWinner = { winner: string; loser: string };

/** UFC:s resultatsida skriver varje avgjord fight som "A defeated B ...". */
function parseUfcWinners(html: string): UfcWinner[] {
  const winners: UfcWinner[] = [];
  const seen = new Set<string>();
  for (const heading of html.matchAll(/<h[2-4][^>]*>([\s\S]*?)<\/h[2-4]>/gi)) {
    const text = stripTags(heading[1] ?? "");
    const result = /^(.+?)\s+defeated\s+(.+?)\s+by\s+/i.exec(text);
    if (!result?.[1] || !result[2]) continue;
    const winner = result[1].trim();
    const loser = result[2].trim();
    const key = `${normalizeUfcName(winner)}|${normalizeUfcName(loser)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    winners.push({ winner, loser });
  }
  return winners;
}

function ufcResultsUrl(html: string, eventUrl: string): string | null {
  const href = html.match(/href=["']([^"']*\/news\/[^"']*-results(?:[?#][^"']*)?)["']/i)?.[1];
  if (!href) return null;
  try {
    return new URL(decodeHtml(href), eventUrl).toString();
  } catch {
    return null;
  }
}

async function fetchUfcWinners(eventHtml: string, eventUrl: string): Promise<UfcWinner[]> {
  const resultsUrl = ufcResultsUrl(eventHtml, eventUrl);
  if (!resultsUrl) return [];
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20_000);
  try {
    const response = await fetch(resultsUrl, {
      signal: ctl.signal,
      redirect: "follow",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "sv-SE,sv;q=0.9,en;q=0.8",
      },
    });
    return response.ok ? parseUfcWinners(await response.text()) : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function fetchUfcScoreboardWinners(
  events: NonNullable<Extracted["events"]>,
): Promise<UfcWinner[]> {
  const dates = new Set(
    events
      .map((event) => toIso(event.starts_at))
      .filter((value): value is string => Boolean(value))
      .map((value) => value.slice(0, 10).replace(/-/g, "")),
  );
  const responses = await Promise.all(
    [...dates].map(async (date) => {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 12_000);
      try {
        const response = await fetch(
          `https://site.api.espn.com/apis/site/v2/sports/mma/ufc/scoreboard?dates=${date}`,
          { signal: ctl.signal },
        );
        if (!response.ok) return [];
        const data = (await response.json()) as {
          events?: Array<{
            competitions?: Array<{
              competitors?: Array<{
                winner?: boolean;
                athlete?: { displayName?: string; fullName?: string };
              }>;
            }>;
          }>;
        };
        const winners: UfcWinner[] = [];
        for (const event of data.events ?? []) {
          for (const competition of event.competitions ?? []) {
            const competitors = competition.competitors ?? [];
            const winner = competitors.find((row) => row.winner === true);
            const loser = competitors.find((row) => row.winner === false);
            const winnerName = winner?.athlete?.displayName ?? winner?.athlete?.fullName;
            const loserName = loser?.athlete?.displayName ?? loser?.athlete?.fullName;
            if (winnerName && loserName) winners.push({ winner: winnerName, loser: loserName });
          }
        }
        return winners;
      } catch {
        return [];
      } finally {
        clearTimeout(timer);
      }
    }),
  );
  return responses.flat();
}

/**
 * UFC:s eventsidor har stabil, serverrenderad matchdata. Läs den direkt i stället
 * för att låta en språkmodell försöka förstå sidans många duplicerade mobil- och
 * desktopfält. Ordningen blir då exakt samma som UFC:s fight card.
 */
function parseUfcEventPage(html: string): Extracted | null {
  if (!/ufc\.com|c-listing-fight/i.test(html)) return null;

  const marker = /<div\s+class="c-listing-fight"[^>]*>/gi;
  const starts: number[] = [];
  for (const match of html.matchAll(marker)) {
    if (typeof match.index === "number") starts.push(match.index);
  }
  if (starts.length === 0) return null;

  // Sidan anger starttid per kort-sektion (huvudkort/prelims), inte per match.
  // Vi kopplar därför varje match till närmast föregående tidsstämpel, oavsett avstånd.
  const timestamps: Array<{ index: number; value: number }> = [];
  for (const match of html.matchAll(/data-timestamp="(\d{9,12})"/g)) {
    if (typeof match.index === "number") {
      timestamps.push({ index: match.index, value: Number(match[1]) * 1_000 });
    }
  }
  const timestampBefore = (position: number): number | null => {
    let found: number | null = null;
    for (const stamp of timestamps) {
      if (stamp.index < position) found = stamp.value;
      else break;
    }
    return found;
  };

  const events: NonNullable<Extracted["events"]> = [];
  const seen = new Set<string>();
  for (let index = 0; index < starts.length; index++) {
    const start = starts[index];
    if (start == null) continue;
    const end = starts[index + 1] ?? html.length;
    const block = html.slice(start, end);
    const linkedAthletes = ufcAthletesFromLinks(block);
    let home = ufcCornerName(block, "red");
    let away = ufcCornerName(block, "blue");
    // Saknas namn, eller läses samma namn för båda hörnen, används profillänkarna
    // som är entydiga och alltid i ordningen röd, blå.
    if (!home || !away || home.toLocaleLowerCase() === away.toLocaleLowerCase()) {
      if (linkedAthletes.length >= 2) {
        home = home && home !== away ? home : (linkedAthletes[0] ?? home);
        away = away && away !== home ? away : (linkedAthletes[1] ?? away);
      }
    }
    if (!home || !away || home.toLocaleLowerCase() === away.toLocaleLowerCase()) continue;

    const identity = `${home.toLowerCase()}::${away.toLowerCase()}`;
    if (seen.has(identity)) continue;
    seen.add(identity);

    const timestampMs = timestampBefore(start);
    const bout = block.match(/c-listing-fight__class-text">([\s\S]*?)<\/div>/i)?.[1];

    const outcome = ufcCornerOutcome(block);
    events.push({
      home,
      away,
      starts_at:
        timestampMs != null && Number.isFinite(timestampMs)
          ? new Date(timestampMs).toISOString()
          : null,
      league: bout ? decodeHtml(bout) : "UFC",
      status: outcome ? "Finished" : "Planerad",
      home_score: outcome ? outcome.home : null,
      away_score: outcome ? outcome.away : null,
    });
  }

  return events.length > 0 ? { events, standings: [] } : null;
}


/**
 * Försöker flera scrape-lägen i tur och ordning: direkthämtning, vanlig markdown,
 * markdown med hela sidan och väntetid för JS-renderade sidor, och till sist rå
 * HTML som vi själva plattar till text. Så gott som alla sidor går då att läsa.
 */
async function scrape(url: string): Promise<{ markdown: string | null; title: string | null }> {
  const direct = await directFetch(url);
  if (direct.markdown) return direct;

  const attempts: Array<{ formats: string[]; onlyMainContent: boolean; waitFor?: number }> = [
    { formats: ["markdown"], onlyMainContent: true },
    { formats: ["markdown"], onlyMainContent: false, waitFor: 4000 },
    { formats: ["markdown", "html"], onlyMainContent: false, waitFor: 6000 },
    { formats: ["rawHtml"], onlyMainContent: false, waitFor: 6000 },
  ];
  let title: string | null = direct.title;
  for (const [index, opts] of attempts.entries()) {
    const result = await scrapeOnce(url, opts);
    title = result.title ?? title;
    if (result.markdown) return { markdown: result.markdown, title };
    if (index < attempts.length - 1) await sleep(500 * (index + 1));
  }
  return { markdown: null, title };
}


type Extracted = {
  events?: Array<{
    home?: string | null;
    away?: string | null;
    starts_at?: string | null;
    league?: string | null;
    status?: string | null;
    home_score?: number | null;
    away_score?: number | null;
  }>;
  standings?: Array<{
    position?: number | null;
    team?: string | null;
    played?: number | null;
    points?: number | null;
  }>;
};

const SYSTEM_PROMPT =
  "Du läser en sportsida och returnerar strukturerad data. Svara ENDAST med JSON. " +
  `Idag är ${new Date().toISOString()}. ` +
  "TID ÄR KRITISKT: skriv starts_at exakt som klockslaget står på sidan, med sidans egen " +
  "tidszonsangivelse som ISO 8601-offset. Räkna ALDRIG om till UTC eller någon annan zon själv. " +
  'Exempel: "SAT, AUG 1 / 7:00 PM GMT+2" → "2026-08-01T19:00:00+02:00". ' +
  '"19:30 CET" → "+01:00", "19:30 CEST" → "+02:00", "7:00 PM ET" → "-04:00" (sommartid) ' +
  'eller "-05:00" (vintertid), "19:00 BST" → "+01:00", "19:00 GMT/UTC" → "+00:00". ' +
  'Om sidan inte anger någon tidszon: utelämna offset och skriv bara "2026-08-01T19:00:00". ' +
  "Ta bara med matcher (spelade eller kommande) och eventuell tabell som faktiskt syns på sidan. " +
  "Behåll EXAKT samma ordning på matcherna som de står uppradade på sidan, uppifrån och ned – sortera inte om dem. " +
  "Hittar du inga matcher: returnera tomma listor, hitta ALDRIG på data.";

const REPORT_TOOL = {
  type: "function",
  function: {
    name: "report",
    description: "Rapportera matcher och tabell från sidan",
    parameters: {
      type: "object",
      properties: {
        events: {
          type: "array",
          items: {
            type: "object",
            properties: {
              home: { type: "string" },
              away: { type: "string" },
              starts_at: {
                type: "string",
                description:
                  "ISO 8601 med sidans egen tidszonsoffset, t.ex. 2026-08-01T19:00:00+02:00. Räkna inte om tiden.",
              },
              league: { type: "string" },
              status: { type: "string" },
              home_score: { type: "number" },
              away_score: { type: "number" },
            },
            required: ["home", "away"],
            additionalProperties: false,
          },
        },
        standings: {
          type: "array",
          items: {
            type: "object",
            properties: {
              position: { type: "number" },
              team: { type: "string" },
              played: { type: "number" },
              points: { type: "number" },
            },
            required: ["team"],
            additionalProperties: false,
          },
        },
      },
      required: ["events", "standings"],
      additionalProperties: false,
    },
  },
} as const;

function parseLooseJson(text: string): Extracted | null {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/, "")
    .trim();
  const candidates = [cleaned];
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start >= 0 && end > start) candidates.push(cleaned.slice(start, end + 1));
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as Extracted;
      if (parsed && typeof parsed === "object") return parsed;
    } catch {
      // prova nästa kandidat
    }
  }
  return null;
}

async function callModel(
  model: string,
  markdown: string,
  entityName: string,
  useTools: boolean,
): Promise<Extracted | null> {
  const lovableKey = process.env.LOVABLE_API_KEY;
  if (!lovableKey) return null;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 60_000);
  try {
    const res = await fetch(AI_URL, {
      method: "POST",
      signal: ctl.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${lovableKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: "system",
            content: useTools
              ? SYSTEM_PROMPT
              : `${SYSTEM_PROMPT} Svara med ett JSON-objekt på formen {"events":[{"home","away","starts_at","league","status","home_score","away_score"}],"standings":[{"position","team","played","points"}]} och ingenting annat.`,
          },
          {
            role: "user",
            content:
              `Bevakning: "${entityName}".\n\nSidinnehåll:\n\n` + markdown.slice(0, 60_000),
          },
        ],
        ...(useTools
          ? {
              tools: [REPORT_TOOL],
              tool_choice: { type: "function", function: { name: "report" } },
            }
          : { response_format: { type: "json_object" } }),
      }),
    });
    if (!res.ok) {
      console.error(
        `AI-tolkning misslyckades [${model} ${res.status}]: ${(await res.text()).slice(0, 500)}`,
      );
      return null;
    }
    const json = (await res.json()) as {
      choices?: Array<{
        message?: {
          content?: string | null;
          tool_calls?: Array<{ function?: { arguments?: string } }>;
        };
      }>;
    };
    const message = json.choices?.[0]?.message;
    const args = message?.tool_calls?.[0]?.function?.arguments;
    if (args) {
      const parsed = parseLooseJson(args);
      if (parsed) return parsed;
    }
    if (message?.content) return parseLooseJson(message.content);
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Kör flera modeller/lägen tills en av dem lyckas tolka sidan, så att en
 * tillfällig modellstrul eller ett ovanligt sidformat inte lämnar kortet tomt.
 */
async function extract(markdown: string, entityName: string): Promise<Extracted | null> {
  const attempts: Array<{ model: string; useTools: boolean }> = [
    { model: "google/gemini-2.5-flash", useTools: true },
    { model: "google/gemini-2.5-flash", useTools: false },
    { model: "google/gemini-2.5-pro", useTools: true },
    { model: "openai/gpt-5-mini", useTools: false },
  ];
  for (const [index, attempt] of attempts.entries()) {
    const parsed = await callModel(attempt.model, markdown, entityName, attempt.useTools);
    if (parsed && (parsed.events?.length || parsed.standings?.length)) return parsed;
    if (parsed && index === attempts.length - 1) return parsed;
    await sleep(400);
  }
  return null;
}


function toIso(value?: string | null): string | null {
  if (!value) return null;
  let raw = value.trim();
  // Saknas tidszon tolkar vi tiden som svensk lokaltid i stället för UTC,
  // annars visas matchen ett par timmar fel i gränssnittet.
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?$/.test(raw)) {
    const month = Number(raw.slice(5, 7));
    raw = `${raw.replace(" ", "T")}${month >= 4 && month <= 10 ? "+02:00" : "+01:00"}`;
  }
  const t = new Date(raw).getTime();
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}


function slug(v: string) {
  return v
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export async function fetchSourcePage(
  url: string,
  entityName: string,
): Promise<SourcePageData> {
  const key = `v9::${url}::${entityName}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.data;

  if (/^https?:\/\/(?:www\.)?ufc\.com\/event\//i.test(url)) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 25_000);
    try {
      const response = await fetch(url, {
        signal: ctl.signal,
        redirect: "follow",
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml",
          "Accept-Language": "sv-SE,sv;q=0.9,en;q=0.8",
        },
      });
      if (response.ok) {
        const html = await response.text();
        const parsedUfc = parseUfcEventPage(html);
        if (parsedUfc?.events?.length) {
          const officialWinners = [
            ...(await fetchUfcWinners(html, url)),
            ...(await fetchUfcScoreboardWinners(parsedUfc.events)),
          ];
          const pageTitle = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
          const events: UpcomingEvent[] = parsedUfc.events.map((event) => {
            const home = String(event.home);
            const away = String(event.away);
            const ts = toIso(event.starts_at);
            const result = officialWinners.find(
              (row) =>
                (sameUfcAthlete(row.winner, home) && sameUfcAthlete(row.loser, away)) ||
                (sameUfcAthlete(row.winner, away) && sameUfcAthlete(row.loser, home)),
            );
            const homeWon = result ? sameUfcAthlete(result.winner, home) : false;
            // Sidans egen Win/Loss-märkning går först: den finns på alla
            // fighter i galan, även prelims som saknas i övriga källor.
            const pageHome = typeof event.home_score === "number" ? event.home_score : null;
            const pageAway = typeof event.away_score === "number" ? event.away_score : null;
            const hasPageResult = pageHome != null && pageAway != null;
            return {
              external_id: `source:${slug(`${home}-${away}-${ts ?? ""}`)}`,
              event_name: `${home} vs ${away}`,
              home,
              away,
              home_score: hasPageResult ? pageHome : result ? (homeWon ? 1 : 0) : null,
              away_score: hasPageResult ? pageAway : result ? (homeWon ? 0 : 1) : null,
              status: hasPageResult || result ? "Finished" : (event.status ?? undefined),
              league: event.league ?? "UFC",
              venue: undefined,
              timestamp: ts,
            } satisfies UpcomingEvent;
          });
          const data: SourcePageData = {
            title: pageTitle ? decodeHtml(pageTitle) : "UFC Fight Card",
            events,
            standings: [],
            error: null,
          };
          cache.set(key, { data, at: Date.now() });
          return data;
        }
      }
    } catch (error) {
      console.error("Direkttolkning av UFC-sidan misslyckades", error);
    } finally {
      clearTimeout(timer);
    }
  }

  const { markdown, title } = await scrape(url);
  if (!markdown) {
    return {
      title: null,
      events: [],
      standings: [],
      error: "Kunde inte läsa sidan just nu – kontrollera att länken är öppen utan inloggning.",
    };
  }
  const parsed = await extract(markdown, entityName);
  if (!parsed) {
    return { title, events: [], standings: [], error: "Kunde inte tolka innehållet på sidan." };
  }


  const events: UpcomingEvent[] = (parsed.events ?? [])
    .filter((e) => e.home && e.away)
    .map((e) => {
      const home = String(e.home);
      const away = String(e.away);
      const ts = toIso(e.starts_at);
      return {
        external_id: `source:${slug(`${home}-${away}-${ts ?? ""}`)}`,
        event_name: `${home} vs ${away}`,
        home,
        away,
        home_score: typeof e.home_score === "number" ? e.home_score : null,
        away_score: typeof e.away_score === "number" ? e.away_score : null,
        status: e.status ?? undefined,
        league: e.league ?? undefined,
        venue: undefined,
        timestamp: ts,
      } satisfies UpcomingEvent;
    });

  const standings: SourceStandingRow[] = (parsed.standings ?? [])
    .filter((r) => r.team)
    .map((r) => ({
      position: typeof r.position === "number" ? r.position : null,
      team: String(r.team),
      played: typeof r.played === "number" ? r.played : null,
      points: typeof r.points === "number" ? r.points : null,
    }));

  const data: SourcePageData = { title, events, standings, error: null };
  cache.set(key, { data, at: Date.now() });
  return data;
}
