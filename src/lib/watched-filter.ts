/**
 * Rader som redan finns i "Mina bevakningar" ska inte dyka upp igen på
 * sportsidorna eller i "Allt i en lista". Matchen visas då bara på ett ställe.
 */

export function normalizeWatchName(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("sv-SE")
    .replace(/\b(fc|cf|sc|ac|afc|bk|if|club|team|the)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

type WatchLike = { name?: string | null; bet_only?: boolean | null };

/**
 * Endast riktiga bevakningar räknas – dolda bet_only-rader skapas av
 * sportsidorna själva och får inte gömma sina egna matcher.
 */
export function buildWatchedNameSet(watches: readonly WatchLike[] | undefined): Set<string> {
  const names = new Set<string>();
  for (const watch of watches ?? []) {
    if (watch?.bet_only === true) continue;
    const normalized = normalizeWatchName(watch?.name);
    if (normalized) names.add(normalized);
  }
  return names;
}

export function isWatchedRow(
  row: { external_id: string; name: string },
  watchedIds: Set<string>,
  watchedNames: Set<string>,
): boolean {
  if (watchedIds.has(row.external_id)) return true;
  return watchedNames.has(normalizeWatchName(row.name));
}

/** Klasser för namn som redan finns i "Mina bevakningar" (blå text). */
export const WATCHED_NAME_CLASS = "text-sky-400";

/** Returnerar blå textklass om namnet redan bevakas, annars tom sträng. */
export function watchedNameClass(
  name: string | null | undefined,
  watchedNames: Set<string>,
): string {
  const normalized = normalizeWatchName(name);
  return normalized && watchedNames.has(normalized) ? WATCHED_NAME_CLASS : "";
}
