import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SearchResult } from "./sports-types";

export const searchInternationalEntity = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({ query: z.string().trim().min(2).max(80) }).parse(d))
  .handler(async ({ data }): Promise<SearchResult[]> => {
    const { searchInternational } = await import("./intl-search.server");
    return searchInternational(data.query);
  });
