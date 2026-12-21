import type { UpcomingEvent } from "./sports-types";

export type SchedulePayload = {
  entityType?: "team" | "player" | "league";
  name: string;
  league?: string | null;
  country?: string | null;
  sport?: string | null;
  limit?: number | null;
};

type ScheduleFn = (args: { data: SchedulePayload }) => Promise<unknown>;

type SourceResult = { events: UpcomingEvent[]; ok: boolean };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Hämtar ett schema från en källa med timeout + omförsök så att en hängande
 * eller tillfälligt trasig källa inte lämnar kortet utan matcher.
 */
async function fetchSource(
  fn: ScheduleFn,
  payload: SchedulePayload,
  { attempts = 3, timeoutMs = 30_000 } = {},
): Promise<SourceResult> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const res = await withTimeout(fn({ data: payload }), timeoutMs);
      return { events: (res ?? []) as UpcomingEvent[], ok: true };
    } catch {
      if (attempt < attempts - 1) await sleep(600 * 2 ** attempt);
    }
  }
  return { events: [], ok: false };
}

/**
 * Hämtar matcher parallellt från Hajper och Stake.
 * Kastar fel om BÅDA källorna misslyckas, så att React Query kan göra
 * ett nytt försök i stället för att cacha en tom lista.
 */
export async function fetchBookmakerSchedules(
  hajperFn: ScheduleFn,
  stakeFn: ScheduleFn,
  payload: SchedulePayload,
): Promise<UpcomingEvent[]> {
  const [hajper, stake] = await Promise.all([
    fetchSource(hajperFn, payload),
    fetchSource(stakeFn, payload),
  ]);

  if (!hajper.ok && !stake.ok) {
    throw new Error("Kunde inte hämta matcher från Hajper eller Stake");
  }

  return [...hajper.events, ...stake.events];
}
