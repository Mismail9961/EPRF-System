import "server-only";

import ExcelJS from "exceljs";

import type { ExportCell, ExportColumn } from "./types";

function csvCell(value: ExportCell): string {
  if (value === null || value === undefined) return "";
  const s = String(value);
  // Neutralise spreadsheet formula injection, then quote when needed.
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(columns: ExportColumn[], rows: Record<string, ExportCell>[]): string {
  const lines = [columns.map((c) => csvCell(c.header)).join(",")];
  for (const row of rows) lines.push(columns.map((c) => csvCell(row[c.key] ?? null)).join(","));
  // BOM so Excel opens UTF-8 (Urdu names, Rs symbols) correctly.
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

export async function toXlsx(
  title: string,
  columns: ExportColumn[],
  rows: Record<string, ExportCell>[],
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Ledgerly";
  const ws = wb.addWorksheet(title.slice(0, 31));
  ws.columns = columns.map((c) => ({
    header: c.header,
    key: c.key,
    width: Math.min(48, Math.max(12, c.header.length + 4)),
    style: c.numeric ? { alignment: { horizontal: "right" }, numFmt: "#,##0.00" } : {},
  }));
  for (const row of rows) {
    const out: Record<string, ExportCell> = {};
    for (const c of columns) {
      const v = row[c.key] ?? null;
      // Numeric columns arrive as exact decimal strings; Excel needs a number to sum.
      out[c.key] = c.numeric && typeof v === "string" && v !== "" && !Number.isNaN(Number(v)) ? Number(v) : v;
    }
    ws.addRow(out);
  }
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  const buffer = await wb.xlsx.writeBuffer();
  return Buffer.from(buffer);
}
