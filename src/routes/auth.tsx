import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { recordAuditEvent } from "@/lib/audit.functions";

export const Route = createFileRoute("/auth")({
  component: AuthPage,
  head: () => ({
    meta: [
      { title: "Logga in — MatchPing" },
      { name: "description", content: "Logga in eller skapa konto på MatchPing." },
      { property: "og:title", content: "Logga in — MatchPing" },
      { property: "og:description", content: "Logga in på MatchPing." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

function AuthPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) navigate({ to: "/dashboard" });
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (session && (event === "SIGNED_IN" || event === "INITIAL_SESSION")) {
        navigate({ to: "/dashboard" });
      }
    });
    return () => sub.subscription.unsubscribe();
  }, [navigate]);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      if (mode === "signup") {
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: `${window.location.origin}/dashboard` },
        });
        if (error) throw error;
        void recordAuditEvent({ data: { event_type: "signup", email } });
        toast.success("Konto skapat! Du är inloggad.");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) {
          void recordAuditEvent({ data: { event_type: "login_failed", email, success: false } });
          throw error;
        }
        void recordAuditEvent({ data: { event_type: "login_success", email } });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Något gick fel");
    } finally {
      setLoading(false);
    }
  };




  return (
    <div className="grid min-h-screen place-items-center bg-hero px-4 py-12">
      <div className="w-full max-w-md">
        <Link to="/" className="mb-8 flex items-center justify-center gap-2">
          <div className="grid h-10 w-10 place-items-center rounded-lg bg-primary text-primary-foreground shadow-glow">
            <Bell className="h-5 w-5" />
          </div>
          <span className="font-display text-2xl font-bold">MatchPing</span>
        </Link>

        <div className="rounded-2xl border border-border bg-card-gradient p-8 shadow-card">
          <h1 className="font-display text-2xl font-bold">
            {mode === "signup" ? "Skapa konto" : "Välkommen tillbaka"}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {mode === "signup"
              ? "Börja bevaka lag och spelare på en minut."
              : "Logga in för att se dina bevakningar."}
          </p>

          <form onSubmit={onSubmit} className="mt-6 space-y-4">
            <div>
              <Label htmlFor="email">E-post</Label>
              <Input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1.5 bg-surface"
              />
            </div>
            <div>
              <div className="flex items-center justify-between">
                <Label htmlFor="password">Lösenord</Label>
                {mode === "signin" && (
                  <Link
                    to="/forgot-password"
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    Glömt lösenord?
                  </Link>
                )}
              </div>
              <Input
                id="password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1.5 bg-surface"
              />
            </div>
            <Button
              type="submit"
              disabled={loading}
              className="w-full bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {loading ? "Laddar…" : mode === "signup" ? "Skapa konto" : "Logga in"}
            </Button>
          </form>

          <p className="mt-6 text-center text-sm text-muted-foreground">
            {mode === "signup" ? "Har du redan konto?" : "Inget konto?"}{" "}
            <button
              type="button"
              onClick={() => setMode(mode === "signup" ? "signin" : "signup")}
              className="font-medium text-primary hover:underline"
            >
              {mode === "signup" ? "Logga in" : "Skapa ett"}
            </button>
          </p>
        </div>
      </div>
    </div>
  );
}
