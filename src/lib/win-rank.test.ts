import { describe, expect, it } from "vitest";
import { cardStatsByWatch, rankingStatsByName } from "@/lib/win-rank";

describe("rankingStatsByName", () => {
  it("ger det sparade utfallet endast till favoritlaget även när vinnarvalet är motsatt", () => {
    const stats = rankingStatsByName([
      {
        id: "inter-miami-atlanta",
        watchlist_id: "atlanta",
        event_time: "2026-09-05T23:30:00Z",
        home: "Inter Miami CF",
        away: "Atlanta United FC",
        league: "MLS",
        pick_side: "home",
        favorite_side: "away",
        outcome: "loss",
      },
    ]);

    expect(stats.has("inter miami cf")).toBe(false);
    expect(stats.get("atlanta united fc")).toMatchObject({ wins: 0, losses: 1 });
  });

  it("räknar samma lag högst en gång per match", () => {
    const stats = rankingStatsByName([
      {
        id: "same-side",
        watchlist_id: "atlanta",
        event_time: "2026-09-05T23:30:00Z",
        home: "Inter Miami CF",
        away: "Atlanta United FC",
        pick_side: "away",
        favorite_side: "away",
        outcome: "loss",
      },
    ]);

    expect(stats.get("atlanta united fc")).toMatchObject({ wins: 0, losses: 1 });
  });

  it("utelämnar avslutade matcher som saknar ett favoritval", () => {
    const stats = rankingStatsByName([
      {
        id: "without-favorite",
        watchlist_id: "miami",
        event_time: "2026-09-01T20:00:00Z",
        home: "Inter Miami CF",
        away: "Atlanta United FC",
        pick_side: "home",
        favorite_side: null,
        outcome: "win",
      },
    ]);

    expect(stats.size).toBe(0);
  });

  it("visar samma förlust på favoritlagets kort som i rankningen", () => {
    const bet = {
      id: "inter-miami-atlanta",
      watchlist_id: "hidden-sports-card",
      event_time: "2026-09-05T23:30:00Z",
      home: "Inter Miami CF",
      away: "Atlanta United FC",
      pick_side: "home" as const,
      favorite_side: "away" as const,
      outcome: "loss" as const,
    };
    const cards = cardStatsByWatch([bet], [
      { id: "atlanta-card", name: "Atlanta United FC", entity_type: "team" },
    ]);

    expect(cards.get("atlanta-card")).toMatchObject({ wins: 0, losses: 1 });
    expect(rankingStatsByName([bet]).get("atlanta united fc")).toEqual(
      cards.get("atlanta-card"),
    );
  });

  it("visar exakt rankningens resultat och räknar inte ett annat favoritlags utfall på kortet", () => {
    const bets = [
      {
        id: "older-card-win",
        watchlist_id: "atlanta-card",
        event_time: "2026-08-01T18:00:00Z",
        home: "Atlanta United FC",
        away: "Orlando City",
        pick_side: "home" as const,
        favorite_side: "away" as const,
        outcome: "win" as const,
      },
      {
        id: "ranking-loss",
        watchlist_id: "another-card",
        event_time: "2026-09-05T23:30:00Z",
        home: "Inter Miami CF",
        away: "Atlanta United FC",
        pick_side: "home" as const,
        favorite_side: "away" as const,
        outcome: "loss" as const,
      },
    ];

    const cards = cardStatsByWatch(bets, [
      { id: "atlanta-card", name: "Atlanta United FC", entity_type: "team" },
    ]);

    expect(cards.get("atlanta-card")).toMatchObject({ wins: 0, losses: 1 });
    expect(cards.get("atlanta-card")).toEqual(
      rankingStatsByName(bets).get("atlanta united fc"),
    );
  });

  it("räknar inte samma match två gånger när den finns både på kortet och i rankningen", () => {
    const bet = {
      id: "same-card-and-ranking-match",
      watchlist_id: "atlanta-card",
      event_time: "2026-09-05T23:30:00Z",
      home: "Inter Miami CF",
      away: "Atlanta United FC",
      pick_side: "home" as const,
      favorite_side: "away" as const,
      outcome: "loss" as const,
    };

    const cards = cardStatsByWatch([bet], [
      { id: "atlanta-card", name: "Atlanta United FC", entity_type: "team" },
    ]);

    expect(cards.get("atlanta-card")).toMatchObject({ wins: 0, losses: 1 });
  });
});