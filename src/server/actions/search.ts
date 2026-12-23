"use server";

import { db } from "@/lib/db";
import { type ActionResult, actionError } from "@/lib/errors";
import { can } from "@/lib/permissions";
import { requireTenant, scope } from "@/server/tenant";

export interface SearchHit {
  id: string;
  group: "Customers" | "Suppliers" | "Items" | "Jobs" | "Documents";
  title: string;
  subtitle?: string;
  href: string;
}

const DOCUMENT_ROUTE: Record<string, string> = {
  QUOTATION: "/sales/quotation",
  SALE_ORDER: "/sales/sale-order",
  DELIVERY_NOTE: "/sales/delivery-note",
  RETURN_DELIVERY_NOTE: "/sales/return-delivery-note",
  INVOICE: "/sales/invoice",
  ADVANCE_INVOICE: "/sales/advance-invoice",
  ARREARS_INVOICE: "/sales/arrears-invoice",
  REFUND_INVOICE: "/sales/refund-invoice",
  PURCHASE_REQUISITION: "/purchase/purchase-requisition",
  PURCHASE_ORDER: "/purchase/purchase-order",
  GOODS_RECEIVED_NOTE: "/purchase/goods-received-note",
  RETURN_GOODS_RECEIVED_NOTE: "/purchase/return-goods-received-note",
  BILL: "/purchase/bill",
  ADVANCE_BILL: "/purchase/advance-bill",
  ARREARS_BILL: "/purchase/arrears-bill",
  REFUND_BILL: "/purchase/refund-bill",
};

/**
 * Ctrl+K search across parties, items and documents. Each branch is gated on
 * the caller's permissions and scoped to the active organization.
 */
export async function globalSearch(
  query: string,
): Promise<ActionResult<SearchHit[]>> {
  try {
    const ctx = await requireTenant();
    const term = query.trim();
    if (term.length < 2) return { ok: true, data: [] };

    const where = scope(ctx);
    const contains = { contains: term, mode: "insensitive" as const };
    const hits: SearchHit[] = [];

    const canCustomers = can(ctx.permissions, "customers", "view");
    const canSuppliers = can(ctx.permissions, "suppliers", "view");

    if (canCustomers || canSuppliers) {
      const types = [
        ...(canCustomers ? (["CUSTOMER", "BOTH"] as const) : []),
        ...(canSuppliers ? (["SUPPLIER", "BOTH"] as const) : []),
      ];

      const parties = await db.party.findMany({
        where: {
          ...where,
          isActive: true,
          type: { in: [...new Set(types)] },
          OR: [{ name: contains }, { code: contains }, { email: contains }],
        },
        select: { id: true, code: true, name: true, type: true, email: true },
        take: 6,
        orderBy: { name: "asc" },
      });

      for (const party of parties) {
        const isSupplier = party.type === "SUPPLIER";
        hits.push({
          id: party.id,
          group: isSupplier ? "Suppliers" : "Customers",
          title: party.name,
          subtitle: party.email ?? party.code,
          href: `${isSupplier ? "/suppliers" : "/customers"}/${party.id}`,
        });
      }
    }

    if (can(ctx.permissions, "jobs", "view")) {
      const jobs = await db.job.findMany({ where: { ...where, OR: [{ name: contains }, { code: contains }] }, select: { id: true, code: true, name: true }, take: 5, orderBy: { code: "desc" } });
      for (const job of jobs) hits.push({ id: job.id, group: "Jobs", title: job.name, subtitle: job.code, href: `/jobs/${job.id}` });
    }

    if (can(ctx.permissions, "items", "view")) {
      const items = await db.item.findMany({
        where: {
          ...where,
          isActive: true,
          OR: [{ name: contains }, { sku: contains }, { barcode: contains }],
        },
        select: { id: true, sku: true, name: true },
        take: 6,
        orderBy: { name: "asc" },
      });

      for (const item of items) {
        hits.push({
          id: item.id,
          group: "Items",
          title: item.name,
          subtitle: item.sku,
          href: `/items/${item.id}`,
        });
      }
    }

    const canSales = can(ctx.permissions, "sales", "view");
    const canPurchase = can(ctx.permissions, "purchase", "view");

    if (canSales || canPurchase) {
      const documents = await db.document.findMany({
        where: {
          ...where,
          direction: canSales && canPurchase
            ? undefined
            : canSales
              ? "SALES"
              : "PURCHASE",
          OR: [{ number: contains }, { reference: contains }],
        },
        select: {
          id: true,
          number: true,
          type: true,
          date: true,
          party: { select: { name: true } },
        },
        take: 8,
        orderBy: { date: "desc" },
      });

      for (const document of documents) {
        const base = DOCUMENT_ROUTE[document.type] ?? "/sales/invoice";
        hits.push({
          id: document.id,
          group: "Documents",
          title: document.number,
          subtitle: document.party.name,
          href: `${base}/${document.id}`,
        });
      }
    }

    return { ok: true, data: hits };
  } catch (error) {
    return actionError(error);
  }
}
