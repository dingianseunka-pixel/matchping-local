import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { SourcePageData } from "./source-page.server";

export type { SourcePageData, SourceStandingRow } from "./source-page.server";

export const setWatchSourceUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        source_url: z.string().trim().url().max(500).nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { encryptField } = await import("./watch-crypto.server");
    const { error } = await context.supabase
      .from("watchlist")
      .update({ source_url: await encryptField(data.source_url) } as never)
      .eq("id", data.id);

    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const getSourcePageData = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        url: z.string().url().max(500),
        name: z.string().min(1).max(200),
      })
      .parse(d),
  )
  .handler(async ({ data }): Promise<SourcePageData> => {
    const { fetchSourcePage } = await import("./source-page.server");
    return fetchSourcePage(data.url, data.name);
  });
