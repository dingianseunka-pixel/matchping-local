/**
 * Kryptering i vila för sportkatalogen (`sport_roster`).
 *
 * Namn, ligor, undertexter och matchtitlar får aldrig ligga läsbara i
 * databasen. Krypteringen är deterministisk så att upsert på `external_id`
 * fortsätter vara idempotent och exakta jämförelser i databasen fungerar.
 * Tidskolumner (next_event_at, last_seen_at, first_seen_at) hålls läsbara –
 * de behövs för sortering och tidsfilter direkt i databasen.
 */

import { decryptField, encryptDeterministic, isEncryptedName } from "./watch-crypto.server";

const NAMESPACE = "sport-roster";

export const ROSTER_SECRET_FIELDS = ["name", "league", "subtitle", "next_event_name"] as const;

type Row = Record<string, unknown>;

async function encField(value: unknown): Promise<unknown> {
  if (typeof value !== "string" || value === "") return value;
  return encryptDeterministic(NAMESPACE, value);
}

/** Krypterar alla hemliga textfält i en katalograd inför skrivning. */
export async function encryptRosterRow<T extends Row>(row: T): Promise<T> {
  const out: Row = { ...row };
  for (const field of ROSTER_SECRET_FIELDS) {
    if (field in out) out[field] = await encField(out[field]);
  }
  return out as T;
}

export async function encryptRosterRows<T extends Row>(rows: T[]): Promise<T[]> {
  return Promise.all(rows.map((row) => encryptRosterRow(row)));
}

/** Avkodar en katalograd efter läsning. Äldre klartextrader passerar oförändrat. */
export async function decryptRosterRow<T extends Row>(row: T): Promise<T> {
  const out: Row = { ...row };
  for (const field of ROSTER_SECRET_FIELDS) {
    const value = out[field];
    if (typeof value !== "string" || !isEncryptedName(value)) continue;
    const plain = await decryptField(value);
    out[field] = field === "name" ? (plain ?? "") : plain;
  }
  return out as T;
}

export async function decryptRosterRows<T extends Row>(rows: T[]): Promise<T[]> {
  return Promise.all(rows.map((row) => decryptRosterRow(row)));
}
