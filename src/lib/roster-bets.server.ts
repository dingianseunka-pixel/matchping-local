import { decryptField } from "./watch-crypto.server";

type Ctx = { supabase: any; userId: string };

/** Hittar bevakningens id via krypterat external_id (dekrypteras i minnet). */
export async function findWatchIdByExternalId(
  context: Ctx,
  externalId: string,
): Promise<string | null> {
  const { data: rows } = await context.supabase
    .from("watchlist")
    .select("id, external_id")
    .eq("user_id", context.userId);
  for (const row of (rows ?? []) as { id: string; external_id: string }[]) {
    const plain = (await decryptField(row.external_id)) ?? "";
    if (plain === externalId) return row.id;
  }
  return null;
}
