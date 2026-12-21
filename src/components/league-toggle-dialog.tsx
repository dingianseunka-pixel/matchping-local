import { useMemo, useState } from "react";
import { Check, Plus } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Alla ligor med antal rader. */
  leagues: [string, number][];
  /** Ligor som är avstängda (deras matcher visas inte). */
  disabled: Set<string>;
  onChange: (next: Set<string>) => void;
  /** Ligor som redan bevakas (namn). */
  watched?: Set<string>;
  /** Lägger hela ligan i "Mina bevakningar". */
  onWatch?: (league: string) => void;
  watchPending?: boolean;
};

/**
 * Lista över samtliga ligor. Sökbar och varje liga kan inaktiveras, då
 * försvinner ligans matcher ur listan.
 */
export function LeagueToggleDialog({
  open,
  onOpenChange,
  leagues,
  disabled,
  onChange,
  watched,
  onWatch,
  watchPending,
}: Props) {
  const [filter, setFilter] = useState("");

  const options = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q ? leagues.filter(([name]) => name.toLowerCase().includes(q)) : leagues;
  }, [leagues, filter]);

  const toggle = (league: string) => {
    const next = new Set(disabled);
    if (next.has(league)) next.delete(league);
    else next.add(league);
    onChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-hidden">
        <DialogHeader>
          <DialogTitle>Alla ligor</DialogTitle>
          <DialogDescription>
            Sök fram en liga och stäng av den för att dölja dess matcher i listan.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Sök liga..." />
          <div className="max-h-[45vh] space-y-1 overflow-y-auto rounded-lg border border-border p-2">
            {options.length === 0 ? (
              <p className="p-2 text-sm text-muted-foreground">Inga ligor hittades.</p>
            ) : (
              options.map(([league, count]) => {
                const off = disabled.has(league);
                return (
                  <div
                    key={league}
                    className="flex items-center gap-3 rounded-md px-2 py-1.5 text-sm hover:bg-surface"
                  >
                    <Switch checked={!off} onCheckedChange={() => toggle(league)} aria-label={league} />
                    <span className={`flex-1 break-words ${off ? "text-muted-foreground line-through" : ""}`}>
                      {league}
                    </span>
                    <span className="text-xs text-muted-foreground">{count}</span>
                    {onWatch ? (
                      watched?.has(league) ? (
                        <span
                          title={`${league} bevakas redan`}
                          className="flex h-6 w-6 items-center justify-center rounded-full border border-emerald-400/50 bg-emerald-400/10 text-emerald-400"
                        >
                          <Check className="h-3 w-3" />
                        </span>
                      ) : (
                        <button
                          type="button"
                          title={`Bevaka hela ${league}`}
                          aria-label={`Bevaka hela ${league}`}
                          disabled={watchPending}
                          onClick={() => onWatch(league)}
                          className="flex h-6 w-6 items-center justify-center rounded-full border border-border text-muted-foreground transition hover:border-primary hover:text-primary disabled:opacity-50"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      )
                    ) : null}
                  </div>
                );
              })
            )}
          </div>
          <p className="text-xs text-muted-foreground">{disabled.size} ligor inaktiverade</p>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onChange(new Set())}>
            Aktivera alla
          </Button>
          <Button type="button" onClick={() => onOpenChange(false)}>
            Klar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
