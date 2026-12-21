import { describe, expect, it } from "vitest";
import { matchesHajperEvent } from "./hajper.server";
import { matchesBetmgmEvent } from "./betmgm.server";
import { matchesSwedishBooksEvent } from "./swedish-books.server";

const watch = {
  entityType: "team" as const,
  name: "Atalanta BC",
  league: "Italian Serie A",
  country: "Italy",
  sport: "football",
};
const cup = {
  home: "Atalanta BC",
  away: "Venezia FC",
  leagueName: "Coppa Italia",
  sport: "football" as const,
  startingOn: "2026-12-12T18:30:00Z",
  eventName: "Atalanta BC vs Venezia FC",
  url: "https://example.test/match",
};

describe("participant schedule sources", () => {
  it("Hajper keeps a team's international match and checks the actual player name", () => {
    expect(matchesHajperEvent({
      id: 1, homeParticipantName: "Atalanta BC", awayParticipantName: "Venezia FC",
      sportName: "Fotboll", leagueName: "Champions League", regionName: "Europa",
    }, watch)).toBe(true);
    expect(matchesHajperEvent({
      id: 2, homeParticipantName: "Jannik Sinner", awayParticipantName: "Carlos Alcaraz",
      sportName: "Tennis", leagueName: "Australian Open", regionName: "Australia",
    }, { ...watch, entityType: "player", name: "Jannik Sinner", league: "ATP Mens", sport: "tennis" })).toBe(true);
  });
  it("BetMGM keeps a matched team's cup fixture", () => {
    expect(matchesBetmgmEvent(cup, watch)).toBe(true);
    expect(matchesBetmgmEvent({ ...cup, home: "Torres" }, watch)).toBe(false);
    expect(matchesBetmgmEvent({ ...cup, sport: "tennis" }, watch)).toBe(false);
    expect(matchesBetmgmEvent(cup, { ...watch, entityType: "league", name: "Italian Serie A" })).toBe(false);
  });
  it("Swedish books keep cup fixtures but exclude another participant or sport", () => {
    const event = { ...cup, bookId: "unibet", bookLabel: "Unibet" };
    expect(matchesSwedishBooksEvent(event, watch)).toBe(true);
    expect(matchesSwedishBooksEvent({ ...event, home: "Torres" }, watch)).toBe(false);
    expect(matchesSwedishBooksEvent({ ...event, sport: "tennis" }, watch)).toBe(false);
    expect(matchesSwedishBooksEvent(event, { ...watch, entityType: "league", name: "Italian Serie A" })).toBe(false);
  });
});