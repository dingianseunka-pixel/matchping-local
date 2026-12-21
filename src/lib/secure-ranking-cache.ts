/**
 * Krypterad lokal cache för rankningen.
 *
 * Rankningen räknas alltid fram i webbläsaren från redan krypterade bett.
 * Den enda kopian som sparas på enheten ligger AES-GCM-krypterad med samma
 * nyckel som bett-datan, så varken databasen, servern eller någon som läser
 * enhetens lagring kan tyda vinster/förluster utan det inloggade kontot.
 */
import { decryptJson, encryptJson, hasKey } from "@/lib/bet-crypto";

const STORAGE_KEY = "mp-rank-cache-v1";
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

type Envelope = { at: number; enc: string };

function isBrowser() {
  return typeof window !== "undefined";
}

export async function saveRankingCache(rows: unknown): Promise<void> {
  if (!isBrowser()) return;
  try {
    const enc = await encryptJson(rows);
    if (!enc) {
      // Ingen nyckel = spara aldrig något i klartext.
      localStorage.removeItem(STORAGE_KEY);
      return;
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ at: Date.now(), enc } satisfies Envelope));
  } catch {
    /* ignorera lagringsfel */
  }
}

export async function loadRankingCache<T>(): Promise<T | null> {
  if (!isBrowser() || !hasKey()) return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const env = JSON.parse(raw) as Envelope;
    if (!env?.enc || typeof env.at !== "number" || Date.now() - env.at > MAX_AGE_MS) {
      localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return await decryptJson<T>(env.enc);
  } catch {
    return null;
  }
}

export function clearRankingCache(): void {
  if (!isBrowser()) return;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignorera */
  }
}
