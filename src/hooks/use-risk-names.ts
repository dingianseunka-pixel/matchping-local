import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { listAllMyBets } from "@/lib/bets.functions";
import { decryptBetRows } from "@/lib/bet-crypto";
import {
  statsByName,
  riskKey,
  isRiskStats,
  lossTitleStyle,
  type BetLike,
} from "@/lib/win-rank";
import type { CSSProperties } from "react";

/**
 * Delad hook som räknar ut vilka lag/spelare som ligger back (fler förluster
 * än vinster) så att namnet kan lysa rött tills vinsterna kommit ikapp.
 */
export function useRiskNames() {
  const betsFn = useServerFn(listAllMyBets);
  const { data } = useQuery({
    queryKey: ["all-bets"],
    queryFn: async () => decryptBetRows((await betsFn()) as never[]),
    staleTime: 60_000,
    gcTime: 60 * 60_000,
    retry: 2,
    placeholderData: (prev) => prev,
  });

  const stats = useMemo(() => statsByName((data ?? []) as BetLike[]), [data]);

  return useMemo(
    () => ({
      stats,
      isRisk: (name?: string | null) =>
        Boolean(name) && isRiskStats(stats.get(riskKey(name!))),
      riskStyle: (name?: string | null): CSSProperties => {
        if (!name) return {};
        const s = stats.get(riskKey(name));
        return isRiskStats(s) ? lossTitleStyle(s!.losses, s!.wins) : {};
      },
    }),
    [stats],
  );
}
