import { useState, type CSSProperties } from "react";
import { Copy, CopyCheck } from "lucide-react";
import { toast } from "sonner";
import { BLOCKED_TEXT_STYLE, useNameBlock } from "@/components/name-color-button";

export function CopyableName({
  name,
  className,
  iconClassName,
  showIcon = "hover",
  nameStyle,
}: {
  name: string;
  className?: string;
  iconClassName?: string;
  showIcon?: "always" | "hover";
  nameStyle?: CSSProperties;
}) {
  const [copied, setCopied] = useState(false);
  const { blocked } = useNameBlock(name);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(name);
      setCopied(true);
      toast.success(`Kopierade "${name}"`);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Kunde inte kopiera namnet");
    }
  };
  return (
    <button
      type="button"
      onClick={(ev) => {
        ev.stopPropagation();
        void copy();
      }}
      className={`group inline-flex max-w-full min-w-0 items-center gap-1 rounded px-1 text-left transition hover:bg-primary/10 ${className ?? ""}`}
      title="Kopiera namn"
      aria-label={`Kopiera ${name}`}
    >
      <span
        className="break-words leading-tight"
        style={blocked ? { ...nameStyle, ...BLOCKED_TEXT_STYLE } : nameStyle}
      >
        {name}
      </span>
      {copied ? (
        <CopyCheck className={`h-4 w-4 shrink-0 text-emerald-400 ${iconClassName ?? ""}`} />
      ) : (
        <Copy
          className={`h-4 w-4 shrink-0 text-muted-foreground transition ${
            showIcon === "hover" ? "opacity-0 group-hover:opacity-100" : "opacity-100"
          } ${iconClassName ?? ""}`}
        />
      )}
    </button>
  );
}
