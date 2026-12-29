import "server-only";

import ExcelJS from "exceljs";

import { db } from "@/lib/db";
import { recordAudit } from "@/server/audit";
import { EXPORT_LIMIT } from "@/server/exports/types";
import { type TenantContext, scope } from "@/server/tenant";

type Row = Record<string, unknown>;

function cell(v: unknown): string | number | boolean | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "bigint") return v.toString();
  if (typeof v === "object") {
    if ("toFixed" in (v as Row)) return String(v);
    return JSON.stringify(v);
  }
  return v as string | number | boolean;
}

/**
 * Settings → Data export: every business table for the active company, one
 * sheet each. Credentials and other tenants' data are never included.
 */
export async function buildFullExport(ctx: TenantContext): Promise<Buffer> {
  const w = { where: scope(ctx), take: EXPORT_LIMIT };
  const sheets: Array<[string, () => Promise<Row[]>]> = [
    ["Chart of Accounts", () => db.ledgerAccount.findMany({ ...w, orderBy: { code: "asc" } })],
    ["Journal Entries", () => db.journalEntry.findMany({ ...w, orderBy: { date: "asc" } })],
    ["Journal Lines", () => db.journalLine.findMany({ ...w, orderBy: { date: "asc" } })],
    ["Parties", () => db.party.findMany({ ...w, orderBy: { code: "asc" } })],
    ["Items", () => db.item.findMany({ ...w, orderBy: { sku: "asc" } })],
    ["Tax Rates", () => db.taxRate.findMany(w)],
    // The FBR request/response can outgrow an Excel cell; they are on the document page and in the API log.
    ["Documents", () => db.document.findMany({ ...w, orderBy: { date: "asc" }, omit: { fbrRequest: true, fbrResponse: true } })],
    ["Document Lines", () => db.documentLine.findMany(w)],
    ["Payments", () => db.payment.findMany({ ...w, orderBy: { date: "asc" } })],
    ["Payment Allocations", () => db.paymentAllocation.findMany(w)],
    ["Bank Accounts", () => db.bankAccount.findMany(w)],
    ["Bank Transactions", () => db.bankTransaction.findMany({ ...w, orderBy: { date: "asc" } })],
    ["Expenses", () => db.expense.findMany({ ...w, orderBy: { date: "asc" } })],
    ["Warehouses", () => db.warehouse.findMany(w)],
    ["Stock Levels", () => db.stockLevel.findMany(w)],
    ["Stock Movements", () => db.stockMovement.findMany({ ...w, orderBy: { date: "asc" } })],
    ["Employees", () => db.employee.findMany(w)],
    ["Payroll Runs", () => db.payrollRun.findMany(w)],
    ["Payslips", () => db.payslip.findMany(w)],
    ["Attendance", () => db.attendance.findMany({ ...w, orderBy: { date: "asc" } })],
    ["Audit Log", () => db.auditLog.findMany({ ...w, orderBy: { createdAt: "asc" } })],
  ];

  const wb = new ExcelJS.Workbook();
  wb.creator = "Ledgerly";
  let total = 0;

  for (const [name, load] of sheets) {
    const rows = await load();
    total += rows.length;
    const ws = wb.addWorksheet(name);
    const first = rows[0];
    if (!first) {
      ws.addRow(["No records"]);
      continue;
    }
    const keys = Object.keys(first).filter((k) => k !== "organizationId");
    ws.addRow(keys);
    ws.getRow(1).font = { bold: true };
    for (const r of rows) ws.addRow(keys.map((k) => cell(r[k])));
    ws.views = [{ state: "frozen", ySplit: 1 }];
  }

  await recordAudit(ctx, { action: "EXPORT", entity: "Organization", entityId: ctx.organizationId, summary: `Full data export (${total} records)` });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
