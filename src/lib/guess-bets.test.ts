import { beforeEach, describe, expect, it } from "vitest";
import { guessKey, guessStatsByTeam, readGuess, resolveGuessOutcome, saveGuess, watchedGuessSide, watchGuessKey, type GuessBet } from "./guess-bets";

const event = { external_id: "match-1", home: "Atalanta BC", away: "Venezia FC", timestamp: "2026-10-12T16:30:00Z" };
const guess: GuessBet = { key: watchGuessKey("watch-a", event), watchId: "watch-a", watchName: "Atalanta", externalId: event.external_id, home: event.home, away: event.away, timestamp: event.timestamp, pick: "home" };
beforeEach(() => window.localStorage.clear());

describe("watch guesses", () => {
  it("resolves the watched team on either side and refuses unrelated teams", () => {
    expect(watchedGuessSide("Atalanta", event)).toBe("home");
    expect(watchedGuessSide("Venezia", event)).toBe("away");
    expect(watchedGuessSide("Roma", event)).toBeNull();
    expect(watchedGuessSide("Manchester", { home: "Manchester City", away: "Manchester United" })).toBeNull();
  });
  it("stores one independent guess for each watched team", () => {
    saveGuess(guess, guess.key);
    expect(readGuess(guess.key)).toEqual(guess);
    expect(watchGuessKey("watch-b", event)).not.toBe(guess.key);
    saveGuess(null, guess.key);
    expect(readGuess(guess.key)).toBeNull();
  });
  it("aggregates changing provider names under the watched team", () => {
    const rows = guessStatsByTeam([guess, { ...guess, key: "later", home: "Atalanta", outcome: "win" }, { ...guess, key: "other", outcome: "loss" }]);
    expect(rows).toEqual([{ id: "watch:watch-a", name: "Atalanta", guesses: 3, wins: 1, losses: 1, pending: 1 }]);
  });
  it("keeps old guesses without double-counting adopted matches", () => {
    const legacy = { ...guess, key: guessKey(event), watchId: undefined, watchName: undefined };
    expect(guessStatsByTeam([legacy])[0]?.name).toBe("Atalanta BC");
    expect(guessStatsByTeam([legacy, guess])[0]?.guesses).toBe(1);
  });
  it("settles win and lose guesses from the final score", () => {
    expect(resolveGuessOutcome("home", "win", 2, 1)).toBe("win");
    expect(resolveGuessOutcome("home", "win", 0, 3)).toBe("loss");
    expect(resolveGuessOutcome("home", "lose", 0, 3)).toBe("win");
    expect(resolveGuessOutcome("away", "lose", 0, 4)).toBe("loss");
    expect(resolveGuessOutcome("home", "lose", 1, 1)).toBe("loss");
    expect(resolveGuessOutcome("away", "win", 1, 1)).toBe("loss");
  });
});