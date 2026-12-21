import { createFileRoute, Outlet, redirect, Link, useNavigate } from "@tanstack/react-router";
import {
  Bell,
  LayoutDashboard,
  Search,
  Settings,
  LogOut,
  Layers,
  ShieldCheck,
  Trophy,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme-toggle";
import { recordAuditEvent } from "@/lib/audit.functions";
import { hasKey } from "@/lib/bet-crypto";
import { ScrollToTopButton } from "@/components/scroll-to-top-button";
import { useEffect } from "react";
import { useRouterState } from "@tanstack/react-router";
import { useAutoSettle } from "@/lib/use-auto-settle";
import { useScheduleSweep } from "@/lib/use-schedule-sweep";
import type { User } from "@supabase/supabase-js";

let authenticatedUserCache: { user: User; expires: number } | null = null;

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    // getSession läser lokalt och kan aldrig hänga på nätverk eller på
    // inloggningens interna lås. getUser() gör ett nätverksanrop per
    // sidbyte och kan fastna – då stannade hela sidbytet och användaren
    // var tvungen att ladda om sidan.
    if (authenticatedUserCache && authenticatedUserCache.expires > Date.now()) {
      return { user: authenticatedUserCache.user };
    }
    const { data } = await supabase.auth.getSession();
    if (!data.session?.user) throw redirect({ to: "/auth" });
    authenticatedUserCache = { user: data.session.user, expires: Date.now() + 5 * 60_000 };
    return { user: data.session.user };
  },
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  // Run the expensive global result reconciliation once in the persistent
  // authenticated shell instead of restarting it on every sports page.
  useAutoSettle();
  // Kontinuerligt svep: kort utan kommande match genomsöks extra hos samtliga
  // svenska spelsidor så att ingen match missas.
  useScheduleSweep();
  // Om en dialogruta stängs exakt samtidigt som sidan byts kan webbläsaren
  // lämna kvar ett osynligt klicklås på sidan (alla knappar slutar svara
  // tills man laddar om). Återställ därför låset vid varje sidbyte.
  useEffect(() => {
    if (document.body.style.pointerEvents === "none") {
      document.body.style.pointerEvents = "";
    }
  }, [pathname]);
  // The encryption key only exists after the site password is entered on this
  // device. Without it personal bet data cannot be read or written encrypted.
  useEffect(() => {
    if (false && !hasKey()) {
      navigate({ to: "/unlock", search: { redirect: window.location.pathname } });
    }
  }, [navigate]);
  const signOut = async () => {
    const { data: userData } = await supabase.auth.getUser();
    await recordAuditEvent({
      data: { event_type: "logout", email: userData.user?.email ?? undefined },
    }).catch(() => {});
    await supabase.auth.signOut();
    authenticatedUserCache = null;
    navigate({ to: "/auth" });
  };
  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-hero">
      <header className="sticky top-0 z-40 w-full border-b border-border/60 bg-background/80 backdrop-blur">
        <div className="mx-auto flex w-full max-w-6xl items-center gap-3 px-3 py-4 sm:px-6">
          <Link to="/dashboard" className="flex min-w-0 shrink-0 items-center gap-2">
            <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
              <Bell className="h-4 w-4" />
            </div>
            <span className="truncate font-display text-lg font-bold">MatchPing</span>
          </Link>
          <div className="flex flex-1 items-center justify-end">
            <ThemeToggle />
            <Button
              variant="ghost"
              size="sm"
              onClick={signOut}
              aria-label="Logga ut"
              className="text-muted-foreground hover:text-foreground"
            >
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </div>

        <nav className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-1 px-3 pb-3 sm:px-6">
          <NavLink to="/dashboard" icon={LayoutDashboard} label="Bevakningar" />
          <NavLink to="/all-sports" icon={Layers} label="Alla sporter" />
          <NavLink to="/ranking" icon={Trophy} label="Ranking" />
          <NavLink to="/search" icon={Search} label="Sök" />
          <NavLink to="/audit" icon={ShieldCheck} label="Säkerhetslogg" />
          <NavLink to="/settings" icon={Settings} label="Inställningar" />
        </nav>
      </header>
      <main className="mx-auto w-full max-w-6xl px-3 py-8 sm:px-6 sm:py-10">
        <Outlet />
      </main>
      <ScrollToTopButton />
    </div>
  );
}

function NavLink({
  to,
  icon: Icon,
  label,
}: {
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
}) {
  return (
    <Link
      to={to}
      preload="intent"
      preloadDelay={80}
      className="rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-surface hover:text-foreground [&.active]:bg-primary/15 [&.active]:text-primary"
      activeProps={{ className: "active" }}
    >
      <span className="flex items-center gap-2">
        <Icon className="h-4 w-4" />
        <span className="hidden sm:inline">{label}</span>
      </span>
    </Link>
  );
}
