import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, Circle, CircleAlert, RefreshCw, Send } from "lucide-react";

import { DetailList, Panel, Stat } from "@/components/common/display";
import { StatusBadge } from "@/components/common/status-badge";
import { FbrActionButton } from "@/components/fbr/fbr-controls";
import { FbrSettingsForm, FbrTokenCard } from "@/components/fbr/fbr-settings-forms";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FBR_PROVINCES } from "@/lib/fbr/constants";
import { formatters } from "@/lib/format";
import { can } from "@/lib/permissions";
import { documentHref } from "@/lib/source-links";
import { refreshFbrReference, sendQueuedToFbr } from "@/server/actions/fbr";
import { fbrOptions } from "@/server/services/fbr/reference";
import { fbrOverview } from "@/server/services/fbr/settings";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "FBR Digital Invoicing" };

function Step({ n, done, title, children }: { n: number; done: boolean | null; title: string; children: React.ReactNode }) {
  const Icon = done === true ? CheckCircle2 : done === false ? CircleAlert : Circle;
  return (
    <li className="flex gap-3">
      <Icon className={`mt-0.5 size-5 shrink-0 ${done === true ? "text-success" : done === false ? "text-warning" : "text-muted-foreground"}`} aria-hidden="true" />
      <div className="min-w-0 space-y-1 text-sm">
        <p className="font-medium">{n}. {title}</p>
        <div className="text-muted-foreground space-y-1">{children}</div>
      </div>
    </li>
  );
}

export default async function FbrSettingsPage() {
  const ctx = await requirePagePermission("settings", "view");
  const canEdit = can(ctx.permissions, "settings", "edit");
  const [o, ref] = await Promise.all([fbrOverview(ctx), fbrOptions(ctx, ["PROVINCE"])]);
  const f = formatters(ctx);
  const c = o.config;
  const passed = o.scenarios.filter((s) => s.passed).length;
  const waiting = (o.counts.QUEUED ?? 0) + (o.counts.OFFLINE ?? 0);
  const live = c.fbrEnabled && c.fbrEnvironment === "PRODUCTION";

  return (
    <>
      <Panel
        title="FBR Digital Invoicing"
        actions={canEdit && c.fbrEnabled && waiting > 0 ? <FbrActionButton label={`Send ${waiting} waiting`} icon={<Send className="size-4" aria-hidden="true" />} action={sendQueuedToFbr} input={{}} /> : null}
      >
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={c.fbrEnabled ? "ACTIVE" : "INACTIVE"} label={c.fbrEnabled ? "On" : "Off"} />
            {c.fbrEnabled ? <StatusBadge status={live ? "POSTED" : "PENDING"} label={live ? "Production" : "Sandbox"} /> : null}
          </div>
          <p className="text-sm">
            Every sales-tax-registered business must send each sale invoice to FBR in real time and print FBR&apos;s invoice number, QR code and the Digital Invoicing logo on it.
            Ledgerly does this through PRAL&apos;s Digital Invoicing API on your behalf, with your own token, with PRAL as your licensed integrator.
          </p>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Stat label="Accepted" value={String(o.counts.ACCEPTED ?? 0)} />
            <Stat label="Waiting to send" value={String(waiting)} tone={waiting > 0 ? "danger" : "default"} />
            <Stat label="Refused" value={String(o.counts.REJECTED ?? 0)} tone={(o.counts.REJECTED ?? 0) > 0 ? "danger" : "default"} />
            <Stat label="Sandbox scenarios passed" value={`${passed} / ${o.scenarios.length}`} />
          </div>
          {!o.outbound.keyConfigured ? (
            <p className="text-warning-foreground dark:text-warning text-sm">The server has no FBR_TOKEN_KEY, so tokens cannot be saved yet. Whoever runs Ledgerly needs to set it (see the README).</p>
          ) : null}
        </div>
      </Panel>

      <Panel title="Getting set up in IRIS">
        <ol className="space-y-4">
          <Step n={1} done={null} title="Log in to IRIS">
            <p>At iris.fbr.gov.pk, with the business&apos;s registration number and password, open <strong>Digital Invoicing</strong> from the dashboard.</p>
          </Step>
          <Step n={2} done={null} title="Choose PRAL as licensed integrator">
            <p>On the <strong>API Integration</strong> tab choose <strong>Proceed with PRAL as Licensed Integrator</strong> and submit.</p>
          </Step>
          <Step n={3} done={Boolean(c.fbrBusinessNature && c.fbrSector)} title="Technical details">
            <p>Enter a technical contact, then ERP/System Provider <strong>Ledgerly</strong>, Software Type <strong>Cloud</strong>, Software Version <strong>1.0</strong>. Choose your Business Nature and Sector, and save the same two below: they decide which sandbox scenarios you are given.</p>
          </Step>
          <Step n={4} done={o.outbound.ips.length > 0} title="Whitelist Ledgerly's server addresses">
            {o.outbound.ips.length > 0 ? (
              <DetailList
                items={[
                  { label: "IP addresses", value: <span className="font-mono">{o.outbound.ips.join(", ")}</span> },
                  { label: "Hosting company", value: o.outbound.host ?? "—" },
                  { label: "Country", value: o.outbound.country ?? "—" },
                ]}
              />
            ) : (
              <p>The server&apos;s fixed outbound addresses are not configured yet (FBR_OUTBOUND_IPS). PRAL only answers calls from whitelisted IPs, so ask whoever runs Ledgerly for them.</p>
            )}
            <p>PRAL usually accepts or rejects the whitelist within about two working hours.</p>
          </Step>
          <Step n={5} done={c.hasToken.SANDBOX} title="Copy the sandbox token">
            <p>Under <strong>Sandbox Environment</strong>, copy the token and paste it below.</p>
          </Step>
          <Step n={6} done={c.hasToken.SANDBOX ? passed > 0 : null} title="Pass your sandbox scenarios">
            <p>With the environment on Sandbox, make and approve one invoice for each scenario IRIS assigned you, choosing the scenario on the invoice. Passed so far:</p>
            <p className="flex flex-wrap gap-1.5">
              {o.scenarios.map((s) => <StatusBadge key={s.id} status={s.passed ? "COMPLETED" : "DRAFT"} label={s.id} />)}
            </p>
          </Step>
          <Step n={7} done={c.hasToken.PRODUCTION} title="Copy the production token">
            <p>Once every assigned scenario passes, IRIS shows a production token under <strong>Production Environment</strong>. Paste it below.</p>
          </Step>
          <Step n={8} done={live} title="Go live">
            <p>Switch the environment to Production and turn reporting on. From then on every sale invoice and credit note is posted to FBR and printed with FBR&apos;s number, QR code and logo.</p>
          </Step>
        </ol>
      </Panel>

      <FbrSettingsForm
        canEdit={canEdit}
        provinces={ref.PROVINCE.length > 0 ? ref.PROVINCE : [...FBR_PROVINCES]}
        defaults={{
          fbrEnabled: c.fbrEnabled,
          fbrEnvironment: c.fbrEnvironment,
          fbrProvince: c.fbrProvince ?? "",
          fbrBusinessNature: c.fbrBusinessNature ?? "",
          fbrSector: c.fbrSector ?? "",
          fbrSoftwareRegNo: c.fbrSoftwareRegNo ?? "",
          fbrDefaultScenarioId: c.fbrDefaultScenarioId ?? "",
          fbrLogoUrl: c.fbrLogoUrl ?? "",
          confirmEnvironmentChange: false,
        }}
        scenariosPassed={o.scenarios.filter((s) => s.passed).length}
      />

      <Panel title="Tokens">
        <div className="space-y-3">
          <p className="text-muted-foreground text-sm">Sandbox and production tokens are issued separately in IRIS, are tied to the business&apos;s NTN and last five years. They are stored encrypted, used only on the server and never shown again.</p>
          <div className="grid gap-3 lg:grid-cols-2">
            <FbrTokenCard environment="SANDBOX" savedAt={c.fbrSandboxTokenSetAt ? f.dateTime(c.fbrSandboxTokenSetAt) : null} canEdit={canEdit} active={c.fbrEnabled && c.fbrEnvironment === "SANDBOX"} />
            <FbrTokenCard environment="PRODUCTION" savedAt={c.fbrProductionTokenSetAt ? f.dateTime(c.fbrProductionTokenSetAt) : null} canEdit={canEdit} active={live} />
          </div>
        </div>
      </Panel>

      <Panel
        title="Reference data"
        actions={canEdit && c.hasToken[c.fbrEnvironment] ? <FbrActionButton label="Refresh now" icon={<RefreshCw className="size-4" aria-hidden="true" />} action={refreshFbrReference} input={{}} /> : null}
      >
        <div className="space-y-3 text-sm">
          <p className="text-muted-foreground">Provinces, units, HS codes, sale types, document types and SRO items, fetched from PRAL with your token and refreshed every night. Item and customer forms offer these values, so invoices use FBR&apos;s exact spelling.</p>
          <DetailList
            columns={3}
            items={[
              { label: "Last refreshed", value: c.fbrReferenceSyncedAt ? f.dateTime(c.fbrReferenceSyncedAt) : "Never" },
              { label: "HS codes", value: String(o.references.HS_CODE ?? 0) },
              { label: "Units", value: String(o.references.UOM ?? 0) },
              { label: "Sale types", value: String(o.references.SALE_TYPE ?? 0) },
              { label: "Provinces", value: String(o.references.PROVINCE ?? 0) },
              { label: "SRO items", value: String(o.references.SRO_ITEM ?? 0) },
            ]}
          />
        </div>
      </Panel>

      <Panel title="Recent calls to FBR" bodyClassName="p-0">
        {o.log.length === 0 ? (
          <p className="text-muted-foreground p-5 text-sm">No calls yet.</p>
        ) : (
          <div className="relative overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Call</TableHead>
                  <TableHead>Document</TableHead>
                  <TableHead>Result</TableHead>
                  <TableHead className="text-right">HTTP</TableHead>
                  <TableHead className="text-right">Time</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {o.log.map((l) => {
                  const first = Array.isArray(l.errors) ? (l.errors[0] as { message?: string } | undefined)?.message : undefined;
                  return (
                    <TableRow key={l.id}>
                      <TableCell className="tabular whitespace-nowrap">{f.dateTime(l.createdAt)}</TableCell>
                      <TableCell className="font-mono text-xs">{l.endpoint}{l.environment === "SANDBOX" ? <span className="text-muted-foreground"> (sandbox)</span> : null}</TableCell>
                      <TableCell>{l.document ? <Link className="hover:underline" href={documentHref(l.document.type, l.document.id)}>{l.document.number}</Link> : "—"}</TableCell>
                      <TableCell className="max-w-md">
                        <StatusBadge status={l.outcome === "valid" || l.outcome === "ok" ? "COMPLETED" : l.outcome === "retry" ? "PENDING" : "REJECTED"} label={l.outcome} />
                        {first ? <span className="text-muted-foreground ml-2 text-xs">{first}</span> : null}
                      </TableCell>
                      <TableCell className="tabular text-right">{l.httpStatus ?? "—"}</TableCell>
                      <TableCell className="tabular text-right">{l.durationMs} ms</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </Panel>
    </>
  );
}
