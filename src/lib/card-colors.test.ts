import { describe, expect, it, beforeEach } from "vitest";
import {
  CARD_COLOR_KEY_PREFIX,
  CARD_COLOR_TTL_MS,
  readColorMarkedWatchIds,
  readMatchColorMarkedWatchIds,
  matchColorKey,
  rememberUpcomingColorEvent,
} from "./card-colors";
import type { UpcomingEvent } from "./sports-types";

beforeEach(() => {
  window.localStorage.clear();
});

describe("readColorMarkedWatchIds", () => {
  it("hittar kort med färsk markering", () => {
    window.localStorage.setItem(
      `${CARD_COLOR_KEY_PREFIX}a`,
      JSON.stringify({ value: "amber", setAt: Date.now() }),
    );
    expect([...readColorMarkedWatchIds()]).toEqual(["a"]);
  });

  it("hoppar över utgångna, tomma och gamla markeringar", () => {
    window.localStorage.setItem(
      `${CARD_COLOR_KEY_PREFIX}fade`,
      JSON.stringify({ value: "sky", setAt: Date.now() - CARD_COLOR_TTL_MS - 1000 }),
    );
    window.localStorage.setItem(
      `${CARD_COLOR_KEY_PREFIX}off`,
      JSON.stringify({ value: null, setAt: Date.now() }),
    );
    window.localStorage.setItem(`${CARD_COLOR_KEY_PREFIX}legacy`, "rose");
    window.localStorage.setItem(
      "mp:matchColor:some-match",
      JSON.stringify({ value: "purple", setAt: Date.now() }),
    );
    window.localStorage.setItem(
      `${CARD_COLOR_KEY_PREFIX}keep`,
      JSON.stringify({ value: "violet", setAt: Date.now() - CARD_COLOR_TTL_MS + 60_000 }),
    );
    expect([...readColorMarkedWatchIds()]).toEqual(["keep"]);
  });

  it("klistrar inte sönder trasig lagring", () => {
    window.localStorage.setItem(`${CARD_COLOR_KEY_PREFIX}broken`, "{not json");
    expect([...readColorMarkedWatchIds()]).toEqual([]);
  });
});

describe("upcoming match color filter", () => {
  const event = (id: string, hours: number): UpcomingEvent => ({
    external_id: id, event_name: "Atalanta BC vs Venezia FC",
    home: "Atalanta BC", away: "Venezia FC",
    timestamp: new Date(Date.now() + hours * 3_600_000).toISOString(),
    home_score: null, away_score: null,
  });
  const mark = (e: UpcomingEvent, value: string, age = 0) => {
    window.localStorage.setItem(`mp:matchColor:${matchColorKey(e)}`,
      JSON.stringify({ value, setAt: Date.now() - age }));
  };

  it("ignores whole-card marks and includes blue and persistent purple upcoming marks", () => {
    const e = event("match", 2);
    window.localStorage.setItem("mp:cardColor:card", JSON.stringify({ value: "sky", setAt: Date.now() }));
    const watches = [{ id: "card", events: [e] }];
    expect([...readMatchColorMarkedWatchIds(watches)]).toEqual([]);
    mark(e, "blue");
    expect([...readMatchColorMarkedWatchIds(watches)]).toEqual(["card"]);
    mark(e, "blue", CARD_COLOR_TTL_MS + 1000);
    expect([...readMatchColorMarkedWatchIds(watches)]).toEqual([]);
    mark(e, "purple", 10 * CARD_COLOR_TTL_MS);
    expect([...readMatchColorMarkedWatchIds(watches)]).toEqual(["card"]);
  });

  it("reads saved upcoming rows for unmounted cards after reload", () => {
    const e = event("saved", 2);
    rememberUpcomingColorEvent("card", e);
    mark(e, "blue");
    expect([...readMatchColorMarkedWatchIds([{ id: "card", events: [] }])]).toEqual(["card"]);
    window.localStorage.removeItem(`mp:matchColor:${matchColorKey(e)}`);
    expect([...readMatchColorMarkedWatchIds([{ id: "card", events: [] }])]).toEqual([]);
  });

  it("excludes played and later match marks, and supports legacy match ids", () => {
    const first = event("first", 2);
    const later = event("later", 74);
    const played = event("played", -26);
    mark(later, "purple");
    mark(played, "purple");
    const watches = [{ id: "card", events: [later, played, first] }];
    expect([...readMatchColorMarkedWatchIds(watches)]).toEqual([]);
    window.localStorage.setItem("mp:matchColor:first", JSON.stringify({ value: "blue", setAt: Date.now() }));
    expect([...readMatchColorMarkedWatchIds(watches)]).toEqual(["card"]);
  });

  it("uses locked schedules without requiring mounted cards", () => {
    const e = event("locked", 2);
    window.localStorage.setItem("mp:lockedSchedule:card", JSON.stringify([e]));
    mark(e, "blue");
    expect([...readMatchColorMarkedWatchIds([{ id: "card", events: [] }])]).toEqual(["card"]);
  });
});
