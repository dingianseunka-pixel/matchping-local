import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Ban, Palette } from "lucide-react";
import { Button } from "@/components/ui/button";
import { normalizeBetName } from "@/lib/bet-sync";


/** Hur länge en blå namnmarkering syns innan den automatiskt tas bort. */
const MARK_TTL_MS = 24 * 60 * 60 * 1000; // 24 timmar

/**
 * Nyckel per lag-/spelarnamn. Namnet normaliseras (utan FC/CF, accenter och
 * skiljetecken) så att samma lag markeras överallt där matchen dyker upp,
 * även när källorna skriver namnet lite olika.
 */
function keyFor(name: string) {
  const normalized = normalizeBetName(name);
  return `mp:nameMark:${normalized || name.trim().toLowerCase()}`;
}

/** Äldre nyckel (rått namn) — läses fortfarande så inget val tappas bort. */
function legacyKeyFor(name: string) {
  return `mp:nameMark:${name.trim().toLowerCase()}`;
}


/** Global prenumeration så att alla instanser av samma namn uppdateras direkt. */
const listeners = new Set<() => void>();
function emit() {
  listeners.forEach((l) => l());
}
function subscribe(cb: () => void) {
  listeners.add(cb);
  ensureSweepTimer();
  return () => listeners.delete(cb);
}

/** (Läsningen sker via readMarkAt längre ned.) */


/** En gång: migrera äldre markeringar (sparade som "1") till en tidsstämpel nu,
 *  så att existerande blå markeringar får en fräsch 24-timmarsperiod i stället
 *  för att försvinna omedelbart. Körs bara en gång globalt. */
let migrated = false;
function migrateLegacy() {
  if (migrated || typeof window === "undefined") return;
  migrated = true;
  try {
    const now = Date.now();
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k || !k.startsWith("mp:nameMark:")) continue;
      const raw = window.localStorage.getItem(k);
      if (raw === "1") window.localStorage.setItem(k, String(now));
    }
  } catch {
    /* ignore */
  }
}

/**
 * Periodisk rensning av förfallna markeringar. Körs en gång per minut så att
 * en markering som passerat 24h försvinner även utan att sidan laddas om.
 * Startas först när någon komponent prenumererar.
 */
let sweepTimer: number | null = null;
function ensureSweepTimer() {
  if (sweepTimer !== null || typeof window === "undefined") return;
  sweepTimer = window.setInterval(() => {
    let changed = false;
    try {
      const now = Date.now();
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (!k || !k.startsWith("mp:nameMark:")) continue;
        const raw = window.localStorage.getItem(k);
        const ts = Number(raw);
        if (!Number.isFinite(ts) || ts <= 0 || now - ts >= MARK_TTL_MS) {
          window.localStorage.removeItem(k);
          changed = true;
        }
      }
    } catch {
      /* ignore */
    }
    if (changed) emit();
  }, 60_000);
}

/** Tidsstämpel när markeringen sattes (0 = ingen aktiv markering). */
function readMarkAt(name: string): number {
  try {
    for (const key of [keyFor(name), legacyKeyFor(name)]) {
      const ts = Number(window.localStorage.getItem(key));
      if (!Number.isFinite(ts) || ts <= 0) continue;
      if (Date.now() - ts < MARK_TTL_MS) return ts;
    }
    return 0;
  } catch {
    return 0;
  }
}

export function useNameMark(name: string) {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    setHydrated(true);
    migrateLegacy();
  }, []);

  const setAt = useSyncExternalStore(
    subscribe,
    () => (hydrated ? readMarkAt(name) : 0),
    () => 0,
  );
  const marked = setAt > 0;

  const toggle = useCallback(() => {
    try {
      if (readMarkAt(name) > 0) {
        window.localStorage.removeItem(keyFor(name));
        window.localStorage.removeItem(legacyKeyFor(name));
      } else {
        window.localStorage.removeItem(legacyKeyFor(name));
        window.localStorage.setItem(keyFor(name), String(Date.now()));
      }
    } catch {
      /* ignore */
    }
    emit();
  }, [name]);

  return { marked, setAt, toggle };
}

/** Live-nedräkning: hur länge markeringen på namnet/matchraden återstår. */
export function NameMarkCountdown({ name, className = "" }: { name: string; className?: string }) {
  const { setAt } = useNameMark(name);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!setAt) return;
    const t = window.setInterval(() => tick((n) => n + 1), 30_000);
    return () => window.clearInterval(t);
  }, [setAt]);
  if (!setAt) return null;
  const remaining = MARK_TTL_MS - (Date.now() - setAt);
  if (remaining <= 0) return null;
  const totalMin = Math.floor(remaining / 60_000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  const label = h >= 1 ? `${h}t ${m}m` : `${m}m`;
  return (
    <span
      title={`Markeringen försvinner automatiskt om ${label}`}
      className={`shrink-0 whitespace-nowrap rounded-full bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-sky-300 ring-1 ring-sky-400/40 ${className}`}
    >
      {label} kvar
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Blockerade namn — permanent röd markering, gäller på alla sidor.     */
/* ------------------------------------------------------------------ */

function blockKeyFor(name: string) {
  const normalized = normalizeBetName(name);
  return `mp:nameBlock:${normalized || name.trim().toLowerCase()}`;
}

function readBlocked(name: string): boolean {
  try {
    return window.localStorage.getItem(blockKeyFor(name)) === "1";
  } catch {
    return false;
  }
}

/** Permanent blockering av ett lag/en spelare (sparas lokalt, ingen TTL). */
export function useNameBlock(name: string) {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);

  const blocked = useSyncExternalStore(
    subscribe,
    () => (hydrated ? readBlocked(name) : false),
    () => false,
  );

  const toggle = useCallback(() => {
    try {
      if (readBlocked(name)) window.localStorage.removeItem(blockKeyFor(name));
      else window.localStorage.setItem(blockKeyFor(name), "1");
    } catch {
      /* ignore */
    }
    emit();
  }, [name]);

  return { blocked, toggle };
}

const BLOCK_CLASS =
  "rounded bg-red-500/20 px-1 font-semibold !text-red-400 [&_*]:!text-red-400 ring-1 ring-red-500/60";
const MARK_CLASS = "rounded bg-sky-500/15 px-1 text-sky-300 ring-1 ring-sky-400/50";

/** Röd text-stil som vinner över inline-färger (t.ex. förlust-/vinstglöd). */
export const BLOCKED_TEXT_STYLE: React.CSSProperties = {
  color: "rgb(248 113 113)",
  textShadow: "none",
  WebkitTextFillColor: "rgb(248 113 113)",
};

/** Namn som blir rött överallt när laget/spelaren är blockerad. */
export function BlockedName({ name, className = "" }: { name: string; className?: string }) {
  const { blocked } = useNameBlock(name);
  return (
    <span
      className={className}
      style={blocked ? BLOCKED_TEXT_STYLE : undefined}
      title={blocked ? `${name} är blockerad` : undefined}
    >
      {name}
    </span>
  );
}

/** Highlight-klasser för ett markerat/blockerat namn (rött vinner). */
export function useNameMarkClass(name: string) {
  const { marked } = useNameMark(name);
  const { blocked } = useNameBlock(name);
  return blocked ? BLOCK_CLASS : marked ? MARK_CLASS : "";
}

/** Omsluter valfritt innehåll och lyser blått/rött när namnet är markerat. */
export function MarkedText({
  name,
  className = "",
  children,
}: {
  name: string;
  className?: string;
  children: React.ReactNode;
}) {
  const mark = useNameMarkClass(name);
  return (
    <span className={`relative inline-flex min-w-0 items-center gap-1.5 ${className} ${mark}`}>
      <span className="min-w-0">{children}</span>
    </span>
  );
}

/** Liten färgknapp som markerar enbart namnet den står bredvid. */
export function NameColorButton({
  name,
  className = "",
}: {
  name: string;
  className?: string;
}) {
  const { marked, toggle } = useNameMark(name);
  return (
    <Button
      size="icon"
      variant="ghost"
      className={`h-9 w-9 shrink-0 transition ${marked ? "text-sky-400" : "text-muted-foreground hover:text-sky-400"} ${className}`}
      title={marked ? `Ta bort markering på ${name}` : `Markera ${name}`}
      aria-label={marked ? `Ta bort markering på ${name}` : `Markera ${name}`}
      onClick={(ev) => {
        ev.stopPropagation();
        toggle();
      }}
    >
      <Palette className="h-5 w-5" />
    </Button>
  );
}

/** Knapp som blockerar ett lag/en spelare — namnet lyser rött överallt. */
export function NameBlockButton({
  name,
  className = "",
}: {
  name: string;
  className?: string;
}) {
  const { blocked, toggle } = useNameBlock(name);
  return (
    <Button
      size="icon"
      variant="ghost"
      className={`h-9 w-9 shrink-0 transition ${blocked ? "text-red-400" : "text-muted-foreground hover:text-red-400"} ${className}`}
      title={blocked ? `Avblockera ${name}` : `Blockera ${name}`}
      aria-label={blocked ? `Avblockera ${name}` : `Blockera ${name}`}
      onClick={(ev) => {
        ev.stopPropagation();
        toggle();
      }}
    >
      <Ban className="h-5 w-5" />
    </Button>
  );
}

/**
 * Omsluter ett namn så att det lyser blått/rött när namnet är markerat,
 * och lägger färg- och blockeringsknappen bredvid.
 */
export function MarkableName({ name, children }: { name: string; children: React.ReactNode }) {
  const { marked, toggle } = useNameMark(name);
  const { blocked } = useNameBlock(name);
  return (
    <>
      <span
        className={`relative min-w-0 flex-1 rounded ${blocked ? BLOCK_CLASS : marked ? "bg-sky-500/15 px-1 ring-1 ring-sky-400/50" : ""}`}
      >
        {children}
      </span>
      <Button
        size="icon"
        variant="ghost"
        className={`h-9 w-9 shrink-0 transition ${marked ? "text-sky-400" : "text-muted-foreground hover:text-sky-400"}`}
        title={marked ? `Ta bort markering på ${name}` : `Markera ${name}`}
        aria-label={marked ? `Ta bort markering på ${name}` : `Markera ${name}`}
        onClick={(ev) => {
          ev.stopPropagation();
          toggle();
        }}
      >
        <Palette className="h-5 w-5" />
      </Button>
      <NameBlockButton name={name} />
    </>
  );
}

