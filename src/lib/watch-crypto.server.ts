/**
 * Server-side encryption at rest for watchlist names.
 *
 * The name of the person/team a user follows is considered private, so it is
 * never stored in clear text in the database. Rows keep an AES-GCM ciphertext
 * (prefixed with `enc1:`) and only the app's server code — which holds
 * ENCRYPTION_KEY — can turn it back into a readable name.
 */

const PREFIX = "enc1:";

let keyPromise: Promise<CryptoKey | null> | null = null;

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

async function getKey(): Promise<CryptoKey | null> {
  // Cacha aldrig ett misslyckande: env-variabler injiceras vid anropstillfället,
  // så en tidig körning utan nyckel får inte permanent slå av krypteringen.
  if (!keyPromise) {
    const secret = process.env["ENCRYPTION_KEY"];
    if (!secret) return null;
    keyPromise = (async () => {
      const digest = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(`watchlist-name:${secret}`) as BufferSource,
      );
      return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
    })().catch(() => null);
  }
  const key = await keyPromise;
  if (!key) keyPromise = null;
  return key;
}

/** Deterministisk, icke-läsbar nyckel för cache-uppslag. */
export async function hashToken(namespace: string, value: string): Promise<string> {
  const salt = process.env["ENCRYPTION_KEY"] ?? "";
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${namespace}|${salt}|${value}`) as BufferSource,
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

const DET_PREFIX = "encd1:";

export function isEncryptedName(value: string | null | undefined): boolean {
  return (
    typeof value === "string" && (value.startsWith(PREFIX) || value.startsWith(DET_PREFIX))
  );
}

/**
 * Deterministisk kryptering (SIV-liknande): IV härleds från värdet självt, så
 * samma klartext ger alltid samma ciphertext. Krävs för kolumner som används
 * som unik nyckel (t.ex. `event_external_id`) men som inte får vara läsbara.
 */
export async function encryptDeterministic(
  namespace: string,
  value: string,
): Promise<string> {
  if (isEncryptedName(value)) return value;
  const key = await getKey();
  if (!key) return value;
  const secret = process.env["ENCRYPTION_KEY"] ?? "";
  const digest = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(`${namespace}|${secret}|${value}`) as BufferSource,
    ),
  );
  const iv = digest.slice(0, 12);
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: iv as BufferSource },
      key,
      new TextEncoder().encode(value) as BufferSource,
    ),
  );
  const packed = new Uint8Array(iv.length + cipher.length);
  packed.set(iv, 0);
  packed.set(cipher, iv.length);
  return DET_PREFIX + toBase64(packed);
}


/** Encrypt a name for storage. Falls back to clear text if no key is set. */
export async function encryptName(name: string): Promise<string> {
  if (isEncryptedName(name)) return name;
  const key = await getKey();
  if (!key) return name;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: iv as BufferSource },
      key,
      new TextEncoder().encode(name) as BufferSource,
    ),
  );
  const packed = new Uint8Array(iv.length + cipher.length);
  packed.set(iv, 0);
  packed.set(cipher, iv.length);
  return PREFIX + toBase64(packed);
}

/** Decrypt a stored name. Clear-text legacy values pass through unchanged. */
export async function decryptName(value: string | null | undefined): Promise<string> {
  if (!value) return "";
  if (!isEncryptedName(value)) return value;
  const key = await getKey();
  if (!key) return "";
  try {
    const packed = fromBase64(
      value.slice(value.startsWith(DET_PREFIX) ? DET_PREFIX.length : PREFIX.length),
    );

    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: packed.slice(0, 12) as BufferSource },
      key,
      packed.slice(12) as BufferSource,
    );
    return new TextDecoder().decode(plain);
  } catch {
    return "";
  }
}

/** Encrypt an optional text column (null/empty passes through). */
export async function encryptField(
  value: string | null | undefined,
): Promise<string | null> {
  if (value === null || value === undefined || value === "") return value ?? null;
  return encryptName(value);
}

/** Decrypt an optional text column. Unreadable ciphertext becomes null. */
export async function decryptField(
  value: string | null | undefined,
): Promise<string | null> {
  if (value === null || value === undefined || value === "") return value ?? null;
  if (!isEncryptedName(value)) return value;
  const plain = await decryptName(value);
  return plain === "" ? null : plain;
}

/**
 * Spelval (home/away) i `bet_result` krypteras i vila. Klartextvärden från
 * äldre rader passerar vid läsning tills migreringen hunnit skriva om dem.
 */
export async function encryptSide(
  value: string | null | undefined,
): Promise<string | null> {
  return encryptField(value);
}

export async function decryptSide(
  value: string | null | undefined,
): Promise<"home" | "away" | null> {
  if (value === null || value === undefined || value === "") return null;
  const plain = await decryptField(value);
  return plain === "home" || plain === "away" ? plain : null;
}

export type BetOutcome = "win" | "loss" | "void" | "pending";

/**
 * Utfallet (vinst/förlust/void) lagras krypterat i `bet_result.outcome_enc`.
 * Den läsbara enum-kolumnen hålls alltid på "pending" — i stället säger
 * bool-flaggan `settled` om bettet är avräknat, vilket cron-svepet behöver.
 */
export async function encryptOutcome(
  value: BetOutcome | null | undefined,
): Promise<string | null> {
  return encryptField(value ?? null);
}

export async function decryptOutcome(
  value: string | null | undefined,
  fallback: BetOutcome = "pending",
): Promise<BetOutcome> {
  const plain = await decryptField(value);
  return plain === "win" || plain === "loss" || plain === "void" || plain === "pending"
    ? plain
    : fallback;
}

/**
 * Columns on `watchlist` that can identify who/what a user follows.
 * They are all stored as `enc1:` ciphertext and only decrypted server-side.
 */
export const WATCH_SECRET_FIELDS = [
  "external_id",
  "sport",
  "league",
  "country",
  "thumb_url",
  "source_url",
  "timezone",
] as const;

/** Encrypt every secret watchlist column present on the given object. */
export async function encryptWatchFields<T extends Record<string, unknown>>(
  row: T,
): Promise<T> {
  const out: Record<string, unknown> = { ...row };
  if (typeof out.name === "string") out.name = await encryptName(out.name);
  for (const field of WATCH_SECRET_FIELDS) {
    if (field in out) out[field] = await encryptField(out[field] as string | null);
  }
  return out as T;
}

/** Decrypt name + all secret columns on a watchlist row. */
export async function decryptWatchRow<T extends Record<string, unknown>>(row: T): Promise<T> {
  const out: Record<string, unknown> = { ...row };
  if (typeof out.name === "string") out.name = (await decryptName(out.name)) || out.name;
  for (const field of WATCH_SECRET_FIELDS) {
    if (field in out) {
      const original = out[field] as string | null | undefined;
      const plain = await decryptField(original);
      // Never blank out a value we simply failed to read.
      out[field] = plain ?? (isEncryptedName(original) ? null : (original ?? null));
    }
  }
  return out as T;
}

/** Decrypt the `name` field (and other secret columns) on watchlist rows. */
export async function decryptWatchNames<T extends { name: string }>(rows: T[]): Promise<T[]> {
  if (!rows.length) return rows;
  return Promise.all(rows.map((row) => decryptWatchRow(row as unknown as Record<string, unknown>) as Promise<T>));
}


/** Short, non-identifying label for server logs. */
export function maskName(value: string | null | undefined): string {
  if (!value) return "—";
  return `${value.slice(0, 1)}***`;
}
