import { describe, expect, it } from "vitest";
import { eventMatchesWatchContext } from "./watch-event-context";

describe("watch schedule context", () => {
  it("does not confuse Arsenal with Arsenal Tula or Arsenal U21", () => {
    const watch = { entity_type: "team", name: "Arsenal", league: "Premier League" };
    expect(eventMatchesWatchContext({ home: "PFK Arsenal Tula", away: "FK Ufa" }, watch)).toBe(false);
    expect(eventMatchesWatchContext({ home: "Arsenal U21", away: "Chelsea U21" }, watch)).toBe(false);
    expect(eventMatchesWatchContext({ home: "Arsenal FC", away: "Tottenham" }, watch)).toBe(true);
  });
  it("keeps a team's next match in a cup regardless of its saved league", () => {
    expect(eventMatchesWatchContext(
      { league: "Coppa Italia", home: "Atalanta BC", away: "Venezia FC" },
      { entity_type: "team", name: "Atalanta BC", league: "Italian Serie A", country: "Italy" },
    )).toBe(true);
  });
  it("keeps a player's tournament even when the watch category is ATP Mens", () => {
    expect(eventMatchesWatchContext(
      { league: "Australian Open", home: "Jannik Sinner", away: "Carlos Alcaraz" },
      { entity_type: "player", name: "Jannik Sinner", league: "ATP Mens" },
    )).toBe(true);
  });
  it("keeps a verified participant match when the source has no league name", () => {
    expect(eventMatchesWatchContext(
      { home: "Ascoli", away: "Torres" },
      { entity_type: "team", name: "Ascoli", league: "Italien" },
    )).toBe(true);
  });
  it("still excludes another competition from a league watch", () => {
    expect(eventMatchesWatchContext(
      { league: "Coppa Italia", home: "Atalanta BC", away: "Venezia FC" },
      { entity_type: "league", name: "Italian Serie A", league: "Italian Serie A", country: "Italy" },
    )).toBe(false);
  });
});