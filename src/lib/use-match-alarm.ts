import { useEffect, useRef } from "react";
import { toast } from "sonner";

/**
 * Ljudpåminnelse ("ringklockan") för kommande matcher.
 *
 * Larmet ligger exakt lika många timmar innan matchstart som inställningen
 * "Standard: timmar innan match" i Inställningar. Varje match ringer bara en
 * gång – kvitterade larm sparas lokalt så att en omladdning inte upprepar dem.
 */

export const ALARM_ENABLED_KEY = "mp:alarmSound";
const FIRED_KEY = "mp:alarmFired";

export function alarmEnabled(): boolean {
  try {
    return localStorage.getItem(ALARM_ENABLED_KEY) !== "0";
  } catch {
    return true;
  }
}

export function setAlarmEnabled(on: boolean) {
  try {
    localStorage.setItem(ALARM_ENABLED_KEY, on ? "1" : "0");
  } catch {
    /* ignorera */
  }
}

function loadFired(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(FIRED_KEY) || "{}") as Record<string, number>;
  } catch {
    return {};
  }
}

function saveFired(map: Record<string, number>) {
  try {
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const cleaned = Object.fromEntries(Object.entries(map).filter(([, t]) => t > cutoff));
    localStorage.setItem(FIRED_KEY, JSON.stringify(cleaned));
  } catch {
    /* ignorera */
  }
}

/** Kort klockliknande signal via WebAudio – kräver ingen ljudfil. */
export function playAlarmSound() {
  try {
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const start = ctx.currentTime;
    [0, 0.35, 0.7].forEach((offset) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(1046, start + offset);
      osc.frequency.setValueAtTime(1568, start + offset + 0.1);
      gain.gain.setValueAtTime(0.0001, start + offset);
      gain.gain.exponentialRampToValueAtTime(0.35, start + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + 0.3);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start + offset);
      osc.stop(start + offset + 0.32);
    });
    setTimeout(() => void ctx.close().catch(() => {}), 1600);
  } catch {
    /* ljud kan blockeras av webbläsaren */
  }
}

export type AlarmItem = { id: string; name: string; at: number };

export function useMatchAlarm(items: AlarmItem[], leadHours: number, enabled = true) {
  const timers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const key = items
    .map((i) => `${i.id}@${i.at}`)
    .sort()
    .join("|");

  useEffect(() => {
    const map = timers.current;
    map.forEach((t) => clearTimeout(t));
    map.clear();
    if (!enabled) return;

    const lead = Math.max(0, leadHours) * 60 * 60 * 1000;
    const fired = loadFired();

    const fire = (item: AlarmItem) => {
      const k = `${item.id}:${item.at}`;
      if (fired[k]) return;
      fired[k] = Date.now();
      saveFired(fired);
      playAlarmSound();
      toast(`🔔 Snart matchdags: ${item.name}`, {
        description: new Date(item.at).toLocaleString("sv-SE", {
          weekday: "short",
          hour: "2-digit",
          minute: "2-digit",
        }),
        duration: 15000,
      });
    };

    for (const item of items) {
      const k = `${item.id}:${item.at}`;
      if (fired[k]) continue;
      const at = item.at - lead;
      const delay = at - Date.now();
      // Missade larm inom en timme ringer direkt vid sidladdning.
      if (delay <= 0) {
        if (delay > -60 * 60 * 1000 && item.at > Date.now()) fire(item);
        continue;
      }
      if (delay > 24 * 60 * 60 * 1000) continue;
      map.set(
        k,
        setTimeout(() => {
          map.delete(k);
          fire(item);
        }, delay),
      );
    }

    return () => {
      map.forEach((t) => clearTimeout(t));
      map.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, leadHours, enabled]);
}
