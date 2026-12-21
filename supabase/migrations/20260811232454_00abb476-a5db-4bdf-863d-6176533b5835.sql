DELETE FROM public.sport_roster
WHERE sport = 'football'
  AND league IS NOT NULL
  AND (
    league ~* '(esport|e-?sport|e-?fotboll|e-?basket|cyber|virtual|simulated|fifa|nba ?2k|gg league|gt leagues|ebattle|[0-9]\s*x\s*[0-9]+ ?min)'
    OR league ~* '(basket|nba|wnba|lnbp|euroleague|eurocup|hockey|nhl|shl|khl|handboll|handball|volleyboll|volleyball|bandy|innebandy|floorball|futsal|rugby|cricket|baseball|mlb|nfl|snooker|darts|badminton|padel|tennis|atp|wta|mma|ufc|boxning|golf)'
  );