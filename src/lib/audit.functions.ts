import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { AuditEventType } from "./audit.server";

const EVENT_TYPES: AuditEventType[] = [
  "gate_unlock_success",
  "gate_unlock_failed",
  "gate_password_created",
  "gate_lock",
  "login_success",
  "login_failed",
  "signup",
  "logout",
  "password_reset_requested",
  "password_reset_completed",
];

export type AuditEntry = {
  id: string;
  seq: number;
  event_type: string;
  success: boolean;
  email: string | null;
  user_id: string | null;
  ip_address: string | null;
  user_agent: string | null;
  path: string | null;
  details: Record<string, string | number | boolean | null>;
  entry_hash: string;
  prev_hash: string | null;
  created_at: string;
};

export const recordAuditEvent = createServerFn({ method: "POST" })
  .inputValidator((data: { event_type: string; success?: boolean; email?: string }) => {
    if (!data || !EVENT_TYPES.includes(data.event_type as AuditEventType)) {
      throw new Error("Invalid event");
    }
    return {
      event_type: data.event_type as AuditEventType,
      success: data.success !== false,
      email: typeof data.email === "string" ? data.email.slice(0, 200) : null,
    };
  })
  .handler(async ({ data }) => {
    const { writeAuditEvent } = await import("./audit.server");
    await writeAuditEvent(data);
    return { ok: true as const };
  });

export const listAuditLog = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data?: { limit?: number }) => ({
    limit: Math.min(Math.max(data?.limit ?? 200, 1), 500),
  }))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { data: rows, error } = await supabase
      .from("security_audit_log")
      .select("*")
      .order("seq", { ascending: false })
      .limit(data.limit);
    if (error) throw new Error(error.message);

    const { data: verify } = await supabase.rpc("verify_audit_log");
    const check = Array.isArray(verify) ? verify[0] : verify;

    const { decryptField } = await import("./watch-crypto.server");
    const entries = await Promise.all(
      ((rows ?? []) as unknown as AuditEntry[]).map(async (row) => ({
        ...row,
        email: await decryptField(row.email),
        ip_address: await decryptField(row.ip_address),
        user_agent: await decryptField(row.user_agent),
        path: await decryptField(row.path),
      })),
    );

    return {
      entries,
      integrity: {
        total: Number(check?.total ?? 0),
        ok: check?.ok !== false,
        brokenAt: check?.broken_at ?? null,
      },
    };
  });
