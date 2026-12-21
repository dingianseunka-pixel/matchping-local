/**
 * Client-side encryption of personal bet data.
 *
 * The key is derived in the browser from the site-gate password (PBKDF2) and
 * never leaves the device. The backend only ever stores the AES-GCM ciphertext
 * in `bet_result.enc`, so stake, payout, note, picked winner, favourite and
 * outcome are unreadable in the database.
 */

const KEY_STORAGE = "mp-bet-key-v1";

export type SecretBetFields = {
  outcome: "win" | "loss" | "void" | "pending";
  stake: number | null;
  payout: number | null;
  note: string | null;
  pick_side: "home" | "away" | null;
  favorite_side: "home" | "away" | null;
  pick_side_2?: "home" | "away" | null;
  favorite_side_2?: "home" | "away" | null;
  pick_side_3?: "home" | "away" | null;
  favorite_side_3?: "home" | "away" | null;
};

let cachedKey: CryptoKey | null = null;

function isBrowser() {
  return typeof window !== "undefined" && typeof window.crypto?.subtle !== "undefined";
}

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function fromBase64(value: string): Uint8Array {
  const bin = atob(value);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function importRawKey(raw: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", raw as BufferSource, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}

/** Derive the key from the gate password + server-provided salt and cache it. */
export async function deriveAndStoreKey(password: string, saltHex: string): Promise<void> {
  if (!isBrowser() || !saltHex) return;
  const salt = new Uint8Array(
    (saltHex.match(/.{1,2}/g) ?? []).map((h) => parseInt(h, 16)),
  );
  const base = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password) as BufferSource,
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: salt as BufferSource, iterations: 200_000, hash: "SHA-256" },
    base,
    256,
  );
  const raw = new Uint8Array(bits);
  try {
    localStorage.setItem(KEY_STORAGE, toBase64(raw));
  } catch {
    /* storage unavailable — key stays in memory for this session */
  }
  cachedKey = await importRawKey(raw);
}

export function hasKey(): boolean {
  if (cachedKey) return true;
  if (!isBrowser()) return false;
  try {
    return Boolean(localStorage.getItem(KEY_STORAGE));
  } catch {
    return false;
  }
}

export function clearKey(): void {
  cachedKey = null;
  if (!isBrowser()) return;
  try {
    localStorage.removeItem(KEY_STORAGE);
    // Utan nyckel får ingen krypterad rankningskopia ligga kvar på enheten.
    localStorage.removeItem("mp-rank-cache-v1");
  } catch {
    /* ignore */
  }
}

async function getKey(): Promise<CryptoKey | null> {
  if (cachedKey) return cachedKey;
  if (!isBrowser()) return null;
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(KEY_STORAGE);
  } catch {
    stored = null;
  }
  if (!stored) return null;
  try {
    cachedKey = await importRawKey(fromBase64(stored));
    return cachedKey;
  } catch {
    return null;
  }
}

/** Encrypt the personal fields. Returns null when no key is available. */
export async function encryptSecret(fields: SecretBetFields): Promise<string | null> {
  const key = await getKey();
  if (!key) return null;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new TextEncoder().encode(JSON.stringify(fields));
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv as BufferSource }, key, data as BufferSource),
  );
  const packed = new Uint8Array(iv.length + cipher.length);
  packed.set(iv, 0);
  packed.set(cipher, iv.length);
  return toBase64(packed);
}

/**
 * Generisk kryptering av godtycklig JSON med samma enhetsnyckel.
 * Används bl.a. för den lokala rankningscachen så att inget läsbart
 * vinst-/förlustunderlag ligger kvar utanför det inloggade kontot.
 */
export async function encryptJson(value: unknown): Promise<string | null> {
  const key = await getKey();
  if (!key) return null;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new TextEncoder().encode(JSON.stringify(value));
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv as BufferSource }, key, data as BufferSource),
  );
  const packed = new Uint8Array(iv.length + cipher.length);
  packed.set(iv, 0);
  packed.set(cipher, iv.length);
  return toBase64(packed);
}

export async function decryptJson<T>(enc: string): Promise<T | null> {
  const key = await getKey();
  if (!key) return null;
  try {
    const packed = fromBase64(enc);
    const iv = packed.slice(0, 12);
    const cipher = packed.slice(12);
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: iv as BufferSource },
      key,
      cipher as BufferSource,
    );
    return JSON.parse(new TextDecoder().decode(plain)) as T;
  } catch {
    return null;
  }
}

async function decryptSecret(enc: string): Promise<Partial<SecretBetFields> | null> {
  const key = await getKey();
  if (!key) return null;
  try {
    const packed = fromBase64(enc);
    const iv = packed.slice(0, 12);
    const cipher = packed.slice(12);
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: iv as BufferSource },
      key,
      cipher as BufferSource,
    );
    return JSON.parse(new TextDecoder().decode(plain)) as Partial<SecretBetFields>;
  } catch {
    return null;
  }
}

type EncryptedRow = { enc?: string | null } & Record<string, unknown>;

/** Merge decrypted personal fields back onto rows loaded from the backend. */
export async function decryptBetRows<T extends EncryptedRow>(rows: T[]): Promise<T[]> {
  if (!rows.length) return rows;
  return Promise.all(
    rows.map(async (row) => {
      if (!row.enc) return row;
      const secret = await decryptSecret(row.enc);
      if (!secret) return row;
      // Behåll kolumnvärdet när blobben saknar fältet — vinnare/favorit
      // ska aldrig nollas av en ofullständig eller äldre krypterad blobb.
      const merged: Record<string, unknown> = { ...row };
      for (const [k, v] of Object.entries(secret)) {
        // Bakgrundsavräkningen skriver bara kolumnen `outcome`. Ett avgjort
        // kolumnvärde är därför alltid sanningen även om en äldre krypterad
        // kopia fortfarande säger pending/void.
        if (k === "outcome") {
          const column = merged[k];
          if (column === "win" || column === "loss" || column === "void") continue;
        }
        if (v === undefined || v === null) {
          if (merged[k] === undefined || merged[k] === null) merged[k] = v ?? null;
          continue;
        }
        merged[k] = v;
      }

      return merged as T;
    }),
  );
}

