import {
  decryptField,
  decryptName,
  decryptSide,
  encryptOutcome,
} from "@/lib/watch-crypto.server";
import { resolveMatchResults, type MatchResultLookup } from "@/lib/match-results.server";
import { settleOutcome, settleSide } from "@/lib/finished-bets";

/**
 * Bett från sportsidorna har ingen klientkrypterad `enc`-blob och kan därför
 * avräknas säkert i bakgrunden. Körningen hålls avsiktligt liten så att den
 * alltid hinner klart inom serverns tidsbudget — tidigare låg avräkningen i
 * samma anrop som e-postutskicken och hela anropet föll på timeout (502),
 * vilket gjorde att avslutade matcher aldrig blev vinst/förlust.
 */
export async function settleRosterBets(
  supabaseAdmin: any,
  limit = 100,
  offset = 0,
): Promise<{ settled: number; checked: number }> {
  const oldest = new Date(Date.now() - 180 * 24 * 60 * 60 * 1000).toISOString();
  const select =
    "id,watchlist_id,event_external_id,event_time,home,away,league,pick_side,favorite_side,pick_side_2,pick_side_3";
  // Även bett med klientkrypterad `enc`-blob avräknas: bara kolumnen `outcome`
  // skrivs, blobben lämnas orörd. Klienten föredrar den avräknade kolumnen när
  // blobben fortfarande säger "pending", så insats och anteckning bevaras.
  const pendingQuery = () =>
    supabaseAdmin
      .from("bet_result")
      .select(select)
      .eq("settled", false)
      .not("event_time", "is", null)
      .lte("event_time", new Date().toISOString())
      .gte("event_time", oldest);


  // Blanda de senaste matcherna (snabb avräkning) med de äldsta (ingen svält).
  const half = Math.max(1, Math.round(limit / 2));
  // `offset` låter det dagliga svepet gå vidare till nästa grupp öppna bett i
  // stället för att mala på samma rader varje pass.
  const [newestResult, oldestResult] = await Promise.all([
    pendingQuery().order("event_time", { ascending: false }).range(offset, offset + half - 1),
    pendingQuery().order("event_time", { ascending: true }).range(offset, offset + half - 1),
  ]);
  if (newestResult.error) throw new Error(newestResult.error.message);
  if (oldestResult.error) throw new Error(oldestResult.error.message);
  const rows = Array.from(
    new Map(
      [...(newestResult.data ?? []), ...(oldestResult.data ?? [])].map((row: any) => [row.id, row]),
    ).values(),
  );
  if (!rows.length) return { settled: 0, checked: 0 };

  const watchIds = [...new Set(rows.map((row: any) => row.watchlist_id))];
  const { data: watches } = await supabaseAdmin
    .from("watchlist")
    .select("id,sport,source_url")
    .in("id", watchIds);
  const sports = new Map<string, string | null>();
  const sourceUrls = new Map<string, string | null>();
  for (const watch of watches ?? []) {
    sports.set(watch.id, await decryptField(watch.sport));
    sourceUrls.set(watch.id, await decryptField(watch.source_url));
  }

  const prepared: Array<{ row: any; side: "home" | "away"; lookup: MatchResultLookup }> = [];
  for (const row of rows) {
    // Spelvalen ligger krypterade i databasen — dekryptera innan avräkning.
    const side = settleSide({
      id: row.id,
      pick_side: await decryptSide(row.pick_side),
      pick_side_2: await decryptSide(row.pick_side_2),
      pick_side_3: await decryptSide(row.pick_side_3),
      favorite_side: await decryptSide(row.favorite_side),
    });
    const home = await decryptName(row.home);
    const away = await decryptName(row.away);
    if (!home || !away || !row.event_time || !side) continue;
    prepared.push({
      row,
      side,
      lookup: {
        externalId: row.id,
        home,
        away,
        timestamp: row.event_time,
        league: await decryptField(row.league),
        sport: sports.get(row.watchlist_id) ?? null,
        sourceUrl: sourceUrls.get(row.watchlist_id) ?? null,
      },
    });
  }

  let settled = 0;
  for (let index = 0; index < prepared.length; index += 20) {
    const group = prepared.slice(index, index + 20);
    const results = await resolveMatchResults(group.map((item) => item.lookup)).catch(() => []);
    const byId = new Map(results.map((result) => [result.external_id, result]));
    for (const { row, side } of group) {
      const result = byId.get(row.id);
      if (result?.home_score == null || result.away_score == null) continue;
      const outcome = settleOutcome(side, result.home_score, result.away_score);
      if (!outcome) continue;
      const { error: updateError } = await supabaseAdmin
        .from("bet_result")
        .update({ outcome: "pending", outcome_enc: await encryptOutcome(outcome), settled: true })
        .eq("id", row.id)
        .eq("settled", false);
      if (!updateError) settled += 1;
    }
  }
  return { settled, checked: prepared.length };
}
