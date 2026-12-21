import { getInstagramActivity } from "@/lib/instagram-activity.functions";

export type ActivityResult = { lastActivityAt: string | null; hasStory: boolean | null };

const CACHE_MS = 3 * 60 * 1000;
const cache = new Map<string, { at: number; value: ActivityResult }>();
const inflight = new Map<string, Promise<ActivityResult>>();

const queue: Array<() => void> = [];
let active = 0;
const MAX_PARALLEL = 2;

function pump() {
  while (active < MAX_PARALLEL && queue.length) {
    const job = queue.shift()!;
    active++;
    job();
  }
}

/** Hämtar publik aktivitet för ett konto, cachat och köat så att många kort inte spammar. */
export function fetchActivity(name: string, hint?: string | null): Promise<ActivityResult> {
  const key = name.trim().toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return Promise.resolve(hit.value);
  const running = inflight.get(key);
  if (running) return running;

  const promise = new Promise<ActivityResult>((resolve) => {
    queue.push(async () => {
      let value: ActivityResult = { lastActivityAt: null, hasStory: null };
      try {
        const res = await getInstagramActivity({ data: { query: name.trim(), hint: hint ?? null } });
        value = { lastActivityAt: res?.lastActivityAt ?? null, hasStory: res?.hasStory ?? null };
      } catch {
        /* okänt */
      }
      cache.set(key, { at: Date.now(), value });
      inflight.delete(key);
      active--;
      resolve(value);
      pump();
    });
    pump();
  });

  inflight.set(key, promise);
  return promise;
}
