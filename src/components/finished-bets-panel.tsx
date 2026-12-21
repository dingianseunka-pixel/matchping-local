import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Copy, CopyCheck, X } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { addWatch } from "@/lib/watchlist.functions";
import { normalizeWatchName } from "@/lib/watched-filter";
import { watchAnchorId } from "@/lib/watch-anchor";
import { jumpToBlueMatchCard, jumpToMatchList } from "@/lib/match-jump";
import type { Bet } from "@/components/watch-board";
import { readHiddenIds, visibleFinishedBets } from "@/lib/finished-bets";

/**
 * Panelen "Avslutade med aktivt bett": alla spelade matcher som fortfarande
 * har ett aktivt val. Knappen "Ta bort bett" döljer bara raden ur listan –
 * vinster/förluster påverkas inte.
 */
export function FinishedBetsMatchTitle({
  title,
  onJump,
}: {
  title: string;
  onJump: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const copy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(title);
      setCopied(true);
      toast.success(`Kopierade "${title}"`);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Kunde inte kopiera matchtiteln");
    }
  };
  return (
    <div className="flex min-w-0 items-start gap-1.5">
      <button
        type="button"
        onClick={onJump}
        className="group/jump min-w-0 flex-1 text-left transition-colors hover:text-primary"
        title="Gå till matchkortet"
        aria-label={`Gå till ${title}`}
      >
        <span className="break-words text-sm font-medium text-foreground group-hover/jump:text-primary">
          {title}
        </span>
      </button>
      <button
        type="button"
        onClick={copy}
        className="mt-0.5 shrink-0 rounded p-0.5 text-muted-foreground transition hover:text-foreground"
        title="Kopiera matchtiteln"
        aria-label={`Kopiera ${title}`}
      >
        {copied ? (
          <CopyCheck className="h-3.5 w-3.5 text-emerald-400" />
        ) : (
          <Copy className="h-3.5 w-3.5 opacity-0 transition group-hover/jump:opacity-100" />
        )}
      </button>
    </div>
  );
}

export function FinishedBetsPanel({
  items,
  watchedNames,
  onClose,
  storageKey = "finished-bets-hidden",
  onVisibleCountChange,
  title = "Avslutade med aktivt bett",
  live = false,
}: {
  items: Array<{ bet: Bet; watchName: string; watchExternalId: string }>;
  watchedNames: Set<string>;
  onClose: () => void;
  storageKey?: string;
  onVisibleCountChange?: (count: number) => void;
  title?: string;
  /** Live-läge: matcher som spelas just nu (startat inom 3 h) med aktivt bett. */
  live?: boolean;
}) {
  const navigate = useNavigate();
  const qc = useQueryClient();

  const addFn = useServerFn(addWatch);
  const [newlyWatchedNames, setNewlyWatchedNames] = useState<Set<string>>(() => new Set());
  const [hideUndecided, setHideUndecided] = useState(false);
  const watchMut = useMutation({
    mutationFn: async (v: { betId: string; name: string; sport?: string | null; league?: string | null }) =>
      addFn({
        data: {
          entity_type: "team" as const,
          external_id: `fav:${v.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 48)}`,
          name: v.name,
          ...(v.sport ? { sport: v.sport } : {}),
          ...(v.league ? { league: v.league } : {}),
        },
      }),
    onSuccess: (_r, v) => {
      setNewlyWatchedNames((previous) => {
        const next = new Set(previous);
        next.add(normalizeWatchName(v.name));
        return next;
      });
      qc.invalidateQueries({ queryKey: ["watches"] });
      toast.success(`Bevakar nu ${v.name}`);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Kunde inte skapa bevakningen"),
  });

  // Inlagda bett går inte att ändra från den här listan – valen är skrivskyddade.

  // Bettet döljs bara ur den här listan – det finns kvar i vinster/förluster.
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(() => readHiddenIds(storageKey));
  const hideFromList = (betId: string) => {
    setHiddenIds((prev) => {
      const next = new Set(prev).add(betId);
      try {
        window.localStorage.setItem(storageKey, JSON.stringify([...next]));
      } catch {
        /* ignore */
      }
      return next;
    });
    toast.success("Borttagen från listan (vinster/förluster påverkas inte)");
  };

  // Räknaren i rubriken ska visa exakt de rader som listan faktiskt visar –
  // borttagna (dolda) rader och ev. dolda "ej avgjorda" räknas inte med.
  const visible = visibleFinishedBets(items, { hiddenIds, hideUndecided });

  useEffect(() => {
    onVisibleCountChange?.(visible.length);
  }, [onVisibleCountChange, visible.length]);

  return (
    <section className="mb-6 min-w-0 rounded-2xl border border-border bg-surface/60 p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          {title} ({visible.length})
        </h2>
        <div className="flex items-center gap-3">
          {!live ? (
            <label className="flex cursor-pointer select-none items-center gap-2 text-xs text-muted-foreground">
              <Switch checked={hideUndecided} onCheckedChange={setHideUndecided} aria-label="Dölj ej avgjorda" />
              Dölj ej avgjorda
            </label>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            aria-label="Stäng listan"
            className="rounded-md p-1 text-muted-foreground transition hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
      {visible.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {live
            ? "Inga pågående matcher med aktivt bett just nu."
            : "Inga avslutade matcher med aktivt bett just nu."}
        </p>
      ) : (
        <ul className="flex min-w-0 flex-col gap-2">
          {visible
            .map(({ bet, watchName, watchExternalId }) => {

              const sideName = (side?: string | null) =>
                side === "home" ? bet.home || "Hemma" : side === "away" ? bet.away || "Borta" : null;
              const slots = ([1] as const)
                .map((n) => ({
                  slot: n,
                  winner: sideName(bet.pick_side),
                  favorite: sideName(bet.favorite_side),
                }))
                .filter((s) => s.winner || s.favorite);
              const right = !live && bet.outcome === "win";
              const wrong = !live && bet.outcome === "loss";
              const favName =
                slots.find((s) => s.favorite)?.favorite ?? slots.find((s) => s.winner)?.winner ?? null;
              const canWatch = right && Boolean(favName);
              const normalizedFavorite = normalizeWatchName(favName);
              const alreadyWatched =
                Boolean(normalizedFavorite) &&
                (watchedNames.has(normalizedFavorite) || newlyWatchedNames.has(normalizedFavorite));

              return (
                <li
                  key={bet.id}
                  className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-border/60 bg-background/40 px-3 py-2"
                >
                  <div className="min-w-0">
                    <FinishedBetsMatchTitle
                      title={[bet.home, bet.away].filter(Boolean).join(" vs ") || watchName}
                      onJump={() => {
                        onClose();
                        const anchorId = watchAnchorId(watchExternalId);
                        setTimeout(() => {
                          // 1. Det blåmarkerade matchkortet vinner alltid.
                          if (jumpToBlueMatchCard(bet.home, bet.away, bet.event_time)) return;
                          // 2. Annars: bevakningskortets ankare på samma sida.
                          const el = document.getElementById(anchorId);
                          if (el) {
                            el.scrollIntoView({ behavior: "smooth", block: "center" });
                            el.classList.add("ring-2", "ring-primary");
                            setTimeout(() => el.classList.remove("ring-2", "ring-primary"), 2000);
                            return;
                          }
                          // 3. Listan med alla matcher.
                          if (jumpToMatchList()) return;
                          // 4. Kortet ligger på en annan sida – navigera dit.
                          navigate({ to: "/dashboard", hash: anchorId });
                        }, 150);
                      }}
                    />
                    <p className="truncate text-xs text-muted-foreground">
                      {watchName}
                      {bet.event_time
                        ? ` · ${new Date(bet.event_time).toLocaleString("sv-SE", {
                            dateStyle: "short",
                            timeStyle: "short",
                          })}`
                        : ""}
                    </p>
                    <span
                      className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        live
                          ? "bg-sky-500/15 text-sky-400"
                          : right
                            ? "bg-emerald-500/15 text-emerald-400"
                            : wrong
                              ? "bg-rose-500/15 text-rose-400"
                              : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {live
                        ? bet.event_time && Date.parse(bet.event_time) > Date.now()
                          ? "Kommande"
                          : "● Pågående"
                        : right
                          ? "✓ Rätt"
                          : wrong
                            ? "✗ Fel"
                            : "Ej avgjord"}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {canWatch ? (
                      <button
                        type="button"
                        disabled={watchMut.isPending || alreadyWatched}
                        onClick={() => {
                          if (!favName || alreadyWatched) return;
                          watchMut.mutate({
                            betId: bet.id,
                            name: favName,
                            sport: bet.sport ?? null,
                            league: bet.league ?? null,
                          });
                        }}
                        title={alreadyWatched ? `${favName} bevakas redan` : `Bevaka ${favName}`}
                        className="rounded-md border border-emerald-400/60 bg-emerald-400/10 px-2.5 py-1 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-400/20 disabled:opacity-50"
                      >
                        {alreadyWatched ? "Bevakas redan" : "Bevaka favorit"}
                      </button>
                    ) : null}

                    <Popover>
                      <PopoverTrigger asChild>
                        <button
                          type="button"
                          title="Dina val för matchen"
                          className={`rounded-md border px-2.5 py-1 text-xs font-semibold transition ${
                            right
                              ? "border-amber-400 bg-amber-400/20 text-amber-300"
                              : wrong
                                ? "border-rose-400/60 bg-rose-400/10 text-rose-300"
                                : "border-primary/60 bg-primary/10 text-foreground"
                          }`}
                        >
                          Bett
                        </button>
                      </PopoverTrigger>
                      <PopoverContent align="end" className="w-72 space-y-3 p-3">
                        <div className="space-y-1.5 text-xs">
                          <div className="flex items-center gap-1.5">
                            <span className="w-12 shrink-0 text-muted-foreground">Vinnare</span>
                            <span className="min-w-0 flex-1 truncate rounded-md border border-primary/60 bg-primary/10 px-2 py-1 text-[11px] font-medium text-foreground">
                              {sideName(bet.pick_side) ?? "–"}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="w-12 shrink-0 text-muted-foreground">Favorit</span>
                            <span className="min-w-0 flex-1 truncate rounded-md border border-sky-400/60 bg-sky-400/10 px-2 py-1 text-[11px] font-medium text-sky-300">
                              {sideName(bet.favorite_side) ?? "–"}
                            </span>
                          </div>
                        </div>
                      </PopoverContent>
                    </Popover>
                    <button
                      type="button"
                      onClick={() => hideFromList(bet.id)}
                      title="Tar bara bort raden ur listan – vinster/förluster påverkas inte"
                      className="rounded-md border border-destructive/50 px-2.5 py-1 text-xs font-medium text-destructive transition hover:bg-destructive/10 disabled:opacity-50"
                    >
                      Ta bort bett
                    </button>
                  </div>
                </li>
              );
            })}
        </ul>
      )}
    </section>
  );
}
