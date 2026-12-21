/**
 * Visningsnamn för bevakningar.
 *
 * Namnen ligger krypterade i databasen. Om servern av någon anledning inte kan
 * läsa tillbaka ett namn ska kortet aldrig visa rå ciphertext ("enc1:…").
 * Då används ett läsbart reservnamn – och användaren kan skriva in rätt namn
 * själv. Det egna namnet sparas ENDAST lokalt i webbläsaren, aldrig i databasen,
 * så krypteringen påverkas inte.
 */

const STORE_KEY = "matchping:name-overrides-v1";

export type NameOverrides = Record<string, string>;

export function isUnreadableName(value: string | null | undefined): boolean {
  return typeof value === "string" && value.startsWith("enc1:");
}

export function loadNameOverrides(): NameOverrides {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) ?? "{}");
    return raw && typeof raw === "object" ? (raw as NameOverrides) : {};
  } catch {
    return {};
  }
}

export function persistNameOverrides(overrides: NameOverrides) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(overrides));
  } catch {
    /* ignorera */
  }
}

function fallbackName(watch: {
  entity_type?: string | null;
  league?: string | null;
  country?: string | null;
}): string {
  const label =
    watch.entity_type === "league"
      ? watch.league
      : watch.league
        ? `${watch.league}${watch.country ? ` (${watch.country})` : ""}`
        : watch.country;
  return label || "Namnlös bevakning";
}

/** Returnerar namnet som ska visas för en bevakning. */
export function displayName<
  T extends { id: string; name: string; entity_type?: string | null; league?: string | null; country?: string | null },
>(watch: T, overrides: NameOverrides): string {
  const custom = overrides[watch.id]?.trim();
  if (custom) return custom;
  return isUnreadableName(watch.name) ? fallbackName(watch) : watch.name;
}

/** Byter ut `name` på varje rad mot dess visningsnamn. */
export function withDisplayNames<
  T extends { id: string; name: string; entity_type?: string | null; league?: string | null; country?: string | null },
>(watches: T[], overrides: NameOverrides): T[] {
  return watches.map((watch) => {
    const name = displayName(watch, overrides);
    return name === watch.name ? watch : { ...watch, name };
  });
}
