import { useEffect, useState } from "react";
import { ArrowUp } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Flytande knapp som visas när användaren scrollat nedåt och
 * snabbt tar en tillbaka till toppen av sidan.
 */
export function ScrollToTopButton() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const onScroll = () => setVisible(window.scrollY > 400);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  if (!visible) return null;

  return (
    <button
      type="button"
      aria-label="Scrolla till toppen"
      onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
      className={cn(
        "fixed bottom-5 right-5 z-50 grid h-11 w-11 place-items-center rounded-full",
        "bg-primary text-primary-foreground shadow-glow",
        "transition-transform duration-200 hover:scale-110 active:scale-95",
        "animate-in fade-in slide-in-from-bottom-3",
      )}
    >
      <ArrowUp className="h-5 w-5" />
    </button>
  );
}
