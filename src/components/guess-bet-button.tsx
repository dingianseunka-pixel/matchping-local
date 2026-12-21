import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { GUESS_EVENT, guessKey, readGuess, saveGuess, watchedGuessSide, watchGuessKey, type GuessBet, type GuessDirection } from "@/lib/guess-bets";
import type { UpcomingEvent } from "@/lib/sports-types";

/** A win-or-lose prediction for the watched team, not an opponent or favorite. */
export function GuessBetButton({ event, watch }: {
  event: UpcomingEvent | null;
  watch: { id: string; name: string };
}) {
  const key = event ? watchGuessKey(watch.id, event) : null;
  const side = event ? watchedGuessSide(watch.name, event) : null;
  const [guess, setGuess] = useState<GuessBet | null>(null);
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(0);

  useEffect(() => {
    const load = () => {
      const own = key ? readGuess(key) : null;
      const legacy = event ? readGuess(guessKey(event)) : null;
      setGuess(own ?? (legacy?.pick === side ? legacy : null));
      setNow(Date.now());
    };
    load();
    const timer = window.setInterval(load, 30_000);
    window.addEventListener(GUESS_EVENT, load);
    window.addEventListener("storage", load);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(GUESS_EVENT, load);
      window.removeEventListener("storage", load);
    };
  }, [key, event, side]);

  const time = event?.timestamp ? Date.parse(event.timestamp) : NaN;
  const started = Number.isFinite(time) && time <= now;
  const unavailable = !event || !side || !Number.isFinite(time);
  const direction: GuessDirection = guess?.direction ?? (guess ? "win" : "win");
  const toggle = (dir: GuessDirection) => {
    if (!event || !key || !side || !event.timestamp || Date.parse(event.timestamp) <= Date.now()) return;
    if (guess) {
      saveGuess(null, guess.key);
    } else {
      saveGuess({
        key, watchId: watch.id, watchName: watch.name,
        externalId: event.external_id, home: event.home, away: event.away,
        timestamp: event.timestamp, league: event.league, sport: event.sport, pick: side, direction: dir,
      }, key);
    }
    setOpen(false);
  };

  const tone = guess?.outcome === "loss"
    ? "border-destructive bg-destructive/10 text-destructive"
    : guess ? "border-primary bg-primary/15 text-primary" : "text-muted-foreground";

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className={`h-9 shrink-0 px-2 ${tone}`}
          aria-label={`Gissa på ${watch.name}`} aria-pressed={Boolean(guess)}
          title={`Gissa att ${watch.name} vinner eller förlorar`} onClick={(e) => e.stopPropagation()}>
          Gissa
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="relative w-72 max-w-[calc(100vw-2rem)] space-y-3 p-3">
        <Button variant="ghost" size="icon" className="absolute right-1 top-1 h-6 w-6" aria-label="Stäng" onClick={() => setOpen(false)}>
          <X className="h-4 w-4" />
        </Button>
        <p className="pr-6 text-sm font-semibold break-words">{watch.name} vinner eller förlorar</p>
        {event && <p className="break-words text-xs text-muted-foreground">{event.home} – {event.away}{event.timestamp ? ` · ${new Date(event.timestamp).toLocaleString("sv-SE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : ""}</p>}
        {unavailable ? <p className="text-xs text-muted-foreground">Ingen kommande match för laget hittad.</p> : (
          <>
            {guess && <p className="text-xs font-medium text-muted-foreground">Gissar att laget {direction === "lose" ? "förlorar" : "vinner"}.</p>}
            <div className="grid grid-cols-2 gap-2">
              <Button variant={guess ? "outline" : "default"} disabled={started || Boolean(guess?.outcome)} onClick={() => toggle("win")}>
                Gissa vinst
              </Button>
              <Button variant={guess ? "outline" : "default"} disabled={started || Boolean(guess?.outcome)} onClick={() => toggle("lose")}>
                Gissa förlust
              </Button>
            </div>
            {guess && <Button className="w-full" variant="outline" onClick={() => toggle(direction)}>Ta bort gissning</Button>}
          </>
        )}
        {started && <p className="text-xs text-muted-foreground">Matchen har börjat – gissningen är låst.</p>}
      </PopoverContent>
    </Popover>
  );
}
