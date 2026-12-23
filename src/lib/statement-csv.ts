import { D } from "@/lib/money";

/**
 * Turn the rows of a bank's CSV export into statement lines. Banks disagree on
 * everything, so the caller maps columns, and amounts come either as one
 * signed column or as separate money-out / money-in columns.
 */

export type DateOrder = "YMD" | "DMY" | "MDY";

export interface StatementMapping {
  date: number;
  description: number;
  reference: number | null;
  /** One signed column (negative = money out)… */
  amount: number | null;
  /** …or separate columns for money out and money in. */
  debit: number | null;
  credit: number | null;
  dateOrder: DateOrder;
  /** The first row holds column names. */
  hasHeader: boolean;
}

export interface ParsedLine {
  date: string;
  description: string;
  reference: string;
  amount: string;
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

const pad = (n: number) => String(n).padStart(2, "0");

function validDate(y: number, m: number, d: number): string | null {
  if (y < 100) y += 2000;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** Parse 2026-03-31, 31/03/2026, 03/31/2026, 31-Mar-2026 or 31 Mar 26 to ISO. */
export function parseStatementDate(raw: string, order: DateOrder): string | null {
  const s = raw.trim();
  const named = /^(\d{1,2})[\s\-/.]([A-Za-z]{3})[A-Za-z]*[\s\-/.,]+(\d{2,4})$/.exec(s);
  if (named) {
    const month = MONTHS[named[2]!.toLowerCase()];
    return month ? validDate(Number(named[3]), month, Number(named[1])) : null;
  }
  const parts = s.split(/[\sT]/)[0]!.split(/[-/.]/).map((p) => p.trim());
  if (parts.length !== 3 || parts.some((p) => !/^\d+$/.test(p))) return null;
  const [a, b, c] = parts.map(Number) as [number, number, number];
  if (parts[0]!.length === 4) return validDate(a, b, c);
  return order === "MDY" ? validDate(c, a, b) : order === "YMD" ? validDate(a, b, c) : validDate(c, b, a);
}

/** "1,234.50", "(1,234.50)", "1234.50 DR", "-50" → signed decimal string, or null. "" → "0". */
export function parseStatementAmount(raw: string): string | null {
  // Drop spaces, thousands separators and a currency code on either side ("PKR 1,200", "1200 USD").
  let s = raw.trim().replace(/[\s,]/g, "").replace(/^[A-Z]{3}(?=[\d(+-])|(?<=[\d)])[A-Z]{3}$/i, "");
  if (s === "" || s === "-") return "0";
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (/dr$/i.test(s)) {
    negative = true;
    s = s.slice(0, -2);
  } else if (/cr$/i.test(s)) s = s.slice(0, -2);
  if (s.startsWith("-")) {
    negative = !negative;
    s = s.slice(1);
  } else if (s.startsWith("+")) s = s.slice(1);
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const v = D(s);
  return (negative ? v.negated() : v).toString();
}

export function mapStatementRows(rows: string[][], m: StatementMapping): { lines: ParsedLine[]; errors: string[] } {
  const lines: ParsedLine[] = [];
  const errors: string[] = [];
  const body = m.hasHeader ? rows.slice(1) : rows;
  body.forEach((row, i) => {
    const rowNo = i + (m.hasHeader ? 2 : 1);
    if (row.every((c) => c.trim() === "")) return;
    const date = parseStatementDate(row[m.date] ?? "", m.dateOrder);
    if (!date) {
      errors.push(`Row ${rowNo}: "${row[m.date] ?? ""}" is not a date.`);
      return;
    }
    let amount: string | null;
    if (m.amount !== null) amount = parseStatementAmount(row[m.amount] ?? "");
    else {
      const out = parseStatementAmount(row[m.debit ?? -1] ?? "");
      const inn = parseStatementAmount(row[m.credit ?? -1] ?? "");
      amount = out === null || inn === null ? null : D(inn).abs().minus(D(out).abs()).toString();
    }
    if (amount === null) {
      errors.push(`Row ${rowNo}: the amount is not a number.`);
      return;
    }
    if (D(amount).isZero()) return;
    lines.push({ date, description: (row[m.description] ?? "").trim().slice(0, 500), reference: m.reference === null ? "" : (row[m.reference] ?? "").trim().slice(0, 120), amount });
  });
  return { lines, errors };
}

/** Best guess at the mapping from header names, so most files need no changes. */
export function guessMapping(header: string[]): Partial<StatementMapping> {
  const find = (...words: string[]) => {
    const i = header.findIndex((h) => words.some((w) => h.trim().toLowerCase().includes(w)));
    return i === -1 ? null : i;
  };
  const debit = find("debit", "withdrawal", "money out", "paid out");
  const credit = find("credit", "deposit", "money in", "paid in");
  const amount = debit !== null && credit !== null ? null : find("amount", "value");
  return {
    date: find("date") ?? 0,
    description: find("description", "narration", "details", "particulars", "memo") ?? 1,
    reference: find("reference", "ref", "cheque", "chq"),
    amount,
    debit: amount === null ? debit : null,
    credit: amount === null ? credit : null,
  };
}
