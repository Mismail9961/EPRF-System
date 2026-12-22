import type { Metadata } from "next";
import Link from "next/link";
import { BookOpen, Plus, Scale } from "lucide-react";

import { AccountDialog } from "@/components/accounts/account-dialog";
import { SUBTYPE_LABELS, TYPE_LABELS } from "@/components/accounts/labels";
import { LinkTabs } from "@/components/common/link-tabs";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatters } from "@/lib/format";
import { can } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { ACCOUNT_TYPES } from "@/lib/validations/accounts";
import { accountTree } from "@/server/services/accounts";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Chart of Accounts" };

export default async function AccountsPage({ searchParams }: { searchParams: Promise<{ type?: string; inactive?: string; q?: string }> }) {
  const ctx = await requirePagePermission("accounts", "view");
  const sp = await searchParams;
  const type = (ACCOUNT_TYPES as readonly string[]).includes(sp.type ?? "") ? sp.type : undefined;
  const showInactive = sp.inactive === "1";
  const q = (sp.q ?? "").trim().toLowerCase();

  const tree = await accountTree(ctx);
  const f = formatters(ctx);
  const canEdit = can(ctx.permissions, "accounts", "edit");

  const rows = tree.filter(
    (a) =>
      (!type || a.type === type) &&
      (showInactive || a.isActive) &&
      (!q || a.code.toLowerCase().includes(q) || a.name.toLowerCase().includes(q)),
  );
  const parents = tree.filter((a) => a.isActive).map((a) => ({ id: a.id, code: a.code, name: a.name, type: a.type }));

  const href = (t?: string, inactive = showInactive) => {
    const p = new URLSearchParams();
    if (t) p.set("type", t);
    if (inactive) p.set("inactive", "1");
    if (q) p.set("q", q);
    const s = p.toString();
    return s ? `/accounts?${s}` : "/accounts";
  };

  return (
    <PageShell>
      <PageHeader
        title="Chart of Accounts"
        description="Every account in the ledger, with its balance today. Click an account for its transactions."
        actions={
          <>
            <Button asChild variant="outline"><Link href="/accounts/journals"><BookOpen className="size-4" aria-hidden="true" />Journal entries</Link></Button>
            {can(ctx.permissions, "accounts", "approve") ? (
              <Button asChild variant="outline"><Link href="/accounts/opening-balances"><Scale className="size-4" aria-hidden="true" />Opening balances</Link></Button>
            ) : null}
            {canEdit ? (
              <AccountDialog parents={parents} trigger={<Button><Plus className="size-4" aria-hidden="true" />New account</Button>} />
            ) : null}
          </>
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <LinkTabs
          label="Account types"
          className="flex-1"
          items={[
            { href: href(undefined), label: "All", active: !type },
            ...ACCOUNT_TYPES.map((t) => ({ href: href(t), label: TYPE_LABELS[t] ?? t, active: type === t })),
          ]}
        />
        <div className="flex items-center gap-3">
          <form action="/accounts" className="flex items-center gap-2">
            {type ? <input type="hidden" name="type" value={type} /> : null}
            {showInactive ? <input type="hidden" name="inactive" value="1" /> : null}
            <label htmlFor="coa-q" className="sr-only">Search accounts</label>
            <input
              id="coa-q"
              name="q"
              defaultValue={sp.q ?? ""}
              placeholder="Search code or name"
              className="border-input bg-background focus-visible:ring-ring/50 h-9 w-48 rounded-md border px-3 text-sm focus-visible:ring-[3px] focus-visible:outline-none"
            />
          </form>
          <Link href={href(type, !showInactive)} className="text-muted-foreground hover:text-foreground text-sm whitespace-nowrap underline-offset-4 hover:underline">
            {showInactive ? "Hide inactive" : "Show inactive"}
          </Link>
        </div>
      </div>

      <div className="bg-card overflow-hidden rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-28">Code</TableHead>
              <TableHead>Name</TableHead>
              <TableHead className="hidden md:table-cell">Type</TableHead>
              <TableHead className="text-right">Balance ({ctx.baseCurrency})</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow><TableCell colSpan={4} className="text-muted-foreground py-10 text-center">No accounts match.</TableCell></TableRow>
            ) : (
              rows.map((a) => (
                <TableRow key={a.id} className={cn(!a.isActive && "opacity-60")}>
                  <TableCell className="tabular font-mono text-xs">{a.code}</TableCell>
                  <TableCell>
                    <div style={{ paddingLeft: `${(type || q ? 0 : a.depth) * 1.25}rem` }} className="flex flex-wrap items-center gap-2">
                      <Link href={`/accounts/${a.id}`} className={cn("hover:underline underline-offset-4", a.hasChildren && "font-semibold")}>
                        {a.name}
                      </Link>
                      {a.isSystem ? <Badge variant="secondary" className="text-[10px]">System</Badge> : null}
                      {!a.isActive ? <Badge variant="outline" className="text-[10px]">Inactive</Badge> : null}
                    </div>
                  </TableCell>
                  <TableCell className="text-muted-foreground hidden md:table-cell">{SUBTYPE_LABELS[a.subType] ?? a.subType}</TableCell>
                  <TableCell className={cn("tabular text-right", a.hasChildren && "font-semibold")}>
                    {f.signed(a.hasChildren ? a.rollup : a.balance)}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </PageShell>
  );
}
