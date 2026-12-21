/**
 * Server-only hjälpare för kalenderlänken:
 *  - Token lagras krypterad (deterministiskt) så att den inte går att läsa
 *    ut ur databasen, men ändå kan slås upp vid prenumeration.
 *  - Länken visas bara efter att sidans lösenord angetts.
 */
import { scryptSync, timingSafeEqual } from "node:crypto";
import { encryptDeterministic, decryptName, isEncryptedName } from "./watch-crypto.server";

const NAMESPACE = "calendar-feed-token";

/** Krypterar en token för lagring/uppslag. */
export function encryptFeedToken(token: string): Promise<string> {
  return encryptDeterministic(NAMESPACE, token);
}

/** Läser ut klartext-token ur ett lagrat värde. */
export async function decryptFeedToken(stored: string | null | undefined): Promise<string> {
  if (!stored) return "";
  if (!isEncryptedName(stored)) return stored;
  return decryptName(stored);
}

/** Kontrollerar sidans lösenord (samma som lösenordsspärren). */
export async function verifySitePassword(password: string): Promise<boolean> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from("site_gate")
    .select("password_hash, salt")
    .eq("id", 1)
    .maybeSingle();
  if (!data) return false;
  const attempt = scryptSync(password, data.salt, 64);
  const stored = Buffer.from(data.password_hash, "hex");
  if (attempt.length !== stored.length) return false;
  return timingSafeEqual(attempt, stored);
}
