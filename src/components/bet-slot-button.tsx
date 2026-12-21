import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export type BetSlotValue = { winner: string | null; favorite: string | null };

function normalizeName(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Bett-knapp per deltagare. Man väljer favorit och vinnare för just det bettet.
 * När `actualWinner` är känd markeras knappen gult (rätt) eller rött (fel).
 * Valen sparas lokalt i webbläsaren, aldrig i databasen.
 */
export function BetSlotButton({
  eventKey,
  slot,
  sideName,
  sides,
  actualWinner,
  onStateChange,
}: {
  eventKey: string;
  slot: 1 | 2;
  sideName: string;
  sides: string[];
  /** Faktisk vinnare, "draw", eller null om okänd/ospelad. */
  actualWinner?: string | null;
  onStateChange?: (state: { hasPick: boolean; value: BetSlotValue }) => void;
}) {
  const key = `mp:rosterBet:${eventKey}:${slot}`;
  const [value, setValue] = useState<BetSlotValue>({ winner: null, favorite: null });
  const [open, setOpen] = useState(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) {
        setValue({ winner: null, favorite: null });
        return;
      }
      if (raw === "picked" || raw === "correct") {
        setValue({ winner: sideName, favorite: null });
        return;
      }
      const parsed = JSON.parse(raw) as Partial<BetSlotValue>;
      setValue({ winner: parsed.winner ?? null, favorite: parsed.favorite ?? null });
    } catch {
      setValue({ winner: null, favorite: null });
    }
  }, [key, sideName]);

  const save = (next: BetSlotValue) => {
    setValue(next);
    onStateChange?.({ hasPick: Boolean(next.winner || next.favorite), value: next });
    try {
      if (!next.winner && !next.favorite) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };

  // Vinnare och favorit väljs var för sig. Fönstret stängs manuellt via X-knappen.
  const pick = (field: keyof BetSlotValue, name: string) => {
    let next: BetSlotValue;
    if (field === "favorite") {
      next = { ...value, favorite: value.favorite === name ? null : name };
    } else {
      next = { ...value, winner: value.winner === name ? null : name };
    }
    save(next);
  };

  const hasPick = Boolean(value.winner || value.favorite);

  const { correct, wrong, decided } = useMemo(() => {
    const isDecided = Boolean(actualWinner) && Boolean(value.winner);
    const isCorrect =
      isDecided && actualWinner !== "draw" && normalizeName(actualWinner!) === normalizeName(value.winner!);
    return { decided: isDecided, correct: isCorrect, wrong: isDecided && !isCorrect };
  }, [actualWinner, value.winner]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          onClick={(e) => e.stopPropagation()}
          title={
            decided
              ? correct
                ? `Bett hade rätt (${value.winner})`
                : `Bett hade fel (${value.winner})`
              : "Bett – välj vinnare"
          }
          aria-label={`Bett för ${sideName}`}
          className={`flex h-9 shrink-0 items-center rounded-md border px-2.5 text-sm font-semibold transition active:scale-95 ${
            correct
              ? "border-amber-400 bg-amber-400/20 text-amber-300"
              : wrong
                ? "border-rose-400/60 bg-rose-400/10 text-rose-300"
                : hasPick
                  ? "border-primary/60 bg-primary/10 text-foreground"
                  : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
          }`}
        >
          Bett
          {value.favorite ? (
            <span className="ml-1 text-sky-300" title={`Favorit: ${value.favorite}`} aria-hidden>
              ★
            </span>
          ) : null}

        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="relative w-64 space-y-3 p-3">
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Stäng"
          className="absolute right-1.5 top-1.5 inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground transition hover:bg-surface hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
        <div>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Vinnare</p>
          <div className="grid gap-1">
            {sides.map((s) => (
              <button
                key={`w-${s}`}
                type="button"
                onClick={() => pick("winner", s)}
                className={`truncate rounded-md border px-2 py-1.5 text-left text-sm transition ${
                  value.winner === s
                    ? "border-amber-400/70 bg-amber-400/15 text-amber-300"
                    : "border-border bg-background/60 text-foreground hover:bg-surface"
                }`}
              >
                {s}
              </button>
            ))}
        </div>

        <div>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Favorit</p>
          <div className="grid gap-1">
            {sides.map((s) => (
              <button
                key={`f-${s}`}
                type="button"
                onClick={() => pick("favorite", s)}
                className={`truncate rounded-md border px-2 py-1.5 text-left text-sm transition ${
                  value.favorite === s
                    ? "border-sky-400/70 bg-sky-400/15 text-sky-300"
                    : "border-border bg-background/60 text-foreground hover:bg-surface"
                }`}
              >
                {s}
              </button>
            ))}
          </div>
        </div>


        </div>

        {decided && (
          <p className={`text-xs font-medium ${correct ? "text-amber-300" : "text-rose-300"}`}>
            {actualWinner === "draw" ? "Matchen slutade oavgjord" : `Vann: ${actualWinner}`}
          </p>
        )}
        {hasPick && (
          <button
            type="button"
            onClick={() => save({ winner: null, favorite: null })}
            className="w-full rounded-md border border-border px-2 py-1.5 text-xs text-muted-foreground transition hover:text-foreground"
          >
            Rensa bettet
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}
