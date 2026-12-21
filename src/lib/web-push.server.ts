import { createECDH, createHash } from "node:crypto";
import { buildPushPayload, type PushSubscription } from "@block65/webcrypto-web-push";
import { allowedPushEndpoint } from "./web-push";
import { decryptField, hashToken } from "./watch-crypto.server";

export function pushKeys() {
  const seed = process.env["WEB_PUSH_KEY_SEED"];
  if (!seed) throw new Error("Webbnotiser är inte konfigurerade");
  const privateBytes = createHash("sha256").update(seed).digest();
  const curve = createECDH("prime256v1");
  curve.setPrivateKey(privateBytes);
  return { subject: "https://ndsnotify.com", publicKey: curve.getPublicKey().toString("base64url"), privateKey: privateBytes.toString("base64url") };
}

export async function sendDevicePush(subscription: PushSubscription, message: { title: string; body: string; url: string; tag: string }) {
  if (!allowedPushEndpoint(subscription.endpoint)) throw new Error("Ogiltig notisadress");
  const payload = await buildPushPayload({ data: JSON.stringify(message), options: { ttl: 300, urgency: "high" } }, subscription, pushKeys());
  const response = await fetch(subscription.endpoint, { ...payload, redirect: "error", signal: AbortSignal.timeout(10_000) });
  if (response.status === 404 || response.status === 410) return false;
  if (!response.ok) {
    console.error(`Web push failed [${response.status}]`, await response.text());
    throw new Error(`Notisen kunde inte skickas (${response.status})`);
  }
  return true;
}

export async function sendReminderPush(userId: string, reminderId: string, message: { title: string; body: string; url: string; tag: string }) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const reminderKey = await hashToken("web-push-reminder", reminderId);
  const { data: devices, error } = await supabaseAdmin.from("web_push_subscriptions").select("id,subscription_enc").eq("user_id", userId);
  if (error) throw error;
  let sent = 0;
  for (const device of devices ?? []) {
    // Unique claim prevents simultaneous scheduler invocations from sending twice.
    const claim = await supabaseAdmin.from("web_push_deliveries").insert({ subscription_id: device.id, reminder_key: reminderKey });
    if (claim.error) {
      if (claim.error.code !== "23505") throw claim.error;
      const retry = await supabaseAdmin.from("web_push_deliveries").update({ claimed_at: new Date().toISOString() })
        .eq("subscription_id", device.id).eq("reminder_key", reminderKey).is("sent_at", null)
        .lt("claimed_at", new Date(Date.now() - 120_000).toISOString()).select("subscription_id");
      if (retry.error) throw retry.error;
      if (!retry.data?.length) continue;
    }
    try {
      const raw = await decryptField(device.subscription_enc);
      if (!raw) throw new Error("Notisprenumerationen kunde inte läsas");
      const ok = await sendDevicePush(JSON.parse(raw) as PushSubscription, message);
      if (!ok) {
        await supabaseAdmin.from("web_push_subscriptions").delete().eq("id", device.id);
        continue;
      }
      const result = await supabaseAdmin.from("web_push_deliveries").update({ sent_at: new Date().toISOString() }).eq("subscription_id", device.id).eq("reminder_key", reminderKey);
      if (result.error) throw result.error;
      sent++;
    } catch (error) {
      console.error("Match push failed", error);
      // Retain unsent claim; retry after its lease expires.
    }
  }
  return sent;
}