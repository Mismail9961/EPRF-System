"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Papa from "papaparse";
import { FileUp, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { formatDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { type DateOrder, type StatementMapping, guessMapping, mapStatementRows } from "@/lib/statement-csv";
import { importStatement } from "@/server/actions/bank";

const selectClass = "border-input bg-background focus-visible:ring-ring/50 h-9 w-full rounded-md border px-2 text-sm focus-visible:ring-[3px] focus-visible:outline-none";

function ColumnSelect({ label, value, columns, onChange, optional }: { label: string; value: number | null; columns: string[]; onChange: (v: number | null) => void; optional?: boolean }) {
  return (
    <label className="grid gap-1 text-sm">
      <span className="font-medium">{label}</span>
      <select className={selectClass} value={value ?? ""} onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}>
        {optional ? <option value="">None</option> : null}
        {columns.map((c, i) => <option key={i} value={i}>{c || `Column ${i + 1}`}</option>)}
      </select>
    </label>
  );
}

export function StatementImport({ bankAccountId, accountName, currency, decimals, dateFormat }: { bankAccountId: string; accountName: string; currency: string; decimals: number; dateFormat: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<string[][]>([]);
  const [fileName, setFileName] = useState("");
  const [signed, setSigned] = useState(true);
  const [pending, startTransition] = useTransition();
  const defaultOrder: DateOrder = dateFormat.startsWith("yyyy") ? "YMD" : dateFormat.startsWith("MM") ? "MDY" : "DMY";
  const [mapping, setMapping] = useState<StatementMapping>({ date: 0, description: 1, reference: null, amount: 2, debit: null, credit: null, dateOrder: defaultOrder, hasHeader: true });

  const header = rows[0] ?? [];
  const columns = mapping.hasHeader ? header : header.map((_, i) => `Column ${i + 1}`);
  const effective = useMemo<StatementMapping>(() => (signed ? { ...mapping, debit: null, credit: null } : { ...mapping, amount: null }), [mapping, signed]);
  const result = useMemo(() => (rows.length ? mapStatementRows(rows, effective) : { lines: [], errors: [] }), [rows, effective]);
  const fmt = (v: string) => formatMoney(v, { currency, decimalPlaces: decimals });

  const pick = (file: File | undefined) => {
    if (!file) return;
    Papa.parse<string[]>(file, {
      skipEmptyLines: true,
      complete: (parsed) => {
        const data = parsed.data.filter((r) => Array.isArray(r));
        if (data.length === 0) {
          toast.error("That file has no rows.");
          return;
        }
        const guess = guessMapping(data[0] ?? []);
        setSigned(guess.amount !== null && guess.amount !== undefined);
        setMapping((m) => ({ ...m, ...guess, amount: guess.amount ?? null, debit: guess.debit ?? null, credit: guess.credit ?? null, reference: guess.reference ?? null }));
        setRows(data);
        setFileName(file.name);
      },
      error: (err) => toast.error(err.message),
    });
    if (input.current) input.current.value = "";
  };

  const submit = () =>
    startTransition(async () => {
      const res = await importStatement({ bankAccountId, rows: result.lines });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Imported ${res.data.imported} lines${res.data.skipped ? `, skipped ${res.data.skipped} already imported` : ""}.`);
      setOpen(false);
      setRows([]);
      router.refresh();
    });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button><FileUp className="size-4" aria-hidden="true" />Import statement</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Import a statement into {accountName}</DialogTitle>
          <DialogDescription>Upload the CSV your bank exports. Rows already imported are skipped, so overlapping files are safe.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="outline" onClick={() => input.current?.click()}><FileUp className="size-4" aria-hidden="true" />{fileName ? "Choose another file" : "Choose CSV file"}</Button>
            {fileName ? <span className="text-muted-foreground text-sm">{fileName} · {rows.length} rows</span> : null}
            <input ref={input} type="file" accept=".csv,text/csv" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => pick(e.target.files?.[0])} />
          </div>
          {rows.length ? (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <ColumnSelect label="Date" value={mapping.date} columns={columns} onChange={(v) => setMapping({ ...mapping, date: v ?? 0 })} />
                <ColumnSelect label="Description" value={mapping.description} columns={columns} onChange={(v) => setMapping({ ...mapping, description: v ?? 0 })} />
                <ColumnSelect label="Reference" value={mapping.reference} columns={columns} optional onChange={(v) => setMapping({ ...mapping, reference: v })} />
                <label className="grid gap-1 text-sm">
                  <span className="font-medium">Amounts are</span>
                  <select className={selectClass} value={signed ? "signed" : "split"} onChange={(e) => setSigned(e.target.value === "signed")}>
                    <option value="signed">One column, negative for money out</option>
                    <option value="split">Separate money out / money in columns</option>
                  </select>
                </label>
                {signed ? (
                  <ColumnSelect label="Amount" value={mapping.amount} columns={columns} onChange={(v) => setMapping({ ...mapping, amount: v })} />
                ) : (
                  <>
                    <ColumnSelect label="Money out" value={mapping.debit} columns={columns} onChange={(v) => setMapping({ ...mapping, debit: v })} />
                    <ColumnSelect label="Money in" value={mapping.credit} columns={columns} onChange={(v) => setMapping({ ...mapping, credit: v })} />
                  </>
                )}
                <label className="grid gap-1 text-sm">
                  <span className="font-medium">Dates are written</span>
                  <select className={selectClass} value={mapping.dateOrder} onChange={(e) => setMapping({ ...mapping, dateOrder: e.target.value as DateOrder })}>
                    <option value="DMY">Day first (31/03/2026)</option>
                    <option value="MDY">Month first (03/31/2026)</option>
                    <option value="YMD">Year first (2026-03-31)</option>
                  </select>
                </label>
                <label className="flex items-center gap-2 self-end text-sm">
                  <input type="checkbox" className="size-4" checked={mapping.hasHeader} onChange={(e) => setMapping({ ...mapping, hasHeader: e.target.checked })} />
                  First row is column names
                </label>
              </div>
              {result.errors.length ? (
                <div role="alert" className="text-destructive space-y-0.5 text-sm">
                  {result.errors.slice(0, 5).map((e) => <p key={e}>{e}</p>)}
                  {result.errors.length > 5 ? <p>…and {result.errors.length - 5} more rows that will be skipped.</p> : null}
                </div>
              ) : null}
              <div className="relative max-h-64 overflow-auto rounded-lg border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 text-muted-foreground sticky top-0 text-left text-xs">
                    <tr><th className="px-3 py-2 font-medium">Date</th><th className="px-3 py-2 font-medium">Description</th><th className="px-3 py-2 text-right font-medium">Amount</th></tr>
                  </thead>
                  <tbody>
                    {result.lines.slice(0, 50).map((l, i) => (
                      <tr key={i} className="border-t">
                        <td className="px-3 py-1.5 whitespace-nowrap">{formatDate(l.date, dateFormat)}</td>
                        <td className="max-w-xs truncate px-3 py-1.5">{l.description}</td>
                        <td className={`tabular px-3 py-1.5 text-right ${l.amount.startsWith("-") ? "" : "text-success"}`}>{fmt(l.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-muted-foreground text-sm">{result.lines.length} lines ready{result.lines.length > 50 ? ", first 50 shown" : ""}.</p>
            </>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button onClick={submit} disabled={pending || result.lines.length === 0}>
            {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
            Import {result.lines.length || ""} lines
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
