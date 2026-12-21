import { X } from "lucide-react";

/**
 * Litet kryss inuti en markerings-chip som rensar hela den markeringsgruppen.
 * Renderas som en span (chippen är redan en knapp).
 */
export function ClearMarkX({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <span
      role="button"
      tabIndex={0}
      title={`Rensa ${label}`}
      aria-label={`Rensa ${label}`}
      onClick={(event) => {
        event.stopPropagation();
        onClear();
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          event.stopPropagation();
          onClear();
        }
      }}
      className="ml-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full align-middle text-muted-foreground transition hover:bg-destructive/20 hover:text-destructive"
    >
      <X className="h-3 w-3" />
    </span>
  );
}
