/**
 * Ligafilter per sportsida. Bookmakerns egna sportlistor blandar ibland in
 * simulerade e-sportserier och matcher från helt andra sporter. Filtret
 * stoppar dem både när katalogen hämtas och när den läses ut.
 */

function normalizeLeague(value: string | null | undefined) {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Simulerade/virtuella serier – aldrig riktiga matcher. */
const VIRTUAL =
  /(^| )(e ?sports?|ea sports|esport|e ?fotboll|e ?basket|e ?hockey|e ?tennis|cyber|virtual|simulated|fifa|nba ?2k|gg league|gt leagues|ebattle|eadriatic|adriatic league 2x|cla )/;

const VIRTUAL_FORMAT = /\d\s*x\s*\d+\s*min/;

/** Nyckelord som pekar ut en annan sport än fotboll. */
const OTHER_SPORTS =
  /(basket|nba|wnba|lnbp|euroleague|eurocup|acb|ncaa|ncaab|hockey|nhl|shl|khl|ahl|handboll|handball|volleyboll|volleyball|bandy|innebandy|floorball|futsal|beach soccer|rugby|cricket|baseball|mlb|npb|nfl|american football|snooker|darts|bordtennis|table tennis|badminton|padel|tennis|atp|wta|itf|mma|ufc|boxning|boxing|golf|speedway|motogp|formel|formula|counter strike|dota|valorant|league of legends|rocket league)/;

export function isVirtualLeague(league: string | null | undefined) {
  const value = normalizeLeague(league);
  if (!value) return false;
  return VIRTUAL.test(` ${value}`) || VIRTUAL_FORMAT.test(value);
}

/**
 * Sant när ligan hör hemma på sportens sida. Okänd/tom liga släpps igenom
 * eftersom källan då redan hämtats från sportens egen matchlista.
 */
export function leagueMatchesSport(
  sport: "mma" | "tennis" | "football" | "nba" | "boxing",
  league: string | null | undefined,
) {
  if (isVirtualLeague(league)) return false;
  if (sport !== "football") return true;
  const value = normalizeLeague(league);
  if (!value) return true;
  // "Champions League" m.fl. finns i flera sporter men är fotboll när
  // inget annat sportord nämns – därför räcker nyckelordskollen.
  return !OTHER_SPORTS.test(value);
}

/**
 * Kontrollerar all metadata som beskriver en katalograd. Vissa källor lämnar
 * ligafältet tomt men skriver exempelvis "WNBA" i matchens undertitel.
 */
export function rosterContentMatchesSport(
  sport: "mma" | "tennis" | "football" | "nba" | "boxing",
  values: Array<string | null | undefined>,
) {
  if (sport !== "football") return values.every((value) => leagueMatchesSport(sport, value));
  return values.every((value) => {
    const normalized = normalizeLeague(value);
    if (!normalized) return true;
    return !isVirtualLeague(value) && !OTHER_SPORTS.test(normalized);
  });
}
