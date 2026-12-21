import { useEffect, useMemo, useState } from "react";
import { Layers, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { useLeagueGroups, type LeagueGroup } from "@/lib/league-groups";

type Props = {
  /** Unik nyckel per lista, t.ex. sportens namn eller "all". */
  scope: string;
  /** Tillgängliga ligor med antal rader. */
  leagues: [string, number][];
  /** Anropas när aktiv grupps ligor ändras (null = ingen grupp aktiv). */
  onChange: (leagues: Set<string> | null) => void;
};

/**
 * Låter användaren slå ihop valfria ligor till en grupp och sedan visa
 * enbart matcher från gruppens ligor.
 */
export function LeagueGroupBar({ scope, leagues, onChange }: Props) {
  const { groups, activeId, activeLeagues, selectGroup, saveGroup, deleteGroup } = useLeagueGroups(scope);
  const [editing, setEditing] = useState<LeagueGroup | "new" | null>(null);
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState("");
  const [deleting, setDeleting] = useState<LeagueGroup | null>(null);

  useEffect(() => {
    onChange(activeLeagues);
  }, [activeLeagues, onChange]);

  const openEditor = (group: LeagueGroup | "new") => {
    setEditing(group);
    setName(group === "new" ? "" : group.name);
    setPicked(new Set(group === "new" ? [] : group.leagues));
    setFilter("");
  };

  const options = useMemo(() => {
    const known = new Set(leagues.map(([leagueName]) => leagueName));
    const extra = editing && editing !== "new" ? editing.leagues.filter((item) => !known.has(item)) : [];
    const all: [string, number][] = [...leagues, ...extra.map((item) => [item, 0] as [string, number])];
    const q = filter.trim().toLowerCase();
    return q ? all.filter(([leagueName]) => leagueName.toLowerCase().includes(q)) : all;
  }, [leagues, filter, editing]);

  const save = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      toast.error("Ge gruppen ett namn");
      return;
    }
    if (picked.size === 0) {
      toast.error("Välj minst en liga");
      return;
    }
    saveGroup({ id: editing && editing !== "new" ? editing.id : undefined, name: trimmed, leagues: [...picked] });
    toast.success(`Gruppen "${trimmed}" sparad`);
    setEditing(null);
  };

  return (
    <div>
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Ligagrupper</p>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {groups.map((group) => {
          const active = group.id === activeId;
          return (
            <span
              key={group.id}
              className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs transition ${
                active
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-border bg-surface text-muted-foreground hover:border-primary/60"
              }`}
            >
              <button type="button" onClick={() => selectGroup(active ? null : group.id)} className="inline-flex items-center gap-1">
                <Layers className="h-3 w-3" />
                {group.name} ({group.leagues.length})
              </button>
              <button
                type="button"
                title={`Redigera ${group.name}`}
                aria-label={`Redigera ${group.name}`}
                onClick={() => openEditor(group)}
                className="opacity-60 transition hover:opacity-100"
              >
                <Pencil className="h-3 w-3" />
              </button>
              <button
                type="button"
                title={`Ta bort ${group.name}`}
                aria-label={`Ta bort ${group.name}`}
                onClick={() => setDeleting(group)}
                className="ml-1.5 rounded-full border-l border-border/70 pl-1.5 opacity-60 transition hover:opacity-100 hover:text-destructive"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </span>
          );
        })}
        {activeId && (
          <button
            type="button"
            onClick={() => selectGroup(null)}
            className="inline-flex items-center gap-1 rounded-full border border-border px-3 py-1 text-xs text-muted-foreground transition hover:border-primary/60"
          >
            <X className="h-3 w-3" /> Visa alla ligor
          </button>
        )}
        <Button type="button" size="sm" variant="outline" className="h-7 rounded-full px-3 text-xs" onClick={() => openEditor("new")}>
          <Plus className="mr-1 h-3 w-3" /> Skapa grupp
        </Button>
      </div>

      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-h-[85vh] overflow-hidden">
          <DialogHeader>
            <DialogTitle>{editing && editing !== "new" ? "Redigera ligagrupp" : "Ny ligagrupp"}</DialogTitle>
            <DialogDescription>Välj ligorna som ska ingå. Listan visar då bara matcher från gruppen.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Gruppens namn, t.ex. Toppligor" />
            <Input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Sök liga..." />
            <div className="max-h-[45vh] space-y-1 overflow-y-auto rounded-lg border border-border p-2">
              {options.length === 0 ? (
                <p className="p-2 text-sm text-muted-foreground">Inga ligor hittades.</p>
              ) : (
                options.map(([leagueName, count]) => (
                  <label
                    key={leagueName}
                    className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-surface"
                  >
                    <Checkbox
                      checked={picked.has(leagueName)}
                      onCheckedChange={() =>
                        setPicked((prev) => {
                          const next = new Set(prev);
                          if (next.has(leagueName)) next.delete(leagueName);
                          else next.add(leagueName);
                          return next;
                        })
                      }
                    />
                    <span className="flex-1 break-words">{leagueName}</span>
                    <span className="text-xs text-muted-foreground">{count}</span>
                  </label>
                ))
              )}
            </div>
            <p className="text-xs text-muted-foreground">{picked.size} ligor valda</p>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setEditing(null)}>
              Avbryt
            </Button>
            <Button type="button" onClick={save}>
              Spara grupp
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Ta bort ligagruppen?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting
                ? `Gruppen "${deleting.name}" med ${deleting.leagues.length} ligor tas bort permanent. Detta kan inte ångras.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Avbryt</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (deleting) {
                  deleteGroup(deleting.id);
                  toast.success(`Gruppen "${deleting.name}" togs bort`);
                }
                setDeleting(null);
              }}
            >
              Ja, ta bort gruppen
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
