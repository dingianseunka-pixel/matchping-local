import { describe, expect, it } from "vitest";
import { leagueEventMatches, leagueIdentityMatches } from "./league-identity";
import { isLeagueMemberHighlighted } from "./card-settings";

describe("leagueIdentityMatches", () => {
  it("matchar landsmärkta ligor när källan utelämnar landet", () => {
    expect(leagueIdentityMatches("Premier League Premier League England", "Premier League")).toBe(true);
    expect(leagueIdentityMatches("Chinese Super League China", "Super League")).toBe(true);
    expect(leagueIdentityMatches("Argentine Primera Division Argentina", "Primera Division")).toBe(true);
  });

  it("stoppar samma generiska liganamn från fel land", () => {
    expect(leagueIdentityMatches("English Premier League", "Saudi Premier League")).toBe(false);
    expect(leagueIdentityMatches("German Bundesliga", "Austrian Bundesliga")).toBe(false);
  });

  it("matchar de prioriterade ligornas namn hos olika matchkällor", () => {
    expect(leagueIdentityMatches("Saudi-Arabian Pro League Saudi Arabia", "Saudi Pro League")).toBe(true);
    expect(leagueIdentityMatches("German Bundesliga Germany", "Bundesliga")).toBe(true);
    expect(leagueIdentityMatches("MLB United States", "Major League Baseball")).toBe(true);
    expect(leagueIdentityMatches("MLB United States", "American League")).toBe(true);
    expect(leagueIdentityMatches("MLB United States", "National League")).toBe(true);
  });

  it("använder lagen för att skilja tvetydiga Premier League-matcher", () => {
    expect(
      leagueEventMatches("English Premier League", {
        league: "Premier League",
        home: "Arsenal",
        away: "Chelsea",
      }),
    ).toBe(true);
    expect(
      leagueEventMatches("English Premier League", {
        league: "Premier League",
        home: "Balzan FC",
        away: "Marsaxlokk FC",
      }),
    ).toBe(false);
  });
});

describe("isLeagueMemberHighlighted", () => {
  it("markerar bara namn från den aktiverade ligan och sporten", () => {
    const highlights = [{ league: "English Premier League", sport: "Fotboll" }];
    const arsenal = { home: "Arsenal", away: "Chelsea" };

    expect(isLeagueMemberHighlighted("Premier League", "football", highlights, arsenal)).toBe(true);
    expect(isLeagueMemberHighlighted("Saudi Premier League", "football", highlights)).toBe(false);
    expect(isLeagueMemberHighlighted("Premier League", "Basket", highlights, arsenal)).toBe(false);
    // Utan lag att kontrollera får tvetydiga "Premier League" inte färgas.
    expect(isLeagueMemberHighlighted("Premier League", "football", highlights)).toBe(false);
  });

  it("markerar inte grannligor med snarlika namn", () => {
    const highlights = [{ league: "Italian Serie A", sport: "Fotboll" }];

    expect(isLeagueMemberHighlighted("Serie A", "football", highlights)).toBe(true);
    expect(isLeagueMemberHighlighted("Serie B", "football", highlights)).toBe(false);
    expect(isLeagueMemberHighlighted("Serie C", "football", highlights)).toBe(false);
  });

  it("skiljer engelska Premier League från Maltas med lagen i matchen", () => {
    const highlights = [{ league: "English Premier League", sport: "Fotboll" }];

    expect(
      isLeagueMemberHighlighted("Premier League", "football", highlights, {
        home: "Arsenal",
        away: "Chelsea",
      }),
    ).toBe(true);
    expect(
      isLeagueMemberHighlighted("Premier League", "football", highlights, {
        home: "Balzan FC",
        away: "Marsaxlokk FC",
      }),
    ).toBe(false);
  });
});