import { createFileRoute, Link } from "@tanstack/react-router";
import { Bell, Search, Mail, Trophy, ArrowRight, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme-toggle";

export const Route = createFileRoute("/")({
  component: Landing,
  head: () => ({
    meta: [
      { title: "MatchPing — Följ dina lag och spelare" },
      {
        name: "description",
        content: "Följ dina lag och spelare med MatchPing och få påminnelser inför nästa match.",
      },
      { property: "og:title", content: "MatchPing — Följ dina lag och spelare" },
      {
        property: "og:description",
        content: "Följ dina lag och spelare med MatchPing och få påminnelser inför nästa match.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

function Landing() {
  return (
    <div className="min-h-screen bg-hero">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <Link to="/" className="flex items-center gap-2">
          <div className="grid h-9 w-9 place-items-center rounded-lg bg-primary text-primary-foreground shadow-glow">
            <Bell className="h-5 w-5" />
          </div>
          <span className="font-display text-xl font-bold">MatchPing</span>
        </Link>
        <div className="flex items-center gap-3">
          <ThemeToggle />
          <Link to="/auth">
            <Button variant="ghost" className="text-foreground">
              Logga in
            </Button>
          </Link>
          <Link to="/auth" search={{ mode: "signup" } as never}>
            <Button className="bg-primary text-primary-foreground hover:bg-primary/90">
              Kom igång
            </Button>
          </Link>
        </div>
      </header>

      <section className="mx-auto max-w-6xl px-6 pt-16 pb-24 md:pt-24">
        <div className="mx-auto max-w-3xl text-center">
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-border bg-surface/60 px-4 py-1.5 text-sm text-muted-foreground backdrop-blur">
            <span className="h-2 w-2 rounded-full bg-primary shadow-glow" />
            Alla sporter, en inkorg
          </div>
          <h1 className="font-display text-5xl leading-[1.05] font-bold md:text-7xl">
            Missa aldrig <span className="text-gradient">en match</span> igen.
          </h1>
          <p className="mt-6 text-lg text-muted-foreground md:text-xl">
            Skriv in ditt lag eller din favoritspelare. MatchPing hittar nästa match och skickar
            mail till dig — exakt när du vill ha den.
          </p>
          <div className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link to="/auth" search={{ mode: "signup" } as never}>
              <Button
                size="lg"
                className="h-12 bg-primary px-8 text-base text-primary-foreground shadow-glow hover:bg-primary/90"
              >
                Skapa konto gratis <ArrowRight className="ml-2 h-4 w-4" />
              </Button>
            </Link>
            <Link to="/auth">
              <Button
                variant="outline"
                size="lg"
                className="h-12 border-border bg-surface/40 px-8 text-base backdrop-blur"
              >
                Jag har redan konto
              </Button>
            </Link>
          </div>
        </div>

        <div className="mt-24 grid gap-5 md:grid-cols-3">
          {[
            {
              icon: Search,
              title: "Sök vad som helst",
              text: "Fotboll, hockey, MMA, F1, tennis, basket — allt TheSportsDB täcker.",
            },
            {
              icon: Bell,
              title: "Du bestämmer tiden",
              text: "Välj hur många timmar innan matchen och vilken tid på dygnet.",
            },
            {
              icon: Mail,
              title: "Snygg påminnelse på mail",
              text: "Motståndare, avspark, liga och arena — allt du behöver.",
            },
          ].map(({ icon: Icon, title, text }) => (
            <div
              key={title}
              className="rounded-2xl border border-border bg-card-gradient p-6 shadow-card"
            >
              <div className="mb-4 inline-grid h-10 w-10 place-items-center rounded-lg bg-primary/15 text-primary">
                <Icon className="h-5 w-5" />
              </div>
              <h3 className="font-display text-lg font-semibold">{title}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{text}</p>
            </div>
          ))}
        </div>

        <div className="mt-24 rounded-3xl border border-border bg-card-gradient p-8 shadow-card md:p-12">
          <div className="grid gap-8 md:grid-cols-2 md:items-center">
            <div>
              <Trophy className="mb-4 h-8 w-8 text-accent" />
              <h2 className="font-display text-3xl font-bold md:text-4xl">
                Hela din sportkalender, automatisk.
              </h2>
              <p className="mt-4 text-muted-foreground">
                Lägg till dina lag en gång. Vi håller koll på schemat resten av säsongen och pingar
                dig när det gäller.
              </p>
            </div>
            <ul className="space-y-3">
              {[
                "Obegränsat antal bevakningar",
                "Notistid per bevakning",
                "Din tidszon respekteras",
                "Ett klick att pausa",
              ].map((f) => (
                <li key={f} className="flex items-center gap-3 text-foreground">
                  <span className="grid h-6 w-6 place-items-center rounded-full bg-primary/20 text-primary">
                    <Check className="h-3.5 w-3.5" />
                  </span>
                  {f}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <footer className="border-t border-border/50 py-8 text-center text-sm text-muted-foreground">
        © {new Date().getFullYear()} MatchPing
      </footer>
    </div>
  );
}
