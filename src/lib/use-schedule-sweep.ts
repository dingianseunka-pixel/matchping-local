import { useCallback, useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { sweepMySchedules } from "@/lib/schedule-sweep.functions";
import { waitForQuickSweep } from "@/lib/quick-sweep";

/**
 * Kontinuerlig kontroll av alla bevakade kort. Passet letar upp de kort som
 * saknar kommande match och genomsöker samtliga svenska spelsidor för dem.
 * Hittas nya matcher uppdateras korten direkt.
 */

const INTERVAL_MS = 4 * 60_000;

export function useScheduleSweep() {
  const sweep = useServerFn(sweepMySchedules);
  const qc = useQueryClient();
  const running = useRef(false);

  const run = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      await waitForQuickSweep();
      const result = (await sweep({ data: { maxRefills: 6 } } as never)) as unknown as {
        filled?: number;
        remaining?: number;
      };
      if (result?.filled) {
        qc.invalidateQueries({ queryKey: ["upcoming"] });
        qc.invalidateQueries({ queryKey: ["watch-next-times"] });
      }
      // Finns fler tomma kort kvar: fortsätt snart i stället för att vänta ut
      // hela intervallet, så att inget kort blir stående utan match.
      if (result?.remaining) {
        setTimeout(() => void run(), 20_000);
      }
    } catch {
      /* nästa pass försöker igen */
    } finally {
      running.current = false;
    }
  }, [sweep, qc]);

  useEffect(() => {
    const first = setTimeout(() => void run(), 8_000);
    const timer = setInterval(() => void run(), INTERVAL_MS);
    const onFocus = () => {
      if (document.visibilityState === "visible") void run();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [run]);

  return run;
}
