import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Bell } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

export const Route = createFileRoute("/forgot-password")({
  component: ForgotPasswordPage,
  head: () => ({
    meta: [
      { title: "Glömt lösenord — MatchPing" },
      { name: "description", content: "Återställ ditt lösenord på MatchPing med en engångskod via e-post." },
      { name: "robots", content: "noindex,nofollow" },
      { property: "og:title", content: "Glömt lösenord — MatchPing" },
      { property: "og:description", content: "Återställ ditt lösenord på MatchPing med en engångskod via e-post." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState<"request" | "verify">("request");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);

  const requestCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email);
      if (error) throw error;
      toast.success("Kod skickad! Kolla din inkorg.");
      setStep("verify");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Något gick fel");
    } finally {
      setLoading(false);
    }
  };

  const verifyAndReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 6) {
      toast.error("Lösenordet måste vara minst 6 tecken.");
      return;
    }
    if (password !== confirm) {
      toast.error("Lösenorden stämmer inte överens.");
      return;
    }
    setLoading(true);
    try {
      const { error: verifyErr } = await supabase.auth.verifyOtp({
        email,
        token: code.trim(),
        type: "recovery",
      });
      if (verifyErr) throw verifyErr;
      const { error: updateErr } = await supabase.auth.updateUser({ password });
      if (updateErr) throw updateErr;
      toast.success("Lösenordet är uppdaterat!");
      navigate({ to: "/dashboard" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Fel kod eller utgången");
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
            {step === "request" ? "Glömt lösenord" : "Ange engångskod"}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {step === "request"
              ? "Vi skickar en engångskod till din e-post."
              : `Vi har skickat en kod till ${email}. Ange den nedan och välj ett nytt lösenord.`}
          </p>

          {step === "request" ? (
            <form onSubmit={requestCode} className="mt-6 space-y-4">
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
              <Button
                type="submit"
                disabled={loading}
                className="w-full bg-primary text-primary-foreground hover:bg-primary/90"
              >
                {loading ? "Skickar…" : "Skicka kod"}
              </Button>
            </form>
          ) : (
            <form onSubmit={verifyAndReset} className="mt-6 space-y-4">
              <div>
                <Label htmlFor="code">Engångskod</Label>
                <Input
                  id="code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  className="mt-1.5 bg-surface tracking-widest"
                />
              </div>
              <div>
                <Label htmlFor="password">Nytt lösenord</Label>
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
              <div>
                <Label htmlFor="confirm">Bekräfta lösenord</Label>
                <Input
                  id="confirm"
                  type="password"
                  required
                  minLength={6}
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  className="mt-1.5 bg-surface"
                />
              </div>
              <Button
                type="submit"
                disabled={loading}
                className="w-full bg-primary text-primary-foreground hover:bg-primary/90"
              >
                {loading ? "Uppdaterar…" : "Uppdatera lösenord"}
              </Button>
              <button
                type="button"
                onClick={() => setStep("request")}
                className="w-full text-center text-sm text-muted-foreground hover:text-foreground"
              >
                Skicka ny kod
              </button>
            </form>
          )}

          <p className="mt-6 text-center text-sm text-muted-foreground">
            <Link to="/auth" className="font-medium text-primary hover:underline">
              Tillbaka till inloggning
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
