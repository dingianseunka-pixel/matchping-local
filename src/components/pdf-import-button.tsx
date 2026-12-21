import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { FileUp, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { searchEntity, type SearchResult } from "@/lib/sportsdb.functions";
import { searchSportRoster } from "@/lib/roster.functions";
import { addWatch } from "@/lib/watchlist.functions";
import { makeManualMmaId } from "@/lib/sports-providers";

type Row = {
  line: string;
  options: SearchResult[];
  choice: number; // index i options, -1 = manuell
  selected: boolean;
};

const norm = (s: string) =>
  s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

async function extractPdfLines(file: File): Promise<string[]> {
  const pdfjs = await import("pdfjs-dist");
  const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const lines: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    let current = "";
    for (const item of content.items as Array<{ str?: string; hasEOL?: boolean }>) {
      current += item.str ?? "";
      if (item.hasEOL) {
        lines.push(current);
        current = "";
      }
    }
    if (current) lines.push(current);
  }
  const seen = new Set<string>();
  return lines
    .flatMap((l) => l.split(/[,;\t]|\s{3,}/))
    .map((l) => l.replace(/^\s*[\d]+[.)]\s*/, "").replace(/^[-•*·]\s*/, "").replace(/\s+/g, " ").trim())
    .filter((l) => l.length >= 2 && l.length <= 80 && /[a-zA-ZÀ-ž]/.test(l))
    .filter((l) => {
      const k = norm(l);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, 100);
}

async function extractExcelLines(file: File): Promise<string[]> {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
  const lines: string[] = [];
  for (const name of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: false });
    for (const row of rows) {
      for (const cell of row) {
        const v = String(cell ?? "").trim();
        if (v) lines.push(v);
      }
    }
  }
  const seen = new Set<string>();
  return lines
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l.length >= 2 && l.length <= 80 && /[a-zA-ZÀ-ž]/.test(l))
    .filter((l) => {
      const k = norm(l);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, 100);
}

const isExcel = (f: File) =>
  /\.(xlsx|xls|csv)$/i.test(f.name) ||
  /spreadsheet|excel|csv/i.test(f.type);

export function PdfImportButton({ className }: { className?: string }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const qc = useQueryClient();
  const search = useServerFn(searchEntity);
  const searchRoster = useServerFn(searchSportRoster);
  const addFn = useServerFn(addWatch);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [total, setTotal] = useState(0);
  const [progress, setProgress] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const lookup = async (line: string): Promise<SearchResult[]> => {
    const safe = (p: Promise<unknown>) =>
      Promise.race([p, new Promise((r) => setTimeout(() => r([]), 9000))]).catch(() => []) as Promise<SearchResult[]>;
    const [a, b] = await Promise.all([
      safe(search({ data: { query: line } })),
      safe(searchRoster({ data: { query: line } })),
    ]);
    const q = norm(line);
    const score = (r: SearchResult) => {
      const n = norm(r.name);
      return n === q ? 0 : n.startsWith(q) ? 1 : n.includes(q) || q.includes(n) ? 2 : 4;
    };
    const seen = new Set<string>();
    return [...(a ?? []), ...(b ?? [])]
      .filter((r) => {
        const k = `${r.entity_type}:${norm(r.name)}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .sort((x, y) => score(x) - score(y))
      .slice(0, 5);
  };

  const onFile = async (file: File) => {
    try {
      setProgress("Läser filen…");
      const lines = isExcel(file) ? await extractExcelLines(file) : await extractPdfLines(file);
      if (!lines.length) {
        toast.error("Hittade inga namn i filen");
        return;
      }
      setRows([]);
      setTotal(lines.length);
      let done = 0;
      let next = 0;
      const work = async () => {
        while (next < lines.length) {
          const i = next++;
          const options = await lookup(lines[i]);
          const row: Row = { line: lines[i], options, choice: options.length ? 0 : -1, selected: options.length > 0 };
          setRows((r) => {
            const copy = [...(r ?? [])];
            copy[i] = row;
            return copy;
          });
          done++;
          setProgress(`Hämtar lag ${done}/${lines.length}…`);
        }
      };
      await Promise.all(Array.from({ length: 4 }, work));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Kunde inte läsa filen");
      setRows(null);
    } finally {
      setProgress(null);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const update = (i: number, patch: Partial<Row>) =>
    setRows((r) => (r ? r.map((row, j) => (j === i ? { ...row, ...patch } : row)) : r));

  const confirm = async () => {
    if (!rows) return;
    setSaving(true);
    let ok = 0;
    let dup = 0;
    for (const row of rows.filter((r) => r.selected)) {
      const r = row.choice >= 0 ? row.options[row.choice] : null;
      try {
        await addFn({
          data: r
            ? {
                entity_type: r.entity_type,
                external_id: r.external_id,
                name: r.name,
                sport: r.sport,
                league: r.league,
                country: r.country,
                thumb_url: r.thumb_url,
              }
            : {
                entity_type: "player",
                external_id: makeManualMmaId(row.line),
                name: row.line,
                sport: "MMA",
                league: "Manuell bevakning",
              },
        });
        ok++;
      } catch (e) {
        if (e instanceof Error && e.message.includes("duplicate")) dup++;
      }
    }
    setSaving(false);
    setRows(null);
    qc.invalidateQueries({ queryKey: ["watches"] });
    toast.success(`${ok} bevakningar tillagda${dup ? ` · ${dup} fanns redan` : ""}`);
  };

  const selectedCount = rows?.filter((r) => r?.selected).length ?? 0;
  const loading = rows !== null && rows.filter(Boolean).length < total;

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf,.xlsx,.xls,.csv"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void onFile(f);
        }}
      />
      <Button
        type="button"
        variant="outline"
        className={className}
        disabled={!!progress}
        onClick={() => inputRef.current?.click()}
      >
        {progress ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileUp className="mr-2 h-4 w-4" />}
        {progress ?? "Importera från PDF/Excel"}
      </Button>

      <Dialog open={!!rows} onOpenChange={(o) => !o && !saving && setRows(null)}>
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-hidden">
          <DialogHeader>
            <DialogTitle>Förhandsgranska listan</DialogTitle>
            <DialogDescription>
              {loading
                ? `Hämtar lag från databasen… ${rows?.filter(Boolean).length ?? 0}/${total}`
                : "Kontrollera namnen från filen. Bocka ur det som inte ska bevakas och välj rätt träff."}
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[55vh] space-y-2 overflow-y-auto pr-1">
            {rows?.map((row, i) =>
              !row ? (
                <div key={i} className="flex items-center gap-3 rounded-lg border border-border bg-surface/40 p-2">
                  <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                  <div className="min-w-0 flex-1 text-sm text-muted-foreground">Söker…</div>
                </div>
              ) : (
              <div key={i} className="flex items-center gap-3 rounded-lg border border-border bg-surface/40 p-2">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-primary"
                  checked={row.selected}
                  onChange={(e) => update(i, { selected: e.target.checked })}
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs text-muted-foreground">Från filen: {row.line}</div>
                  <select
                    className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1 text-sm"
                    value={row.choice}
                    onChange={(e) => update(i, { choice: Number(e.target.value) })}
                  >
                    {row.options.map((o, j) => (
                      <option key={j} value={j}>
                        {o.name} — {o.entity_type === "team" ? "Lag" : o.entity_type === "league" ? "Liga" : "Spelare"}
                        {o.sport ? ` · ${o.sport}` : ""}
                        {o.league ? ` · ${o.league}` : ""}
                      </option>
                    ))}
                    <option value={-1}>Lägg till "{row.line}" manuellt</option>
                  </select>
                </div>
              </div>
              )
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={saving} onClick={() => setRows(null)}>
              Avbryt
            </Button>
            <Button disabled={saving || loading || selectedCount === 0} onClick={() => void confirm()}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Godkänn och bevaka {selectedCount}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
