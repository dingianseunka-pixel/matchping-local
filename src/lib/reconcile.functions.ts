import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { searchMmaFighters } from "./apisports.server";
import { MANUAL_MMA_PREFIX, MMA_PREFIX } from "./sports-providers";
import { decryptField, decryptName, encryptField } from "./watch-crypto.server";

function normalize(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Scans the user's manually-added MMA watches and, if the underlying
 * fighter has since appeared in the API-Sports database, upgrades the
 * watch row in-place: the external_id switches from `manual-mma:*` to
 * `mma:<id>`, and metadata (sport, league/team, thumbnail, country) is
 * refreshed. Bets and notification logs stay attached via watchlist_id.
 */
export const reconcileManualWatches = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    // external_id ligger krypterat i databasen, så prefixfiltret måste ske
    // i minnet efter dekryptering.
    const { data: rows, error } = await context.supabase
      .from("watchlist")
      .select("id, name, external_id");
    if (error) throw new Error(error.message);
    const manual: { id: string; name: string; external_id: string }[] = [];
    for (const row of rows ?? []) {
      const externalId = (await decryptField(row.external_id)) ?? "";
      if (externalId.startsWith(MANUAL_MMA_PREFIX)) {
        manual.push({ id: row.id, name: row.name, external_id: externalId });
      }
    }
    if (manual.length === 0) return { upgraded: 0 };

    let upgraded = 0;
    for (const watch of manual) {
      const watchName = await decryptName(watch.name);
      if (!watchName) continue;
      const results = await searchMmaFighters(watchName).catch(() => []);
      if (results.length === 0) continue;
      const target = normalize(watchName);
      const hit =
        results.find((r) => normalize(r.name) === target) ??
        (results.length === 1 ? results[0] : null);
      if (!hit || !hit.external_id.startsWith(MMA_PREFIX)) continue;

      const { error: updErr } = await context.supabase
        .from("watchlist")
        .update({
          external_id: await encryptField(hit.external_id),
          sport: await encryptField(hit.sport ?? "MMA"),
          league: await encryptField(hit.league ?? null),
          country: await encryptField(hit.country ?? null),
          thumb_url: await encryptField(hit.thumb_url ?? null),
        } as never)
        .eq("id", watch.id);
      if (!updErr) upgraded += 1;
    }
    return { upgraded };
  });

