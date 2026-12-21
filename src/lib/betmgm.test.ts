import { describe, expect, it } from "vitest";
import { parseSportPage } from "./betmgm.server";

describe("parseSportPage", () => {
  it("läser baseballmatcher från moneyline-marknaden", () => {
    const events = parseSportPage(
      [
        "MLB",
        "Moneyline",
        "23 sep @ 19:10",
        "New York Yankees",
        "Baltimore Orioles",
      ].join("\n"),
      "https://example.test/baseball",
      new Date("2026-09-22T12:00:00Z"),
      "baseball",
    );

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      leagueName: "MLB",
      sport: "baseball",
      home: "New York Yankees",
      away: "Baltimore Orioles",
    });
  });

  it("läser fotbollsmatcher från 1x2-marknaden", () => {
    const events = parseSportPage(
      ["Saudi Pro League", "1x2", "23 sep @ 20:00", "Al-Hilal", "Al-Ittihad"].join("\n"),
      "https://example.test/football",
      new Date("2026-09-22T12:00:00Z"),
      "football",
    );

    expect(events[0]).toMatchObject({
      leagueName: "Saudi Pro League",
      sport: "football",
      home: "Al-Hilal",
      away: "Al-Ittihad",
    });
  });
});