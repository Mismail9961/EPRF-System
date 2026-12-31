import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { DetailList, Panel, Stat } from "@/components/common/display";
import { StatusBadge } from "@/components/common/status-badge";
import { EmptyState, PageHeader, PageShell } from "@/components/layout/page-header";
import { DeleteCompanyButton } from "@/components/platform/delete-dialogs";
import { STAGE_TONE, fmtDate } from "@/components/platform/shared";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DOC_TYPES } from "@/lib/documents/config";
import { FBR_SCENARIOS } from "@/lib/fbr/constants";
import { formatRemaining, offlineDeadline } from "@/lib/fbr/rules";
import { ROLE_LABELS } from "@/lib/permissions";
import { FBR_STAGE_LABELS } from "@/lib/platform";
import { requirePlatformAdminPage } from "@/server/platform";
import { companyDetail } from "@/server/services/platform/company";
import { companyDeletionPreview } from "@/server/services/platform/delete";

export const metadata: Metadata = { title: "Company" };

const envLabel = (e: string | null) => (e === "PRODUCTION" ? "Production" : e === "SANDBOX" ? "Sandbox" : "—");

export default async function PlatformCompanyPage({ params }: { params: Promise<{ id: string }> }) {
  const admin = await requirePlatformAdminPage();
  const { id } = await params;
  const [d, deletion] = await Promise.all([companyDetail(admin, id), companyDeletionPreview(admin, id)]);
  if (!d || !deletion) notFound();
  const p = d.profile;
  const now = Date.now();

  return (
    <PageShell>
      <Link href="/admin/companies" className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"><ArrowLeft className="size-4" aria-hidden="true" />All companies</Link>
      <PageHeader
        title={p.name}
        description={`${p.legalName && p.legalName !== p.name ? `${p.legalName} · ` : ""}${p.ntn ? `NTN ${p.ntn}` : "No NTN"}${p.strn ? ` · STRN ${p.strn}` : ""} · on Ledgerly since ${fmtDate(p.createdAt)}`}
        actions={<StatusBadge status={d.stage} tone={STAGE_TONE[d.stage]} label={FBR_STAGE_LABELS[d.stage]} />}
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Stat label="Accepted by FBR" value={String(d.stats.accepted)} />
        <Stat label="Waiting to send" value={String(d.stats.waiting)} tone={d.stats.waiting > 0 ? "danger" : "default"} hint={d.stats.oldestWaitingAt ? `Oldest ${formatRemaining(now - d.stats.oldestWaitingAt.getTime())}` : undefined} />
        <Stat label="Refused" value={String(d.stats.refused)} tone={d.stats.refused > 0 ? "danger" : "default"} />
        <Stat label="Sandbox scenarios passed" value={`${d.stats.scenariosPassed} / ${FBR_SCENARIOS.length}`} hint={d.scenarios.length > 0 ? d.scenarios.join(", ") : "None yet"} />
        <Stat label="Connection failures, 24 h" value={String(d.stats.connectionFailures24h)} tone={d.stats.connectionFailures24h > 0 ? "danger" : "default"} hint="Token refused, IP not whitelisted or PRAL down" />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="FBR setup">
          <div className="space-y-4">
            {d.gaps.length > 0 ? (
              <p className="text-warning-foreground dark:text-warning text-sm">The company still has to fill in: {d.gaps.join(", ")}. FBR reporting cannot be switched on until it does.</p>
            ) : null}
            <DetailList
              items={[
                { label: "Reporting", value: p.fbrEnabled ? `On, ${envLabel(p.fbrEnvironment)}` : "Off" },
                { label: "Sandbox token", value: p.fbrSandboxTokenSetAt ? `Saved ${fmtDate(p.fbrSandboxTokenSetAt)}` : "Not saved" },
                { label: "Production token", value: p.fbrProductionTokenSetAt ? `Saved ${fmtDate(p.fbrProductionTokenSetAt)}` : "Not saved" },
                { label: "Province", value: p.fbrProvince ?? "—" },
                { label: "Business nature", value: p.fbrBusinessNature ?? "—" },
                { label: "Sector", value: p.fbrSector ?? "—" },
                { label: "Address", value: [p.addressLine1, p.city].filter(Boolean).join(", ") || "—" },
                { label: "Software registration no.", value: p.fbrSoftwareRegNo ?? "—" },
                { label: "Reference lists refreshed", value: p.fbrReferenceSyncedAt ? fmtDate(p.fbrReferenceSyncedAt, true) : "Never" },
                { label: "HS codes / units", value: `${d.references.HS_CODE ?? 0} / ${d.references.UOM ?? 0}` },
                { label: "Last PRAL call", value: d.stats.lastCallAt ? fmtDate(d.stats.lastCallAt, true) : "Never" },
              ]}
            />
          </div>
        </Panel>

        <Panel title={`Team (${d.members.length})`} bodyClassName="p-0">
          <Table>
            <TableHeader>
              <TableRow><TableHead>Name</TableHead><TableHead>Role</TableHead><TableHead>Joined</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {d.members.map((m) => (
                <TableRow key={m.email}>
                  <TableCell className="max-w-64">
                    <p className="truncate">{m.name}</p>
                    <p className="text-muted-foreground truncate text-xs">{m.email}{m.emailVerified ? "" : " · unverified"}</p>
                  </TableCell>
                  <TableCell>{ROLE_LABELS[m.role]}</TableCell>
                  <TableCell className="text-xs whitespace-nowrap">{fmtDate(m.joinedAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>
      </div>

      <Panel title="Invoices waiting or refused" bodyClassName="p-0">
        {d.attention.length === 0 ? (
          <div className="p-5"><EmptyState title="Nothing waiting" description="Every approved invoice of this company has reached FBR." /></div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Document</TableHead><TableHead>FBR</TableHead><TableHead className="text-right">Attempts</TableHead><TableHead>Waiting since</TableHead><TableHead>Reason</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {d.attention.map((a) => {
                  const deadline = a.fbrStatus === "OFFLINE" && a.fbrQueuedAt ? offlineDeadline(a.fbrQueuedAt).getTime() - now : null;
                  return (
                    <TableRow key={a.id}>
                      <TableCell className="whitespace-nowrap">
                        <p className="font-medium">{a.number}</p>
                        <p className="text-muted-foreground text-xs">{DOC_TYPES[a.type]?.one ?? a.type} · {fmtDate(a.date)} · {envLabel(a.fbrEnvironment)}</p>
                      </TableCell>
                      <TableCell><StatusBadge status={a.fbrStatus ?? "PENDING"} /></TableCell>
                      <TableCell className="tabular text-right">{a.fbrAttempts}</TableCell>
                      <TableCell className="text-xs whitespace-nowrap">
                        {a.fbrQueuedAt ? fmtDate(a.fbrQueuedAt, true) : "—"}
                        {deadline !== null ? <p className={deadline <= 0 ? "text-destructive" : "text-muted-foreground"}>{deadline <= 0 ? "Past FBR's 24-hour limit" : `${formatRemaining(deadline)} left to upload`}</p> : null}
                      </TableCell>
                      <TableCell className="max-w-md text-sm break-words">{a.problem ?? "—"}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </Panel>

      <Panel title="Recent PRAL calls" bodyClassName="p-0">
        {d.log.length === 0 ? (
          <div className="p-5"><EmptyState title="No calls yet" description="This company has not reached PRAL from Ledgerly." /></div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead><TableHead>Endpoint</TableHead><TableHead>Env</TableHead><TableHead>Outcome</TableHead><TableHead className="text-right">HTTP</TableHead><TableHead className="text-right">ms</TableHead><TableHead>Detail</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {d.log.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="text-xs whitespace-nowrap">{fmtDate(l.createdAt, true)}</TableCell>
                    <TableCell className="font-mono text-xs">{l.endpoint}</TableCell>
                    <TableCell className="text-xs">{envLabel(l.environment)}</TableCell>
                    <TableCell><StatusBadge status={l.outcome.toUpperCase()} tone={l.outcome === "valid" || l.outcome === "ok" ? "success" : l.outcome === "invalid" ? "warning" : "danger"} label={l.outcome} /></TableCell>
                    <TableCell className="tabular text-right text-xs">{l.httpStatus ?? "—"}</TableCell>
                    <TableCell className="tabular text-right text-xs">{l.durationMs}</TableCell>
                    <TableCell className="max-w-md text-xs break-words">{[l.documentNumber, l.problem].filter(Boolean).join(": ") || "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Panel>

      <Panel title="Delete company">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="text-muted-foreground max-w-2xl text-sm">
            Removes {p.name} and all of its books, settings and files from Ledgerly for good. Members who belong to no other company can be deleted with it. The deletion is recorded in the admin log.
          </p>
          <DeleteCompanyButton company={deletion} selfUserId={admin.userId} />
        </div>
      </Panel>
    </PageShell>
  );
}
