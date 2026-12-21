import { getInstagramHandle } from "@/lib/instagram.functions";
import { getInstagramOverride } from "@/lib/instagram-override";
import { openPendingTab } from "@/lib/open-tab";

const resolved = new Map<string, string | null>();

function searchUrl(query: string) {
  return `https://www.instagram.com/explore/search/keyword/?q=${encodeURIComponent(query)}`;
}

async function resolveHandle(name: string, hint?: string | null) {
  const key = name.trim().toLowerCase();
  if (resolved.has(key)) return resolved.get(key) ?? null;
  try {
    const res = await getInstagramHandle({ data: { query: name.trim(), hint: hint ?? null } });
    resolved.set(key, res?.handle ?? null);
    return res?.handle ?? null;
  } catch {
    return null;
  }
}

/** Öppnar spelarens Instagram-konto i en ny flik (eller appen på mobil). */
export async function openInstagramFor(name: string, extra?: string | null) {
  const isMobile =
    typeof navigator !== "undefined" && /iphone|ipad|ipod|android/i.test(navigator.userAgent);

  // Manuellt sparad länk går alltid först.
  const override = getInstagramOverride(name);
  if (override) {
    const url = `https://www.instagram.com/${override}/`;
    if (isMobile) {
      window.location.href = url;
    } else {
      openPendingTab().navigate(url);
    }
    return;
  }


  if (isMobile) {
    const handle = await resolveHandle(name, extra);
    window.location.href = handle
      ? `https://www.instagram.com/${handle}/`
      : searchUrl(name);
    return;
  }

  const tab = openPendingTab();
  const handle = await resolveHandle(name, extra);
  tab.navigate(handle ? `https://www.instagram.com/${handle}/` : searchUrl(name));
}
