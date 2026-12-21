import { useEffect, useRef, useState, useCallback } from "react";
import { Instagram, Ban, Link2 } from "lucide-react";
import { toast } from "sonner";
import { fetchActivity } from "@/lib/instagram-activity-client";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  getInstagramOverride,
  setInstagramOverride,
  clearInstagramOverride,
  parseInstagramHandle,
} from "@/lib/instagram-override";

const LONG_PRESS_MS = 600;



/** Normalisera ett lag-/spelarnamn till en stabil localStorage-nyckel.
 *  Nyckeln är oberoende av match, så blockeringen följer laget över tid. */
export function makeInstagramBlockKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Migrera gamla per-match-nycklar till nya per-lag-nycklar. */
function migrateOldBlocks() {
  if (typeof window === "undefined") return;
  try {
    const flag = "mp:ig-block:migrated-v2";
    if (window.localStorage.getItem(flag) === "1") return;
    const prefix = "mp:ig-block:";
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith(prefix) || key === flag) continue;
      if (window.localStorage.getItem(key) !== "1") continue;
      const suffix = key.slice(prefix.length);
      const colonIndex = suffix.lastIndexOf(":");
      const name = colonIndex >= 0 ? suffix.slice(colonIndex + 1) : suffix;
      if (!name) continue;
      const newKey = `${prefix}${makeInstagramBlockKey(name)}`;
      window.localStorage.setItem(newKey, "1");
    }
    window.localStorage.setItem(flag, "1");
  } catch {
    /* ignore */
  }
}

migrateOldBlocks();

type LongPressInstagramButtonProps = {
  /** Stabil identifierare för det som blockeras (t.ex. lag-/spelarnamn). */
  subject: string;
  title?: string;
  ariaLabel?: string;
  onClick: () => void;
  size?: "sm" | "md";
  stopPropagation?: boolean;
};

export function LongPressInstagramButton({
  subject,
  title,
  ariaLabel,
  onClick,
  size = "md",
  stopPropagation = false,
}: LongPressInstagramButtonProps) {
  const storageKey = makeInstagramBlockKey(subject);
  const [blocked, setBlocked] = useState(false);
  const [pressing, setPressing] = useState(false);
  const [hasNew, setHasNew] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [linkInput, setLinkInput] = useState("");
  const [savedHandle, setSavedHandle] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);
  const longPressedRef = useRef(false);

  useEffect(() => {
    try {
      setBlocked(window.localStorage.getItem(`mp:ig-block:${storageKey}`) === "1");
    } catch {
      setBlocked(false);
    }
    setSavedHandle(getInstagramOverride(subject));
  }, [storageKey, subject]);

  const markSeen = useCallback(() => {
    try {
      window.localStorage.setItem(`mp:ig-seen:${storageKey}`, String(Date.now()));
      window.localStorage.removeItem(`mp:ig-new:${storageKey}`);
    } catch {
      /* ignore */
    }
    setHasNew(false);
  }, [storageKey]);

  // Lila ring visas bara när Instagram uttryckligen rapporterar en aktiv story.
  // Tidigare tändes den även efter 24 timmar eller av senaste profilaktivitet,
  // vilket gav falska markeringar när kontot inte hade publicerat något.
  useEffect(() => {
    if (blocked) {
      setHasNew(false);
      return;
    }
    let cancelled = false;
    const check = () => {
      void fetchActivity(subject).then((res) => {
        if (cancelled) return;
        setHasNew(res.hasStory === true);
      });
    };
    const t = window.setTimeout(check, 400 + Math.random() * 800);
    const interval = window.setInterval(check, 5 * 60 * 1000);
    return () => {
      cancelled = true;
      clearTimeout(t);
      clearInterval(interval);
    };
  }, [subject, storageKey, blocked]);


  const start = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      longPressedRef.current = false;
      setPressing(true);
      timerRef.current = window.setTimeout(() => {
        longPressedRef.current = true;
        setPressing(false);
        setLinkInput(getInstagramOverride(subject) ?? "");
        setMenuOpen(true);
        if (typeof navigator !== "undefined" && "vibrate" in navigator) {
          try {
            navigator.vibrate(40);
          } catch {
            /* ignore */
          }
        }
      }, LONG_PRESS_MS);
    },
    [subject],
  );

  const end = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setPressing(false);
  }, []);

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (longPressedRef.current) {
      e.preventDefault();
      if (stopPropagation) e.stopPropagation();
      longPressedRef.current = false;
      return;
    }
    if (blocked) {
      e.preventDefault();
      if (stopPropagation) e.stopPropagation();
      return;
    }
    if (stopPropagation) e.stopPropagation();

    markSeen();
    onClick();
  };

  const dims = size === "sm" ? "h-8 w-8" : "h-11 w-11";
  const icon = size === "sm" ? "h-4 w-4" : "h-6 w-6";
  const glow = !blocked && hasNew;

  const saveLink = () => {
    const handle = parseInstagramHandle(linkInput);
    if (!handle) {
      toast.error("Ogiltig länk – klistra in t.ex. instagram.com/kontonamn");
      return;
    }
    setInstagramOverride(subject, handle);
    setSavedHandle(handle);
    setMenuOpen(false);
    toast.success(`Instagram kopplat till @${handle}`, { duration: 2000 });
  };

  const removeLink = () => {
    clearInstagramOverride(subject);
    setSavedHandle(null);
    setLinkInput("");
    toast.info("Egen länk borttagen", { duration: 1500 });
  };

  return (
    <>
    <button
      type="button"
      title={
        blocked
          ? "Instagram blockerad – håll in för att aktivera"
          : glow
            ? "Nytt på Instagram"
            : (title ?? "Öppna Instagram")
      }
      aria-label={
        blocked
          ? "Instagram blockerad – håll in för att aktivera"
          : glow
            ? "Nytt på Instagram – öppna kontot"
            : (ariaLabel ?? "Öppna Instagram")
      }
      onPointerDown={start}
      onPointerUp={end}
      onPointerLeave={end}
      onPointerCancel={end}
      onContextMenu={(e) => e.preventDefault()}
      onClick={handleClick}
      style={{
        touchAction: "manipulation",
        ...(glow
          ? {
              borderColor: "transparent",
              backgroundImage:
                "linear-gradient(hsl(var(--background)), hsl(var(--background))), linear-gradient(135deg, #a855f7, #d946ef, #8b5cf6)",
              backgroundOrigin: "border-box",
              backgroundClip: "padding-box, border-box",
              boxShadow: "0 0 10px 1px rgba(168,85,247,0.55)",
            }
          : null),
      }}
      className={`relative inline-flex items-center justify-center overflow-hidden rounded-full bg-background/60 ${dims} transition select-none ${glow ? "border-2 text-fuchsia-300" : "border border-border/60"} ${pressing ? "scale-90" : ""} ${blocked ? "cursor-not-allowed opacity-40 grayscale" : "hover:bg-primary/10 hover:text-primary"}`}
    >

      <Instagram className={icon} />
      {blocked && <Ban className={`absolute ${icon} text-rose-400`} />}
      {!blocked && savedHandle && (
        <span className="pointer-events-none absolute -right-0.5 -top-0.5 rounded-full bg-background">
          <Link2 className="h-2.5 w-2.5 text-primary" />
        </span>
      )}
      <span
        className={`pointer-events-none absolute bottom-0 left-0 h-0.5 bg-pink-400 transition-[width] ease-linear ${pressing ? "w-full" : "w-0"}`}
        style={{ transitionDuration: pressing ? `${LONG_PRESS_MS}ms` : "150ms" }}
      />
    </button>

    <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="break-words">Instagram – {subject}</DialogTitle>
          <DialogDescription>
            Klistra in rätt profillänk om knappen öppnar fel konto.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Input
            autoFocus
            value={linkInput}
            onChange={(e) => setLinkInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") saveLink();
            }}
            placeholder="instagram.com/kontonamn eller @kontonamn"
          />
          {savedHandle && (
            <p className="text-xs text-muted-foreground">
              Sparad länk: @{savedHandle}
            </p>
          )}
        </div>
        <DialogFooter className="flex-col gap-2 sm:flex-row sm:justify-between">
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const next = !blocked;
                try {
                  window.localStorage.setItem(`mp:ig-block:${storageKey}`, next ? "1" : "0");
                } catch {
                  /* ignore */
                }
                setBlocked(next);
                setMenuOpen(false);
                toast.info(next ? "Instagram-knappen blockerad" : "Instagram-knappen aktiverad", {
                  duration: 1500,
                });
              }}
            >
              {blocked ? "Aktivera knapp" : "Blockera knapp"}
            </Button>
            {savedHandle && (
              <Button type="button" variant="ghost" size="sm" onClick={removeLink}>
                Ta bort länk
              </Button>
            )}
          </div>
          <Button type="button" size="sm" onClick={saveLink}>
            Spara länk
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  );
}
