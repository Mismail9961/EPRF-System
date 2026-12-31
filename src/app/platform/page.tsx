import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, CircleAlert, Search } from "lucide-react";

import { LinkTabs } from "@/components/common/link-tabs";
import { Panel, Stat } from "@/components/common/display";
import { StatusBadge } from "@/components/common/status-badge";
import { STAGE_TONE, fmtDate } from "@/components/platform/shared";
import { DataTablePagination } from "@/components/data-table/pagination";
import { EmptyState, PageHeader, PageShell } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FBR_SCENARIOS } from "@/lib/fbr/constants";
import { formatRemaining } from "@/lib/fbr/rules";
import { PAGE_SIZES, type SearchParams } from "@/lib/list-params";
import { FBR_STAGES, FBR_STAGE_LABELS, type FbrStage, parseFbrStage, platformFbrReadiness } from "@/lib/platform";
import { requirePlatformAdminPage } from "@/server/platform";
import { listCompanies } from "@/server/services/platform/companies";


export const metadata: Metadata = { title: "Companies" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

function href(base: { q: string; stage: FbrStage | null; attention: boolean }, change: Partial<{ stage: FbrStage | null; attention: boolean }>) {
  const next = { ...base, ...change };
  const qs = new URLSearchParams();
  if (next.q) qs.set("q", next.q);
  if (next.stage) qs.set("stage", next.stage);
  if (next.attention) qs.set("attention", "1");
  const s = qs.toString();
  return s ? `/platform?${s}` : "/platform";
}

export default async function PlatformCompaniesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const admin = await requirePlatformAdminPage();
  const sp = await searchParams;
  const q = one(sp.q).slice(0, 100);
  const stage = parseFbrStage(one(sp.stage));
  const attention = one(sp.attention) === "1";
  const page = Math.max(1, Number.parseInt(one(sp.page), 10) || 1);
  const requested = Number.parseInt(one(sp.pageSize), 10);
  const pageSize = (PAGE_SIZES as readonly number[]).includes(requested) ? requested : PAGE_SIZES[0];

  const data = await listCompanies(admin, { q, stage, attention, page, pageSize });
  const readiness = platformFbrReadiness(process.env);
  const base = { q, stage, attention };
  const all = FBR_STAGES.reduce((n, s) => n + data.stageCounts[s], 0);
  const now = Date.now();

  return (
    <PageShell>
      <PageHeader title="Companies" description="Every company on this Ledgerly deployment and how far each has got with FBR Digital Invoicing. Read-only: companies change their own FBR settings." />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Stat label="Companies" value={String(all)} />
        <Stat label="Live on FBR" value={String(data.stageCounts.live)} tone={data.stageCounts.live > 0 ? "success" : "default"} />
        <Stat label="Sandbox on" value={String(data.stageCounts.testing)} />
        <Stat label="Token saved, not on" value={String(data.stageCounts["token-saved"])} />
        <Stat label="Need attention" value={String(data.attentionCount)} tone={data.attentionCount > 0 ? "danger" : "default"} hint="Invoices waiting or refused" />
      </div>

      <Panel title="This deployment">
        <ul className="grid gap-3 text-sm sm:grid-cols-2">
          {readiness.map((r) => (
            <li key={r.variable} className="flex gap-2">
              {r.ok ? <CheckCircle2 className="text-success mt-0.5 size-4 shrink-0" aria-hidden="true" /> : <CircleAlert className="text-warning mt-0.5 size-4 shrink-0" aria-hidden="true" />}
              <div className="min-w-0">
                <p className="font-medium">{r.label} <span className="text-muted-foreground font-mono text-xs">{r.variable}</span></p>
                <p className="text-muted-foreground break-words">{r.ok ? "" : "Missing. "}{r.detail}</p>
              </div>
            </li>
          ))}
        </ul>
      </Panel>

      <div className="space-y-4">
        <form method="get" action="/platform" className="flex max-w-lg gap-2" role="search">
          {stage ? <input type="hidden" name="stage" value={stage} /> : null}
          {attention ? <input type="hidden" name="attention" value="1" /> : null}
          <Input name="q" defaultValue={q} placeholder="Company name, NTN or slug" aria-label="Search companies" />
          <Button type="submit" variant="outline"><Search className="size-4" aria-hidden="true" />Search</Button>
        </form>

        <LinkTabs
          label="FBR stage"
          items={[
            { href: href(base, { stage: null, attention: false }), label: "All", active: !stage && !attention, count: all },
            ...FBR_STAGES.map((s) => ({ href: href(base, { stage: s, attention: false }), label: FBR_STAGE_LABELS[s], active: stage === s && !attention, count: data.stageCounts[s] })),
            { href: href(base, { stage: null, attention: true }), label: "Need attention", active: attention, count: data.attentionCount },
          ]}
        />

        {data.rows.length === 0 ? (
          <EmptyState title="No companies match" description={q ? "Try a different name or NTN." : "No company is at this stage yet."} />
        ) : (
          <div className="bg-card overflow-x-auto rounded-xl border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Company</TableHead>
                  <TableHead>Owner</TableHead>
                  <TableHead>FBR stage</TableHead>
                  <TableHead>Profile</TableHead>
                  <TableHead className="text-right">Scenarios</TableHead>
                  <TableHead className="text-right">Accepted</TableHead>
                  <TableHead className="text-right">Waiting</TableHead>
                  <TableHead className="text-right">Refused</TableHead>
                  <TableHead>Last PRAL call</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.rows.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="min-w-48">
                      <Link className="text-primary font-medium hover:underline" href={`/platform/companies/${r.id}`}>{r.name}</Link>
                      <p className="text-muted-foreground text-xs">{r.ntn ? `NTN ${r.ntn}` : "No NTN"} · {r.members} member{r.members === 1 ? "" : "s"} · since {fmtDate(r.createdAt)}</p>
                    </TableCell>
                    <TableCell className="max-w-56">
                      {r.owner ? (
                        <>
                          <p className="truncate">{r.owner.name}</p>
                          <p className="text-muted-foreground truncate text-xs">{r.owner.email}</p>
                        </>
                      ) : "—"}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={r.stage} tone={STAGE_TONE[r.stage]} label={FBR_STAGE_LABELS[r.stage]} />
                      <p className="text-muted-foreground mt-1 text-xs">Tokens: {[r.sandboxToken ? "sandbox" : null, r.productionToken ? "production" : null].filter(Boolean).join(", ") || "none"}</p>
                    </TableCell>
                    <TableCell className="text-xs">
                      {r.gaps.length === 0 ? <span className="text-success">Complete</span> : <span className="text-warning-foreground dark:text-warning">Missing {r.gaps.join(", ")}</span>}
                    </TableCell>
                    <TableCell className="tabular text-right">{r.scenariosPassed} / {FBR_SCENARIOS.length}</TableCell>
                    <TableCell className="tabular text-right">{r.accepted}</TableCell>
                    <TableCell className={`tabular text-right ${r.waiting > 0 ? "text-destructive font-medium" : ""}`}>
                      {r.waiting}
                      {r.oldestWaitingAt ? <p className="text-muted-foreground text-xs font-normal">oldest {formatRemaining(now - r.oldestWaitingAt.getTime())}</p> : null}
                    </TableCell>
                    <TableCell className={`tabular text-right ${r.refused > 0 ? "text-destructive font-medium" : ""}`}>{r.refused}</TableCell>
                    <TableCell className="text-xs whitespace-nowrap">
                      {r.lastCallAt ? fmtDate(r.lastCallAt, true) : "Never"}
                      {r.connectionFailures24h > 0 ? <p className="text-destructive">{r.connectionFailures24h} connection failure{r.connectionFailures24h === 1 ? "" : "s"} in 24 h</p> : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        <DataTablePagination total={data.total} page={page} pageSize={pageSize} />
      </div>
    </PageShell>
  );
}
