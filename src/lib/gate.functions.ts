import { createServerFn } from "@tanstack/react-start";
import { useSession } from "@tanstack/react-start/server";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

type GateSession = { unlocked?: boolean };

function sessionConfig() {
  const password = process.env.SESSION_SECRET;
  if (!password) throw new Error("SESSION_SECRET is not set");
  return {
    password,
    name: "site-gate",
    maxAge: 60 * 60 * 24 * 30,
    cookie: {
      httpOnly: true,
      secure: true,
      sameSite: "lax" as const,
      path: "/",
    },
  };
}

function hashPassword(password: string, salt: string): Buffer {
  return scryptSync(password, salt, 64);
}

async function getAdmin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

export const getGateStatus = createServerFn({ method: "GET" }).handler(async () => {
  const session = await useSession<GateSession>(sessionConfig());
  // An unlocked session does not need a database round-trip on every client-side
  // navigation. The salt is only needed on the unlock screen.
  if (session.data.unlocked) {
    return { isSet: true, unlocked: true, encSalt: null };
  }
  const admin = await getAdmin();
  const { data } = await admin
    .from("site_gate")
    .select("id, enc_salt")
    .eq("id", 1)
    .maybeSingle();
  return {
    isSet: Boolean(data),
    unlocked: Boolean(session.data.unlocked),
    encSalt: data?.enc_salt ?? null,
  };
});

/** Salt used by the browser to derive the local encryption key. */
export const getEncryptionSalt = createServerFn({ method: "GET" }).handler(async () => {
  const admin = await getAdmin();
  const { data } = await admin
    .from("site_gate")
    .select("enc_salt")
    .eq("id", 1)
    .maybeSingle();
  return { encSalt: data?.enc_salt ?? null };
});

export const submitGatePassword = createServerFn({ method: "POST" })
  .inputValidator((data: { password: string }) => {
    if (!data || typeof data.password !== "string") {
      throw new Error("Invalid input");
    }
    const password = data.password.trim();
    if (password.length < 4 || password.length > 128) {
      throw new Error("Lösenordet måste vara mellan 4 och 128 tecken");
    }
    return { password };
  })
  .handler(async ({ data }) => {
    const admin = await getAdmin();
    const session = await useSession<GateSession>(sessionConfig());

    const { data: existing } = await admin
      .from("site_gate")
      .select("password_hash, salt")
      .eq("id", 1)
      .maybeSingle();

    if (!existing) {
      const salt = randomBytes(16).toString("hex");
      const hash = hashPassword(data.password, salt).toString("hex");
      const { error } = await admin
        .from("site_gate")
        .insert({ id: 1, password_hash: hash, salt });
      if (error) {
        // Race: someone else set it first — fall through to verify
        const { data: retry } = await admin
          .from("site_gate")
          .select("password_hash, salt")
          .eq("id", 1)
          .maybeSingle();
        if (!retry) throw new Error("Kunde inte spara lösenordet");
        const attempt = hashPassword(data.password, retry.salt);
        const stored = Buffer.from(retry.password_hash, "hex");
        if (attempt.length !== stored.length || !timingSafeEqual(attempt, stored)) {
          await (await import("./audit.server")).writeAuditEvent({ event_type: "gate_unlock_failed", success: false });
          return { ok: false as const, created: false as const };
        }
      }
      await session.update({ unlocked: true });
      await (await import("./audit.server")).writeAuditEvent({ event_type: "gate_password_created" });
      return { ok: true as const, created: true as const };
    }

    const attempt = hashPassword(data.password, existing.salt);
    const stored = Buffer.from(existing.password_hash, "hex");
    if (attempt.length !== stored.length || !timingSafeEqual(attempt, stored)) {
      await (await import("./audit.server")).writeAuditEvent({ event_type: "gate_unlock_failed", success: false });
      return { ok: false as const, created: false as const };
    }
    await session.update({ unlocked: true });
    await (await import("./audit.server")).writeAuditEvent({ event_type: "gate_unlock_success" });
    return { ok: true as const, created: false as const };
  });

export const lockGate = createServerFn({ method: "POST" }).handler(async () => {
  const session = await useSession<GateSession>(sessionConfig());
  await session.clear();
  await (await import("./audit.server")).writeAuditEvent({ event_type: "gate_lock" });
  return { ok: true as const };
});
