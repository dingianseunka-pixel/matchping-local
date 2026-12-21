import { createFileRoute, useRouter, useSearch } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { z } from "zod";
import { Lock, Loader2 } from "lucide-react";

import { getGateStatus, getEncryptionSalt, submitGatePassword } from "@/lib/gate.functions";
import { deriveAndStoreKey } from "@/lib/bet-crypto";

const searchSchema = z.object({
  redirect: z.string().optional(),
});

export const Route = createFileRoute("/unlock")({
  validateSearch: (search) => searchSchema.parse(search),
  component: UnlockPage,
  head: () => ({
    meta: [
      { title: "Lås upp — MatchPing" },
      { name: "description", content: "Ange lösenord för att komma in på MatchPing." },
      { name: "robots", content: "noindex,nofollow" },
      { property: "og:title", content: "Lås upp — MatchPing" },
      { property: "og:description", content: "Ange lösenord för att komma in på MatchPing." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

function UnlockPage() {
  const router = useRouter();
  const { redirect } = useSearch({ from: "/unlock" });
  const unlock = useServerFn(submitGatePassword);
  const fetchStatus = useServerFn(getGateStatus);
  const fetchSalt = useServerFn(getEncryptionSalt);

  const statusQuery = useQuery({
    queryKey: ["gate-status"],
    queryFn: () => fetchStatus(),
    retry: 4,
    retryDelay: (attempt) => Math.min(1500 * (attempt + 1), 5000),
  });

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isSet = statusQuery.data?.isSet ?? true;
  const statusPending = statusQuery.isPending && !statusQuery.isError;


  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    if (!isSet) {
      if (password.length < 4) {
        setError("Välj ett lösenord med minst 4 tecken.");
        return;
      }
      if (password !== confirm) {
        setError("Lösenorden stämmer inte överens.");
        return;
      }
    }

    setSubmitting(true);
    try {
      const result = await unlock({ data: { password } });
      if (!result.ok) {
        setError("Fel lösenord.");
        return;
      }
      // Derive the local encryption key for personal bet data.
      try {
        const salt =
          statusQuery.data?.encSalt ?? (await fetchSalt()).encSalt;
        if (salt) await deriveAndStoreKey(password, salt);
      } catch {
        /* encryption is best-effort — never block unlocking */
      }
      const target =
        redirect && redirect.startsWith("/") && !redirect.startsWith("/unlock")
          ? redirect
          : "/";
      await router.invalidate();
      await router.navigate({ to: target, replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Något gick fel.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="relative min-h-screen overflow-hidden bg-background">
      <div className="hero-gradient absolute inset-0 opacity-60" aria-hidden />
      <div className="relative z-10 flex min-h-screen items-center justify-center px-4 py-12">
        <div className="w-full max-w-md rounded-2xl border border-border/60 bg-card/80 p-8 shadow-2xl backdrop-blur">
          <div className="mb-6 flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/15 text-primary glow">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                MatchPing
              </p>
              <h1 className="text-xl font-semibold text-foreground">
                {statusPending
                  ? "Laddar…"
                  : isSet
                    ? "Ange lösenord"
                    : "Sätt sidans lösenord"}
              </h1>
            </div>
          </div>

          {!isSet && !statusPending && (
            <p className="mb-4 rounded-lg border border-primary/30 bg-primary/10 p-3 text-sm text-foreground">
              Detta är första gången sidan öppnas. Lösenordet du väljer nu
              kommer att gälla för alla framtida besök.
            </p>
          )}

          <form onSubmit={onSubmit} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-foreground">
                Lösenord
              </label>
              <input
                type="password"
                autoFocus
                autoComplete={isSet ? "current-password" : "new-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm text-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/30"
                required
              />
            </div>

            {!isSet && (
              <div>
                <label className="mb-1.5 block text-sm font-medium text-foreground">
                  Bekräfta lösenord
                </label>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm text-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/30"
                  required
                />
              </div>
            )}

            {error && (
              <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive-foreground">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="glow inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:opacity-60"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {isSet ? "Lås upp" : "Spara lösenord & fortsätt"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
