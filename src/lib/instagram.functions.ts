import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const Schema = z.object({
  query: z.string().trim().min(1).max(200),
  hint: z.string().trim().max(100).nullish(),
});

export const getInstagramHandle = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => Schema.parse(d))
  .handler(async ({ data }) => {
    const { resolveInstagramHandle } = await import("./instagram.server");
    return { handle: await resolveInstagramHandle(data.query, data.hint ?? null) };
  });
