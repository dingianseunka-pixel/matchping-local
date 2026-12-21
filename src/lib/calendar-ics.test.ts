import { describe, expect, it } from "vitest";
import type { UpcomingEvent } from "@/lib/sports-types";
import { buildIcs } from "./calendar-ics";

const event: UpcomingEvent = {
  external_id: "match-1",
  event_name: "Arsenal – Chelsea",
  home: "Arsenal",
  away: "Chelsea",
  home_score: null,
  away_score: null,
  timestamp: "2030-01-02T18:00:00.000Z",
  sport: "Fotboll",
  league: "Premier League",
};

describe("buildIcs", () => {
  it("places the card title before the match text", () => {
    const ics = buildIcs([event], { watchName: "Engelsk fotboll" });

    expect(ics).toContain("SUMMARY:Engelsk fotboll – Arsenal – Chelsea");
  });

  it("does not duplicate the title when the card and event have the same title", () => {
    const ics = buildIcs([event], { watchName: "Arsenal – Chelsea" });

    expect(ics).toContain("SUMMARY:Arsenal – Chelsea\r\n");
    expect(ics).not.toContain("SUMMARY:Arsenal – Chelsea – Arsenal – Chelsea");
  });

  it("adds a direct link to the card in the description", () => {
    const ics = buildIcs([event], {
      watchName: "Arsenal",
      cardUrl: "https://ndsnotify.com/dashboard#watch-arsenal",
    });

    // Långa rader veckas enligt ICS-standarden – vev ut dem före kontrollen.
    const unfolded = ics.replace(/\r\n /g, "");
    expect(unfolded).toContain(
      "DESCRIPTION:Bevakning: Arsenal\\nLiga: Premier League\\nSport: Fotboll\\nKort: https://ndsnotify.com/dashboard#watch-arsenal",
    );
  });
});