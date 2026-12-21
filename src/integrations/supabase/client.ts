const LOCAL_USER = {
  id: "00000000-0000-0000-0000-000000000001",
  email: "iphone@matchping.local",
  role: "authenticated",
  aud: "authenticated",
  app_metadata: {},
  user_metadata: { display_name: "iPhone" },
  created_at: new Date().toISOString(),
};

class RemoteLocalQueryBuilder {
  private table: string;
  private chain: { method: string; args: any[] }[] = [];

  constructor(table: string) {
    this.table = table;
    return new Proxy(this, {
      get(target, prop: string) {
        if (prop === "then") {
          return (onfulfilled?: any, onrejected?: any) => target.send().then(onfulfilled, onrejected);
        }
        return (...args: any[]) => {
          target.chain.push({ method: prop, args });
          return new Proxy(target, this);
        };
      },
    });
  }

  private async send() {
    if (typeof window === "undefined") {
      const { supabaseAdmin } = await import("./client.server");
      let q: any = supabaseAdmin.from(this.table);
      for (const step of this.chain) q = q[step.method](...step.args);
      return await q;
    }
    const res = await fetch("/api/local-db", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ table: this.table, chain: this.chain }),
    });
    return res.json();
  }
}

export const supabase: any = {
  from(table: string) { return new RemoteLocalQueryBuilder(table); },
  async rpc(rpc: string, args?: any) {
    if (typeof window === "undefined") {
      const { supabaseAdmin } = await import("./client.server");
      return supabaseAdmin.rpc(rpc, args);
    }
    const res = await fetch("/api/local-db", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ rpc, args }),
    });
    return res.json();
  },
  auth: {
    async getUser() { return { data: { user: LOCAL_USER }, error: null }; },
    async getSession() { return { data: { session: { user: LOCAL_USER, access_token: "local-token" } }, error: null }; },
    async signOut() { return { error: null }; },
    onAuthStateChange(cb: any) {
      cb("SIGNED_IN", { user: LOCAL_USER, access_token: "local-token" });
      return { data: { subscription: { unsubscribe() {} } } };
    },
  },
};
