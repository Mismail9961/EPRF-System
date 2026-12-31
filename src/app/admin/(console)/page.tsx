import type { Metadata } from "next";
import Link from "next/link";

import { Panel, Stat } from "@/components/common/display";
import { StatusBadge } from "@/components/common/status-badge";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { STAGE_TONE, fmtDate } from "@/components/platform/shared";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FBR_STAGES, FBR_STAGE_LABELS, monthLabel } from "@/lib/platform";
import { requirePlatformAdminPage } from "@/server/platform";
import { platformOverview } from "@/server/services/platform/overview";

export const metadata: Metadata = { title: "Overview" };

export default async function AdminOverviewPage() {
  const admin = await requirePlatformAdminPage();
  const o = await platformOverview(admin);
  const peak = Math.max(1, ...o.months.map((m) => Math.max(m.companies, m.users)));

  return (
    <PageShell>
      <PageHeader title="Overview" description="Every customer on Ledgerly at a glance. Counts only: each company keeps its books in its own currency, so amounts are not added across companies." />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Customer companies" value={o.companies.total.toLocaleString()} hint={`${o.companies.last7} new in 7 days, ${o.companies.last30} in 30`} />
        <Stat label="Active companies, 30 days" value={o.companies.active30.toLocaleString()} hint="Created at least one document" />
        <Stat label="Users" value={o.users.total.toLocaleString()} hint={`${o.users.verified} verified, ${o.users.last30} new in 30 days`} />
        <Stat label="Users signed in, 30 days" value={o.users.signedIn30.toLocaleString()} />
        <Stat label="Sales invoices issued, 30 days" value={o.activity.invoices30.toLocaleString()} />
        <Stat label="Documents created, 30 days" value={o.activity.documents30.toLocaleString()} hint="Every sales and purchase document" />
        <Stat label="Live on FBR" value={o.stageCounts.live.toLocaleString()} tone={o.stageCounts.live > 0 ? "success" : "default"} hint={`${o.stageCounts.testing} on sandbox`} />
        <Stat label="FBR not started" value={o.stageCounts["not-started"].toLocaleString()} hint={`${o.stageCounts["token-saved"]} saved a token but have not switched on`} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Sign-ups, last 12 months" bodyClassName="p-0">
          <Table>
            <TableHeader>
              <TableRow><TableHead>Month</TableHead><TableHead className="text-right">Companies</TableHead><TableHead className="text-right">Users</TableHead><TableHead className="w-1/2"><span className="sr-only">Chart</span></TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {[...o.months].reverse().map((m) => (
                <TableRow key={m.month}>
                  <TableCell className="whitespace-nowrap">{monthLabel(m.month)}</TableCell>
                  <TableCell className="tabular text-right">{m.companies}</TableCell>
                  <TableCell className="tabular text-right">{m.users}</TableCell>
                  <TableCell aria-hidden="true">
                    <div className="space-y-1">
                      <div className="bg-primary h-1.5 rounded-full" style={{ width: `${(m.companies / peak) * 100}%` }} />
                      <div className="bg-muted-foreground/40 h-1.5 rounded-full" style={{ width: `${(m.users / peak) * 100}%` }} />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>

        <Panel title="FBR Digital Invoicing" actions={<Link className="text-primary text-sm hover:underline" href="/admin/companies">See companies</Link>}>
          <ul className="space-y-3 text-sm">
            {FBR_STAGES.map((s) => (
              <li key={s} className="flex items-center justify-between gap-3">
                <Link href={`/admin/companies?stage=${s}`} className="hover:underline"><StatusBadge status={s} tone={STAGE_TONE[s]} label={FBR_STAGE_LABELS[s]} /></Link>
                <span className="tabular font-medium">{o.stageCounts[s]}</span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <Panel title="Newest companies" actions={<Link className="text-primary text-sm hover:underline" href="/admin/companies">All companies</Link>} bodyClassName="p-0">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow><TableHead>Company</TableHead><TableHead>Owner</TableHead><TableHead>Joined</TableHead><TableHead className="text-right">Members</TableHead><TableHead className="text-right">Documents</TableHead><TableHead>FBR</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {o.latest.length === 0 ? (
                <TableRow><TableCell colSpan={6} className="text-muted-foreground py-8 text-center">No companies yet.</TableCell></TableRow>
              ) : o.latest.map((c) => (
                <TableRow key={c.id}>
                  <TableCell>
                    <Link className="text-primary font-medium hover:underline" href={`/admin/companies/${c.id}`}>{c.name}</Link>
                    <p className="text-muted-foreground text-xs">{c.ntn ? `NTN ${c.ntn}` : "No NTN"}</p>
                  </TableCell>
                  <TableCell className="max-w-56">{c.owner ? <><p className="truncate">{c.owner.name}</p><p className="text-muted-foreground truncate text-xs">{c.owner.email}</p></> : "—"}</TableCell>
                  <TableCell className="text-xs whitespace-nowrap">{fmtDate(c.createdAt)}</TableCell>
                  <TableCell className="tabular text-right">{c.members}</TableCell>
                  <TableCell className="tabular text-right">{c.documents.toLocaleString()}</TableCell>
                  <TableCell><StatusBadge status={c.stage} tone={STAGE_TONE[c.stage]} label={FBR_STAGE_LABELS[c.stage]} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Panel>
    </PageShell>
  );
}
