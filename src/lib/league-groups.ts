/**
 * Egna liga-grupper: användaren plockar ihop några ligor från ligamenyn och
 * sparar dem som en grupp. När gruppen är aktiv visas bara matcher från de
 * ligorna. Grupperna sparas lokalt per lista (sport eller "all").
 */
import { useCallback, useEffect, useMemo, useState } from "react";

export type LeagueGroup = {
  id: string;
  name: string;
  leagues: string[];
};

function storageKey(scope: string) {
  return `league-groups-${scope}`;
}

function activeKey(scope: string) {
  return `league-group-active-${scope}`;
}

export function useLeagueGroups(scope: string) {
  const [groups, setGroups] = useState<LeagueGroup[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey(scope));
      setGroups(raw ? (JSON.parse(raw) as LeagueGroup[]) : []);
      setActiveId(localStorage.getItem(activeKey(scope)));
    } catch {
      /* ignore */
    }
  }, [scope]);

  const persist = useCallback(
    (next: LeagueGroup[]) => {
      setGroups(next);
      try {
        localStorage.setItem(storageKey(scope), JSON.stringify(next));
      } catch {
        /* ignore */
      }
    },
    [scope],
  );

  const selectGroup = useCallback(
    (id: string | null) => {
      setActiveId(id);
      try {
        if (id) localStorage.setItem(activeKey(scope), id);
        else localStorage.removeItem(activeKey(scope));
      } catch {
        /* ignore */
      }
    },
    [scope],
  );

  const saveGroup = useCallback(
    (group: { id?: string; name: string; leagues: string[] }) => {
      const id = group.id ?? `g${Date.now().toString(36)}`;
      const next = group.id
        ? groups.map((item) => (item.id === group.id ? { ...item, name: group.name, leagues: group.leagues } : item))
        : [...groups, { id, name: group.name, leagues: group.leagues }];
      persist(next);
      selectGroup(id);
      return id;
    },
    [groups, persist, selectGroup],
  );

  const deleteGroup = useCallback(
    (id: string) => {
      persist(groups.filter((item) => item.id !== id));
      if (activeId === id) selectGroup(null);
    },
    [groups, persist, activeId, selectGroup],
  );

  const activeLeagues = useMemo(() => {
    const group = groups.find((item) => item.id === activeId);
    return group ? new Set(group.leagues) : null;
  }, [groups, activeId]);

  return { groups, activeId, activeLeagues, selectGroup, saveGroup, deleteGroup };
}
