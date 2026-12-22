const STORAGE_KEY = "matchping_iphone_local_db_v1";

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
  const now = new Date().toISOString();
  const initial: DbStore = {
    watchlist: [],
    bet_result: [],
    sport_roster: [],
    match_event_cache: [],
    instagram_handle_cache: [],
    notification_log: [],
    calendar_feed: [],
    web_push_subscriptions: [],
    web_push_deliveries: [],
    security_audit_log: [],
    site_gate: [],
    profiles: [
      {
        id: LOCAL_USER.id,
        display_name: "iPhone",
        timezone: "Europe/Stockholm",
        default_notify_hours_before: 2,
        default_notify_time_local: "09:00",
        created_at: now,
        updated_at: now,
      },
    ],
    user_roles: [
      {
        id: "00000000-0000-0000-0000-000000000002",
        user_id: LOCAL_USER.id,
        role: "admin",
        created_at: now,
      },
    ],
  };

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));
      return initial;
    }
    return { ...initial, ...JSON.parse(raw) };
  } catch {
    return initial;
  }
}

function saveDb(store: DbStore) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {}
}

function uid() {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

class LocalQueryBuilder {
  private table: string;
  private op = "select";
  private payload: any = null;
  private filters: ((row: any) => boolean)[] = [];
  private orderBy: { col: string; asc: boolean }[] = [];
  private maxRows: number | null = null;
  private singleMode = "none";
  private countMode = false;
  private headMode = false;

  constructor(table: string) {
    this.table = table;
  }
  select(_c?: string, opts?: any) {
    if (opts?.count) this.countMode = true;
    if (opts?.head) this.headMode = true;
    return this;
  }
  insert(d: any) {
    this.op = "insert";
    this.payload = Array.isArray(d) ? d : [d];
    return this;
  }
  update(d: any) {
    this.op = "update";
    this.payload = d;
    return this;
  }
  upsert(d: any, opts?: any) {
    this.op = "upsert";
    this.payload = { rows: Array.isArray(d) ? d : [d], onConflict: opts?.onConflict };
    return this;
  }
  delete() {
    this.op = "delete";
    return this;
  }
  eq(c: string, v: any) { this.filters.push((r) => r[c] === v); return this; }
  neq(c: string, v: any) { this.filters.push((r) => r[c] !== v); return this; }
  in(c: string, vs: any[]) { this.filters.push((r) => vs.includes(r[c])); return this; }
  is(c: string, v: any) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
  gt(c: string, v: any) { this.filters.push((r) => r[c] > v); return this; }
  gte(c: string, v: any) { this.filters.push((r) => r[c] >= v); return this; }
  lt(c: string, v: any) { this.filters.push((r) => r[c] < v); return this; }
  lte(c: string, v: any) { this.filters.push((r) => r[c] <= v); return this; }
  ilike(c: string, p: string) {
    const s = p.replace(/%/g, "").toLowerCase();
    this.filters.push((r) => String(r[c] ?? "").toLowerCase().includes(s));
    return this;
  }
  order(c: string, opts?: any) {
    this.orderBy.push({ col: c, asc: opts?.ascending !== false });
    return this;
  }
  limit(n: number) { this.maxRows = n; return this; }
  single() { this.singleMode = "single"; return this; }
  maybeSingle() { this.singleMode = "maybeSingle"; return this; }

  private execute() {
    const db = loadDb();
    if (!db[this.table]) db[this.table] = [];
    const now = new Date().toISOString();
    let result: any[] = [];

    if (this.op === "select") {
      result = db[this.table].filter((r) => this.filters.every((fn) => fn(r)));
    } else if (this.op === "insert") {
      const inserted = this.payload.map((item: any) => ({
        id: uid(),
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
      const cols = (this.payload.onConflict || "id").split(",").map((s: string) => s.trim());
      for (const item of this.payload.rows) {
        const idx = db[this.table].findIndex((row) =>
          cols.every((c: string) => item[c] !== undefined && row[c] === item[c])
        );
        if (idx >= 0) {
          db[this.table][idx] = { ...db[this.table][idx], ...item, updated_at: now };
          result.push(db[this.table][idx]);
        } else {
          const created = { id: uid(), created_at: now, updated_at: now, ...item };
          db[this.table].push(created);
          result.push(created);
        }
      }
      saveDb(db);
    } else if (this.op === "delete") {
      const kept: any[] = [];
      for (const row of db[this.table]) {
        if (this.filters.every((fn) => fn(row))) result.push(row);
        else kept.push(row);
      }
      db[this.table] = kept;
      saveDb(db);
    }

    for (const o of [...this.orderBy].reverse()) {
      result.sort((a, b) =>
        a[o.col] === b[o.col]
          ? 0
          : a[o.col] == null
          ? 1
          : b[o.col] == null
          ? -1
          : (a[o.col] > b[o.col] ? 1 : -1) * (o.asc ? 1 : -1)
      );
    }

    const count = result.length;
    if (this.maxRows !== null) result = result.slice(0, this.maxRows);
    if (this.singleMode === "single") {
      return result.length > 0
        ? { data: result[0], error: null, count }
        : { data: null, error: { message: "Not found" }, count: 0 };
    }
    if (this.singleMode === "maybeSingle") {
      return { data: result[0] ?? null, error: null, count };
    }
    return { data: this.headMode ? null : result, error: null, count: this.countMode ? count : undefined };
  }

  then(onfulfilled?: (v: any) => any, onrejected?: (r: any) => any) {
    try {
      return Promise.resolve(this.execute()).then(onfulfilled, onrejected);
    } catch (err) {
      return Promise.reject(err).then(onfulfilled, onrejected);
    }
  }
}

export const supabase: any = {
  from(table: string) { return new LocalQueryBuilder(table); },
  async rpc(fn: string) {
    if (fn === "has_role" || fn === "verify_cron_token") return { data: true, error: null };
    if (fn === "verify_audit_log") return { data: [{ broken_at: 0, ok: true, total: 0 }], error: null };
    return { data: null, error: null };
  },
  functions: {
    async invoke() { return { data: { ok: true, items: [], events: [] }, error: null }; },
  },
  auth: {
    async getUser() { return { data: { user: LOCAL_USER }, error: null }; },
    async getSession() {
      return { data: { session: { user: LOCAL_USER, access_token: "local-token" } }, error: null };
    },
    async signInWithPassword() {
      return { data: { user: LOCAL_USER, session: { user: LOCAL_USER, access_token: "local-token" } }, error: null };
    },
    async signUp() {
      return { data: { user: LOCAL_USER, session: { user: LOCAL_USER, access_token: "local-token" } }, error: null };
    },
    async signOut() { return { error: null }; },
    onAuthStateChange(cb: any) {
      setTimeout(() => cb("SIGNED_IN", { user: LOCAL_USER, access_token: "local-token" }), 0);
      return { data: { subscription: { unsubscribe() {} } } };
    },
  },
};
