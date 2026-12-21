import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const DB_DIR = path.resolve(process.cwd(), "data");
const DB_FILE = path.join(DB_DIR, "matchping-db.json");

export const LOCAL_USER = {
  id: "00000000-0000-0000-0000-000000000001",
  email: "iphone@matchping.local",
  role: "authenticated",
  aud: "authenticated",
  app_metadata: {},
  user_metadata: { display_name: "iPhone" },
  created_at: new Date().toISOString(),
};

type DbStore = Record<string, any[]>;

function loadDb(): DbStore {
  if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true });
  if (!fs.existsSync(DB_FILE)) {
    const initial: DbStore = {
      watchlist: [], bet_result: [], sport_roster: [], match_event_cache: [],
      instagram_handle_cache: [], notification_log: [], calendar_feed: [],
      web_push_subscriptions: [], web_push_deliveries: [], security_audit_log: [], site_gate: [],
      profiles: [{
        id: LOCAL_USER.id, display_name: "iPhone", timezone: "Europe/Stockholm",
        default_notify_hours_before: 2, default_notify_time_local: "09:00",
        created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      }],
      user_roles: [{ id: crypto.randomUUID(), user_id: LOCAL_USER.id, role: "admin", created_at: new Date().toISOString() }],
    };
    fs.writeFileSync(DB_FILE, JSON.stringify(initial, null, 2), "utf8");
    return initial;
  }
  try { return JSON.parse(fs.readFileSync(DB_FILE, "utf8")); } catch { return {}; }
}

function saveDb(store: DbStore) {
  if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true });
  fs.writeFileSync(DB_FILE, JSON.stringify(store, null, 2), "utf8");
}
class LocalQueryBuilder {
  private table: string;
  private op: "select" | "insert" | "update" | "upsert" | "delete" = "select";
  private payload: any = null;
  private filters: ((row: any) => boolean)[] = [];
  private orderBy: { col: string; asc: boolean }[] = [];
  private maxRows: number | null = null;
  private singleMode: "none" | "single" | "maybeSingle" = "none";
  private countMode = false;
  private headMode = false;

  constructor(table: string) { this.table = table; }
  select(_cols?: string, opts?: { count?: string; head?: boolean }) {
    if (opts?.count) this.countMode = true;
    if (opts?.head) this.headMode = true;
    return this;
  }
  insert(data: any) { this.op = "insert"; this.payload = Array.isArray(data) ? data : [data]; return this; }
  update(data: any) { this.op = "update"; this.payload = data; return this; }
  upsert(data: any, opts?: { onConflict?: string }) {
    this.op = "upsert";
    this.payload = { rows: Array.isArray(data) ? data : [data], onConflict: opts?.onConflict };
    return this;
  }
  delete() { this.op = "delete"; return this; }
  eq(col: string, val: any) { this.filters.push((r) => r[col] === val); return this; }
  neq(col: string, val: any) { this.filters.push((r) => r[col] !== val); return this; }
  in(col: string, vals: any[]) { this.filters.push((r) => vals.includes(r[col])); return this; }
  is(col: string, val: any) { this.filters.push((r) => (r[col] ?? null) === val); return this; }
  gt(col: string, val: any) { this.filters.push((r) => r[col] > val); return this; }
  gte(col: string, val: any) { this.filters.push((r) => r[col] >= val); return this; }
  lt(col: string, val: any) { this.filters.push((r) => r[col] < val); return this; }
  lte(col: string, val: any) { this.filters.push((r) => r[col] <= val); return this; }
  ilike(col: string, pattern: string) {
    const clean = pattern.replace(/%/g, "").toLowerCase();
    this.filters.push((r) => String(r[col] ?? "").toLowerCase().includes(clean));
    return this;
  }
  order(col: string, opts?: { ascending?: boolean }) { this.orderBy.push({ col, asc: opts?.ascending !== false }); return this; }
  limit(n: number) { this.maxRows = n; return this; }
  single() { this.singleMode = "single"; return this; }
  maybeSingle() { this.singleMode = "maybeSingle"; return this; }
   return this;
  }

  order(col: string, opts?: { ascending?: boolean }) {
    this.orderBy.push({ col, asc: opts?.ascending !== false });
    return this;
  }

  limit(n: number) {
    this.maxRows = n;
    return this;
  }

  single() {
    this.singleMode = "single";
    return this;
  }

  maybeSingle() {
    this.singleMode = "maybeSingle";
    return this;
  }

  private execute() {
    const db = loadDb();
    if (!db[this.table]) db[this.table] = [];
    const now = new Date().toISOString();
    let result: any[] = [];

    if (this.op === "select") {
      result = db[this.table].filter((r) => this.filters.every((fn) => fn(r)));
    } else if (this.op === "insert") {
      const inserted = this.payload.map((item: any) => ({
        id: crypto.randomUUID(),
        created_at: now,
        updated_at: now,
        ...item,
      }));
      db[this.table].push(...inserted);
      saveDb(db);
      result = inserted;
    } else if (this.op === "update") {
      db[this.table] = db[this.table].map((row) => {
        if (this.filters.every((fn) => fn(row))) {
          const updated = { ...row, ...this.payload, updated_at: now };
          result.push(updated);
          return updated;
        }
        return row;
      });
      saveDb(db);
    } else if (this.op === "upsert") {
      const conflictCols = (this.payload.onConflict || "id").split(",").map((s: string) => s.trim());
      for (const item of this.payload.rows) {
        const idx = db[this.table].findIndex((row) =>
          conflictCols.every((c: string) => item[c] !== undefined && row[c] === item[c]),
        );
        if (idx >= 0) {
          db[this.table][idx] = { ...db[this.table][idx], ...item, updated_at: now };
          result.push(db[this.table][idx]);
        } else {
          const created = { id: crypto.randomUUID(), created_at: now, updated_at: now, ...item };
          db[this.table].push(created);
          result.push(created);
        }
      }
      saveDb(db);
    } else if (this.op === "delete") {
      const kept: any[] = [];
      for (const row of db[this.table]) {
        if (this.filters.every((fn) => fn(row))) {
          result.push(row);
        } else {
          kept.push(row);
        }
      }
      db[this.table] = kept;
      saveDb(db);
    }

    for (const o of [...this.orderBy].reverse()) {
      result.sort((a, b) => {
        if (a[o.col] === b[o.col]) return 0;
        if (a[o.col] == null) return 1;
        if (b[o.col] == null) return -1;
        return (a[o.col] > b[o.col] ? 1 : -1) * (o.asc ? 1 : -1);
      });
    }

    const totalCount = result.length;
    if (this.maxRows !== null) result = result.slice(0, this.maxRows);

    if (this.singleMode === "single") {
      return result.length > 0
        ? { data: result[0], error: null, count: totalCount }
        : { data: null, error: { message: "Row not found" }, count: 0 };
    }
    if (this.singleMode === "maybeSingle") {
      return { data: result[0] ?? null, error: null, count: totalCount };
    }

    return {
      data: this.headMode ? null : result,
      error: null,
      count: this.countMode ? totalCount : undefined,
    };
  }

  then(onfulfilled?: (value: any) => any, onrejected?: (reason: any) => any) {
    try {
      return Promise.resolve(this.execute()).then(onfulfilled, onrejected);
    } catch (err) {
      return Promise.reject(err).then(onfulfilled, onrejected);
    }
  }
}

export const supabaseAdmin: any = {
  from(table: string) {
    return new LocalQueryBuilder(table);
  },
  async rpc(fnName: string) {
    if (fnName === "has_role") return { data: true, error: null };
    if (fnName === "verify_audit_log") return { data: [{ broken_at: 0, ok: true, total: 0 }], error: null };
    if (fnName === "verify_cron_token") return { data: true, error: null };
    return { data: null, error: null };
  },
  auth: {
    async getUser() {
      return { data: { user: LOCAL_USER }, error: null };
    },
    async getSession() {
      return { data: { session: { user: LOCAL_USER, access_token: "local-token" } }, error: null };
    },
    admin: {
      async listUsers() {
        return { data: { users: [LOCAL_USER] }, error: null };
      },
      async getUserById() {
        return { data: { user: LOCAL_USER }, error: null };
      },
    },
  },
};
