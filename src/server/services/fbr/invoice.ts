import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError, isAppError } from "@/lib/errors";
import { FBR_CLAIM_MS, FBR_STUCK_AFTER_MS, isFbrDocumentType } from "@/lib/fbr/constants";
import { scenarioSent } from "@/lib/fbr/rules";
import type { FbrProblem } from "@/lib/fbr/payload";
import { retryDelayMs } from "@/lib/fbr/response";
import { parseRole } from "@/lib/permissions";
import { documentHref } from "@/lib/source-links";
import { recordAudit } from "@/server/audit";
import { sendInvoice } from "@/server/fbr/client";
import { type FbrConfig, LIVE_FBR_STATUSES, loadFbrConfig, logFbrCall } from "@/server/fbr/settings";
import { approveDocument, approveInTx } from "@/server/services/documents/post";
import { type TenantContext, scope, tenantContextFor } from "@/server/tenant";

import { buildForDocument, describeProblems } from "./build";

/*
 * The submission flow of guide §6.2, PLAN.md D43:
 *   1. local checks, 2. validateinvoicedata, then approve and post the
 *   journal, 3. postinvoicedata, 4. keep FBR's invoice number and answer.
 * FBR is never called inside a database transaction. A document is claimed
 * before each post, so a retry can never send it twice at once, and once it
 * has an FBR number it is never sent again.
 */

const json = (v: unknown) => v as Prisma.InputJsonValue;

/** Does approving this document go through FBR? */
export async function fbrAppliesTo(ctx: TenantContext, type: string): Promise<boolean> {
  return ctx.fbrEnabled && isFbrDocumentType(type);
}

async function saveProblems(ctx: TenantContext, id: string, problems: FbrProblem[], response?: unknown) {
  await db.document.updateMany({
    where: { id, ...scope(ctx) },
    data: { fbrErrors: json(problems), ...(response !== undefined ? { fbrResponse: json(response ?? null) } : {}) },
  });
}

/** Keep the scenario a sandbox invoice is sent under, even when it came from the company default. */
const scenarioOf = (body: string) => {
  const id = scenarioSent(body);
  return id ? { fbrScenarioId: id } : {};
};

/** Local checks, then FBR's own validation. Nothing is approved or posted. */
async function validate(ctx: TenantContext, id: string, config: FbrConfig) {
  const environment = config.fbrEnvironment;
  const built = await buildForDocument(ctx, id, config, environment);
  if (!built.ok) {
    await saveProblems(ctx, id, built.problems);
    return { kind: "local" as const, problems: built.problems };
  }
  const token = config.token(environment);
  const r = await sendInvoice("validate", environment, token, built.body);
  await logFbrCall({ organizationId: ctx.organizationId, documentId: id, url: r.url, environment, body: built.body, http: r.http, outcome: r.outcome });
  return { kind: "remote" as const, outcome: r.outcome, body: built.body, environment };
}

/** "Check with FBR" on a draft: the same checks approval runs, without approving. */
export async function checkWithFbr(ctx: TenantContext, id: string) {
  const config = await loadFbrConfig(ctx.organizationId);
  if (!config.fbrEnabled) throw new ConflictError("FBR Digital Invoicing is off for this company.");
  const doc = await db.document.findFirst({ where: { id, ...scope(ctx) }, select: { status: true, number: true } });
  if (!doc) throw new NotFoundError("Document");
  if (doc.status !== "DRAFT" && doc.status !== "PENDING_APPROVAL") throw new ConflictError(`${doc.number} is already approved.`);
  const v = await validate(ctx, id, config);
  if (v.kind === "local") return { valid: false, message: describeProblems(v.problems) };
  const o = v.outcome;
  if (o.kind === "valid") {
    await db.document.updateMany({ where: { id, ...scope(ctx) }, data: { fbrErrors: json([]), fbrResponse: json(o.body) } });
    return { valid: true, message: "FBR accepts this invoice as it stands." };
  }
  if (o.kind === "invalid") {
    await saveProblems(ctx, id, o.problems, o.body);
    return { valid: false, message: describeProblems(o.problems) };
  }
  return { valid: false, message: o.message };
}

/**
 * Approve a sales document. Without FBR it is the ordinary approval. With
 * FBR, an invoice FBR says is invalid stays a draft; one FBR cannot be
 * reached is approved as issued offline and uploaded later.
 */
export async function approveWithFbr(ctx: TenantContext, id: string): Promise<{ id: string; fbr: string | null }> {
  const head = await db.document.findFirst({ where: { id, ...scope(ctx) }, select: { type: true, status: true, number: true } });
  if (!head) throw new NotFoundError("Document");
  if (!(await fbrAppliesTo(ctx, head.type))) return { ...(await approveDocument(ctx, id)), fbr: null };
  if (head.status !== "DRAFT" && head.status !== "PENDING_APPROVAL") throw new ConflictError(`${head.number} is already ${head.status.toLowerCase()}.`);

  const config = await loadFbrConfig(ctx.organizationId);
  const v = await validate(ctx, id, config);
  if (v.kind === "local") throw new ValidationError(`Not approved. Fix these before FBR will take ${head.number}: ${describeProblems(v.problems)}`);
  const o = v.outcome;
  if (o.kind === "invalid") {
    await saveProblems(ctx, id, o.problems, o.body);
    throw new ValidationError(`Not approved. FBR would refuse ${head.number}: ${describeProblems(o.problems)}`);
  }
  if (o.kind === "unauthorized") throw new ValidationError(`Not approved. ${o.message}`);

  const offline = o.kind === "retry";
  const now = new Date();
  await db.$transaction(async (tx) => {
    await approveInTx(tx, ctx, id);
    await tx.document.update({
      where: { id },
      data: {
        fbrStatus: offline ? "OFFLINE" : "QUEUED",
        fbrEnvironment: v.environment,
        fbrRequest: v.body,
        ...scenarioOf(v.body),
        fbrErrors: offline ? json([{ item: "Invoice", message: o.message }]) : json([]),
        fbrAttempts: 0,
        fbrQueuedAt: now,
        fbrNextAttemptAt: now,
      },
    });
    await recordAudit(ctx, { action: "POST", entity: "Document", entityId: id, summary: offline ? `Issued ${head.number} offline: FBR could not be reached. It will be uploaded within 24 hours.` : `Validated ${head.number} with FBR and queued it for posting` }, tx);
  });

  if (offline) return { id, fbr: `FBR could not be reached, so ${head.number} was issued offline. Ledgerly will upload it; it must reach FBR within 24 hours.` };
  const sent = await submitToFbr(ctx, id);
  return { id, fbr: sent.message };
}

async function notifyAdmins(tx: Prisma.TransactionClient | typeof db, organizationId: string, note: { type: string; title: string; body: string; link: string }) {
  const members = await tx.member.findMany({ where: { organizationId }, select: { userId: true, role: true } });
  const admins = members.filter((m) => ["owner", "admin"].includes(parseRole(m.role)));
  if (admins.length === 0) return;
  await tx.notification.createMany({ data: admins.map((m) => ({ organizationId, userId: m.userId, ...note })) });
}


/**
 * Post one approved document to FBR, if it is waiting and nobody else is
 * sending it. Short retries (1 s, 5 s) happen here; longer ones are left to
 * the queue.
 */
export async function submitToFbr(ctx: TenantContext, id: string): Promise<{ status: string | null; message: string }> {
  for (;;) {
    const now = new Date();
    const claim = await db.document.updateMany({
      where: {
        id,
        ...scope(ctx),
        fbrStatus: { in: LIVE_FBR_STATUSES },
        fbrInvoiceNumber: null,
        fbrRequest: { not: null },
        status: { notIn: ["DRAFT", "VOID", "CANCELLED"] },
        OR: [{ fbrLockedUntil: null }, { fbrLockedUntil: { lt: now } }],
      },
      data: { fbrLockedUntil: new Date(now.getTime() + FBR_CLAIM_MS), fbrAttempts: { increment: 1 } },
    });
    const doc = await db.document.findFirst({
      where: { id, ...scope(ctx) },
      select: { id: true, type: true, number: true, status: true, fbrStatus: true, fbrInvoiceNumber: true, fbrRequest: true, fbrEnvironment: true, fbrAttempts: true },
    });
    if (!doc) throw new NotFoundError("Document");
    if (claim.count === 0) {
      return { status: doc.fbrStatus, message: doc.fbrInvoiceNumber ? `FBR already accepted ${doc.number} as ${doc.fbrInvoiceNumber}.` : `${doc.number} is not waiting for FBR, or is being sent right now.` };
    }

    const environment = doc.fbrEnvironment ?? "SANDBOX";
    let token: string;
    try {
      token = (await loadFbrConfig(ctx.organizationId)).token(environment);
    } catch (error) {
      const message = isAppError(error) ? error.message : "The FBR token could not be read.";
      await db.document.update({ where: { id }, data: { fbrLockedUntil: null, fbrErrors: json([{ item: "Invoice", message }]), fbrNextAttemptAt: new Date(now.getTime() + retryDelayMs(99)) } });
      return { status: doc.fbrStatus, message };
    }

    const r = await sendInvoice("post", environment, token, doc.fbrRequest!);
    await logFbrCall({ organizationId: ctx.organizationId, documentId: id, url: r.url, environment, body: doc.fbrRequest, http: r.http, outcome: r.outcome });
    const o = r.outcome;
    const done = new Date();

    if (o.kind === "valid" && o.invoiceNumber) {
      const number = o.invoiceNumber;
      try {
        await db.$transaction(async (tx) => {
          await tx.document.update({
            where: { id },
            data: { fbrStatus: "ACCEPTED", fbrInvoiceNumber: number, fbrSubmittedAt: done, fbrResponse: json(o.body), fbrErrors: json([]), fbrLockedUntil: null, fbrNextAttemptAt: null },
          });
          await recordAudit(ctx, { action: "POST", entity: "Document", entityId: id, summary: `FBR accepted ${doc.number} as ${number}` }, tx);
        });
      } catch (error) {
        // FBR's number is unique per company; if it is already on another document, keep both facts visible.
        await db.document.update({ where: { id }, data: { fbrLockedUntil: null, fbrResponse: json(o.body), fbrErrors: json([{ item: "Invoice", message: `FBR returned ${number}, which Ledgerly could not record: ${error instanceof Error ? error.message : String(error)}. Check the FBR portal before sending it again.` }]), fbrNextAttemptAt: null } });
        throw error;
      }
      return { status: "ACCEPTED", message: `FBR accepted ${doc.number} as ${number}.` };
    }

    if (o.kind === "invalid") {
      await db.$transaction(async (tx) => {
        await tx.document.update({ where: { id }, data: { fbrStatus: "REJECTED", fbrErrors: json(o.problems), fbrResponse: json(o.body), fbrLockedUntil: null, fbrNextAttemptAt: null } });
        await recordAudit(ctx, { action: "POST", entity: "Document", entityId: id, summary: `FBR refused ${doc.number}: ${describeProblems(o.problems, 2)}` }, tx);
        await notifyAdmins(tx, ctx.organizationId, { type: "FBR_REJECTED", title: `FBR refused ${doc.number}`, body: describeProblems(o.problems, 2), link: documentHref(doc.type, id) });
      });
      return { status: "REJECTED", message: `FBR refused ${doc.number}: ${describeProblems(o.problems)}` };
    }

    // No number, a token problem, a timeout or a 5xx: wait and try again.
    const message = o.kind === "valid" ? "FBR said the invoice is valid but returned no invoice number. Ledgerly will try again." : o.message;
    const delay = retryDelayMs(doc.fbrAttempts);
    await db.document.update({
      where: { id },
      data: { fbrStatus: o.kind === "unauthorized" ? doc.fbrStatus : "OFFLINE", fbrErrors: json([{ item: "Invoice", message }]), fbrResponse: json(o.body ?? null), fbrLockedUntil: null, fbrNextAttemptAt: new Date(done.getTime() + (o.kind === "unauthorized" ? retryDelayMs(99) : delay)) },
    });
    if (o.kind !== "unauthorized" && delay <= 5_000) {
      await new Promise((resolve) => setTimeout(resolve, delay));
      continue;
    }
    return { status: o.kind === "unauthorized" ? doc.fbrStatus : "OFFLINE", message: `${doc.number} is not with FBR yet: ${message}` };
  }
}

/** An approved FBR document that has no FBR number yet. */
async function assertSendable(ctx: TenantContext, id: string) {
  const doc = await db.document.findFirst({ where: { id, ...scope(ctx) }, select: { number: true, status: true, type: true, fbrStatus: true, fbrInvoiceNumber: true, fbrRequest: true } });
  if (!doc) throw new NotFoundError("Document");
  if (doc.fbrInvoiceNumber) throw new ConflictError(`FBR already accepted ${doc.number} as ${doc.fbrInvoiceNumber}.`);
  if (["DRAFT", "VOID", "CANCELLED"].includes(doc.status)) throw new ConflictError(`${doc.number} is ${doc.status.toLowerCase()}.`);
  if (!isFbrDocumentType(doc.type)) throw new ConflictError("This kind of document is not reported to FBR.");
  return doc;
}

/**
 * Send an approved document that is not with FBR: a retry, or an invoice
 * approved before the company turned FBR on. The payload is rebuilt from the
 * document as it stands, since a rejected one may have been fixed (a
 * customer's NTN, an item's HS code).
 */
export async function sendToFbr(ctx: TenantContext, id: string) {
  const doc = await assertSendable(ctx, id);
  if (doc.fbrStatus === "QUEUED" || doc.fbrStatus === "OFFLINE") return submitToFbr(ctx, id);
  const config = await loadFbrConfig(ctx.organizationId);
  if (!config.fbrEnabled) throw new ConflictError("FBR Digital Invoicing is off for this company.");
  const v = await validate(ctx, id, config);
  if (v.kind === "local") throw new ValidationError(describeProblems(v.problems));
  if (v.outcome.kind === "invalid") {
    await saveProblems(ctx, id, v.outcome.problems, v.outcome.body);
    throw new ValidationError(`FBR would refuse ${doc.number}: ${describeProblems(v.outcome.problems)}`);
  }
  if (v.outcome.kind === "unauthorized") throw new ValidationError(v.outcome.message);
  const now = new Date();
  await db.$transaction(async (tx) => {
    await tx.document.update({ where: { id }, data: { fbrStatus: v.outcome.kind === "retry" ? "OFFLINE" : "QUEUED", fbrEnvironment: v.environment, fbrRequest: v.body, ...scenarioOf(v.body), fbrErrors: json([]), fbrAttempts: 0, fbrQueuedAt: now, fbrNextAttemptAt: now } });
    await recordAudit(ctx, { action: "POST", entity: "Document", entityId: id, summary: `Queued ${doc.number} for FBR` }, tx);
  });
  return submitToFbr(ctx, id);
}

/** Pick which sandbox scenario a draft is a test for. */
export async function setFbrScenario(ctx: TenantContext, id: string, scenarioId: string) {
  const doc = await db.document.findFirst({ where: { id, ...scope(ctx) }, select: { number: true, fbrScenarioId: true, fbrInvoiceNumber: true, status: true } });
  if (!doc) throw new NotFoundError("Document");
  if (doc.fbrInvoiceNumber) throw new ConflictError(`FBR already accepted ${doc.number}.`);
  await db.$transaction(async (tx) => {
    await tx.document.update({ where: { id }, data: { fbrScenarioId: scenarioId || null } });
    await recordAudit(ctx, { action: "UPDATE", entity: "Document", entityId: id, before: { fbrScenarioId: doc.fbrScenarioId }, after: { fbrScenarioId: scenarioId || null }, summary: `Set the FBR sandbox scenario of ${doc.number} to ${scenarioId || "the company default"}` }, tx);
  });
  return { id };
}

/**
 * Work the queue: every waiting document whose next try is due, sent as the
 * member who approved it. With a context, only that company's documents.
 */
export async function processFbrQueue(ctx?: TenantContext, limit = 20) {
  const now = new Date();
  const due = await db.document.findMany({
    where: {
      ...(ctx ? scope(ctx) : {}),
      fbrStatus: { in: LIVE_FBR_STATUSES },
      fbrInvoiceNumber: null,
      status: { notIn: ["DRAFT", "VOID", "CANCELLED"] },
      OR: [{ fbrNextAttemptAt: null }, { fbrNextAttemptAt: { lte: now } }],
    },
    orderBy: { fbrQueuedAt: "asc" },
    take: limit,
    select: { id: true, organizationId: true, approvedById: true, createdById: true },
  });
  const results: { id: string; status: string | null; message: string }[] = [];
  for (const d of due) {
    const actor = d.approvedById ?? d.createdById;
    const as = ctx ?? (actor ? await tenantContextFor(d.organizationId, actor) : null);
    if (!as) {
      results.push({ id: d.id, status: null, message: "Whoever approved it has left the company; send it from the document page." });
      continue;
    }
    try {
      results.push({ id: d.id, ...(await submitToFbr(as, d.id)) });
    } catch (error) {
      results.push({ id: d.id, status: null, message: error instanceof Error ? error.message : String(error) });
    }
  }
  return results;
}

/** Tell owners and admins about anything waiting for FBR longer than an hour, once per document. */
export async function alertStuckFbrDocuments() {
  const cutoff = new Date(Date.now() - FBR_STUCK_AFTER_MS);
  const stuck = await db.document.findMany({
    where: { fbrStatus: { in: LIVE_FBR_STATUSES }, fbrInvoiceNumber: null, fbrQueuedAt: { lt: cutoff }, fbrAlertedAt: null, status: { notIn: ["DRAFT", "VOID", "CANCELLED"] } },
    select: { id: true, organizationId: true, number: true, type: true, fbrQueuedAt: true },
    take: 200,
  });
  for (const d of stuck) {
    await db.$transaction(async (tx) => {
      await notifyAdmins(tx, d.organizationId, {
        type: "FBR_STUCK",
        title: `${d.number} has not reached FBR`,
        body: "It has been waiting more than an hour. An invoice issued offline must reach FBR within 24 hours of issue. Open it to see why and send it again.",
        link: documentHref(d.type, d.id),
      });
      await tx.document.update({ where: { id: d.id }, data: { fbrAlertedAt: new Date() } });
    });
  }
  return stuck.length;
}
