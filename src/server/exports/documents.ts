import "server-only";

import { db } from "@/lib/db";
import { type DocTypeConfig, DOC_TYPES, statusLabel } from "@/lib/documents/config";
import { parseListParams } from "@/lib/list-params";
import { D } from "@/lib/money";
import { toIsoDate } from "@/lib/validations/common";
import { openAmount } from "@/server/services/documents/links";
import { DOCUMENT_SORTS, documentWhere } from "@/server/services/documents/queries";

import { EXPORT_LIMIT, type Exporter } from "./types";

function documentExporter(cfg: DocTypeConfig): Exporter {
  return {
    module: cfg.direction === "SALES" ? "sales" : "purchase",
    title: cfg.many,
    columns: [
      { key: "number", header: "Number" },
      { key: "date", header: "Date" },
      ...(cfg.dueDate ? [{ key: "dueDate", header: "Due date" }] : []),
      { key: "party", header: cfg.direction === "SALES" ? "Customer" : "Supplier" },
      { key: "reference", header: "Reference" },
      { key: "status", header: "Status" },
      { key: "currency", header: "Currency" },
      ...(cfg.priced
        ? [
            { key: "subtotal", header: "Subtotal", numeric: true },
            { key: "discount", header: "Discount", numeric: true },
            { key: "tax", header: "Tax", numeric: true },
            { key: "total", header: "Total", numeric: true },
          ]
        : []),
      ...(cfg.receivable || cfg.credit ? [{ key: "open", header: cfg.credit ? "Unused" : "Balance due", numeric: true }] : []),
    ],
    async rows(ctx, sp) {
      const p = parseListParams(sp, { sorts: DOCUMENT_SORTS, defaultSort: "date", defaultDir: "desc", extra: ["party"] });
      const rows = await db.document.findMany({
        where: documentWhere(ctx, cfg, p),
        orderBy: [{ [p.sort]: p.dir }, { number: p.dir }],
        take: EXPORT_LIMIT,
        include: { party: { select: { name: true } } },
      });
      return rows.map((r) => ({
        number: r.number,
        date: toIsoDate(r.date),
        dueDate: r.dueDate ? toIsoDate(r.dueDate) : null,
        party: r.party.name,
        reference: r.reference,
        status: statusLabel(cfg, r.status),
        currency: r.currency,
        subtotal: D(r.subtotal).toFixed(2),
        discount: D(r.discountTotal).toFixed(2),
        tax: D(r.taxTotal).toFixed(2),
        total: D(r.total).toFixed(2),
        open: ["DRAFT", "VOID"].includes(r.status) ? null : openAmount(r).toFixed(2),
      }));
    },
  };
}

export const documentExporters: Record<string, Exporter> = Object.fromEntries(Object.values(DOC_TYPES).map((c) => [`documents-${c.slug}`, documentExporter(c)]));
