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
    for (const step of body.chain ?? []) {
      q = q[step.method](...(step.args ?? []));
    }
    const res = await q;
    return Response.json(res);
  },
});
