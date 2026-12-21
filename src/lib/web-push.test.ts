import { describe, expect, it } from "vitest";
import { allowedPushEndpoint, pushReminderDue } from "./web-push";

describe("iPhone match reminders", () => {
  const start = Date.parse("2026-12-19T18:30:00Z");
  it("sends at two hours before kickoff, regardless of the email clock time", () => {
    expect(pushReminderDue(start, 2, start - 2 * 3_600_000 - 1)).toBe(false);
    expect(pushReminderDue(start, 2, start - 2 * 3_600_000)).toBe(true);
  });
  it("catches up on the next five-minute check before kickoff", () => {
    expect(pushReminderDue(start, 2, start - 2 * 3_600_000 + 5 * 60_000)).toBe(true);
  });
  it("uses the hours chosen on the card", () => {
    expect(pushReminderDue(start, 24, start - 24 * 3_600_000)).toBe(true);
    expect(pushReminderDue(start, 2, start - 24 * 3_600_000)).toBe(false);
  });
  it("does not send after the match starts or for an invalid time", () => {
    expect(pushReminderDue(start, 2, start)).toBe(false);
    expect(pushReminderDue(NaN, 2, start)).toBe(false);
  });
  it("only sends encrypted subscriptions to browser push services", () => {
    expect(allowedPushEndpoint("https://web.push.apple.com/QExample")).toBe(true);
    expect(allowedPushEndpoint("https://fcm.googleapis.com/fcm/send/example")).toBe(true);
    for (const url of ["https://127.0.0.1/push", "https://example.com/push", "https://web.push.apple.com.evil.example/push", "http://web.push.apple.com/push", "https://web.push.apple.com:444/push", "https://user:pass@web.push.apple.com/push"]) expect(allowedPushEndpoint(url)).toBe(false);
  });
});