/**
 * Gemensam dubblettkontroll för sportkatalogen.
 *
 * Samma spelare/lag kan komma från flera källor (Hajper, Stake, BetMGM, ESPN)
 * med små namnskillnader: initialer, mellannamn, omvänd ordning, suffix eller
 * skiljetecken. Nycklarna nedan gör att alla dessa varianter hamnar i samma
 * grupp så att listan aldrig visar samma namn två gånger.
 */

const SUFFIXES = new Set(["jr", "sr", "ii", "iii", "iv", "the"]);
const CLUB_WORDS = new Set(["fc", "cf", "sc", "ac", "afc", "club", "team", "cd", "ss", "as"]);

export function nameTokens(value: string): string[] {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’`.]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((t) => t.length > 1 && !SUFFIXES.has(t) && !CLUB_WORDS.has(t));
}

/**
 * Alla nycklar ett namn kan matcha på. Första nyckeln är den primära
 * (alla ord sorterade), övriga är alias som fångar mellannamn/initialer.
 */
export function nameKeyVariants(value: string): string[] {
  const tokens = nameTokens(value);
  if (tokens.length === 0) {
    const fallback = value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
    return fallback ? [fallback] : [];
  }
  if (tokens.length === 1) return [tokens[0]];
  const full = [...tokens].sort().join(" ");
  const longest = [...tokens].sort((a, b) => b.length - a.length).slice(0, 2).sort().join(" ");
  const firstLast = [tokens[0], tokens[tokens.length - 1]].sort().join(" ");
  return Array.from(new Set([full, longest, firstLast]));
}

export function primaryNameKey(value: string): string {
  return nameKeyVariants(value)[0] ?? "";
}

/**
 * Slår ihop poster som beskriver samma namn. `score` avgör vilken post som
 * behålls, `merge` fyller i luckor från den bortvalda posten.
 */
export function dedupeByName<T>(
  items: T[],
  getName: (item: T) => string,
  score: (item: T) => number,
  merge: (best: T, other: T) => T,
): T[] {
  const groups: { keys: Set<string>; value: T }[] = [];
  const index = new Map<string, number>();

  for (const item of items) {
    const keys = nameKeyVariants(getName(item));
    if (keys.length === 0) {
      groups.push({ keys: new Set(), value: item });
      continue;
    }
    const hit = keys.map((k) => index.get(k)).find((i) => i !== undefined);
    if (hit === undefined) {
      const group = { keys: new Set(keys), value: item };
      groups.push(group);
      for (const k of keys) index.set(k, groups.length - 1);
      continue;
    }
    const group = groups[hit];
    const best = score(item) > score(group.value) ? item : group.value;
    const other = best === item ? group.value : item;
    group.value = merge(best, other);
    for (const k of keys) if (!index.has(k)) { group.keys.add(k); index.set(k, hit); }
  }

  return groups.map((g) => g.value);
}

type UpcomingMatchRow = {
  next_event_at: string | null;
  next_event_name: string | null;
};

function eventSides(value: string | null): string[][] {
  if (!value) return [];
  const sides = value
    .split(/\s+(?:@|vs\.?|v|—|–|-)\s+/i)
    .map((side) => nameKeyVariants(side))
    .filter((keys) => keys.length > 0);
  return sides.length === 2 ? sides : [];
}

function eventMatchKey(value: string | null): string {
  const sides = eventSides(value);
  if (sides.length !== 2) return "";
  const sideKeys = sides.map((keys) => keys[0] ?? "").filter(Boolean);
  return sideKeys.length === 2 ? sideKeys.sort().join("|") : "";
}

function hasSharedKey(a: string[], b: string[]) {
  return a.some((key) => b.includes(key));
}

function sameParticipants(a: string[][], b: string[][]) {
  return (
    (hasSharedKey(a[0], b[0]) && hasSharedKey(a[1], b[1])) ||
    (hasSharedKey(a[0], b[1]) && hasSharedKey(a[1], b[0]))
  );
}

/**
 * Slår ihop katalograder som pekar på samma match. En match skapar normalt en
 * rad per deltagare och kan dessutom förekomma hos flera bookmakers. Namnen
 * jämförs ordningsoberoende. Källorna kan ange samma starttid i olika
 * tidszoner, därför tillåts ett större tidsfönster för identiska deltagare.
 */
export function dedupeByUpcomingMatch<T extends UpcomingMatchRow>(
  items: T[],
  score: (item: T) => number,
  merge: (best: T, other: T) => T,
): T[] {
  const groups: { matchKey: string; sides: string[][]; timestamp: number; value: T }[] = [];
  // Index participant aliases by six-hour bucket. Looking through every
  // previous match made large football catalogues quadratic and froze mobile
  // navigation whenever the list recalculated.
  const BUCKET_MS = 6 * 60 * 60 * 1000;
  const index = new Map<string, Set<number>>();

  const pairKeys = (sides: string[][]) => {
    const keys = new Set<string>();
    for (const left of sides[0] ?? []) {
      for (const right of sides[1] ?? []) {
        if (left && right) keys.add([left, right].sort().join("|"));
      }
    }
    return [...keys];
  };

  const addToIndex = (groupIndex: number, sides: string[][], timestamp: number) => {
    const bucket = Math.floor(timestamp / BUCKET_MS);
    for (const key of pairKeys(sides)) {
      const indexKey = `${key}:${bucket}`;
      const matches = index.get(indexKey) ?? new Set<number>();
      matches.add(groupIndex);
      index.set(indexKey, matches);
    }
  };

  for (const item of items) {
    const sides = eventSides(item.next_event_name);
    const matchKey = eventMatchKey(item.next_event_name);
    const timestamp = item.next_event_at ? Date.parse(item.next_event_at) : NaN;
    if (sides.length !== 2 || !Number.isFinite(timestamp)) {
      groups.push({ matchKey: "", sides: [], timestamp, value: item });
      continue;
    }

    const bucket = Math.floor(timestamp / BUCKET_MS);
    const candidates = new Set<number>();
    for (const key of pairKeys(sides)) {
      for (let offset = -3; offset <= 3; offset += 1) {
        for (const groupIndex of index.get(`${key}:${bucket + offset}`) ?? []) {
          candidates.add(groupIndex);
        }
      }
    }
    const hitIndex = [...candidates].find((groupIndex) => {
      const group = groups[groupIndex];
      return (
        group.sides.length === 2 &&
        Math.abs(group.timestamp - timestamp) <= 18 * 60 * 60 * 1000 &&
        (group.matchKey === matchKey || sameParticipants(group.sides, sides))
      );
    });
    if (hitIndex === undefined) {
      groups.push({ matchKey, sides, timestamp, value: item });
      addToIndex(groups.length - 1, sides, timestamp);
      continue;
    }

    const hit = groups[hitIndex];
    const best = score(item) > score(hit.value) ? item : hit.value;
    const other = best === item ? hit.value : item;
    hit.value = merge(best, other);
    if (item.next_event_at && Date.parse(item.next_event_at) < hit.timestamp) {
      hit.timestamp = Date.parse(item.next_event_at);
      hit.matchKey = matchKey;
      hit.sides = sides;
      addToIndex(hitIndex, sides, hit.timestamp);
    }
  }

  return groups.map((group) => group.value);
}
