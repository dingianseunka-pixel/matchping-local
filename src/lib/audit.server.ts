import { getRequest } from "@tanstack/react-start/server";

export type AuditEventType =
  | "gate_unlock_success"
  | "gate_unlock_failed"
  | "gate_password_created"
  | "gate_lock"
  | "login_success"
  | "login_failed"
  | "signup"
  | "logout"
  | "password_reset_requested"
  | "password_reset_completed";

/**
 * IP-adresser loggas aldrig. I stället slås varje besökare ihop i en gemensam
 * pool: adressen hashas envägs tillsammans med en hemlighet och ett datum som
 * roterar varje dygn, och bara poolens nummer sparas. Samma adress hamnar i
 * olika pooler olika dagar, och varje pool delas av mängder av adresser — det
 * går alltså inte att spåra tillbaka till en enskild IP.
 */
const IP_POOLS = 64;

async function ipPool(ip: string | null): Promise<string | null> {
  if (!ip) return null;
  try {
    const day = new Date().toISOString().slice(0, 10);
    const secret = process.env["SESSION_SECRET"] ?? process.env["ENCRYPTION_KEY"] ?? "";
    const bytes = new TextEncoder().encode(`ippool|${secret}|${day}|${ip}`);
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const n = ((digest[0]! << 8) | digest[1]!) % IP_POOLS;
    return `pool-${String(n).padStart(2, "0")}`;
  } catch {
    return "pool-okand";
  }
}

function clientMeta() {
  try {
    const h = getRequest().headers;
    const ip =
      h.get("cf-connecting-ip") ||
      h.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      h.get("x-real-ip") ||
      null;
    return {
      ip_address: ip,
      user_agent: h.get("user-agent")?.slice(0, 400) ?? null,
      path: h.get("referer")?.slice(0, 300) ?? null,
    };
  } catch {
    return { ip_address: null, user_agent: null, path: null };
  }
}


/** Append an entry to the tamper-evident audit log. Never throws. */
export async function writeAuditEvent(input: {
  event_type: AuditEventType;
  success?: boolean;
  email?: string | null;
  user_id?: string | null;
}) {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { encryptField } = await import("./watch-crypto.server");
    const meta = clientMeta();
    await supabaseAdmin.from("security_audit_log").insert({
      event_type: input.event_type,
      success: input.success ?? true,
      // E-post, IP, webblasare och sokvag ar personuppgifter: krypteras i vila.
      email: await encryptField(input.email ?? null),
      user_id: input.user_id ?? null,
      // Ingen IP sparas – bara vilken gemensam pool besöket hamnade i.
      ip_address: await ipPool(meta.ip_address),

      user_agent: await encryptField(meta.user_agent),
      path: await encryptField(meta.path),
    });
  } catch {
    // auditing must never break the user flow
  }
}
