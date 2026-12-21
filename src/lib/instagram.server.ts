import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { decryptName, encryptName } from "@/lib/watch-crypto.server";

const WD_API = "https://www.wikidata.org/w/api.php";
const UA = "MatchPing/1.0 (instagram-handle-resolver)";

/** Manuella överskrivningar för konton där automatisk sökning pekar fel. */
const HANDLE_OVERRIDES: Record<string, string> = {
  "j1 league": "jleagueintl",
  "german bundesliga": "bundesliga",
  "spanish la liga": "laliga",
  "la liga": "laliga",
};

const RESERVED = new Set([
  "p", "reel", "reels", "explore", "accounts", "stories", "tv", "about", "legal",
  "developer", "directory", "web", "help", "privacy", "terms", "api", "instagram",
]);

async function getJson(url: string, timeoutMs = 8000): Promise<any | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function cleanHandle(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const handle = value.trim().replace(/^@/, "").replace(/\/+$/, "");
  if (!/^[A-Za-z0-9._]{1,30}$/.test(handle)) return null;
  if (RESERVED.has(handle.toLowerCase())) return null;
  return handle;
}

function tokens(name: string): string[] {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter((t) => t.length > 2);
}

function scoreHandle(handle: string, name: string): number {
  const h = handle.toLowerCase().replace(/[^a-z0-9]/g, "");
  const parts = tokens(name);
  if (parts.length === 0 || !h) return 0;
  const hits = parts.filter((p) => h.includes(p));
  if (hits.length === 0) return 0;

  const joined = parts.join("");
  let score = hits.length * 10;
  if (h === joined) score += 60;
  else if (h.startsWith(joined)) score += 35;
  if (parts.length > 1 && hits.length === parts.length) score += 25;
  // Ett enda kort tokenfynd i ett långt handtag är oftast fel konto.
  if (hits.length === 1 && parts.length > 1 && h.length > hits[0].length + 12) score -= 20;
  if (/official/.test(h)) score += 5;
  score -= Math.max(0, h.length - joined.length) * 0.5;
  return score > 0 ? score : 0;
}

/** Wikidata property P2003 = Instagram username (verifierad data, ingen gissning). */
async function resolveFromWikidata(name: string): Promise<string | null> {
  for (const lang of ["en", "sv"]) {
    const search = await getJson(
      `${WD_API}?action=wbsearchentities&format=json&origin=*&language=${lang}&uselang=${lang}&limit=7&search=${encodeURIComponent(name)}`,
    );
    const hits: any[] = Array.isArray(search?.search) ? search.search : [];
    for (const hit of hits.slice(0, 7)) {
      if (!hit?.id) continue;
      const claims = await getJson(
        `${WD_API}?action=wbgetclaims&format=json&origin=*&property=P2003&entity=${encodeURIComponent(hit.id)}`,
      );
      const handle = cleanHandle(claims?.claims?.P2003?.[0]?.mainsnak?.datavalue?.value);
      if (handle) return handle;
    }
  }
  return null;
}

/** Wikipedia-artiklar länkar ofta till det officiella kontot. */
async function resolveFromWikipedia(name: string): Promise<string | null> {
  const search = await getJson(
    `https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&list=search&srlimit=3&srsearch=${encodeURIComponent(name)}`,
  );
  const hits: any[] = search?.query?.search ?? [];
  for (const hit of hits) {
    if (!hit?.title) continue;
    const html = await fetchHtml(
      `https://en.wikipedia.org/wiki/${encodeURIComponent(String(hit.title).replace(/ /g, "_"))}`,
    );
    if (!html) continue;
    const handle = pickHandleFromHtml(html, name);
    if (handle) return handle;
  }
  return null;
}

async function fetchHtml(url: string): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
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

/** Väljer det bäst matchande handtaget i en HTML-sida. */
function pickHandleFromHtml(html: string, name: string): string | null {
  let best: { handle: string; score: number } | null = null;
  const counts = new Map<string, number>();
  for (const match of html.matchAll(/instagram\.com(?:\/#!)?\/([A-Za-z0-9._]{1,30})/g)) {
    const handle = cleanHandle(match[1]);
    if (!handle) continue;
    counts.set(handle, (counts.get(handle) ?? 0) + 1);
    const score = scoreHandle(handle, name) + Math.min(counts.get(handle)! - 1, 3) * 2;
    if (score <= 0) continue;
    if (!best || score > best.score) best = { handle, score };
  }
  return best?.handle ?? null;
}

/** Samlar kandidater från flera sökmotorer med röster per konto. */
async function collectSearchCandidates(
  name: string,
  hint?: string | null,
): Promise<Map<string, number>> {
  const queries = [
    `"${name}" ${hint ?? ""} site:instagram.com`.trim(),
    `"${name}" instagram`,
    `${name} ${hint ?? ""} official instagram account`.trim(),
  ];
  const candidates = new Map<string, number>();

  for (const q of queries) {
    const encoded = encodeURIComponent(q);
    const urls = [
      `https://lite.duckduckgo.com/lite/?q=${encoded}`,
      `https://html.duckduckgo.com/html/?q=${encoded}`,
      `https://search.marginalia.nu/search?query=${encoded}`,
      `https://www.mojeek.com/search?q=${encoded}`,
      `https://search.brave.com/search?q=${encoded}`,
      `https://www.ecosia.org/search?q=${encoded}`,
      `https://www.startpage.com/sp/search?query=${encoded}`,
      `https://www.bing.com/search?q=${encoded}`,
    ];
    const pages = await Promise.all(urls.map((u) => fetchHtml(u).catch(() => null)));
    for (const html of pages) {
      if (!html) continue;
      // Ta med flera kandidater per sida, inte bara den bäst poängsatta.
      const seen = new Set<string>();
      for (const match of html.matchAll(/instagram\.com(?:\/#!)?\/([A-Za-z0-9._]{1,30})/g)) {
        const handle = cleanHandle(match[1]);
        if (!handle || seen.has(handle)) continue;
        if (scoreHandle(handle, name) <= 0) continue;
        seen.add(handle);
        candidates.set(handle, (candidates.get(handle) ?? 0) + 1);
      }
    }
    // Tre oberoende källor som pekar på samma konto räcker – då är vi säkra.
    for (const [handle, votes] of candidates) if (votes >= 3) return new Map([[handle, votes]]);
  }
  return candidates;
}

/**
 * Kontrollerar att kontot verkligen finns och tillhör personen.
 * true = verifierat, false = finns inte, null = kunde inte avgöras.
 */
async function verifyHandle(handle: string, name: string): Promise<boolean | null> {
  const mirrors = [
    `https://r.jina.ai/https://www.instagram.com/${handle}/`,
    `https://www.instagram.com/${handle}/?__a=1&__d=dis`,
  ];
  for (const url of mirrors) {
    const text = await fetchHtml(url);
    if (!text) continue;
    const lower = text.toLowerCase();
    if (
      lower.includes("page not found") ||
      lower.includes("sorry, this page isn't available") ||
      lower.includes("sidan finns inte")
    ) {
      return false;
    }
    const parts = tokens(name);
    const hits = parts.filter((p) => lower.includes(p));
    if (parts.length && hits.length >= Math.max(1, parts.length - 1)) return true;
    // Sidan svarade men namnet syns inte – troligen fel konto.
    if (lower.includes("followers") || lower.includes("följare")) return false;
  }
  return null;
}

/**
 * Cachenyckeln är namnet på personen/laget. Den lagras därför bara som en
 * hash (SHA-256 med ENCRYPTION_KEY som salt) så att inga namn går att läsa
 * ut ur databasen.
 */
async function hashCacheKey(value: string): Promise<string> {
  const salt = process.env["ENCRYPTION_KEY"] ?? "";
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`instagram-handle:${salt}:${value}`) as BufferSource,
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function resolveInstagramHandle(
  query: string,
  hint?: string | null,
): Promise<string | null> {
  const name = query.trim();
  const cacheKey = name.toLowerCase().slice(0, 200);
  if (!cacheKey) return null;

  const override = HANDLE_OVERRIDES[cacheKey];
  if (override) return override;

  const storedKey = await hashCacheKey(cacheKey);

  const { data: cached } = await supabaseAdmin
    .from("instagram_handle_cache")
    .select("handle, enc, checked_at")
    .eq("cache_key", storedKey)
    .maybeSingle();

  const cachedEnc = cached?.enc as string | null | undefined;
  if (cachedEnc) {
    const plain = await decryptName(cachedEnc);
    if (plain) return plain;
  }

  // Äldre rader i klartext: kryptera om direkt och rensa klartexten.
  if (cached?.handle) {
    const legacy = cached.handle as string;
    const enc = await encryptName(legacy);
    void supabaseAdmin
      .from("instagram_handle_cache")
      .update({ enc, handle: null } as never)
      .eq("cache_key", storedKey)
      .then(() => undefined);
    return legacy;
  }

  // Negativa träffar cachas bara 3h – nya konton ska hittas snabbt.
  if (cached && !cached.handle) {
    const age = Date.now() - new Date(cached.checked_at as string).getTime();
    if (age < 3 * 60 * 60 * 1000) return null;
  }

  // 1. Wikidata/Wikipedia är verifierad data och går alltid först.
  let handle: string | null = null;
  for (const fromSource of [resolveFromWikidata(name), resolveFromWikipedia(name)]) {
    const candidate = await fromSource.catch(() => null);
    if (candidate && (await verifyHandle(candidate, name)) !== false) {
      handle = candidate;
      break;
    }
  }

  // 2. Annars: sök brett, poängsätt och verifiera de bästa kandidaterna.
  if (!handle) {
    const candidates = await collectSearchCandidates(name, hint);
    const ranked = [...candidates.entries()]
      .map(([h, votes]) => ({ handle: h, score: scoreHandle(h, name) + votes * 6 }))
      .filter((c) => c.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);

    let fallback: string | null = null;
    for (const candidate of ranked) {
      const ok = await verifyHandle(candidate.handle, name);
      if (ok === true) {
        handle = candidate.handle;
        break;
      }
      // Kunde inte verifieras (blockerad hämtning) – spara som reserv om poängen är hög.
      if (ok === null && !fallback && candidate.score >= 40) fallback = candidate.handle;
    }
    handle = handle ?? fallback;
  }

  await supabaseAdmin
    .from("instagram_handle_cache")
    .upsert(
      {
        cache_key: storedKey,
        handle: null,
        enc: handle ? await encryptName(handle) : null,
        checked_at: new Date().toISOString(),
      } as never,
      { onConflict: "cache_key" },
    );

  return handle;
}

