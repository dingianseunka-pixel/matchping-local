import { useCallback, useEffect, useMemo, useState } from "react";
import { leagueHighlightMatches, sportIdentityMatches } from "@/lib/league-identity";

export type CardSettings = {
  /** Dölj Instagram-knapparna vid matcherna i kortet. */
  hideMatchInstagram: boolean;
  /** Visa bara en Bett-knapp per match i stället för en vid vardera lag. */
  singleBetButton: boolean;
  /** Visa Instagram-knappen i kortets knapprad (även för spelare/lag). */
  showRowInstagram: boolean;
  /** Dölj färgknapparna vid lagnamnen i kommande match. */
  hideNameColorButtons: boolean;
  /** Visa alla lag/spelare som tillhör detta ligakort med blå text. */
  highlightLeagueMembers: boolean;
};

const DEFAULTS: CardSettings = {
  hideMatchInstagram: false,
  singleBetButton: false,
  showRowInstagram: false,
  hideNameColorButtons: false,
  highlightLeagueMembers: false,
};


const EVENT = "mp:card-settings";

function keyFor(id: string) {
  return `mp:cardSettings:${id}`;
}

function read(id: string): CardSettings {
  if (typeof window === "undefined") return DEFAULTS;
  try {
    const raw = window.localStorage.getItem(keyFor(id));
    if (!raw) return DEFAULTS;
    return { ...DEFAULTS, ...(JSON.parse(raw) as Partial<CardSettings>) };
  } catch {
    return DEFAULTS;
  }
}

/** Kortspecifika visningsinställningar, sparade lokalt i webbläsaren. */
export function useCardSettings(id: string) {
  const [settings, setSettings] = useState<CardSettings>(DEFAULTS);

  useEffect(() => {
    setSettings(read(id));
    const onChange = (e: Event) => {
      if ((e as CustomEvent<string>).detail === id) setSettings(read(id));
    };
    window.addEventListener(EVENT, onChange);
    return () => window.removeEventListener(EVENT, onChange);
  }, [id]);

  const update = useCallback(
    (patch: Partial<CardSettings>) => {
      const next = { ...read(id), ...patch };
      setSettings(next);
      try {
        window.localStorage.setItem(keyFor(id), JSON.stringify(next));
      } catch {
        /* ignore */
      }
      window.dispatchEvent(new CustomEvent(EVENT, { detail: id }));
    },
    [id],
  );

  return [settings, update] as const;
}

export type LeagueHighlight = {
  league: string;
  sport?: string | null;
};

type LeagueWatch = {
  id: string;
  entity_type?: string | null;
  name?: string | null;
  league?: string | null;
  sport?: string | null;
  bet_only?: boolean | null;
};

/** Aktiverade ligakort, delade direkt mellan Mina bevakningar och sportlistorna. */
export function useLeagueMemberHighlights(watches: readonly LeagueWatch[] | undefined) {
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const refresh = () => setRevision((value) => value + 1);
    window.addEventListener(EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  return useMemo(() => {
    if (typeof window === "undefined") return [] as LeagueHighlight[];
    return (watches ?? [])
      .filter(
        (watch) =>
          watch.entity_type === "league" &&
          watch.bet_only !== true &&
          Boolean(watch.name) &&
          read(watch.id).highlightLeagueMembers,
      )
      .map((watch) => ({
        league: watch.name ?? watch.league ?? "",
        sport: watch.sport,
      }));
  }, [watches, revision]);
}

/** Sant när raden tillhör en liga vars blåa medlemsmarkering är aktiverad. */
export function isLeagueMemberHighlighted(
  league: string | null | undefined,
  sport: string | null | undefined,
  highlights: readonly LeagueHighlight[],
  event?: { home?: string | null; away?: string | null; event_name?: string | null },
) {
  if (!league) return false;
  return highlights.some(
    (highlight) =>
      leagueHighlightMatches(highlight.league, { league, ...event }) &&
      (!highlight.sport || !sport || sportIdentityMatches(highlight.sport, sport)),
  );
}

export const LEAGUE_MEMBER_NAME_CLASS = "text-blue-400";
