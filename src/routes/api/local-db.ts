import { createServerFileRoute } from "@tanstack/react-start/server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export const ServerRoute = createServerFileRoute("/api/local-db").methods({
  POST: async ({ request }) => {
    const body = await request.json();
    if (body.rpc) {
      const res = await supabaseAdmin.rpc(body.rpc, body.args);
      return Response.json(res);
    }
    let q: any = supabaseAdmin.from(body.table);
    const steps = Array.isArray(body.chain) ? body.chain : [];
    for (const step of steps) {
      const args = Array.isArray(step.args) ? step.args : [];
      q = q[step.method](...args);
    }
    const res = await q;
    return Response.json(res);
  },
});
