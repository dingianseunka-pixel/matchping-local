import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export type BookmakerAvailability = "hajper" | "stake" | `stake-url:${string}` | "none" | "unknown";

/**
 * Returnerar om varje rads kommande match finns hos Hajper, så att UI:t kan
 * dölja länkknappen när matchen inte går att spela på där.
 */
export const checkBookmakerAvailability = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z
      .object({
        sport: z.enum(["mma", "tennis", "football", "nba", "boxing"]),
        items: z.array(z.object({
          external_id: z.string().min(1).max(1000),
          name: z.string().min(1).max(160),
          home: z.string().max(160).nullable().optional(),
          away: z.string().max(160).nullable().optional(),
          timestamp: z.string().max(64).nullable().optional(),
          league: z.string().max(160).nullable().optional(),
        })).max(40),
      })
      .parse(d),
  )
  .handler(async ({ data }): Promise<Record<string, BookmakerAvailability>> => {
    const { fetchHajperSportEvents, resolveHajperEventUrl } = await import("./hajper.server");
    const { fetchStakeSportEvents, resolveStakeEventUrl } = await import("./stake.server");
    const out: Record<string, BookmakerAvailability> = {};
    const [hajper, stake] = await Promise.all([
      fetchHajperSportEvents(data.sport).catch(() => []),
      fetchStakeSportEvents(data.sport).catch(() => []),
    ]);
    const normalize = (value: string) =>
      value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/\b(fc|cf|sc|ac|afc|if|bk|club|team|the)\b/g, " ")
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
    const overlaps = (left: string, right: string) => {
      const a = normalize(left).split(" ").filter((token) => token.length > 1);
      const b = normalize(right).split(" ").filter((token) => token.length > 1);
      if (!a.length || !b.length) return false;
      return a.filter((token) => b.includes(token)).length / Math.max(a.length, b.length) >= 0.72;
    };

    const listedIn = <T extends { home: string; away: string; startingOn: string }>(
      events: T[],
      item: (typeof data.items)[number],
    ): T | null => {
      const targetTime = item.timestamp ? Date.parse(item.timestamp) : NaN;
      return events.find((event) => {
        const participantsMatch = item.home && item.away
          ? (overlaps(item.home, event.home) && overlaps(item.away, event.away)) ||
            (overlaps(item.home, event.away) && overlaps(item.away, event.home))
          : overlaps(item.name, event.home) || overlaps(item.name, event.away);
        if (!participantsMatch) return false;
        // Utan en verifierbar starttid kan vi inte garantera att det är samma
        // match – då får det djupare uppslaget avgöra i stället.
        if (!Number.isFinite(targetTime)) return false;
        const eventTime = Date.parse(event.startingOn);
        if (!Number.isFinite(eventTime)) return false;
        return Math.abs(eventTime - targetTime) <= 12 * 3_600_000;
      }) ?? null;
    };

    const unresolved = [] as typeof data.items;
    for (const item of data.items) {
      // Källans etikett eller event-id bevisar inte att eventet fortfarande är
      // aktivt. Verifiera alltid samma två deltagare och starttid mot den
      // aktuella bookmakerlistan innan biljettknappen visas.
      if (listedIn(hajper, item)) out[item.external_id] = "hajper";
      else {
        const stakeEvent = listedIn(stake, item);
        if (stakeEvent) {
          out[item.external_id] = `stake-url:${Buffer.from(stakeEvent.url).toString("base64url")}`;
        }
      }
      if (out[item.external_id]) continue;
      unresolved.push(item);
    }

    // Begränsa samtidigheten. Fyrtio direkta uppslag samtidigt överbelastade
    // tidigare Hajpers sökning och lämnade alla kort i ett okänt läge.
    for (let index = 0; index < unresolved.length; index += 5) {
      await Promise.all(unresolved.slice(index, index + 5).map(async (item) => {
        try {
          const resolved = await resolveHajperEventUrl({
            entityType: data.sport === "football" || data.sport === "nba" ? "team" : "player",
            name: item.name,
            home: item.home ?? null,
            away: item.away ?? null,
            timestamp: item.timestamp ?? null,
            league: item.league ?? null,
            sport: data.sport === "football" ? "Fotboll" : data.sport === "tennis" ? "Tennis" : data.sport === "nba" ? "Basket" : data.sport === "boxing" ? "Boxning" : "MMA",
          });
          if (resolved.matched && resolved.url.startsWith("https://www.hajper.com/")) {
            out[item.external_id] = "hajper";
            return;
          }

          const stakeResolved = await resolveStakeEventUrl({
            name: item.name,
            sport: data.sport,
            home: item.home ?? null,
            away: item.away ?? null,
            timestamp: item.timestamp ?? null,
            league: item.league ?? null,
          });
          if (
            stakeResolved.matched &&
            /^https:\/\/(?:www\.)?stake\.com\/(?:[a-z]{2}\/)?sports\//i.test(stakeResolved.url)
          ) {
            out[item.external_id] = `stake-url:${Buffer.from(stakeResolved.url).toString("base64url")}`;
          } else out[item.external_id] = "none";
        } catch {
          out[item.external_id] = "unknown";
        }
      }));
    }
    return out;
  });
