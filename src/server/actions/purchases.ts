"use server";

import { z } from "zod";

import { DOC_TYPES } from "@/lib/documents/config";
import { ForbiddenError, NotFoundError } from "@/lib/errors";
import { applyCreditSchema, documentSchema, sendDocumentSchema, voidDocumentSchema } from "@/lib/validations/documents";
import { defineAction, idInput } from "@/server/action";
import { applicationSourceId, applyCredit, removeApplication } from "@/server/services/documents/apply";
import { approveDocument, cancelDocument, voidDocument } from "@/server/services/documents/post";
import { documentTypeOf } from "@/server/services/documents/queries";
import { deleteDraft, saveDocument } from "@/server/services/documents/save";
import { sendDocument } from "@/server/services/documents/send";
import { type TenantContext, requirePermission } from "@/server/tenant";

/**
 * Purchase documents. Same services as sales; these carry the purchase
 * permission, so they may only touch purchase documents. A requisition is
 * approved by someone with purchase → approve: that is the approval workflow.
 */
async function purchaseOnly(ctx: TenantContext, idOrType: { id?: string; type?: string }) {
  const type = idOrType.type ?? (idOrType.id ? await documentTypeOf(ctx, idOrType.id) : null);
  if (!type) throw new NotFoundError("Document");
  if (DOC_TYPES[type]?.direction !== "PURCHASE") throw new ForbiddenError("This is not a purchase document.");
}

export const savePurchaseDocument = defineAction(documentSchema, ["purchase", "create"], async (ctx, input) => {
  await purchaseOnly(ctx, { type: input.type });
  if (input.id) await purchaseOnly(ctx, { id: input.id });
  if (input.id) await requirePermission("purchase", "edit");
  if (input.approve) await requirePermission("purchase", "approve");
  return saveDocument(ctx, input);
});
export const approvePurchaseDocument = defineAction(idInput, ["purchase", "approve"], async (ctx, { id }) => (await purchaseOnly(ctx, { id }), approveDocument(ctx, id)));
export const voidPurchaseDocument = defineAction(voidDocumentSchema, ["purchase", "delete"], async (ctx, { id, reason }) => (await purchaseOnly(ctx, { id }), voidDocument(ctx, id, reason)));
export const cancelPurchaseDocument = defineAction(voidDocumentSchema, ["purchase", "edit"], async (ctx, { id, reason }) => (await purchaseOnly(ctx, { id }), cancelDocument(ctx, id, reason)));
export const deletePurchaseDraft = defineAction(idInput, ["purchase", "delete"], async (ctx, { id }) => (await purchaseOnly(ctx, { id }), deleteDraft(ctx, id)));
export const sendPurchaseDocument = defineAction(sendDocumentSchema, ["purchase", "view"], async (ctx, input) => (await purchaseOnly(ctx, { id: input.id }), sendDocument(ctx, input)));
export const applyPurchaseCredit = defineAction(applyCreditSchema, ["purchase", "edit"], async (ctx, input) => (await purchaseOnly(ctx, { id: input.sourceId }), applyCredit(ctx, input)));
export const removePurchaseApplication = defineAction(z.object({ id: z.string().min(1) }), ["purchase", "edit"], async (ctx, { id }) => {
  const sourceId = await applicationSourceId(ctx, id);
  if (!sourceId) throw new NotFoundError("Application");
  await purchaseOnly(ctx, { id: sourceId });
  return removeApplication(ctx, id);
});
