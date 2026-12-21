/**
 * Delad bett-synk mellan sidorna.
 *
 * Samma match dyker upp på flera ställen (Mina bevakningar, Allt i en lista,
 * sportsidorna). Ett bett som lagts på ett ställe speglas här, med en nyckel
 * som bara bygger på lagnamnen och matchdagen. Andra vyer läser spegeln och
 * *fyller bara i tomma* bett-knappar — ett redan gjort val skrivs aldrig över
 * och rensas aldrig av synken.
 *
 * Inget läsbart sparas: både nyckeln och de sparade valen är envägs-hashade,
 * så webbläsarens lagring avslöjar varken lag, spelare eller vem man tippat på.
 */

export type SharedBet = { winner: string | null; favorite: string | null };

type StoredSharedBet = Partial<SharedBet> & { cleared?: boolean };

const PREFIX = "mp:betsync:";
const EVENT = "mp:betsync-change";

function normalizeRawBetName(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/(["']).*?\1/g, " ")
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/**
 * Källorna skriver ofta samma klubb på olika sätt, exempelvis "Arsenal FC"
 * och "Arsenal". Ord som endast beskriver klubbformen får därför inte vara
 * en del av matchidentiteten.
 */
export function normalizeBetName(value: string) {
  return normalizeRawBetName(value)
    .split(" ")
    .filter((word) => !["fc", "cf", "sc", "afc", "club", "team"].includes(word))
    .join(" ");
}

/** Envägs-hash (FNV-1a, 64 bitar) — värdet går inte att läsa tillbaka. */
function digest(value: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
}

/** Hash av ett deltagarnamn, används både som nyckel och som sparat val. */
export function betNameToken(name: string | null | undefined): string | null {
  const n = normalizeBetName(name ?? "");
  return n ? digest(`side|${n}`) : null;
}

/**
 * Alla hashvarianter av ett namn: hela namnet plus efternamn/nyckelord, så att
 * "Michael Cyr" och "M. Cyr" känns igen som samma sida. Inget läsbart lagras.
 */
export function betNameTokens(name: string | null | undefined): string[] {
  const raw = normalizeRawBetName(name ?? "");
  const n = normalizeBetName(name ?? "");
  if (!n) return [];
  const out = new Set<string>([digest(`side|${n}`)]);
  // Behåll äldre hashvariant så redan aktiva bett fortfarande kan adopteras.
  if (raw && raw !== n) out.add(digest(`side|${raw}`));
  const words = n
    .split(" ")
    .filter((w) => w.length >= 4 && !["united", "city", "sporting", "club"].includes(w));
  for (const word of words) out.add(digest(`side|${word}`));
  if (n.split(" ").length > 1) {
    const acronym = n
      .split(" ")
      .map((word) => word[0] ?? "")
      .join("");
    if (acronym.length >= 2) out.add(digest(`side|${acronym}`));
  }
  return [...out];
}

/** Packar ihop varianterna till ett fält (bakåtkompatibelt med enkel hash). */
function packTokens(name: string | null | undefined): string | null {
  const t = betNameTokens(name);
  return t.length ? t.join("~") : null;
}

/** Kanonisk nyckel: hash av båda lagnamnen (sorterade) + matchdagen. */
export function matchBetKey(
  home: string | null | undefined,
  away: string | null | undefined,
  timestamp: string | null | undefined,
): string | null {
  const a = normalizeBetName(home ?? "");
  const b = normalizeBetName(away ?? "");
  if (!a || !b) return null;
  const t = timestamp ? new Date(timestamp).getTime() : NaN;
  const day = Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : "nodate";
  return `${PREFIX}${digest(`${[a, b].sort().join("|")}|${day}`)}`;
}

function matchBetKeyFromNormalized(a: string, b: string, timestamp: string | null | undefined) {
  if (!a || !b) return null;
  const t = timestamp ? new Date(timestamp).getTime() : NaN;
  const day = Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : "nodate";
  return `${PREFIX}${digest(`${[a, b].sort().join("|")}|${day}`)}`;
}

/**
 * Samma match kan ha lite olika starttid beroende på källa (t.ex. tabellen
 * "egen källa"). Därför speglas bettet på dagen före/efter och en datumlös
 * nyckel — då hittar övriga sidor valet även när klockslaget skiljer sig.
 */
export function matchBetKeys(
  home: string | null | undefined,
  away: string | null | undefined,
  timestamp: string | null | undefined,
): string[] {
  const primary = matchBetKey(home, away, timestamp);
  if (!primary) return [];
  const keys = new Set<string>([primary]);
  const sideVariants = (name: string | null | undefined) => {
    const raw = normalizeRawBetName(name ?? "");
    const normalized = normalizeBetName(name ?? "");
    if (!normalized) return [];
    const words = normalized.split(" ").filter(Boolean);
    const variants = new Set([normalized]);
    // Läs även nycklar skapade före klubbprefix/suffix-normaliseringen.
    if (raw) variants.add(raw);
    const significant = words.filter(
      (word) => word.length >= 4 && !["united", "city", "sporting", "club"].includes(word),
    );
    for (const word of significant) variants.add(word);
    if (words.length > 1) {
      const acronym = words.map((word) => word[0] ?? "").join("");
      if (acronym.length >= 2) variants.add(acronym);
    }
    return [...variants];
  };
  const homes = sideVariants(home);
  const aways = sideVariants(away);
  const timestamps: Array<string | null | undefined> = [timestamp];
  const t = timestamp ? new Date(timestamp).getTime() : NaN;
  if (Number.isFinite(t)) {
    for (const delta of [-86400000, 86400000]) {
      timestamps.push(new Date(t + delta).toISOString());
    }
  }
  timestamps.push(null);
  for (const homeVariant of homes) {
    for (const awayVariant of aways) {
      for (const dateVariant of timestamps) {
        const key = matchBetKeyFromNormalized(homeVariant, awayVariant, dateVariant);
        if (key) keys.add(key);
      }
    }
  }
  return [...keys];
}

/**
 * Separata synknycklar för varje Bett-knapp på samma match. Tidigare delade
 * Bett 1 och Bett 2 samma nyckel, vilket gjorde att det ena valet skrev över
 * det andra. Bett 1 läser även de äldre nycklarna så befintliga val bevaras.
 *
 * Viktigt: platsnumret räknas om till en *kanonisk* ordning (sorterade
 * lagnamn). Källorna listar annars samma match i olika ordning ("A vs B" på
 * en sida, "B @ A" på en annan) och då hamnade samma lags bett på olika
 * nycklar — därför syntes inte valet i den andra vyn.
 */
function canonicalSlot(
  home: string | null | undefined,
  away: string | null | undefined,
  slot: 1 | 2 | 3,
): 1 | 2 | 3 {
  if (slot === 3) return 3;
  const a = normalizeBetName(home ?? "");
  const b = normalizeBetName(away ?? "");
  if (!a || !b || a === b) return slot;
  const swapped = a.localeCompare(b) > 0;
  if (!swapped) return slot;
  return slot === 1 ? 2 : 1;
}

export function matchBetSlotKeys(
  home: string | null | undefined,
  away: string | null | undefined,
  timestamp: string | null | undefined,
  slot: 1 | 2 | 3,
): string[] {
  const base = matchBetKeys(home, away, timestamp);
  if (base.length === 0) return [];
  const canonical = canonicalSlot(home, away, slot);
  if (canonical === 1) return base;
  return base.map((key) => `${key}:slot-${canonical}`);
}

/** Läser första träffen bland nyckelvarianterna. */
export function readSharedBetAny(keys: string[]): SharedBet | null {
  for (const k of keys) {
    const hit = readSharedBet(k);
    if (hit) return hit;
  }
  return null;
}

/**
 * Även en uttrycklig rensning är ett synktillstånd. Markören hindrar en äldre
 * lokal kopia på en annan sida från att återskapa bettet efter omladdning.
 */
export function hasSharedBetStateAny(keys: string[]): boolean {
  if (typeof window === "undefined") return false;
  try {
    return keys.some((key) => window.localStorage.getItem(key) !== null);
  } catch {
    return false;
  }
}

/** Speglar valet på samtliga nyckelvarianter (en enda notis till lyssnarna). */
export function writeSharedBetAll(keys: string[], value: SharedBet) {
  let changed = false;
  for (const k of keys) if (writeSharedBet(k, value, true)) changed = true;
  if (changed) notify(keys[0] ?? null);
}

/** Rensar spegeln på samtliga nyckelvarianter. */
export function clearSharedBetAll(keys: string[]) {
  let changed = false;
  for (const k of keys) if (clearSharedBet(k, true)) changed = true;
  if (changed) notify(keys[0] ?? null);
}

function notify(detail: string | null) {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent(EVENT, { detail }));
  } catch {
    /* ignore */
  }
}


/** Läser spegeln. Fälten innehåller hashade namn, inte läsbar text. */
export function readSharedBet(key: string | null): SharedBet | null {
  if (!key || typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredSharedBet;
    if (parsed.cleared) return null;
    const winner = parsed.winner ?? null;
    const favorite = parsed.favorite ?? null;
    if (!winner && !favorite) return null;
    return { winner, favorite };
  } catch {
    return null;
  }
}

/** Speglar ett val. Namnen hashas innan de lagras. Returnerar true vid ändring. */
export function writeSharedBet(key: string | null, value: SharedBet, silent = false): boolean {
  if (!key || typeof window === "undefined") return false;
  try {
    const next: SharedBet = {
      winner: packTokens(value.winner),
      favorite: packTokens(value.favorite),
    };
    // Synken tar aldrig bort ett delat val — den speglar bara nya val.
    if (!next.winner && !next.favorite) return false;
    const current = readSharedBet(key);
    if (current && current.winner === next.winner && current.favorite === next.favorite) return false;
    window.localStorage.setItem(key, JSON.stringify(next));
    if (!silent) notify(key);
    return true;
  } catch {
    return false;
  }
}

/** Tar bort spegeln (används när användaren själv rensar sitt bett). */
export function clearSharedBet(key: string | null, silent = false): boolean {
  if (!key || typeof window === "undefined") return false;
  try {
    const tombstone = JSON.stringify({ cleared: true });
    if (window.localStorage.getItem(key) === tombstone) return false;
    window.localStorage.setItem(key, tombstone);
    if (!silent) notify(key);
    return true;
  } catch {
    return false;
  }
}

export function subscribeSharedBets(cb: () => void) {
  if (typeof window === "undefined") return () => {};
  const handler = () => cb();
  window.addEventListener(EVENT, handler);
  window.addEventListener("storage", handler);
  return () => {
    window.removeEventListener(EVENT, handler);
    window.removeEventListener("storage", handler);
  };
}

/**
 * Matchar ett hashat val mot de sidor som finns i den här vyn och ger tillbaka
 * det läsbara namnet — som bara finns i minnet, aldrig i lagringen.
 */
export function resolveSharedSide(token: string | null, sides: string[]): string | null {
  if (!token) return null;
  const stored = new Set(token.split("~").filter(Boolean));
  return sides.find((s) => betNameTokens(s).some((t) => stored.has(t))) ?? null;
}
