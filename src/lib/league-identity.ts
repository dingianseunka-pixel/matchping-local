const GENERIC_LEAGUE_TOKENS = new Set([
  "pro",
  "professional",
  "league",
  "liga",
  "ligue",
  "division",
  "first",
  "second",
  "premier",
  "super",
  "serie",
  "cup",
  "football",
  "soccer",
  "basketball",
  "baseball",
  "national",
  "championship",
  "primera",
  "elite",
]);

/**
 * Bokmakarna skriver liganamn utan land ("LaLiga", "Serie A", "J.League")
 * medan bevakningen ofta heter "Spanish La Liga". Aliaslistan kopplar ihop
 * exakt dessa par utan att öppna upp för generiska krockar som belgiska
 * "Pro League" mot "Saudi-Arabian Pro League".
 */
const LEAGUE_ALIASES: Record<string, string[]> = {
  "english premier league": ["premier league", "epl", "england premier league"],
  "spanish la liga": ["laliga", "la liga", "laliga santander", "spain laliga"],
  "italian serie a": ["serie a", "italy serie a"],
  "german bundesliga": ["bundesliga", "germany bundesliga"],
  "french ligue 1": ["ligue 1", "france ligue 1"],
  "dutch eredivisie": ["eredivisie"],
  "portuguese primeira liga": ["primeira liga", "liga portugal"],
  "j1 league": ["j league", "j.league", "japanese j1 league", "japan j league"],
  "japanese j1 league": ["j league", "j.league", "j1 league", "japan j league"],
  "j2 league": ["j.league 2", "j league 2"],
  "saudi-arabian pro league": ["saudi pro league", "saudi arabian pro league", "saudi arabia pro league"],
  "mlb": ["major league baseball", "american league", "national league", "usa mlb"],
  "english league championship": ["championship"],
  "scottish premiership": ["premiership"],
  "turkish super lig": ["super lig", "süper lig"],
  "belgian pro league": ["pro league", "belgium pro league", "jupiler pro league"],
  "swedish allsvenskan": ["allsvenskan"],
  "norwegian eliteserien": ["eliteserien"],
  "danish superliga": ["superliga", "superligaen"],
  "brazilian serie a": ["brasileiro serie a", "brasileirao"],
  "mexican liga mx": ["liga mx"],
  "american major league soccer": ["mls", "major league soccer"],
  "uefa champions league": ["champions league"],
  "uefa europa league": ["europa league"],
  "uefa europa conference league": ["conference league", "uefa conference league"],
  "canadian premier league": ["kanadensiska premier league", "canadian premier league"],
};

function canonicalLeague(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function aliasMatches(wanted: string, candidate: string) {
  const key = canonicalLeague(wanted);
  const cand = canonicalLeague(candidate);
  for (const [alias, values] of Object.entries(LEAGUE_ALIASES)) {
    const canonicalKey = canonicalLeague(alias);
    const all = [canonicalKey, ...values.map(canonicalLeague)];
    // Bevakningens namn måste innehålla alias-nyckeln (t.ex. "spanish la liga")
    // och källans namn måste vara exakt ett av de kända alternativen.
    if (key === canonicalKey || key.includes(canonicalKey)) {
      if (all.includes(cand)) return true;
    }
  }
  return false;
}

function leagueTokens(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((token) => token.length > 2);
}

function equivalentToken(wanted: string, candidate: string) {
  return wanted === candidate || wanted.includes(candidate) || candidate.includes(wanted);
}

/**
 * Matchar en bevakad liga mot källans liga och region. Generiska ord som
 * "Pro League" får aldrig räcka när bevakningen också anger ett land.
 */
export function leagueIdentityMatches(wanted: string, candidate: string) {
  // "German Bundesliga" fick förut träff på "Austrian Bundesliga" eftersom
  // själva liganamnet är identiskt. Krockar mellan två kända länder stoppas.
  if (countryConflict(wanted, candidate)) return false;
  const wantedCanonical = canonicalLeague(wanted);
  const candidateCanonical = canonicalLeague(candidate);
  // En cup är en annan tävling än ligan även när namnet innehåller hela
  // liganamnet, t.ex. "Premier League Cup" kontra "English Premier League".
  if (!wantedCanonical.includes(" cup") && candidateCanonical.includes(" cup")) return false;
  if (aliasMatches(wanted, candidate)) return true;
  const wantedTokens = leagueTokens(wanted);
  const candidateTokens = leagueTokens(candidate);
  if (!wantedTokens.length || !candidateTokens.length) return false;

  const distinctive = wantedTokens.filter((token) => !GENERIC_LEAGUE_TOKENS.has(token));
  if (distinctive.length) {
    const matched = (token: string) =>
      candidateTokens.some((candidateToken) => equivalentToken(token, candidateToken));
    // "German Bundesliga" mot en tennisturnering i Tyskland matchade förut på
    // enbart landsordet. Själva liganamnet måste också finnas i källan.
    const identity = distinctive.filter((token) => !isCountryToken(token));
    if (identity.length && !identity.some(matched)) return false;
    // Om bara landet är särskiljande måste även själva ligatypen stämma.
    // Annars matchade "English Premier League" felaktigt både Championship
    // och andra engelska serier eftersom ordet "English" ensamt räckte.
    if (!identity.length) {
      const wantedLeagueTokens = wantedTokens.filter(
        (token) => !isCountryToken(token) && token !== "league" && token !== "liga" && token !== "division",
      );
      const candidateLeagueTokens = candidateTokens.filter(
        (token) => !isCountryToken(token) && token !== "league" && token !== "liga" && token !== "division",
      );
      if (
        wantedLeagueTokens.length > 0 &&
        !wantedLeagueTokens.some((token) =>
          candidateLeagueTokens.some((candidateToken) => equivalentToken(token, candidateToken)),
        )
      ) {
        return false;
      }

      // När liganamnet endast består av generiska tävlingsord plus ett land
      // (t.ex. "English Premier League") skriver spelbolaget ofta bara
      // "Premier League". Landet är då kontext, inte ett ord som måste
      // upprepas i källans liganamn. En uttrycklig konflikt stoppades redan
      // ovan av countryConflict och tvetydiga ligor kontrolleras dessutom mot
      // deltagarna i leagueEventMatches.
      return true;
    }
    const hits = distinctive.filter(matched);
    // Källor skriver ofta bara "Saudi" medan bevakningen heter
    // "Saudi-Arabian". Minst hälften av land-/regionorden måste ändå stämma.
    return hits.length / distinctive.length >= 0.5;
  }

  const hits = wantedTokens.filter((token) =>
    candidateTokens.some((candidateToken) => equivalentToken(token, candidateToken)),
  );
  return hits.length / Math.max(wantedTokens.length, candidateTokens.length) >= 0.6;
}

/** Sant när ordet bara pekar ut land/region, inte själva ligan. */
function isCountryToken(token: string) {
  return COUNTRY_ALIASES.some((group) =>
    group.some((value) => value === token || value.split(" ").includes(token)),
  );
}

/** Vilka länder/regioner som nämns i en textsträng. */
function countryGroups(value: string) {
  const text = ` ${canonicalLeague(value)} `;
  const found = new Set<number>();
  COUNTRY_ALIASES.forEach((group, index) => {
    if (group.some((alias) => text.includes(` ${alias} `))) found.add(index);
  });
  return found;
}

/** Sant när båda namnen pekar ut länder och inget av dem är gemensamt. */
function countryConflict(wanted: string, candidate: string) {
  const a = countryGroups(wanted);
  const b = countryGroups(candidate);
  if (!a.size || !b.size) return false;
  for (const index of a) if (b.has(index)) return false;
  return true;
}

/**
 * Hajper svarar på svenska ("Tyskland", "Fotboll") medan bevakningarna är
 * på engelska ("Germany", "Soccer"). Utan den här översättningen föll t.ex.
 * German Bundesliga bort i landskontrollen och skickades vidare till Stake.
 */
const COUNTRY_ALIASES: string[][] = [
  ["germany", "german", "tyskland", "tyska", "deutschland"],
  ["england", "english", "storbritannien", "united kingdom", "great britain"],
  ["spain", "spanish", "spanien", "espana"],
  ["italy", "italian", "italien"],
  ["france", "french", "frankrike"],
  ["netherlands", "dutch", "holland", "nederlanderna"],
  ["portugal", "portuguese"],
  ["scotland", "scottish", "skottland"],
  ["turkey", "turkish", "turkiet"],
  ["belgium", "belgian", "belgien"],
  ["austria", "austrian", "osterrike"],
  ["switzerland", "swiss", "schweiz"],
  ["denmark", "danish", "danmark"],
  ["norway", "norwegian", "norge"],
  ["sweden", "swedish", "sverige"],
  ["finland", "finnish"],
  ["poland", "polish", "polen"],
  ["greece", "greek", "grekland"],
  ["japan", "japanese"],
  ["china", "chinese", "kina"],
  ["south korea", "korea", "sydkorea"],
  ["usa", "united states", "american", "us"],
  ["canada", "canadian", "kanada"],
  ["mexico", "mexican"],
  ["brazil", "brazilian", "brasilien"],
  ["argentina", "argentine", "argentinian"],
  ["australia", "australian", "australien"],
  ["saudi arabia", "saudi arabian", "saudi", "saudiarabien"],
  ["international", "int klubb", "internationell", "europe", "europa"],
];

const SPORT_ALIASES: string[][] = [
  ["soccer", "football", "fotboll"],
  ["basketball", "basket"],
  ["baseball"],
  ["tennis"],
  ["mma", "ufc", "kampsport"],
  ["ice hockey", "hockey", "ishockey"],
];

function aliasGroupMatches(groups: string[][], wanted: string, candidate: string) {
  const a = canonicalLeague(wanted);
  const b = canonicalLeague(candidate);
  if (!a || !b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  return groups.some(
    (group) =>
      group.some((value) => a === value || a.includes(value)) &&
      group.some((value) => b === value || b.includes(value)),
  );
}

/** Sant när landet/regionen är samma trots olika språk. */
export function countryIdentityMatches(wanted: string, candidate: string) {
  return aliasGroupMatches(COUNTRY_ALIASES, wanted, candidate);
}

/** Sant när sporten är samma trots olika språk. */
export function sportIdentityMatches(wanted: string, candidate: string) {
  return aliasGroupMatches(SPORT_ALIASES, wanted, candidate);
}

/**
 * Källorna skriver ofta bara "Bundesliga" – både för den tyska och den
 * österrikiska. Klubblistorna nedan avgör vilket land matchen tillhör när
 * liganamnet i sig är tvetydigt.
 */
const AMBIGUOUS_LEAGUE_CLUBS: {
  league: RegExp;
  /** Kräv att bevakningens land känns igen bland lagen (inte bara att ett annat land gör det). */
  requireWantedClubs?: boolean;
  countries: Record<string, string[]>;
}[] = [
  {
    league: /^(2\s*)?bundesliga$/,

    countries: {
      austria: [
        "salzburg",
        "wolfsberger",
        "ried",
        "rapid wien",
        "sk rapid",
        "austria wien",
        "lask",
        "altach",
        "wsg tirol",
        "hartberg",
        "grazer ak",
        "sturm graz",
        "blau weiss linz",
        "austria klagenfurt",
      ],
      germany: [
        "bayern",
        "dortmund",
        "leipzig",
        "leverkusen",
        "stuttgart",
        "eintracht frankfurt",
        "monchengladbach",
        "gladbach",
        "union berlin",
        "freiburg",
        "werder",
        "mainz",
        "hoffenheim",
        "augsburg",
        "koln",
        "hamburger",
        "st pauli",
        "heidenheim",
        "wolfsburg",
        "bochum",
        "schalke",
        "elversberg",
        "paderborn",
        "hertha",
        "nurnberg",
        "kaiserslautern",
        "hannover",
        "dusseldorf",
        "karlsruher",
        "magdeburg",
        "braunschweig",
        "greuther furth",
        "darmstadt",
      ],
    },
  },
  {
    // Källorna skriver ofta bara "Premier League" – men Malta, Ryssland,
    // Ukraina, Egypten m.fl. har ligor med exakt samma namn. Matchen får bara
    // räknas som engelsk om minst ett av lagen är en engelsk PL-klubb.
    league: /^premier league$/,
    requireWantedClubs: true,
    countries: {
      england: [
        "arsenal",
        "aston villa",
        "bournemouth",
        "brentford",
        "brighton",
        "burnley",
        "chelsea",
        "crystal palace",
        "everton",
        "fulham",
        "ipswich",
        "leeds",
        "leicester",
        "liverpool",
        "luton",
        "manchester city",
        "manchester united",
        "man city",
        "man utd",
        "newcastle",
        "nottingham forest",
        "sheffield united",
        "southampton",
        "sunderland",
        "tottenham",
        "west ham",
        "wolverhampton",
        "wolves",
      ],
    },
  },
];


/**
 * Sant när matchens lag hör till en annan variant av samma liganamn,
 * t.ex. österrikiska Bundesliga när bevakningen gäller den tyska.
 */
export function ambiguousLeagueConflict(
  wanted: string,
  event: { league?: string | null; home?: string | null; away?: string | null; event_name?: string | null },
) {
  const candidate = canonicalLeague(event.league ?? "");
  if (!candidate) return false;
  const rule = AMBIGUOUS_LEAGUE_CLUBS.find((entry) => entry.league.test(candidate));
  if (!rule) return false;

  const wantedGroups = countryGroups(wanted);
  const wantedCountry = Object.keys(rule.countries).find((country) => {
    const index = COUNTRY_ALIASES.findIndex((group) => group.includes(country));
    return index >= 0 && wantedGroups.has(index);
  });
  if (!wantedCountry) return false;

  const sides = ` ${canonicalLeague(
    [event.home, event.away, event.event_name].filter(Boolean).join(" "),
  )} `;
  const belongs = (country: string) =>
    (rule.countries[country] ?? []).some((club) => sides.includes(` ${canonicalLeague(club)} `) || sides.includes(canonicalLeague(club)));

  if (belongs(wantedCountry)) return false;
  // Ingen känd klubb från rätt land: t.ex. maltesiska "Premier League"
  // (Balzan FC – Marsaxlokk FC) får inte visas som English Premier League.
  if (rule.requireWantedClubs) return true;
  return Object.keys(rule.countries).some((country) => country !== wantedCountry && belongs(country));

}

/** Liganamn + lagkontroll i ett, för filtrering av bevakade ligor. */
export function leagueEventMatches(
  wanted: string,
  event: { league?: string | null; home?: string | null; away?: string | null; event_name?: string | null },
) {
  if (!event.league || !leagueIdentityMatches(wanted, event.league)) return false;
  return !ambiguousLeagueConflict(wanted, event);
}

/** Liganamnets egna ord, utan land/region som bara är kontext. */
function leagueNameTokens(value: string) {
  return canonicalLeague(value)
    .split(" ")
    .filter((token) => token && !isCountryToken(token))
    .sort()
    .join(" ");
}

/**
 * Strikt matchning för ligamedlemsmarkeringen. Den lösa leagueIdentityMatches
 * färgar annars även grannligor (t.ex. "Serie B" när "Italian Serie A" är
 * aktiverad, eller maltesiska "Premier League" när den engelska är det).
 * Här krävs exakt samma ligaord efter att landsorden tagits bort, eller ett
 * känt alias – och tvetydiga ligor avgörs av lagen i matchen.
 */
export function leagueHighlightMatches(
  wanted: string,
  event: { league?: string | null; home?: string | null; away?: string | null; event_name?: string | null },
) {
  if (!event.league) return false;
  if (countryConflict(wanted, event.league)) return false;
  if (!aliasMatches(wanted, event.league)) {
    const a = leagueNameTokens(wanted);
    const b = leagueNameTokens(event.league);
    if (!a || !b || a !== b) return false;
  }
  return !ambiguousLeagueConflict(wanted, event);
}
