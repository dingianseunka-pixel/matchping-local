import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { pushSubscriptionSchema } from "./web-push";

export const getPushPublicKey = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { pushKeys } = await import("./web-push.server");
    return { publicKey: pushKeys().publicKey };
  });

export const savePushDevice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => pushSubscriptionSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { encryptField, hashToken } = await import("./watch-crypto.server");
    const { error } = await context.supabase.from("web_push_subscriptions").upsert({
      user_id: context.userId,
      endpoint: await hashToken("push-endpoint", data.endpoint),
      subscription_enc: (await encryptField(JSON.stringify(data)))!,
    }, { onConflict: "user_id,endpoint" });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const removePushDevice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ endpoint: z.string().max(2048) }).parse(data))
  .handler(async ({ data, context }) => {
    const { hashToken } = await import("./watch-crypto.server");
    const { error } = await context.supabase.from("web_push_subscriptions").delete().eq("user_id", context.userId).eq("endpoint", await hashToken("push-endpoint", data.endpoint));
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const testPushDevice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ endpoint: z.string().max(2048) }).parse(data))
  .handler(async ({ data, context }) => {
    const { hashToken, decryptField } = await import("./watch-crypto.server");
    const { data: device, error } = await context.supabase.from("web_push_subscriptions").select("subscription_enc").eq("user_id", context.userId).eq("endpoint", await hashToken("push-endpoint", data.endpoint)).single();
    if (error || !device) throw new Error("Aktivera notiser på denna enhet först");
    const { sendDevicePush } = await import("./web-push.server");
    const raw = await decryptField(device.subscription_enc);
    if (!raw) throw new Error("Notisprenumerationen kunde inte läsas");
    const ok = await sendDevicePush(JSON.parse(raw), { title: "MatchPing", body: "Testnotis – matchpåminnelser är aktiverade på denna enhet.", url: "/dashboard", tag: "matchping-test" });
    if (!ok) throw new Error("Aktivera notiser på nytt på denna enhet");
    return { ok: true };
  });