/** Lokala överstyrningar av Instagram-länkar per lag/spelare. */

export function makeInstagramKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const PREFIX = "mp:ig-url:";

/** Plocka ut ett rent användarnamn ur en länk eller @-handle. */
export function parseInstagramHandle(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  let handle = raw;
  const urlMatch = raw.match(/instagram\.com\/([^/?#\s]+)/i);
  if (urlMatch) handle = urlMatch[1];
  handle = handle.replace(/^@/, "").trim();
  if (!/^[A-Za-z0-9._]{1,30}$/.test(handle)) return null;
  return handle;
}

export function getInstagramOverride(name: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(PREFIX + makeInstagramKey(name)) || null;
  } catch {
    return null;
  }
}

export function setInstagramOverride(name: string, handle: string) {
  try {
    window.localStorage.setItem(PREFIX + makeInstagramKey(name), handle);
  } catch {
    /* ignore */
  }
}

export function clearInstagramOverride(name: string) {
  try {
    window.localStorage.removeItem(PREFIX + makeInstagramKey(name));
  } catch {
    /* ignore */
  }
}
