/**
 * Tolerant namnmatchning. Sökningar skrivs ofta på hörsägen ("Agitka bayel"
 * i stället för "Agit Kabayel"), så jämförelsen sker teckenvis och per ord.
 */

export function normalizeName(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function levenshtein(a: string, b: string) {
  if (a === b) return 0;
  if (!a.length || !b.length) return Math.max(a.length, b.length);
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(
        prev[j] + 1,
        row[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = row;
  }
  return prev[b.length];
}

function similarity(a: string, b: string) {
  const max = Math.max(a.length, b.length);
  return max === 0 ? 0 : 1 - levenshtein(a, b) / max;
}

/** 0–1 där 1 är identiskt. Jämför både hela namnet och enskilda ord. */
export function nameScore(query: string, candidate: string) {
  const q = normalizeName(query);
  const c = normalizeName(candidate);
  if (!q || !c) return 0;
  const compact = (v: string) => v.replace(/\s+/g, "");
  let best = Math.max(similarity(q, c), similarity(compact(q), compact(c)));

  const qTokens = q.split(" ").filter((t) => t.length >= 3);
  const cTokens = c.split(" ").filter((t) => t.length >= 3);
  let hits = 0;
  for (const qt of qTokens) {
    if (cTokens.some((ct) => similarity(qt, ct) >= 0.75 || ct.startsWith(qt) || qt.startsWith(ct))) {
      hits++;
    }
  }
  if (qTokens.length) best = Math.max(best, hits / qTokens.length - 0.15);
  return best;
}

export function fuzzyNameMatches<T>(
  query: string,
  items: T[],
  getName: (item: T) => string,
  threshold = 0.62,
): T[] {
  return items
    .map((item) => ({ item, score: nameScore(query, getName(item)) }))
    .filter((r) => r.score >= threshold)
    .sort((a, b) => b.score - a.score)
    .map((r) => r.item);
}
