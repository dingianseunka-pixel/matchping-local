export const MMA_PREFIX = "mma:";
export const MANUAL_MMA_PREFIX = "manual-mma:";
export const MANUAL_EVENT_PREFIX = "manual-event:";
export const LEAGUE_PREFIX = "league:";

function slugify(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 44);
}

export function makeManualMmaId(name: string) {
  const slug = slugify(name.trim()) || "fighter";
  return `${MANUAL_MMA_PREFIX}${slug}`;
}

export function makeManualEventId(watchId: string, eventTime: string, opponent: string) {
  const stamp = Date.parse(eventTime);
  const safeStamp = Number.isFinite(stamp) ? String(stamp) : String(Date.now());
  const shortWatchId = watchId.replace(/-/g, "").slice(0, 10) || "watch";
  const opponentSlug = slugify(opponent).slice(0, 20) || "match";
  return `${MANUAL_EVENT_PREFIX}${shortWatchId}:${safeStamp}:${opponentSlug}`.slice(0, 64);
}