import Link from "next/link";
import { Plus, Users } from "lucide-react";

import { StatusBadge } from "@/components/common/status-badge";
import { type BulkAction, type DataColumn, DataTable } from "@/components/data-table/data-table";
import { EmptyState, PageHeader, PageShell } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { formatters } from "@/lib/format";
import { D } from "@/lib/money";
import { type SearchParams, parseListParams } from "@/lib/list-params";
import { can } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { EMPTY_ADDRESS, type PartyInput, type PartyKind, readAddress } from "@/lib/validations/parties";
import {
  deactivateCustomers,
  deactivateSuppliers,
  deleteCustomers,
  deleteSuppliers,
  reactivateCustomers,
  reactivateSuppliers,
} from "@/server/actions/parties";
import { PARTY_SORTS, listParties } from "@/server/services/parties";
import type { TenantContext } from "@/server/tenant";

export const PARTY_COPY = {
  CUSTOMER: { module: "customers", base: "/customers", title: "Customers", one: "customer", One: "Customer", balance: "Receivable" },
  SUPPLIER: { module: "suppliers", base: "/suppliers", title: "Suppliers", one: "supplier", One: "Supplier", balance: "Payable" },
} as const;

const columns = (balance: string, currency: string): DataColumn[] => [
  { key: "name", header: "Name", sortKey: "name", mobile: "title" },
  { key: "code", header: "Code", sortKey: "code", mobile: "subtitle" },
  { key: "contact", header: "Contact", mobile: "field" },
  { key: "terms", header: "Terms", mobile: "hidden" },
  { key: "balance", header: `${balance} (${currency})`, align: "right", mobile: "field" },
];

export async function PartyListPage({ ctx, kind, searchParams }: { ctx: TenantContext; kind: PartyKind; searchParams: SearchParams }) {
  const copy = PARTY_COPY[kind];
  const p = parseListParams(searchParams, { sorts: PARTY_SORTS, defaultSort: "name", defaultDir: "asc" });
  const { rows, total } = await listParties(ctx, kind, p);
  const f = formatters(ctx);
  const canCreate = can(ctx.permissions, copy.module, "create");
  const canEdit = can(ctx.permissions, copy.module, "edit");
  const canDelete = can(ctx.permissions, copy.module, "delete");

  const bulk: BulkAction[] = [
    ...(canEdit && p.status !== "inactive"
      ? [{ label: "Make inactive", run: kind === "CUSTOMER" ? deactivateCustomers : deactivateSuppliers, successMessage: "Made inactive." }]
      : []),
    ...(canEdit && p.status !== "" ? [{ label: "Reactivate", run: kind === "CUSTOMER" ? reactivateCustomers : reactivateSuppliers, successMessage: "Reactivated." }] : []),
    ...(canDelete
      ? [{
          label: "Delete",
          destructive: true,
          confirm: `Delete the selected ${copy.one}s? Any with transactions are refused; make those inactive instead.`,
          run: kind === "CUSTOMER" ? deleteCustomers : deleteSuppliers,
          successMessage: "Deleted.",
        }]
      : []),
  ];

  const isEmpty = total === 0 && !p.q && p.status === "";

  return (
    <PageShell>
      <PageHeader
        title={copy.title}
        description={kind === "CUSTOMER" ? "Who you sell to, and what each one owes you." : "Who you buy from, and what you owe each one."}
        actions={canCreate ? <Button asChild><Link href={`${copy.base}/new`}><Plus className="size-4" aria-hidden="true" />New {copy.one}</Link></Button> : null}
      />
      {isEmpty ? (
        <EmptyState
          icon={Users}
          title={`No ${copy.one}s yet`}
          description={kind === "CUSTOMER" ? "Add a customer to start quoting and invoicing." : "Add a supplier to start raising purchase orders and bills."}
          action={canCreate ? <Button asChild><Link href={`${copy.base}/new`}>Add a {copy.one}</Link></Button> : undefined}
        />
      ) : (
        <DataTable
          columns={columns(copy.balance, ctx.baseCurrency)}
          total={total}
          page={p.page}
          pageSize={p.pageSize}
          sort={p.sort}
          dir={p.dir}
          searchPlaceholder="Search name, code, email, phone or NTN"
          exportEntity={copy.module}
          bulkActions={bulk}
          filters={[{ kind: "select", param: "status", label: "Status", options: [{ value: "inactive", label: "Inactive" }, { value: "all", label: "Active and inactive" }] }]}
          rows={rows.map((r) => ({
            id: r.id,
            href: `${copy.base}/${r.id}`,
            cells: {
              name: (
                <span className="inline-flex flex-wrap items-center gap-2 font-medium">
                  {r.name}
                  {r.type === "BOTH" ? <StatusBadge status="BOTH" tone="brand" label={kind === "CUSTOMER" ? "Also supplier" : "Also customer"} /> : null}
                  {!r.isActive ? <StatusBadge status="INACTIVE" /> : null}
                </span>
              ),
              code: <span className="text-muted-foreground font-mono text-xs">{r.code}</span>,
              contact: <span className="text-muted-foreground">{r.email ?? r.mobile ?? r.phone ?? "—"}</span>,
              terms: r.paymentTerm?.name ?? "Due on receipt",
              balance: <span className={cn("tabular", r.balance.isNegative() && "text-success")}>{f.signed(r.balance)}</span>,
            },
          }))}
          empty="Nothing matches these filters."
        />
      )}
    </PageShell>
  );
}

/** Form defaults from a stored party (or blank for a new one). */
export function partyDefaults(
  kind: PartyKind,
  party?: {
    id: string; type: string; code: string; name: string; displayName: string | null; email: string | null; phone: string | null;
    mobile: string | null; website: string | null; ntn: string | null; strn: string | null; billingAddress: unknown; shippingAddress: unknown;
    paymentTermId: string | null; creditLimit: { toString(): string } | null; currency: string | null; openingBalance: { toString(): string };
    openingBalanceDate: Date | null; notes: string | null; fbrProvince: string | null; fbrRegistrationType: string | null;
  },
  defaultTermId = "",
): PartyInput {
  if (!party) {
    return {
      id: "", kind, alsoOther: false, code: "", name: "", displayName: "", email: "", phone: "", mobile: "", website: "", ntn: "", strn: "",
      billingAddress: { ...EMPTY_ADDRESS }, shippingSame: true, shippingAddress: { ...EMPTY_ADDRESS }, paymentTermId: defaultTermId,
      creditLimit: "", currency: "", openingBalance: "", openingBalanceDate: "", notes: "", fbrProvince: "", fbrRegistrationType: "",
    };
  }
  const billing = readAddress(party.billingAddress);
  const shipping = readAddress(party.shippingAddress);
  const amount = party.openingBalance.toString();
  return {
    id: party.id,
    kind,
    alsoOther: party.type === "BOTH",
    code: party.code,
    name: party.name,
    displayName: party.displayName ?? "",
    email: party.email ?? "",
    phone: party.phone ?? "",
    mobile: party.mobile ?? "",
    website: party.website ?? "",
    ntn: party.ntn ?? "",
    strn: party.strn ?? "",
    billingAddress: billing,
    shippingSame: JSON.stringify(billing) === JSON.stringify(shipping),
    shippingAddress: shipping,
    paymentTermId: party.paymentTermId ?? "",
    creditLimit: party.creditLimit ? party.creditLimit.toString() : "",
    currency: party.currency ?? "",
    openingBalance: D(amount).isZero() ? "" : amount,
    openingBalanceDate: party.openingBalanceDate ? party.openingBalanceDate.toISOString().slice(0, 10) : "",
    notes: party.notes ?? "",
    fbrProvince: party.fbrProvince ?? "",
    fbrRegistrationType: party.fbrRegistrationType === "REGISTERED" || party.fbrRegistrationType === "UNREGISTERED" ? party.fbrRegistrationType : "",
  };
}
