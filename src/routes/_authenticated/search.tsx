import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Search as SearchIcon, Plus, Trophy, Loader2 } from "lucide-react";
import { searchEntity, type SearchResult } from "@/lib/sportsdb.functions";
import { searchFighterMma } from "@/lib/apisports.functions";
import { searchSportRoster } from "@/lib/roster.functions";
import { searchInternationalEntity } from "@/lib/intl-search.functions";
import { makeManualMmaId } from "@/lib/sports-providers";
import { addWatch } from "@/lib/watchlist.functions";
import { toast } from "sonner";
import { BlockedName } from "@/components/name-color-button";
import { PdfImportButton } from "@/components/pdf-import-button";

export const Route = createFileRoute("/_authenticated/search")({
  component: SearchPage,
  head: () => ({
    meta: [
      { title: "Sök lag & spelare — MatchPing" },
      { name: "description", content: "Sök upp lag eller spelare att bevaka." },
      { property: "og:title", content: "Sök — MatchPing" },
      { property: "og:description", content: "Sök upp lag eller spelare." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

function SearchPage() {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const search = useServerFn(searchEntity);
  const searchMma = useServerFn(searchFighterMma);
  const searchRoster = useServerFn(searchSportRoster);
  const searchIntl = useServerFn(searchInternationalEntity);
  const searchMut = useMutation({
    mutationFn: async () => {
      const query = q.trim();
      const withTimeout = (p: Promise<SearchResult[]>, ms: number) =>
        Promise.race([
          p,
          new Promise<SearchResult[]>((resolve) => setTimeout(() => resolve([]), ms)),
        ]).catch(() => [] as SearchResult[]);

      const [a, b, c, d] = await Promise.all([
        withTimeout(search({ data: { query } }) as Promise<SearchResult[]>, 12000),
        query.length >= 2
          ? withTimeout(searchMma({ data: { query } }) as Promise<SearchResult[]>, 7000)
          : Promise.resolve([] as SearchResult[]),
        query.length >= 2
          ? withTimeout(searchRoster({ data: { query } }) as Promise<SearchResult[]>, 7000)
          : Promise.resolve([] as SearchResult[]),
        // Internationella källor (ESPN globalt + Wikidata + galor/serier).
        // Endast för att hitta rätt person – matcherna hämtas från de
        // svenska spelsidorna när bevakningen väl är tillagd.
        query.length >= 2
          ? withTimeout(searchIntl({ data: { query } }) as Promise<SearchResult[]>, 9000)
          : Promise.resolve([] as SearchResult[]),
      ]);

      const seen = new Set<string>();
      const merged: SearchResult[] = [];
      for (const r of [...a, ...b, ...c, ...d]) {
        const nameKey = `${r.entity_type}:${r.name
          .normalize("NFKD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, " ")
          .trim()}:${(r.sport ?? "").toLowerCase()}`;
        const k = `${r.entity_type}:${r.external_id}:${r.name}`;
        if (seen.has(k) || seen.has(nameKey)) continue;
        seen.add(k);
        seen.add(nameKey);
        merged.push(r);
      }
      const norm = (s: string) =>
        s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
      const ql = norm(query);
      const score = (r: SearchResult) => {
        const n = norm(r.name);
        if (n === ql) return 0;
        if (n.startsWith(ql)) return 1;
        if (n.includes(ql)) return 2;
        if (ql.split(/\s+/).some((t) => t.length >= 3 && n.includes(t))) return 3;
        return 4;
      };
      return merged.sort((x, y) => score(x) - score(y));

    },
    onSuccess: (r) => setResults(r),
    onError: (e) => toast.error(e instanceof Error ? e.message : "Sökfel"),
  });


  return (
    <div>
      <div className="mb-8">
        <h1 className="font-display text-3xl font-bold md:text-4xl">Sök</h1>
        <p className="mt-1 text-muted-foreground">
          Skriv namnet på ett lag eller en spelare — vi hittar dem åt dig.
        </p>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (q.trim()) searchMut.mutate();
        }}
        className="flex gap-2"
      >
        <div className="relative flex-1">
          <SearchIcon className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Ex: Arsenal, Zlatan, Djurgården, Verstappen…"
            className="h-12 bg-surface pl-11 text-base"
          />
        </div>
        <Button
          type="submit"
          disabled={searchMut.isPending || !q.trim()}
          className="h-12 bg-primary px-6 text-primary-foreground hover:bg-primary/90"
        >
          {searchMut.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Sök"}
        </Button>
      </form>
      <div className="mt-3">
        <PdfImportButton />
      </div>

      <div className="mt-8">
        {searchMut.isPending ? (
          <div className="grid gap-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-20 animate-pulse rounded-xl bg-surface" />
            ))}
          </div>
        ) : results === null ? (
          <div className="rounded-2xl border border-dashed border-border bg-surface/30 p-10 text-center text-muted-foreground">
            Sökresultat visas här
          </div>
        ) : results.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-surface/30 p-8 text-sm text-muted-foreground">
            <p className="font-medium text-foreground">Inga träffar för "{q}".</p>
            <p className="mt-2">
              Sportdatabaserna saknar ibland mindre eller nya fighters, även när matchen
              finns på spelsidor. Lägg då till personen manuellt och registrera matcherna
              själv på bevakningskortet.
            </p>
            <ul className="mt-3 list-disc space-y-1 pl-5">
              <li>Prova efternamn eller endast förnamn</li>
              <li>Prova engelsk stavning</li>
              <li>För lag: prova hela klubbnamnet</li>
            </ul>
            <ManualAddButton query={q} />
          </div>


        ) : (
          <div className="grid gap-3">
            {results.map((r) => (
              <ResultRow key={`${r.entity_type}-${r.external_id}-${r.name}`} result={r} />
            ))}
            <div className="rounded-xl border border-dashed border-border bg-surface/30 p-4 text-sm text-muted-foreground">
              Hittar du inte rätt person? Lägg till namnet manuellt så bevakas det ändå.
              <ManualAddButton query={q} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function ManualAddButton({ query }: { query: string }) {
  const qc = useQueryClient();
  const addFn = useServerFn(addWatch);
  const name = query.trim().replace(/\s+/g, " ");
  const mut = useMutation({
    mutationFn: () =>
      addFn({
        data: {
          entity_type: "player" as const,
          external_id: makeManualMmaId(name),
          name,
          sport: "MMA",
          league: "Manuell bevakning",
        },
      }),
    onSuccess: () => {
      toast.success(`${name} lades till manuellt`);
      qc.invalidateQueries({ queryKey: ["watches"] });
    },
    onError: (e) =>
      toast.error(
        e instanceof Error && e.message.includes("duplicate")
          ? "Redan i din lista"
          : e instanceof Error
            ? e.message
            : "Fel",
      ),
  });

  if (!name) return null;

  return (
    <Button
      type="button"
      onClick={() => mut.mutate()}
      disabled={mut.isPending}
      className="mt-5 bg-primary text-primary-foreground hover:bg-primary/90"
    >
      {mut.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
      Lägg till "{name}" manuellt
    </Button>
  );
}

function ResultRow({ result }: { result: SearchResult }) {
  const qc = useQueryClient();
  const addFn = useServerFn(addWatch);
  const mut = useMutation({
    mutationFn: () =>
      addFn({
        data: {
          entity_type: result.entity_type,
          external_id: result.external_id,
          name: result.name,
          sport: result.sport,
          league: result.league,
          country: result.country,
          thumb_url: result.thumb_url,
        },
      }),
    onSuccess: () => {
      toast.success(`${result.name} bevakas nu`);
      qc.invalidateQueries({ queryKey: ["watches"] });
    },
    onError: (e) =>
      toast.error(
        e instanceof Error && e.message.includes("duplicate")
          ? "Redan i din lista"
          : e instanceof Error
            ? e.message
            : "Fel",
      ),
  });

  return (
    <div className="flex items-center gap-4 rounded-xl border border-border bg-card-gradient p-4 transition-colors hover:border-primary/30">
      {result.thumb_url ? (
        <img
          src={result.thumb_url}
          alt=""
          className="h-12 w-12 rounded-lg border border-border object-cover"
        />
      ) : (
        <div className="grid h-12 w-12 place-items-center rounded-lg border border-border bg-surface">
          <Trophy className="h-5 w-5 text-muted-foreground" />
        </div>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-primary">
            {result.entity_type === "team" ? "Lag" : result.entity_type === "league" ? "Liga" : "Spelare"}
          </span>
          {result.sport && (
            <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
              {result.sport}
            </span>
          )}
        </div>
        <div className="mt-0.5 truncate font-medium">
          {result.entity_type === "league" ? result.name : <BlockedName name={result.name} />}
        </div>
        {result.entity_type === "player" && result.league ? (
          <div className="truncate text-xs text-muted-foreground">
            <span className="text-foreground/80">Klubb:</span>{" "}
            <span className="font-medium text-foreground">{result.league}</span>
            {result.country ? ` · ${result.country}` : ""}
          </div>
        ) : (
          <div className="truncate text-xs text-muted-foreground">
            {result.display_subtitle}
          </div>
        )}
      </div>
      <Button
        size="sm"
        onClick={() => mut.mutate()}
        disabled={mut.isPending}
        className="bg-primary text-primary-foreground hover:bg-primary/90"
      >
        <Plus className="mr-1 h-4 w-4" /> Bevaka
      </Button>
    </div>
  );
}
