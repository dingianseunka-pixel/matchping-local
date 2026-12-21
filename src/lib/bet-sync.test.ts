import { beforeEach, describe, expect, it } from "vitest";
import {
  clearSharedBetAll,
  hasSharedBetStateAny,
  readSharedBetAny,
  writeSharedBetAll,
} from "./bet-sync";

describe("delad bettrensning", () => {
  const keys = ["mp:betsync:test-a", "mp:betsync:test-b"];

  beforeEach(() => window.localStorage.clear());

  it("sparar en rensningsmarkör som inte kan läsas som ett aktivt bett", () => {
    writeSharedBetAll(keys, { winner: "Lag A", favorite: "Lag A" });
    expect(readSharedBetAny(keys)).not.toBeNull();

    clearSharedBetAll(keys);

    expect(readSharedBetAny(keys)).toBeNull();
    expect(hasSharedBetStateAny(keys)).toBe(true);
  });

  it("låter ett nytt uttryckligt val ersätta rensningsmarkören", () => {
    clearSharedBetAll(keys);
    writeSharedBetAll(keys, { winner: "Lag B", favorite: "Lag B" });

    expect(readSharedBetAny(keys)).not.toBeNull();
  });
});