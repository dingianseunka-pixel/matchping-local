/**
 * Katalogkälla: enbart Hajper. Alla matcher, ligor och deltagare hämtas från
 * Hajpers egna matchlistor så att listan aldrig visar något som inte går att
 * spela hos Hajper.
 */

export type RosterSport = "mma" | "tennis" | "football" | "nba" | "boxing";

export type RosterEntry = {
  sport: RosterSport;
  external_id: string;
  name: string;
  league: string;
  subtitle: string | null;
  thumb_url: string | null;
  next_event_at: string | null;
  next_event_name: string | null;
};

export async function pruneRoster(
  admin: { from: (table: string) => any },
  sport: RosterSport,
  runStartedAt: string,
) {
  try {
    // Fotbollskatalogen byggs land för land. Behåll tidigare upptäckta ligor
    // även när ett land tillfälligt saknar kommande matcher eller en källa inte
    // svarar under just denna synk. Deras passerade matchdata nollställs nedan.
    if (sport !== "football") {
      await admin.from("sport_roster").delete().eq("sport", sport).lt("last_seen_at", runStartedAt);
    } else {
      const retentionCutoff = new Date(Date.now() - 7 * 86_400_000).toISOString();
      await admin
        .from("sport_roster")
        .delete()
        .eq("sport", sport)
        .lt("last_seen_at", retentionCutoff);
    }
    await admin
      .from("sport_roster")
      .update({ next_event_at: null, next_event_name: null })
      .eq("sport", sport)
      .lt("next_event_at", new Date().toISOString());
  } catch (error) {
    console.warn("[roster] Prune skipped", error);
  }
}

type ScheduleEvent = {
  home: string;
  away: string;
  startingOn: string;
  leagueName: string | null;
};

function nameKeys(value: string): string[] {
  const tokens = value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((t) => t.length > 1);
  if (tokens.length < 2) return tokens.length ? [tokens.join(" ")] : [];
  const full = [...tokens].sort().join(" ");
  const longest = [...tokens].sort((a, b) => b.length - a.length).slice(0, 2).sort().join(" ");
  return Array.from(new Set([full, longest]));
}

function displayName(value: string) {
  const [last, first] = value.split(",").map((p) => p.trim());
  const joined = first ? `${first} ${last}` : last;
  return joined
    .replace(/\s+/g, " ")
    .split(" ")
    .map((w) => (w.length > 2 && w === w.toUpperCase() ? w[0] + w.slice(1).toLowerCase() : w))
    .join(" ");
}

function buildEntries(
  sport: RosterSport,
  events: ScheduleEvent[],
  source: "hajper" | "stake" | "betmgm" = "hajper",
): RosterEntry[] {
  const byKey = new Map<string, RosterEntry>();

  for (const ev of events) {
    const label = `${displayName(ev.home)} vs ${displayName(ev.away)}`;
    for (const side of [ev.home, ev.away]) {
      const nameKey = nameKeys(side)[0];
      if (!nameKey) continue;
      if (/\s\/\s/.test(side)) continue; // dubbelpar i tennis
      // Ett fotbollslag spelar ofta både liga och cup. Om nyckeln bara består
      // av lagnamnet vinner den tidigaste matchen och alla andra tävlingar
      // försvinner ur ligafiltret. Behåll därför en katalograd per lag och liga.
      const leagueKey = ev.leagueName
        ?.normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
      const key = sport === "football" && leagueKey ? `${nameKey}:${leagueKey}` : nameKey;
      const existing = byKey.get(key);
      if (existing) {
        if (!existing.next_event_at || ev.startingOn < existing.next_event_at) {
          existing.next_event_at = ev.startingOn;
          existing.next_event_name = label;
          existing.subtitle = label;
          existing.league = ev.leagueName?.trim() || existing.league;
        }
        continue;
      }
      byKey.set(key, {
        sport,
        // Ligan ingår i fotbollsnyckeln så samma lag kan finnas i både
        // nationell liga, cup och internationell turnering utan DB-kollision.
        external_id: `${sport}:${source}-${key.replace(/\s+/g, "-")}`,
        name: displayName(side),
        // Bookmakerns egna liganamn blir egna filter/grupper i listan.
        league:
        ev.leagueName?.trim() ||
        (source === "stake" ? "Stake" : source === "betmgm" ? "BetMGM" : "Hajper"),
        subtitle: label,
        thumb_url: null,
        next_event_at: ev.startingOn,
        next_event_name: label,
      });
    }
  }

  return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export async function fetchRoster(sport: RosterSport): Promise<RosterEntry[]> {
  const [{ fetchHajperSportEvents }, { fetchStakeSportEvents }, { fetchBetmgmSportEvents }] =
    await Promise.all([
      import("./hajper.server"),
      import("./stake.server"),
      import("./betmgm.server"),
    ]);
  const [hajperEvents, stakeEvents, betmgmEvents] = await Promise.all([
    fetchHajperSportEvents(sport).catch(() => [] as ScheduleEvent[]),
    fetchStakeSportEvents(sport).catch(() => [] as ScheduleEvent[]),
    fetchBetmgmSportEvents(sport).catch(() => [] as ScheduleEvent[]),
  ]);

  // Källorna blandar in e-sport och matcher från andra sporter i sina
  // sportlistor. De sorteras bort innan katalogen byggs.
  const { rosterContentMatchesSport } = await import("./sport-league-filter");
  const keep = <T extends { leagueName: string | null }>(events: T[]) =>
    events.filter((e) =>
      rosterContentMatchesSport(sport, [
        e.leagueName,
        "home" in e && typeof e.home === "string" ? e.home : null,
        "away" in e && typeof e.away === "string" ? e.away : null,
      ]),
    );

  const hajper = buildEntries(sport, keep(hajperEvents), "hajper");
  const stake = buildEntries(sport, keep(stakeEvents), "stake");
  const betmgm = buildEntries(sport, keep(betmgmEvents), "betmgm");

  // Stake och BetMGM kompletterar Hajper: samma spelare/lag visas bara en gång.
  // Extra dubblettkontroll som även fångar namnvarianter mellan källorna.
  const { dedupeByName, dedupeByUpcomingMatch } = await import("./roster-dedupe");
  // Tid, matchnamn och liga hör ihop. Tidigare togs den tidigaste tiden från en
  // källa men matchnamnet från en annan, vilket gav kort som visade rätt match
  // men fel datum (t.ex. Ipswich vs Sunderland med en annan matchs starttid).
  const pickEvent = (best: RosterEntry, other: RosterEntry) => {
    const bestHas = Boolean(best.next_event_at && best.next_event_name);
    const otherHas = Boolean(other.next_event_at && other.next_event_name);
    if (bestHas && otherHas) {
      return best.next_event_at! <= other.next_event_at! ? best : other;
    }
    if (otherHas) return other;
    return best;
  };
  const mergeEntries = (best: RosterEntry, other: RosterEntry): RosterEntry => {
    const source = pickEvent(best, other);
    return {
      ...best,
      next_event_at: source.next_event_at,
      next_event_name: source.next_event_name,
      league: source.league || best.league || other.league,
      subtitle: source.next_event_name ?? best.subtitle ?? other.subtitle,
      thumb_url: best.thumb_url ?? other.thumb_url,
    };
  };
  const uniqueNames = dedupeByName<RosterEntry>(
    [...hajper, ...stake, ...betmgm],
    (e) => sport === "football" ? `${e.name} ${e.league}` : e.name,
    (e) => (e.next_event_at ? 4 : 0) + (e.thumb_url ? 2 : 0) + (e.subtitle ? 1 : 0),
    mergeEntries,
  );
  return dedupeByUpcomingMatch<RosterEntry>(
    uniqueNames,
    (e) => (e.next_event_at ? 4 : 0) + (e.subtitle ? 1 : 0),
    mergeEntries,
  ).sort((a, b) => a.name.localeCompare(b.name));

}

