import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { UpcomingEvent } from "./sports-types";
import { dedupeEvents } from "./event-dedupe";
import { decryptName, encryptName, hashToken } from "./watch-crypto.server";

type CacheEntityType = "team" | "player" | "league" | "fighter";
type CacheDataKind = "upcoming" | "recent";

type CacheKey = {
  provider: string;
  entityType: CacheEntityType;
  entityId: string;
  dataKind: CacheDataKind;
};

function isEvent(value: unknown): value is UpcomingEvent {
  if (!value || typeof value !== "object") return false;
  const event = value as Partial<UpcomingEvent>;
  return (
    typeof event.external_id === "string" &&
    typeof event.event_name === "string" &&
    typeof event.home === "string" &&
    typeof event.away === "string" &&
    (typeof event.timestamp === "string" || event.timestamp === null)
  );
}

/**
 * Matchcachen innehåller lag- och spelarnamn. Den lagras därför krypterad
 * ({"enc":"enc1:…"}) så att raderna i databasen inte avslöjar vilka
 * personer eller lag som bevakas. Äldre klartextrader läses fortfarande.
 */
async function decodeEvents(value: unknown): Promise<UpcomingEvent[]> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const enc = (value as { enc?: unknown }).enc;
    if (typeof enc === "string") {
      const plain = await decryptName(enc);
      if (!plain) return [];
      try {
        return normalizeEvents(JSON.parse(plain));
      } catch {
        return [];
      }
    }
  }
  return normalizeEvents(value);
}

async function encodeEvents(events: UpcomingEvent[]): Promise<unknown | null> {
  const payload = JSON.stringify(events);
  const encrypted = await encryptName(payload);
  // Utan fungerande kryptering skriver vi hellre ingenting än klartext.
  return encrypted === payload ? null : { enc: encrypted };
}

function normalizeEvents(value: unknown): UpcomingEvent[] {
  return Array.isArray(value) ? dedupeEvents(value.filter(isEvent)) : [];
}


function hasUsefulUpcoming(events: UpcomingEvent[]) {
  const now = Date.now();
  return events.some((event) => {
    if (!event.timestamp) return true;
    const t = new Date(event.timestamp).getTime();
    return Number.isFinite(t) && t > now;
  });
}

/**
 * Kolumnerna provider/entity_id lagras som hash så att raderna inte avslöjar
 * vilken källa eller vilken bevakad spelare/lag de tillhör.
 */
async function opaqueKey(key: CacheKey) {
  const [provider, entityId] = await Promise.all([
    hashToken("cache-provider", key.provider),
    hashToken("cache-entity", `${key.provider}:${key.entityType}:${key.entityId}`),
  ]);
  return { provider: provider.slice(0, 32), entityId };
}

async function readCache(key: CacheKey) {
  const opaque = await opaqueKey(key);
  const { data } = await supabaseAdmin
    .from("match_event_cache")
    .select("events,expires_at")
    .eq("provider", opaque.provider)
    .eq("entity_type", key.entityType)
    .eq("entity_id", opaque.entityId)
    .eq("data_kind", key.dataKind)
    .maybeSingle();

  if (!data) return null;
  return {
    events: await decodeEvents(data.events),
    fresh: new Date(data.expires_at).getTime() > Date.now(),
  };
}

async function writeCache(key: CacheKey, events: UpcomingEvent[], ttlMs: number) {
  const encoded = await encodeEvents(dedupeEvents(events));
  if (!encoded) return;
  const opaque = await opaqueKey(key);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlMs);
  const { error } = await supabaseAdmin.from("match_event_cache").upsert(
    {
      provider: opaque.provider,
      entity_type: key.entityType,
      entity_id: opaque.entityId,
      data_kind: key.dataKind,
      events: encoded as never,

      fetched_at: now.toISOString(),
      expires_at: expiresAt.toISOString(),
    },
    { onConflict: "provider,entity_type,entity_id,data_kind" },
  );
  if (error) throw new Error(`Kunde inte spara matchschemat: ${error.message}`);
}

/**
 * Läser/skriver cachen direkt. Används för "senast kända bra schema", som ska
 * kunna visas i kortet även när samtliga livekällor är blockerade.
 */
export async function readEventCacheRaw(key: CacheKey) {
  return readCache(key).catch(() => null);
}

export async function writeEventCacheRaw(key: CacheKey, events: UpcomingEvent[], ttlMs: number) {
  await writeCache(key, events, ttlMs).catch(() => {});
}

export async function withEventCache(

  key: CacheKey,
  loader: () => Promise<UpcomingEvent[]>,
  options: { ttlMs?: number; minFreshEvents?: number } = {},
): Promise<UpcomingEvent[]> {
  const ttlMs = options.ttlMs ?? (key.dataKind === "upcoming" ? 10 * 60_000 : 60 * 60_000);
  const minFreshEvents = Math.max(1, options.minFreshEvents ?? 1);
  const cached = await readCache(key).catch(() => null);
  if (cached?.fresh) {
    const usefulCached = key.dataKind === "upcoming"
      ? hasUsefulUpcoming(cached.events)
      : cached.events.length > 0;
    if (usefulCached && cached.events.length >= minFreshEvents) return cached.events;
  }

  try {
    const live = dedupeEvents(await loader());
    if (live.length >= minFreshEvents) {
      await writeCache(key, live, ttlMs).catch(() => {});
      return live;
    }

    if (cached) {
      const usefulCached = key.dataKind === "upcoming"
        ? hasUsefulUpcoming(cached.events)
        : cached.events.length > 0;
      if (usefulCached) return cached.events;
    }

    return live.length > 0 ? live : [];
  } catch (error) {
    if (cached) {
      const usefulCached = key.dataKind === "upcoming"
        ? hasUsefulUpcoming(cached.events)
        : cached.events.length > 0;
      if (usefulCached) return cached.events;
    }

    // Ett verkligt källfel får inte omvandlas till en lyckad tom lista. Då
    // skulle klienten cacha "inga matcher" och sluta försöka trots att en
    // bookmaker har matcher. Låt React Query behålla föregående data och
    // försöka igen i stället.
    throw error;
  }
}