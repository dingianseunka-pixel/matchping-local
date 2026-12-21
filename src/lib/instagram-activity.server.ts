import { resolveInstagramHandle } from "./instagram.server";

export type InstagramActivity = {
  handle: string | null;
  /** ISO-tid för senaste publika händelsen, eller null när det inte gick att läsa. */
  lastActivityAt: string | null;
  /** true/false när det gick att avgöra, annars null. */
  hasStory: boolean | null;
};

const TTL_MS = 3 * 60 * 1000;
const cache = new Map<string, { at: number; value: InstagramActivity }>();

async function fetchText(url: string, timeoutMs = 9000): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36",
        "Accept-Language": "en-US,en;q=0.9",
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function extractLastActivity(text: string): string | null {
  let newest = 0;
  for (const m of text.matchAll(/"taken_at(?:_timestamp)?"\s*:\s*(\d{9,13})/g)) {
    const raw = Number(m[1]);
    const ms = raw > 1e12 ? raw : raw * 1000;
    if (ms > newest && ms <= Date.now() + 60_000) newest = ms;
  }
  if (!newest) {
    for (const m of text.matchAll(
      /"(?:uploadDate|datePublished)"\s*:\s*"([0-9]{4}-[0-9]{2}-[0-9]{2}[^"]*)"/g,
    )) {
      const ms = Date.parse(m[1]!);
      if (Number.isFinite(ms) && ms > newest) newest = ms;
    }
  }
  return newest ? new Date(newest).toISOString() : null;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function extractHasStory(text: string, handle: string): boolean | null {
  // Instagram-svaret innehåller ofta förslag på andra konton. Ett globalt
  // sök efter `has_story: true` tände därför ringen för fel profil. Kräv att
  // story-flaggan hör till objektet med det verifierade användarnamnet.
  const escaped = escapeRegex(handle);
  const ownerWindows = [
    new RegExp(`"username"\\s*:\\s*"${escaped}"[\\s\\S]{0,1800}?"has_story"\\s*:\\s*(true|false)`, "i"),
    new RegExp(`"has_story"\\s*:\\s*(true|false)[\\s\\S]{0,1800}?"username"\\s*:\\s*"${escaped}"`, "i"),
  ];
  for (const pattern of ownerWindows) {
    const match = text.match(pattern);
    if (match?.[1] === "true") return true;
    if (match?.[1] === "false") return false;
  }
  return null;
}

/** Läser publik aktivitet för ett konto. Okänt resultat returneras som null. */
export async function readInstagramActivity(
  query: string,
  hint?: string | null,
): Promise<InstagramActivity> {
  const key = query.trim().toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;

  let value: InstagramActivity = { handle: null, lastActivityAt: null, hasStory: null };
  try {
    const handle = await resolveInstagramHandle(query, hint ?? null);
    value = { ...value, handle };
    if (handle) {
      const sources = [
        `https://www.instagram.com/${handle}/?__a=1&__d=dis`,
        `https://r.jina.ai/https://www.instagram.com/${handle}/`,
      ];
      for (const url of sources) {
        const text = await fetchText(url);
        if (!text) continue;
        const lastActivityAt = extractLastActivity(text);
         const hasStory = extractHasStory(text, handle);
        if (lastActivityAt || hasStory !== null) {
          value = { handle, lastActivityAt, hasStory };
          break;
        }
      }
    }
  } catch {
    /* okänt – behåll null-värden */
  }

  cache.set(key, { at: Date.now(), value });
  return value;
}
