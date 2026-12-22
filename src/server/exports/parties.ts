import "server-only";

import { db } from "@/lib/db";
import { D } from "@/lib/money";
import { parseListParams } from "@/lib/list-params";
import { type PartyKind, formatAddress, readAddress } from "@/lib/validations/parties";
import { PARTY_SORTS, partyBalances, partyWhere } from "@/server/services/parties";

import { EXPORT_LIMIT, type Exporter } from "./types";

function partyExporter(kind: PartyKind): Exporter {
  return {
    module: kind === "CUSTOMER" ? "customers" : "suppliers",
    title: kind === "CUSTOMER" ? "Customers" : "Suppliers",
    columns: [
      { key: "code", header: "Code" },
      { key: "name", header: "Name" },
      { key: "email", header: "Email" },
      { key: "phone", header: "Phone" },
      { key: "mobile", header: "Mobile" },
      { key: "ntn", header: "NTN" },
      { key: "strn", header: "STRN" },
      { key: "billing", header: "Billing address" },
      { key: "terms", header: "Payment terms" },
      { key: "creditLimit", header: "Credit limit", numeric: true },
      { key: "balance", header: kind === "CUSTOMER" ? "Receivable" : "Payable", numeric: true },
      { key: "active", header: "Active" },
    ],
    async rows(ctx, sp) {
      const p = parseListParams(sp, { sorts: PARTY_SORTS, defaultSort: "name", defaultDir: "asc" });
      const rows = await db.party.findMany({
        where: partyWhere(ctx, kind, p),
        orderBy: { [p.sort]: p.dir },
        take: EXPORT_LIMIT,
        include: { paymentTerm: { select: { name: true } } },
      });
      const balances = await partyBalances(ctx, kind, rows.map((r) => r.id));
      return rows.map((r) => ({
        code: r.code,
        name: r.name,
        email: r.email,
        phone: r.phone,
        mobile: r.mobile,
        ntn: r.ntn,
        strn: r.strn,
        billing: formatAddress(readAddress(r.billingAddress)),
        terms: r.paymentTerm?.name ?? "Due on receipt",
        creditLimit: r.creditLimit?.toFixed(2) ?? null,
        balance: D(balances.get(r.id) ?? 0).toFixed(2),
        active: r.isActive ? "Yes" : "No",
      }));
    },
  };
}

export const customersExporter = partyExporter("CUSTOMER");
export const suppliersExporter = partyExporter("SUPPLIER");
