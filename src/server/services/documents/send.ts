import "server-only";

import { db } from "@/lib/db";
import { configFor } from "@/lib/documents/config";
import { ConflictError, NotFoundError } from "@/lib/errors";
import type { SendDocumentInput } from "@/lib/validations/documents";
import { recordAudit } from "@/server/audit";
import { renderDocumentPdf } from "@/server/pdf/render";
import { sendEmail } from "@/server/services/email";
import { type TenantContext, scope } from "@/server/tenant";

const split = (v: string) => v.split(/[,;]/).map((x) => x.trim()).filter(Boolean);

/** Email a document as a PDF attachment and record that it was sent. */
export async function sendDocument(ctx: TenantContext, input: SendDocumentInput) {
  const doc = await db.document.findFirst({ where: { id: input.id, ...scope(ctx) }, select: { id: true, type: true, number: true, status: true, sentAt: true } });
  if (!doc) throw new NotFoundError("Document");
  if (["DRAFT", "VOID", "CANCELLED"].includes(doc.status)) throw new ConflictError(`Approve ${doc.number} before sending it.`);
  const cfg = configFor(doc.type);
  const { buffer, fileName } = await renderDocumentPdf(ctx, doc.id);

  await sendEmail({
    to: split(input.to),
    cc: split(input.cc),
    subject: input.subject,
    heading: `${cfg.one} ${doc.number}`,
    body: input.message || `Please find ${cfg.one.toLowerCase()} ${doc.number} attached.`,
    footnote: `Sent by ${ctx.organizationName} using Ledgerly.`,
    attachments: [{ filename: fileName, content: buffer }],
  });

  await db.$transaction(async (tx) => {
    // Quotations and orders show "Sent" as their status; posted documents keep theirs.
    await tx.document.update({ where: { id: doc.id }, data: { sentAt: new Date(), ...(!cfg.posts && doc.status === "APPROVED" ? { status: "SENT" } : {}) } });
    await recordAudit(ctx, { action: "UPDATE", entity: "Document", entityId: doc.id, summary: `Emailed ${cfg.one.toLowerCase()} ${doc.number} to ${input.to}` }, tx);
  });
  return { id: doc.id };
}
