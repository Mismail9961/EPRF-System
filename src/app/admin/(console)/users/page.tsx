import type { Metadata } from "next";
import Link from "next/link";
import { Search } from "lucide-react";

import { StatusBadge } from "@/components/common/status-badge";
import { DataTablePagination } from "@/components/data-table/pagination";
import { EmptyState, PageHeader, PageShell } from "@/components/layout/page-header";
import { DeleteUserButton } from "@/components/platform/delete-dialogs";
import { adminListParams, fmtDate } from "@/components/platform/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PAGE_SIZES, type SearchParams } from "@/lib/list-params";
import { ROLE_LABELS } from "@/lib/permissions";
import { requirePlatformAdminPage } from "@/server/platform";
import { recentAdminActions } from "@/server/services/platform/delete";
import { listUsers } from "@/server/services/platform/users";

export const metadata: Metadata = { title: "Users" };

export default async function AdminUsersPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const admin = await requirePlatformAdminPage();
  const { q, page, pageSize } = adminListParams(await searchParams, PAGE_SIZES);
  const [data, actions] = await Promise.all([listUsers(admin, { q, page, pageSize }), recentAdminActions(admin)]);

  return (
    <PageShell>
      <PageHeader title="Users" description="Everyone with a Ledgerly login, newest first, and the companies they belong to. A login that belongs to no company has no access and can be deleted." />

      <form method="get" action="/admin/users" className="flex max-w-lg gap-2" role="search">
        <Input name="q" defaultValue={q} placeholder="Name or email" aria-label="Search users" />
        <Button type="submit" variant="outline"><Search className="size-4" aria-hidden="true" />Search</Button>
      </form>

      {data.rows.length === 0 ? (
        <EmptyState title="No users match" description={q ? "Try a different name or email." : "Nobody has signed up yet."} />
      ) : (
        <div className="bg-card overflow-x-auto rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow><TableHead>User</TableHead><TableHead>Email</TableHead><TableHead>Sign-in</TableHead><TableHead>Companies</TableHead><TableHead>Joined</TableHead><TableHead>Last active</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {data.rows.map((u) => (
                <TableRow key={u.id}>
                  <TableCell className="max-w-56">
                    <p className="truncate font-medium">{u.name}</p>
                    {u.admin ? <StatusBadge status="ADMIN" tone="brand" label="Ledgerly admin" className="mt-1" /> : null}
                  </TableCell>
                  <TableCell className="max-w-64">
                    <p className="truncate">{u.email}</p>
                    <p className={`text-xs ${u.emailVerified ? "text-muted-foreground" : "text-warning-foreground dark:text-warning"}`}>{u.emailVerified ? "Verified" : "Not verified"}</p>
                  </TableCell>
                  <TableCell className="text-xs">{u.signIn.join(", ") || "—"}</TableCell>
                  <TableCell className="min-w-56 text-sm">
                    {u.companies.length === 0 ? <span className="text-muted-foreground">None</span> : (
                      <ul className="space-y-0.5">
                        {u.companies.map((c) => (
                          <li key={c.id}><Link className="text-primary hover:underline" href={`/admin/companies/${c.id}`}>{c.name}</Link> <span className="text-muted-foreground text-xs">{ROLE_LABELS[c.role]}</span></li>
                        ))}
                      </ul>
                    )}
                  </TableCell>
                  <TableCell className="text-xs whitespace-nowrap">{fmtDate(u.createdAt)}</TableCell>
                  <TableCell className="text-xs whitespace-nowrap">{u.lastActiveAt ? fmtDate(u.lastActiveAt, true) : "Never"}</TableCell>
                  <TableCell className="text-right">
                    {u.companies.length === 0 && !u.listedAdmin && u.id !== admin.userId ? <DeleteUserButton user={{ id: u.id, name: u.name, email: u.email }} /> : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <DataTablePagination total={data.total} page={page} pageSize={pageSize} />

      {actions.length > 0 ? (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold">Admin log</h2>
          <ul className="bg-card divide-y rounded-xl border text-sm">
            {actions.map((a) => (
              <li key={a.id} className="flex flex-wrap justify-between gap-2 px-4 py-2.5">
                <span>{a.summary}</span>
                <span className="text-muted-foreground text-xs whitespace-nowrap">{a.adminEmail} · {fmtDate(a.createdAt, true)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </PageShell>
  );
}
