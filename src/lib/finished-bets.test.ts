import { describe, expect, it } from "vitest";
import {
  countVisibleFinishedBets,
  hasActivePick,
  isFinishedBet,
  settleOutcome,
  settleSide,
  visibleFinishedBets,
  type FinishedBetLike,
} from "@/lib/finished-bets";

const bet = (over: Partial<FinishedBetLike> = {}): FinishedBetLike => ({
  id: "b1",
  event_time: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(),
  outcome: "pending",
  ...over,
});

describe("utfall för avslutade bett", () => {
  it("ger vinst när valt lag vann", () => {
    expect(settleOutcome("home", 2, 1)).toBe("win");
    expect(settleOutcome("away", 1, 3)).toBe("win");
  });

  it("ger förlust när valt lag förlorade", () => {
    expect(settleOutcome("home", 0, 1)).toBe("loss");
    expect(settleOutcome("away", 4, 2)).toBe("loss");
  });

  it("räknar oavgjort som förlust – aldrig 'ej avgjort'", () => {
    expect(settleOutcome("home", 1, 1)).toBe("loss");
    expect(settleOutcome("away", 0, 0)).toBe("loss");
  });

  it("lämnar bettet öppet först när resultat saknas", () => {
    expect(settleOutcome("home", null, null)).toBeNull();
    expect(settleOutcome("away", 2, undefined)).toBeNull();
  });

  it("prioriterar vinnarvalen före favoriten", () => {
    expect(settleSide(bet({ pick_side: "away", favorite_side: "home" }))).toBe("away");
    expect(settleSide(bet({ pick_side_2: "home", favorite_side: "away" }))).toBe("home");
    expect(settleSide(bet({ pick_side_3: "away" }))).toBe("away");
    expect(settleSide(bet({ favorite_side: "home" }))).toBe("home");
    expect(settleSide(bet())).toBeNull();
  });
});

describe("urval av avslutade bett", () => {
  it("kräver aktivt val och passerad matchtid", () => {
    const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    expect(isFinishedBet(bet({ pick_side: "home" }))).toBe(true);
    expect(isFinishedBet(bet({ pick_side: "home", event_time: future }))).toBe(false);
    expect(isFinishedBet(bet())).toBe(false);
    expect(isFinishedBet(bet({ pick_side: "home", event_time: null }))).toBe(false);
    expect(hasActivePick(bet({ favorite_side_3: "away" }))).toBe(true);
  });
});

describe("räknaren matchar panelens rader", () => {
  const items = [
    { bet: bet({ id: "a", outcome: "win", pick_side: "home" }) },
    { bet: bet({ id: "b", outcome: "loss", pick_side: "away" }) },
    { bet: bet({ id: "c", outcome: "pending", pick_side: "home" }) },
    { bet: bet({ id: "d", outcome: "void", favorite_side: "away" }) },
  ];

  it("räknar exakt de rader som visas", () => {
    for (const options of [
      {},
      { hideUndecided: true },
      { hiddenIds: new Set(["a", "c"]) },
      { hiddenIds: new Set(["b"]), hideUndecided: true },
    ]) {
      expect(countVisibleFinishedBets(items, options)).toBe(
        visibleFinishedBets(items, options).length,
      );
    }
  });

  it("döljer borttagna rader och ej avgjorda när switchen är på", () => {
    expect(countVisibleFinishedBets(items)).toBe(4);
    expect(countVisibleFinishedBets(items, { hiddenIds: new Set(["a", "b"]) })).toBe(2);
    expect(countVisibleFinishedBets(items, { hideUndecided: true })).toBe(2);
    expect(
      visibleFinishedBets(items, { hideUndecided: true }).map(({ bet: b }) => b.id),
    ).toEqual(["a", "b"]);
  });
});

import { isLiveBet } from "./finished-bets";

describe("isLiveBet – pågående med aktivt bett", () => {
  const now = Date.parse("2026-09-02T12:00:00Z");
  const at = (iso: string) => iso;

  it("match med aktivt val och utan avräknat utfall är pågående", () => {
    expect(
      isLiveBet({ id: "x", event_time: at("2026-09-02T11:00:00Z"), pick_side: "home" }, now),
    ).toBe(true);
    expect(
      isLiveBet({ id: "x", event_time: at("2026-09-02T10:00:00Z"), favorite_side: "away" }, now),
    ).toBe(true);
  });

  it("stjärnmärkta kort är inlagda så länge bettet inte är avräknat", () => {
    // Kommande match med stjärna (favorit vald) ska synas i listan.
    expect(
      isLiveBet({ id: "x", event_time: at("2026-09-02T13:00:00Z"), pick_side: "home" }, now),
    ).toBe(true);
    expect(
      isLiveBet({ id: "x", event_time: at("2026-09-06T20:00:00Z"), favorite_side: "away" }, now),
    ).toBe(true);
    // Även gamla matcher utan avräkning räknas nu som pågående.
    expect(
      isLiveBet({ id: "x", event_time: at("2026-08-01T10:00:00Z"), pick_side: "home" }, now),
    ).toBe(true);
    // Saknad matchtid stoppar inte ett stjärnmärkt kort.
    expect(isLiveBet({ id: "x", event_time: null, favorite_side: "home" }, now)).toBe(true);
  });

  it("avräknade och val-lösa matcher är inte pågående", () => {
    expect(
      isLiveBet({ id: "x", event_time: at("2026-09-02T11:00:00Z"), pick_side: "home", outcome: "win" }, now),
    ).toBe(false);
    expect(
      isLiveBet({ id: "x", event_time: at("2026-09-02T11:00:00Z"), favorite_side: "home", outcome: "loss" }, now),
    ).toBe(false);
    expect(isLiveBet({ id: "x", event_time: at("2026-09-02T11:00:00Z") }, now)).toBe(false);
  });
});
