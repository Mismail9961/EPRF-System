import Link from "next/link";
import { CloudUpload, ShieldCheck } from "lucide-react";

import { DetailList, Panel } from "@/components/common/display";
import { StatusBadge } from "@/components/common/status-badge";
import { isFbrDocumentType } from "@/lib/fbr/constants";
import type { FbrProblem } from "@/lib/fbr/payload";
import { editWindowEndsAt, formatRemaining, offlineDeadline, withinEditWindow } from "@/lib/fbr/rules";
import { formatters } from "@/lib/format";
import { can } from "@/lib/permissions";
import { checkDocumentWithFbr, sendDocumentToFbr, setDocumentFbrScenario } from "@/server/actions/fbr";
import type { TenantContext } from "@/server/tenant";

import { FbrActionButton, ScenarioPicker } from "./fbr-controls";

const LABELS: Record<string, string> = { QUEUED: "Waiting to send", ACCEPTED: "Accepted by FBR", REJECTED: "Refused by FBR", OFFLINE: "Issued offline" };

function problems(value: unknown): FbrProblem[] {
  if (!Array.isArray(value)) return [];
  return value.filter((p): p is FbrProblem => typeof p === "object" && p !== null && typeof (p as FbrProblem).message === "string");
}

/** FBR Digital Invoicing on a sales document (D43). */
export function DocumentFbrPanel({
  ctx,
  doc,
  defaultScenario,
}: {
  ctx: TenantContext;
  doc: {
    id: string;
    type: string;
    status: string;
    number: string;
    fbrStatus: string | null;
    fbrEnvironment: string | null;
    fbrInvoiceNumber: string | null;
    fbrSubmittedAt: Date | null;
    fbrScenarioId: string | null;
    fbrErrors: unknown;
    fbrAttempts: number;
    fbrQueuedAt: Date | null;
    fbrNextAttemptAt: Date | null;
  };
  defaultScenario: string | null;
}) {
  if (!isFbrDocumentType(doc.type)) return null;
  if (!ctx.fbrEnabled && !doc.fbrStatus) return null;

  const f = formatters(ctx);
  const now = new Date();
  const draft = doc.status === "DRAFT" || doc.status === "PENDING_APPROVAL";
  const dead = doc.status === "VOID" || doc.status === "CANCELLED";
  const errors = problems(doc.fbrErrors);
  const sandbox = (doc.fbrEnvironment ?? ctx.fbrEnvironment) === "SANDBOX";
  const canEdit = can(ctx.permissions, "sales", "edit");
  const canSend = can(ctx.permissions, "sales", "approve") && ctx.fbrEnabled;
  const waiting = doc.fbrStatus === "QUEUED" || doc.fbrStatus === "OFFLINE";

  const items: { label: string; value: React.ReactNode }[] = [];
  if (doc.fbrInvoiceNumber) items.push({ label: "FBR invoice number", value: <span className="font-mono">{doc.fbrInvoiceNumber}</span> });
  if (doc.fbrSubmittedAt) items.push({ label: "Accepted", value: f.dateTime(doc.fbrSubmittedAt) });
  if (doc.fbrStatus) items.push({ label: "Environment", value: sandbox ? "Sandbox (test invoice, not reported)" : "Production" });
  if (sandbox && (doc.fbrScenarioId || defaultScenario)) items.push({ label: "Scenario", value: doc.fbrScenarioId ?? `${defaultScenario} (company default)` });
  if (waiting && doc.fbrQueuedAt) {
    const deadline = offlineDeadline(doc.fbrQueuedAt);
    items.push({ label: "Must reach FBR by", value: `${f.dateTime(deadline)} (${formatRemaining(deadline.getTime() - now.getTime())} left)` });
    if (doc.fbrNextAttemptAt) items.push({ label: "Next try", value: doc.fbrNextAttemptAt <= now ? "Now, the next time the queue runs" : f.dateTime(doc.fbrNextAttemptAt) });
    items.push({ label: "Tries so far", value: String(doc.fbrAttempts) });
  }

  let guidance: string | null = null;
  if (doc.fbrStatus === "ACCEPTED" && doc.fbrSubmittedAt) {
    const ends = editWindowEndsAt(doc.fbrSubmittedAt);
    guidance = dead
      ? `Voided in Ledgerly. Make sure FBR invoice ${doc.fbrInvoiceNumber} is cancelled in the FBR Digital Invoicing portal as well.`
      : withinEditWindow(doc.fbrSubmittedAt, now)
        ? `A bona fide mistake can be cancelled through FBR's system until ${f.dateTime(ends)} (${formatRemaining(ends.getTime() - now.getTime())} left). For returns or price changes, issue a credit note instead.`
        : `The 72-hour window closed on ${f.dateTime(ends)}. Correct it with a credit note, or file an amend/cancel request in IRIS by FBR invoice number for the Commissioner's approval.`;
  } else if (draft && ctx.fbrEnabled) {
    guidance = "Approving checks this invoice with FBR first. If FBR would refuse it, it stays a draft and the reasons show here.";
  } else if (doc.fbrStatus === "REJECTED") {
    guidance = "FBR refused this invoice. Fix what it names (the customer's or the item's FBR details) and send it again, or void it and issue a new one.";
  } else if (!doc.fbrStatus && !dead) {
    guidance = "This was approved before FBR Digital Invoicing was switched on, so it has not been reported.";
  }

  const actions = (
    <>
      {draft && canEdit && ctx.fbrEnabled ? <FbrActionButton label="Check with FBR" icon={<ShieldCheck className="size-4" aria-hidden="true" />} action={checkDocumentWithFbr} input={{ id: doc.id }} /> : null}
      {!draft && !dead && !doc.fbrInvoiceNumber && canSend ? (
        <FbrActionButton label={waiting ? "Send now" : doc.fbrStatus === "REJECTED" ? "Send again" : "Send to FBR"} icon={<CloudUpload className="size-4" aria-hidden="true" />} action={sendDocumentToFbr} input={{ id: doc.id }} variant="default" />
      ) : null}
    </>
  );

  return (
    <Panel title="FBR Digital Invoicing" actions={actions}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={doc.fbrStatus ?? "DRAFT"} label={doc.fbrStatus ? LABELS[doc.fbrStatus] : draft ? "Not sent yet" : "Not reported"} />
          {sandbox && ctx.fbrEnabled ? <StatusBadge status="PENDING" label="Sandbox" /> : null}
        </div>
        {draft && sandbox && canEdit && ctx.fbrEnabled ? <ScenarioPicker id={doc.id} value={doc.fbrScenarioId} fallback={defaultScenario} action={setDocumentFbrScenario} /> : null}
        {items.length > 0 ? <DetailList items={items} /> : null}
        {errors.length > 0 ? (
          <div className="border-destructive/30 bg-destructive/5 rounded-lg border p-3">
            <p className="text-destructive mb-1.5 text-sm font-medium">{doc.fbrStatus === "OFFLINE" || doc.fbrStatus === "QUEUED" ? "Last attempt" : "What FBR (or Ledgerly's own check) found"}</p>
            <ul className="space-y-1 text-sm">
              {errors.map((e, i) => (
                <li key={i}>
                  <span className="font-medium">{e.item}</span>
                  {e.code ? <span className="text-muted-foreground"> ({e.code})</span> : null}: {e.message}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {guidance ? <p className="text-muted-foreground text-sm">{guidance}</p> : null}
        {can(ctx.permissions, "settings", "view") ? (
          <p className="text-muted-foreground text-xs"><Link className="hover:underline" href="/settings/fbr">FBR settings and API log</Link></p>
        ) : null}
      </div>
    </Panel>
  );
}
