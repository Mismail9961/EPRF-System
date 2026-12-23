import "server-only";

import type { PaymentDirection } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { parseListParams } from "@/lib/list-params";
import { METHOD_LABELS } from "@/lib/validations/bank";
import { PAYMENT_SORTS, paymentWhere } from "@/server/services/bank/payments";
import { TRANSFER_SORTS, transferWhere } from "@/server/services/bank/transfers";

import { EXPORT_LIMIT, type Exporter } from "./types";

function paymentsExporter(direction: PaymentDirection): Exporter {
  return {
    module: "bank",
    title: direction === "RECEIVE" ? "Payments received" : "Payments made",
    columns: [
      { key: "date", header: "Date" },
      { key: "number", header: "Number" },
      { key: "status", header: "Status" },
      { key: "party", header: direction === "RECEIVE" ? "Received from" : "Paid to" },
      { key: "account", header: "Account" },
      { key: "method", header: "Method" },
      { key: "reference", header: "Reference" },
      { key: "currency", header: "Currency" },
      { key: "amount", header: "Amount", numeric: true },
      { key: "withheld", header: "Tax withheld", numeric: true },
      { key: "unapplied", header: "Unapplied", numeric: true },
      { key: "allocatedTo", header: "Allocated to" },
    ],
    async rows(ctx, sp) {
      const p = parseListParams(sp, { sorts: PAYMENT_SORTS, defaultSort: "date", extra: ["account"] });
      const rows = await db.payment.findMany({
        where: paymentWhere(ctx, direction, p),
        orderBy: [{ date: "asc" }, { number: "asc" }],
        take: EXPORT_LIMIT,
        include: { party: { select: { name: true } }, bankAccount: { select: { name: true } }, allocations: { include: { document: { select: { number: true } } } } },
      });
      return rows.map((r) => ({
        date: r.date.toISOString().slice(0, 10),
        number: r.number,
        status: r.status === "VOID" ? "Void" : "Posted",
        party: r.party.name,
        account: r.bankAccount.name,
        method: METHOD_LABELS[r.method],
        reference: r.reference,
        currency: r.currency,
        amount: r.amount.toFixed(2),
        withheld: r.withholdingTaxAmount.toFixed(2),
        unapplied: r.unapplied.toFixed(2),
        allocatedTo: r.allocations.map((a) => `${a.document.number} (${a.amount.toFixed(2)})`).join(", "),
      }));
    },
  };
}

export const transfersExporter: Exporter = {
  module: "bank",
  title: "Transfers",
  columns: [
    { key: "date", header: "Date" },
    { key: "number", header: "Number" },
    { key: "status", header: "Status" },
    { key: "from", header: "From" },
    { key: "to", header: "To" },
    { key: "reference", header: "Reference" },
    { key: "amount", header: "Amount", numeric: true },
    { key: "fee", header: "Bank charges", numeric: true },
  ],
  async rows(ctx, sp) {
    const p = parseListParams(sp, { sorts: TRANSFER_SORTS, defaultSort: "date", extra: ["account"] });
    const rows = await db.transfer.findMany({ where: transferWhere(ctx, p), orderBy: [{ date: "asc" }, { number: "asc" }], take: EXPORT_LIMIT, include: { fromBankAccount: { select: { name: true } }, toBankAccount: { select: { name: true } } } });
    return rows.map((r) => ({
      date: r.date.toISOString().slice(0, 10),
      number: r.number,
      status: r.voidedAt ? "Void" : "Posted",
      from: r.fromBankAccount.name,
      to: r.toBankAccount.name,
      reference: r.reference,
      amount: r.amount.toFixed(2),
      fee: r.fee.toFixed(2),
    }));
  },
};

export const paymentsReceivedExporter = paymentsExporter("RECEIVE");
export const paymentsMadeExporter = paymentsExporter("PAY");
