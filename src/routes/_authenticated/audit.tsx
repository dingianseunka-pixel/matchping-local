import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ShieldCheck, ShieldAlert, RefreshCw } from "lucide-react";
import { listAuditLog, type AuditEntry } from "@/lib/audit.functions";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/audit")({
  component: AuditPage,
  head: () => ({
    meta: [
      { title: "Säkerhetslogg — MatchPing" },
      { name: "description", content: "Manipuleringssäker logg över alla inloggningar och upplåsningar." },
      { property: "og:title", content: "Säkerhetslogg — MatchPing" },
      { property: "og:description", content: "Se vem som loggat in på ditt konto och när." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

const LABELS: Record<string, string> = {
  gate_unlock_success: "Sidlösenord upplåst",
  gate_unlock_failed: "Fel sidlösenord",
  gate_password_created: "Sidlösenord skapat",
  gate_lock: "Sidan låst",
  login_success: "Inloggning",
  login_failed: "Misslyckad inloggning",
  signup: "Konto skapat",
  logout: "Utloggning",
  password_reset_requested: "Återställning begärd",
  password_reset_completed: "Lösenord bytt",
};

function AuditPage() {
  const fetchLog = useServerFn(listAuditLog);
  const { data, isFetching, refetch } = useQuery({
    queryKey: ["audit-log"],
    queryFn: () => fetchLog({ data: { limit: 300 } }),
    refetchInterval: 60_000,
  });

  const integrity = data?.integrity;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">Säkerhetslogg</h1>
          <p className="text-sm text-muted-foreground">
            Varje inloggning och upplåsning registreras permanent. Poster kan aldrig ändras eller raderas.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
          <RefreshCw className={`mr-2 h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
          Uppdatera
        </Button>
      </div>

      {integrity && (
        <div
          className={`flex items-start gap-3 rounded-xl border p-4 ${
            integrity.ok
              ? "border-emerald-500/40 bg-emerald-500/10"
              : "border-rose-500/60 bg-rose-500/10"
          }`}
        >
          {integrity.ok ? (
            <ShieldCheck className="mt-0.5 h-5 w-5 text-emerald-400" />
          ) : (
            <ShieldAlert className="mt-0.5 h-5 w-5 text-rose-400" />
          )}
          <div className="text-sm">
            <p className="font-semibold">
              {integrity.ok ? "Loggkedjan är obruten" : "VARNING: loggen har manipulerats"}
            </p>
            <p className="text-muted-foreground">
              {integrity.ok
                ? `${integrity.total} poster verifierade med kryptografisk kedja (SHA-256).`
                : `Avvikelse upptäckt vid post #${integrity.brokenAt}. Någon har försökt ändra eller ta bort en post.`}
            </p>
          </div>
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-border bg-card-gradient">
        {(data?.entries ?? []).length === 0 && (
          <p className="p-6 text-sm text-muted-foreground">
            {isFetching ? "Laddar…" : "Inga händelser registrerade ännu."}
          </p>
        )}
        <ul className="divide-y divide-border/60">
          {(data?.entries ?? []).map((e: AuditEntry) => (
            <li key={e.id} className="p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded-md px-2 py-0.5 text-xs font-semibold ${
                    e.success
                      ? "bg-emerald-500/15 text-emerald-300"
                      : "bg-rose-500/15 text-rose-300"
                  }`}
                >
                  {LABELS[e.event_type] ?? e.event_type}
                </span>
                <span className="text-xs text-muted-foreground">
                  {new Date(e.created_at).toLocaleString("sv-SE")}
                </span>
                <span className="ml-auto font-mono text-[10px] text-muted-foreground">
                  #{e.seq}
                </span>
              </div>
              <div className="mt-2 grid gap-1 text-xs text-muted-foreground sm:grid-cols-2">
                <p className="break-words">
                  <span className="text-foreground">E-post:</span> {e.email ?? "—"}
                </p>
                <p className="break-words">
                  <span className="text-foreground">IP-pool:</span> {e.ip_address ?? "—"}
                </p>

                <p className="break-words sm:col-span-2">
                  <span className="text-foreground">Enhet:</span> {e.user_agent ?? "—"}
                </p>
                <p className="break-all font-mono text-[10px] sm:col-span-2">
                  hash: {e.entry_hash.slice(0, 32)}…
                </p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
