/**
 * Ligarankning från toppnivå (1) till lägre nivåer.
 * Används för att sortera ligachipsen från högsta nivån neråt.
 *
 * Tier 1 = högsta inhemska ligan + stora internationella turneringar
 * Tier 2 = andradivisioner
 * Tier 3 = tredjedivisioner
 * Tier 4 = fjärde division och lägre
 * Tier 5 = inhemska cuper
 * Tier 6 = ungdom, dam, reserv, amatör
 * Tier 7 = övrigt / okänt
 */

function canon(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Kända topprioriterade ligor — ju lägre siffra desto högre nivå. */
const PRIORITY_MAP: Record<string, number> = {
  // Internationella klubbturneringar
  "uefa champions league": 0,
  "uefa europa league": 0,
  "uefa europa conference league": 0,
  "uefa conference league": 0,
  "champions league": 0,
  "europa league": 0,
  "conference league": 0,
  "copa libertadores": 0,
  "copa sudamericana": 0,
  "afc champions league": 0,
  "caf champions league": 0,
  "concacaf champions league": 0,
  // Landslagsturneringar
  "fifa world cup": 0,
  "fifa club world cup": 0,
  "uefa european championships": 0,
  "european championship": 0,
  "uefa nations league": 0,
  "copa america": 0,
  "africa cup of nations": 0,
  "afc asian cup": 0,
  "euro": 0,

  // England
  "english premier league": 1,
  "premier league": 1,
  "epl": 1,
  "english league championship": 2,
  "championship": 2,
  "english league 1": 3,
  "english league 2": 4,
  "english national league": 5,

  // Spanien
  "spanish la liga": 1,
  "laliga": 1,
  "la liga": 1,
  "spanish la liga 2": 2,
  "laliga 2": 2,
  "la liga 2": 2,
  "spanish primera division": 1,
  "primera division": 1,

  // Italien
  "italian serie a": 1,
  "serie a": 1,
  "italian serie b": 2,
  "serie b": 2,
  "italian serie c": 3,
  "serie c": 3,
  "italian serie d": 4,

  // Tyskland
  "german bundesliga": 1,
  "bundesliga": 1,
  "german 2 bundesliga": 2,
  "2 bundesliga": 2,
  "german 3 liga": 3,
  "3 liga": 3,
  "german regionalliga": 4,
  "regionalliga": 4,

  // Frankrike
  "french ligue 1": 1,
  "ligue 1": 1,
  "french ligue 2": 2,
  "ligue 2": 2,
  "french national": 3,
  "national": 3,

  // Portugal
  "portuguese primeira liga": 1,
  "primeira liga": 1,
  "liga portugal": 1,
  "portuguese ligapro": 2,
  "ligapro": 2,
  "liga portugal 2": 2,
  "segunda liga": 2,
  "portugal liga 3": 3,
  "liga 3": 3,

  // Nederländerna
  "dutch eredivisie": 1,
  "eredivisie": 1,
  "dutch eerste divisie": 2,
  "eerste divisie": 2,

  // Belgien
  "belgian pro league": 1,
  "pro league": 1,
  "jupiler pro league": 1,
  "belgian first division a": 1,
  "belgian challenger pro league": 2,

  // Turkiet
  "turkish super lig": 1,
  "super lig": 1,
  "turkish 1 lig": 2,
  "1 lig": 2,
  "turkish 2 lig": 3,
  "2 lig": 3,

  // Grekland
  "greek super league 1": 1,
  "super league 1": 1,
  "greek super league 2": 2,
  "super league 2": 2,

  // Skottland
  "scottish premiership": 1,
  "premiership": 1,
  "scottish championship": 2,
  "scottish league 1": 3,
  "scottish league 2": 4,

  // Skandinavien
  "swedish allsvenskan": 1,
  "allsvenskan": 1,
  "swedish superettan": 2,
  "superettan": 2,
  "swedish division 1": 3,
  "swedish division 2": 4,
  "norwegian eliteserien": 1,
  "eliteserien": 1,
  "norwegian 1 divisjon": 2,
  "1 divisjon": 2,
  "danish superliga": 1,
  "superliga": 1,
  "superligaen": 1,
  "danish 1st division": 2,
  "danish 2nd division": 3,
  "finnish veikkausliiga": 1,
  "veikkausliiga": 1,
  "finnish ykkonen": 2,
  "ykkonen": 2,
  "icelandic besta deild": 1,
  "besta deild": 1,

  // Övriga Europa
  "swiss super league": 1,
  "swiss challenge league": 2,
  "austrian bundesliga": 1,
  "austrian erste liga": 2,
  "austrian regionalliga": 3,
  "polish ekstraklasa": 1,
  "ekstraklasa": 1,
  "polish i liga": 2,
  "i liga": 2,
  "czech first league": 1,
  "czech national football league": 2,
  "croatian first football league": 1,
  "serbian super liga": 1,
  "romanian liga i": 1,
  "romanian liga ii": 2,
  "bulgarian first league": 1,
  "hungarian nb i": 1,
  "slovak super liga": 1,
  "ukrainian premier league": 1,
  "russian football premier league": 1,
  "russian premier league": 1,
  "russian first league": 2,
  "russian second league": 3,

  // Sydamerika
  "brazilian serie a": 1,
  "brasileiro serie a": 1,
  "brasileirao": 1,
  "brazilian serie b": 2,
  "brasileiro serie b": 2,
  "brazilian serie c": 3,
  "brazilian serie d": 4,
  "argentinian primera division": 1,
  "argentinian primera b nacional": 2,
  "argentinian primera b metro": 3,
  "chilean primera division": 1,
  "colombian primera a": 1,
  "ecuadorian serie a": 1,
  "paraguayan primera division": 1,
  "uruguayan primera division": 1,
  "peruvian liga 1": 1,
  "venezuelan primera division": 1,

  // Nordamerika
  "american major league soccer": 1,
  "mls": 1,
  "major league soccer": 1,
  "mexican liga mx": 1,
  "liga mx": 1,
  "mexican liga de expansion": 2,
  "canadian premier league": 1,

  // Asien
  "j1 league": 1,
  "j league": 1,
  "japanese j1 league": 1,
  "j2 league": 2,
  "japanese j2 league": 2,
  "j3 league": 3,
  "japanese j3 league": 3,
  "chinese super league": 1,
  "china league one": 2,
  "south korean k league 1": 1,
  "k league 1": 1,
  "k league 2": 2,
  "saudi arabian pro league": 1,
  "saudi pro league": 1,
  "saudi arabia pro league": 1,
  "saudi first division league": 2,
  "qatar stars league": 1,
  "uae pro league": 1,
  "iranian persian gulf pro league": 1,
  "indian super league": 1,
  "australian a league": 1,
  "a league": 1,

  // Afrika
  "south african premier soccer league": 1,
  "egyptian premier league": 1,
  "moroccan botola": 1,
  "nigerian professional football league": 1,
};

/** Cuper — lägre prioritet än ligor men högre än ungdom/amatör. */
const CUP_KEYWORDS = [
  "cup", "cupen", "pokal", "fa cup", "copa", "coupe",
  "supercup", "super cup", "supercopa", "supertaça",
  "shield", "community shield",
];

/** Ungdom, dam, reserv, amatör — lägst prioritet. */
const YOUTH_KEYWORDS = [
  "u21", "u20", "u19", "u18", "u17", "u16", "u15",
  "youth", "academy", "reserve", "reserv",
  "women", "womens", "dam", "damallsvenskan",
  "amateur", "amator",
  "futsal",
];

/**
 * Returnerar en tier (lägre = högre nivå) för ett liganamn.
 * Okända ligor får tier 7, men de flesta matchas via mönster.
 */
export function leagueTier(leagueName: string): number {
  const c = canon(leagueName);
  if (!c) return 7;

  // Direkt träff i prioritetstabellen
  if (PRIORITY_MAP[c] != null) return PRIORITY_MAP[c];

  // Kontrollera delsträngar mot tabellen (t.ex. "Spanish La Liga" → 1)
  for (const [key, tier] of Object.entries(PRIORITY_MAP)) {
    if (c === key || c.includes(key)) return tier;
  }

  // Mönster för divisionsnummer: "2. Bundesliga", "Serie B", "Ligue 2"
  const divMatch = c.match(/\b([1-9])\b/) || c.match(/\b([1-9])st\b/) || c.match(/\b([1-9])nd\b/) ||
    c.match(/division\s*([1-9])/) || c.match(/\bdiv\s*([1-9])\b/);
  const romanMatch = c.match(/\b(ii|iii|iv|v)\b/);

  // Kontrollera ungdom/dam först — dessa ska alltid hamna längst ner
  if (YOUTH_KEYWORDS.some((kw) => c.includes(kw))) return 6;

  // Cuper
  if (CUP_KEYWORDS.some((kw) => c.includes(kw))) return 5;

  // Division 1 = tier 1 om det inte redan fångats (t.ex. "First Division", "Primera")
  if (c.includes("first division") || c.includes("first league") || c.includes("1st division") ||
      c.includes("primera") || c.includes("premier") || c.includes("elite") || c.includes("topp")) {
    return 1;
  }
  if (c.includes("second division") || c.includes("second league") || c.includes("2nd division") ||
      c.includes("segunda") || c.includes("challenger")) {
    return 2;
  }
  if (c.includes("third division") || c.includes("3rd division") || c.includes("tercera")) {
    return 3;
  }

  // Numrerad division
  if (divMatch) {
    const n = parseInt(divMatch[1], 10);
    return Math.min(n, 4);
  }
  if (romanMatch) {
    const map: Record<string, number> = { ii: 2, iii: 3, iv: 4, v: 5 };
    return Math.min(map[romanMatch[1]] ?? 7, 4);
  }

  // "Liga" / "League" / "Serie" utan divisionsindikator → antingen topp eller okänd
  // Vi ger dem en mittnivå eftersom vi inte kan avgöra
  if (c.includes("super") || c.includes("elite") || c.includes("premier")) return 1;
  if (c.includes("liga") || c.includes("league") || c.includes("serie")) return 2;

  return 7;
}

/**
 * Sorterar ligor efter nivå (topp först), med alfabetisk sortering
 * inom samma nivå. Används som comparator för [name, count]-par.
 */
export function compareLeagueTier(
  a: [string, number],
  b: [string, number],
): number {
  const ta = leagueTier(a[0]);
  const tb = leagueTier(b[0]);
  if (ta !== tb) return ta - tb;
  return a[0].localeCompare(b[0]);
}
