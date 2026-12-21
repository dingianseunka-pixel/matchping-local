import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type RosterRow = {
  external_id: string;
  name: string;
  league: string | null;
  subtitle: string | null;
  thumb_url: string | null;
  first_seen_at: string;
  next_event_at: string | null;
  next_event_name: string | null;
  is_new: boolean;
};

export type CombinedRosterRow = RosterRow & {
  sport: "mma" | "tennis" | "football" | "nba" | "boxing";
};

export const listSportRoster = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ sport: z.enum(["mma", "tennis", "football", "nba", "boxing"]) }).parse(d),
  )
  .handler(async ({ data, context }): Promise<RosterRow[]> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const refreshMs = 15 * 60_000;

    // Refresh is best-effort. A provider or service-key interruption must never
    // prevent the already persisted catalogue from being returned to the user.
    try {
      const { data: freshest } = await supabaseAdmin
        .from("sport_roster")
        .select("last_seen_at")
        .eq("sport", data.sport)
        .order("last_seen_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      const { count: futureCount } = await supabaseAdmin
        .from("sport_roster")
        .select("external_id", { count: "exact", head: true })
        .eq("sport", data.sport)
        .gte("next_event_at", new Date().toISOString());

      const stale =
        !freshest?.last_seen_at ||
        Date.now() - new Date(freshest.last_seen_at).getTime() > refreshMs ||
        !futureCount;

      if (stale) {
        const { fetchRoster } = await import("@/lib/roster.server");
        const entries = await fetchRoster(data.sport).catch(() => []);
        if (entries.length > 0) {
          const now = new Date().toISOString();
          const { encryptRosterRows } = await import("@/lib/roster-crypto.server");
          await supabaseAdmin
            .from("sport_roster")
            .upsert(
              await encryptRosterRows(entries.map((e) => ({ ...e, last_seen_at: now }))),
              { onConflict: "external_id", ignoreDuplicates: false },
            );
          const { pruneRoster } = await import("@/lib/roster.server");
          await pruneRoster(supabaseAdmin, data.sport, now);
        }
      }
    } catch (error) {
      console.warn("[roster] Background refresh skipped", error);
    }

    // Read through the authenticated caller. This keeps RLS enforced and makes
    // catalogue reads independent of the privileged background-refresh client.
    // Läs i sidor. Backendens radtak kan annars kapa svaret trots .limit(2000),
    // vilket gjorde att hela länder/ligor försvann när fotbollskatalogen växte.
    const rows: Array<{
      external_id: string;
      name: string;
      league: string | null;
      subtitle: string | null;
      thumb_url: string | null;
      first_seen_at: string;
      next_event_at: string | null;
      next_event_name: string | null;
    }> = [];
    const pageSize = 1000;
    for (let from = 0; from < 10_000; from += pageSize) {
      const { data: page, error } = await context.supabase
        .from("sport_roster")
        .select("external_id, name, league, subtitle, thumb_url, first_seen_at, next_event_at, next_event_name")
        .eq("sport", data.sport)
        .order("external_id", { ascending: true })
        .range(from, from + pageSize - 1);
      if (error) throw new Error(`Kunde inte läsa sportkatalogen: ${error.message}`);
      rows.push(...(page ?? []));
      if (!page || page.length < pageSize) break;
    }
    if (!rows?.length) throw new Error("Sportkatalogen gav ett tomt svar. Försöker igen automatiskt.");

    // Namn/ligor ligger krypterade i databasen: avkoda innan filtrering och
    // sortera i minnet (databasen kan inte sortera på ciphertext).
    const { decryptRosterRows } = await import("@/lib/roster-crypto.server");
    const decrypted = await decryptRosterRows(rows);
    rows.length = 0;
    rows.push(
      ...decrypted.sort((a, b) => (a.name ?? "").localeCompare(b.name ?? "", "sv-SE")),
    );

    const newCutoff = Date.now() - 7 * 864e5;
    // Sista skyddet: rader vars liga hör till en annan sport (eller e-sport)
    // visas aldrig på sportsidan, även om de hunnit sparas tidigare.
    const { rosterContentMatchesSport } = await import("@/lib/sport-league-filter");
    const mapped = (rows ?? [])
      .filter((r) =>
        rosterContentMatchesSport(data.sport, [r.league, r.subtitle, r.next_event_name]),
      )
      .map((r) => ({
        ...r,
        is_new: new Date(r.first_seen_at).getTime() > newCutoff,
      }));

    // Sista dubblettkontrollen innan listan lämnar servern.
    const { dedupeByName, dedupeByUpcomingMatch } = await import("@/lib/roster-dedupe");
    const uniqueNames = dedupeByName<RosterRow>(
      mapped,
      // Samma lag får ha en rad per tävling; annars raderas cuper och lägre
      // serier när laget också har en tidigare match i en annan liga.
      (r) => data.sport === "football" ? `${r.name} ${r.league ?? ""}` : r.name,
      (r) => (r.next_event_at ? 4 : 0) + (r.thumb_url ? 2 : 0) + (r.subtitle ? 1 : 0),
      (best, other) => ({
        ...best,
        next_event_at: best.next_event_at ?? other.next_event_at,
        next_event_name: best.next_event_name ?? other.next_event_name,
        thumb_url: best.thumb_url ?? other.thumb_url,
        subtitle: best.subtitle ?? other.subtitle,
        league: best.league ?? other.league,
        is_new: best.is_new || other.is_new,
      }),
    );
    return dedupeByUpcomingMatch<RosterRow>(
      uniqueNames,
      (r) => (r.next_event_at ? 4 : 0) + (r.subtitle ? 1 : 0),
      (best, other) => ({
        ...best,
        next_event_at: best.next_event_at ?? other.next_event_at,
        next_event_name: best.next_event_name ?? other.next_event_name,
        thumb_url: best.thumb_url ?? other.thumb_url,
        subtitle: best.subtitle ?? other.subtitle,
        league: best.league ?? other.league,
        is_new: best.is_new || other.is_new,
      }),
    );
  });

export const listAllSportRoster = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<CombinedRosterRow[]> => {
    // Läs i sidor och bara kommande matcher. Ett fast tak på 2000 rader kapade
    // annars hela ligor (t.ex. UFC) eftersom fotbollen fyllde listan först.
    const since = new Date(Date.now() - 6 * 60 * 60_000).toISOString();
    const rows: Array<{
      sport: string;
      external_id: string;
      name: string;
      league: string | null;
      subtitle: string | null;
      thumb_url: string | null;
      first_seen_at: string;
      next_event_at: string | null;
      next_event_name: string | null;
    }> = [];
    const pageSize = 1000;
    for (let from = 0; from < 20_000; from += pageSize) {
      const { data: page, error } = await context.supabase
        .from("sport_roster")
        .select("sport, external_id, name, league, subtitle, thumb_url, first_seen_at, next_event_at, next_event_name")
        .in("sport", ["football", "mma", "tennis", "nba", "boxing"])
        .gte("next_event_at", since)
        .order("next_event_at", { ascending: true })
        .range(from, from + pageSize - 1);
      if (error) throw new Error(`Kunde inte läsa den samlade sportlistan: ${error.message}`);
      rows.push(...(page ?? []));
      if (!page || page.length < pageSize) break;
    }

    const { decryptRosterRows } = await import("@/lib/roster-crypto.server");
    const plainRows = await decryptRosterRows(rows);
    rows.length = 0;
    rows.push(...plainRows);

    const { rosterContentMatchesSport } = await import("@/lib/sport-league-filter");
    const cutoff = Date.now() - 7 * 86_400_000;
    return (rows ?? [])
      .filter((row): row is typeof row & { sport: CombinedRosterRow["sport"] } =>
        ["football", "mma", "tennis", "nba", "boxing"].includes(row.sport) &&
        rosterContentMatchesSport(row.sport as CombinedRosterRow["sport"], [
          row.league,
          row.subtitle,
          row.next_event_name,
        ]),
      )
      .map((row) => ({
        ...row,
        sport: row.sport as CombinedRosterRow["sport"],
        is_new: new Date(row.first_seen_at).getTime() > cutoff,
      }));
  });


export type LeagueOption = { sport: CombinedRosterRow["sport"]; league: string };

/**
 * Alla ligor i katalogen, oavsett om de har en kommande match just nu.
 * Ligalistan i "Allt i en lista" ska spegla sportsidornas fulla utbud.
 */
export const listAllSportLeagues = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<LeagueOption[]> => {
    const rows: Array<{ sport: string; league: string | null; subtitle: string | null }> = [];
    const pageSize = 1000;
    for (let from = 0; from < 40_000; from += pageSize) {
      const { data: page, error } = await context.supabase
        .from("sport_roster")
        .select("sport, league, subtitle")
        .in("sport", ["football", "mma", "tennis", "nba", "boxing"])
        .range(from, from + pageSize - 1);
      if (error) throw new Error(`Kunde inte läsa ligalistan: ${error.message}`);
      rows.push(...(page ?? []));
      if (!page || page.length < pageSize) break;
    }

    const { decryptRosterRows } = await import("@/lib/roster-crypto.server");
    const plainRows = await decryptRosterRows(rows);

    const { rosterContentMatchesSport } = await import("@/lib/sport-league-filter");
    const seen = new Map<string, LeagueOption>();
    for (const row of plainRows) {
      const sport = row.sport as CombinedRosterRow["sport"];
      if (!["football", "mma", "tennis", "nba", "boxing"].includes(sport)) continue;
      if (!rosterContentMatchesSport(sport, [row.league, row.subtitle])) continue;
      const league = row.league?.trim();
      if (!league) continue;
      const key = `${sport}:${league}`;
      if (!seen.has(key)) seen.set(key, { sport, league });
    }
    return [...seen.values()].sort((a, b) => a.league.localeCompare(b.league, "sv-SE"));
  });

export type RosterSyncResult = {
  total: number;
  added: number;
  leagues: number;
  hajperEvents: number;
  hajperLeagues: number;
  errors: string[];
  syncedAt: string;
};

export const syncSportRoster = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ sport: z.enum(["mma", "tennis", "football", "nba", "boxing"]) }).parse(d),
  )
  .handler(async ({ data }): Promise<RosterSyncResult> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { fetchRoster } = await import("@/lib/roster.server");
    const { fetchHajperSportEvents } = await import("@/lib/hajper.server");

    const errors: string[] = [];
    const syncedAt = new Date().toISOString();

    const hajper = await fetchHajperSportEvents(data.sport).catch((e) => {
      errors.push(`Hajper svarade inte: ${e instanceof Error ? e.message : "okänt fel"}`);
      return [] as { leagueName: string | null }[];
    });
    const hajperLeagues = new Set(
      hajper.map((e) => e.leagueName?.trim()).filter((v): v is string => Boolean(v)),
    ).size;
    if (hajper.length === 0 && !errors.length) errors.push("Hajper returnerade inga matcher.");

    const entries = await fetchRoster(data.sport).catch((e) => {
      errors.push(`Katalogen kunde inte hämtas: ${e instanceof Error ? e.message : "okänt fel"}`);
      return [];
    });
    const leagues = new Set(entries.map((e) => e.league).filter(Boolean)).size;
    if (entries.length === 0) {
      return {
        total: 0,
        added: 0,
        leagues: 0,
        hajperEvents: hajper.length,
        hajperLeagues,
        errors: errors.length ? errors : ["Inga rader hämtades från källorna."],
        syncedAt,
      };
    }

    const ids = entries.map((e) => e.external_id);
    const known = new Set<string>();
    for (let i = 0; i < ids.length; i += 500) {
      const { data: rows } = await supabaseAdmin
        .from("sport_roster")
        .select("external_id")
        .in("external_id", ids.slice(i, i + 500));
      for (const r of rows ?? []) known.add(r.external_id);
    }

    const now = new Date().toISOString();
    const { encryptRosterRows } = await import("@/lib/roster-crypto.server");
    for (let i = 0; i < entries.length; i += 500) {
      const chunk = await encryptRosterRows(
        entries.slice(i, i + 500).map((e) => ({ ...e, last_seen_at: now })),
      );
      const { error } = await supabaseAdmin
        .from("sport_roster")
        .upsert(chunk, { onConflict: "external_id", ignoreDuplicates: false });
      if (error) errors.push(`Sparning misslyckades: ${error.message}`);
    }

    const { pruneRoster } = await import("@/lib/roster.server");
    await pruneRoster(supabaseAdmin, data.sport, now);

    return {
      total: entries.length,
      added: ids.filter((id) => !known.has(id)).length,
      leagues,
      hajperEvents: hajper.length,
      hajperLeagues,
      errors,
      syncedAt: now,
    };
  });


/**
 * Boxning har ingen egen sportsida men ska ändå gå att söka fram. Katalogen
 * fylls därför på här: tom lista hämtas direkt, i övrigt uppdateras den i
 * bakgrunden så att sökningen aldrig blir långsam.
 */
async function ensureBoxingRoster(admin: {
  from: (table: string) => any;
}): Promise<void> {
  const refresh = async () => {
    const { fetchRoster, pruneRoster } = await import("@/lib/roster.server");
    const entries = await fetchRoster("boxing").catch(() => []);
    if (!entries.length) return;
    const now = new Date().toISOString();
    const { encryptRosterRows } = await import("@/lib/roster-crypto.server");
    for (let i = 0; i < entries.length; i += 500) {
      await admin
        .from("sport_roster")
        .upsert(
          await encryptRosterRows(
            entries.slice(i, i + 500).map((e) => ({ ...e, last_seen_at: now })),
          ),
          { onConflict: "external_id", ignoreDuplicates: false },
        );
    }
    await pruneRoster(admin, "boxing", now);
  };

  try {
    const { count } = await admin
      .from("sport_roster")
      .select("external_id", { count: "exact", head: true })
      .eq("sport", "boxing")
      .gte("next_event_at", new Date().toISOString());

    const { data: freshest } = await admin
      .from("sport_roster")
      .select("last_seen_at")
      .eq("sport", "boxing")
      .order("last_seen_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const stale =
      !freshest?.last_seen_at ||
      Date.now() - new Date(freshest.last_seen_at).getTime() > 30 * 60_000;

    if (!count) {
      // Tom katalog: vänta in hämtningen så att första sökningen ger träffar.
      await refresh();
    } else if (stale) {
      await Promise.race([refresh(), new Promise((r) => setTimeout(r, 4000))]);
    }
  } catch (error) {
    console.warn("[roster] Boxningskatalogen kunde inte uppdateras", error);
  }
}

export const searchSportRoster = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ query: z.string().trim().min(2).max(80) }).parse(d),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await ensureBoxingRoster(supabaseAdmin as unknown as { from: (t: string) => any });
    const term = data.query.replace(/[%_,]/g, " ").trim();
    const tokens = term.split(/\s+/).filter((t) => t.length >= 2).slice(0, 4);

    // Namnen ligger krypterade i databasen, så delsträngssökningen görs i
    // minnet efter avkodning i stället för med ilike.
    const { decryptRosterRows } = await import("@/lib/roster-crypto.server");
    const catalogue: Array<{
      sport: string;
      external_id: string;
      name: string;
      league: string | null;
      subtitle: string | null;
      thumb_url: string | null;
    }> = [];
    const pageSize = 1000;
    for (let from = 0; from < 20_000; from += pageSize) {
      const { data: page } = await supabaseAdmin
        .from("sport_roster")
        .select("sport, external_id, name, league, subtitle, thumb_url")
        .order("external_id", { ascending: true })
        .range(from, from + pageSize - 1);
      catalogue.push(...(await decryptRosterRows(page ?? [])));
      if (!page || page.length < pageSize) break;
    }

    const needles = [term, ...tokens].map((t) => t.toLocaleLowerCase());
    let rows = catalogue
      .filter((r) => {
        const name = (r.name ?? "").toLocaleLowerCase();
        return needles.some((n) => name.includes(n));
      })
      .slice(0, 60);

    // Namn stavas ofta fel eller ihopskrivet ("Agitka bayel" = Agit Kabayel).
    // Utan träffar görs därför en tolerant jämförelse mot hela katalogen.
    if (rows.length === 0) {
      const { fuzzyNameMatches } = await import("@/lib/fuzzy-name");
      rows = fuzzyNameMatches(term, catalogue, (r: (typeof rows)[number]) => r.name).slice(0, 30);
    }

    return rows.map((r) => ({
      entity_type: (r.sport === "football" || r.sport === "nba" ? "team" : "player") as "team" | "player",
      external_id: r.external_id,
      name: r.name,
      display_subtitle: r.subtitle ?? r.league ?? r.sport.toUpperCase(),
      sport:
        r.sport === "mma"
          ? "MMA"
          : r.sport === "tennis"
            ? "Tennis"
            : r.sport === "nba"
              ? "Basketball"
              : r.sport === "boxing"
                ? "Boxing"
                : "Soccer",
      league: r.league ?? undefined,
      thumb_url: r.thumb_url ?? undefined,
    }));
  });

