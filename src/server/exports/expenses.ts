import "server-only";

import { db } from "@/lib/db";
import { parseListParams } from "@/lib/list-params";
import { EXPENSE_SORTS, expenseWhere } from "@/server/services/expenses";

import { EXPORT_LIMIT, type Exporter } from "./types";

export const expensesExporter: Exporter = {
  module: "expense",
  title: "Expenses",
  columns: [
    { key: "date", header: "Date" },
    { key: "number", header: "Number" },
    { key: "status", header: "Status" },
    { key: "account", header: "Expense account" },
    { key: "paidFrom", header: "Paid from" },
    { key: "supplier", header: "Supplier" },
    { key: "reference", header: "Reference" },
    { key: "description", header: "Description" },
    { key: "amount", header: "Amount", numeric: true },
    { key: "tax", header: "Tax", numeric: true },
    { key: "total", header: "Total", numeric: true },
  ],
  async rows(ctx, sp) {
    const p = parseListParams(sp, { sorts: EXPENSE_SORTS, defaultSort: "date", extra: ["account"] });
    const rows = await db.expense.findMany({
      where: expenseWhere(ctx, p),
      orderBy: [{ date: "asc" }, { number: "asc" }],
      take: EXPORT_LIMIT,
      include: { expenseAccount: { select: { code: true, name: true } }, bankAccount: { select: { name: true } }, party: { select: { name: true } } },
    });
    return rows.map((r) => ({
      date: r.date.toISOString().slice(0, 10),
      number: r.number,
      status: r.status === "VOID" ? "Void" : "Posted",
      account: `${r.expenseAccount.code} ${r.expenseAccount.name}`,
      paidFrom: r.bankAccount.name,
      supplier: r.party?.name ?? null,
      reference: r.reference,
      description: r.description,
      amount: r.amount.toFixed(2),
      tax: r.taxAmount.toFixed(2),
      total: r.total.toFixed(2),
    }));
  },
};
