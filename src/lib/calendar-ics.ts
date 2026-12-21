import type { UpcomingEvent } from "@/lib/sports-types";

function pad(n: number) {
  return String(n).padStart(2, "0");
}

function toIcsDate(d: Date) {
  return (
    d.getUTCFullYear().toString() +
    pad(d.getUTCMonth() + 1) +
    pad(d.getUTCDate()) +
    "T" +
    pad(d.getUTCHours()) +
    pad(d.getUTCMinutes()) +
    pad(d.getUTCSeconds()) +
    "Z"
  );
}

function esc(text: string) {
  return text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

function fold(line: string) {
  if (line.length <= 73) return line;
  const parts: string[] = [];
  let rest = line;
  while (rest.length > 73) {
    parts.push(rest.slice(0, 73));
    rest = " " + rest.slice(73);
  }
  parts.push(rest);
  return parts.join("\r\n");
}

function calendarEventTitle(watchName: string, eventTitle: string) {
  const cardTitle = watchName.trim();
  const matchTitle = eventTitle.trim();
  if (!cardTitle) return matchTitle;
  if (!matchTitle || cardTitle.localeCompare(matchTitle, "sv", { sensitivity: "base" }) === 0) {
    return cardTitle;
  }
  return `${cardTitle} – ${matchTitle}`;
}

export function buildIcs(
  events: UpcomingEvent[],
  options: { watchName: string; alarmMinutesBefore?: number; cardUrl?: string },
): string {
  const stamp = toIcsDate(new Date());
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//MatchPing//Bevakning//SV",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${esc(options.watchName)}`,
  ];

  for (const e of events) {
    if (!e.timestamp) continue;
    const start = new Date(e.timestamp);
    if (Number.isNaN(start.getTime())) continue;
    const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);
    const matchTitle = e.event_name || `${e.home} – ${e.away}`;
    const title = calendarEventTitle(options.watchName, matchTitle);
    const uid = `${(e.external_id || matchTitle).replace(/[^a-zA-Z0-9-]/g, "")}-${start.getTime()}@matchping`;
    const desc = [
      options.watchName ? `Bevakning: ${options.watchName}` : "",
      e.league ? `Liga: ${e.league}` : "",
      e.sport ? `Sport: ${e.sport}` : "",
      options.cardUrl ? `Kort: ${options.cardUrl}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    lines.push(
      "BEGIN:VEVENT",
      `UID:${uid}`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${toIcsDate(start)}`,
      `DTEND:${toIcsDate(end)}`,
      fold(`SUMMARY:${esc(title)}`),
    );
    if (desc) lines.push(fold(`DESCRIPTION:${esc(desc)}`));
    if (e.venue) lines.push(fold(`LOCATION:${esc(e.venue)}`));
    const mins = options.alarmMinutesBefore;
    if (mins && mins > 0) {
      lines.push(
        "BEGIN:VALARM",
        "ACTION:DISPLAY",
        fold(`DESCRIPTION:${esc(title)}`),
        `TRIGGER:-PT${Math.round(mins)}M`,
        "END:VALARM",
      );
    }
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}

export function downloadIcs(filename: string, ics: string) {
  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 60) + ".ics";
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export type FeedGroup = {
  watchName: string;
  events: UpcomingEvent[];
  alarmMinutesBefore?: number;
  /** Direktlänk till bevakningskortet – hamnar i kalenderpostens anteckningar. */
  cardUrl?: string;
};

/** Bygger en samlad ICS-feed för flera bevakningar (kalenderprenumeration). */
export function buildFeedIcs(
  groups: FeedGroup[],
  options: { calendarName: string; alarmMinutesBefore?: number },
): string {
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//MatchPing//Bevakning//SV",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${esc(options.calendarName)}`,
    "X-PUBLISHED-TTL:PT2H",
    "REFRESH-INTERVAL;VALUE=DURATION:PT2H",
  ];

  for (const group of groups) {
    const mins = group.alarmMinutesBefore ?? options.alarmMinutesBefore;
    const single = buildIcs(group.events, {
      watchName: group.watchName,
      ...(mins !== undefined ? { alarmMinutesBefore: mins } : {}),
      ...(group.cardUrl ? { cardUrl: group.cardUrl } : {}),
    });
    const body = single
      .split("\r\n")
      .slice(
        single.split("\r\n").findIndex((l) => l === "BEGIN:VEVENT"),
        single.split("\r\n").lastIndexOf("END:VEVENT") + 1,
      );
    if (body.length && body[0] === "BEGIN:VEVENT") lines.push(...body);
  }

  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}
