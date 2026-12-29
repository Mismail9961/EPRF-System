"use server";

import { after } from "next/server";
import { z } from "zod";

import { applyCreditSchema, documentSchema, sendDocumentSchema, voidDocumentSchema } from "@/lib/validations/documents";
import { DOC_TYPES } from "@/lib/documents/config";
import { ForbiddenError, NotFoundError, isAppError } from "@/lib/errors";
import { defineAction, idInput } from "@/server/action";
import { applicationSourceId, applyCredit, removeApplication } from "@/server/services/documents/apply";
import { cancelDocument, voidDocument } from "@/server/services/documents/post";
import { approveWithFbr, fbrAppliesTo, processFbrQueue } from "@/server/services/fbr/invoice";
import { deleteDraft, saveDocument } from "@/server/services/documents/save";
import { documentTypeOf } from "@/server/services/documents/queries";
import { sendDocument } from "@/server/services/documents/send";
import { type TenantContext, requirePermission } from "@/server/tenant";

/*
 * Sales documents. Purchase documents have their own exports with the purchase
 * permission in ./purchases.ts; the services are shared.
 */
/** These actions carry the sales permission, so they may only touch sales documents. */
async function salesOnly(ctx: TenantContext, idOrType: { id?: string; type?: string }) {
  const type = idOrType.type ?? (idOrType.id ? await documentTypeOf(ctx, idOrType.id) : null);
  if (!type) throw new NotFoundError("Document");
  if (DOC_TYPES[type]?.direction !== "SALES") throw new ForbiddenError("This is not a sales document.");
}

export const saveSalesDocument = defineAction(documentSchema, ["sales", "create"], async (ctx, input): Promise<{ id: string; number: string; notice?: string }> => {
  // Editing a draft needs edit; "Save and approve" also needs approve.
  await salesOnly(ctx, { type: input.type });
  if (input.id) await salesOnly(ctx, { id: input.id });
  if (input.id) await requirePermission("sales", "edit");
  if (input.approve) await requirePermission("sales", "approve");
  if (!input.approve || !(await fbrAppliesTo(ctx, input.type))) return saveDocument(ctx, input);

  // FBR is called outside the transaction (D43): save the draft, then approve through FBR.
  // If FBR refuses it, the draft stays, with FBR's reasons on it.
  const saved = await saveDocument(ctx, { ...input, approve: false });
  try {
    const approved = await approveWithFbr(ctx, saved.id);
    after(() => processFbrQueue(ctx, 5));
    return { ...saved, ...(approved.fbr ? { notice: approved.fbr } : {}) };
  } catch (error) {
    if (!isAppError(error)) throw error;
    return { ...saved, notice: `Saved as a draft. ${error.message}` };
  }
});
export const approveSalesDocument = defineAction(idInput, ["sales", "approve"], async (ctx, { id }) => {
  await salesOnly(ctx, { id });
  const approved = await approveWithFbr(ctx, id);
  if (approved.fbr) after(() => processFbrQueue(ctx, 5));
  return approved;
});
export const voidSalesDocument = defineAction(voidDocumentSchema, ["sales", "delete"], async (ctx, { id, reason }) => (await salesOnly(ctx, { id }), voidDocument(ctx, id, reason)));
export const cancelSalesDocument = defineAction(voidDocumentSchema, ["sales", "edit"], async (ctx, { id, reason }) => (await salesOnly(ctx, { id }), cancelDocument(ctx, id, reason)));
export const deleteSalesDraft = defineAction(idInput, ["sales", "delete"], async (ctx, { id }) => (await salesOnly(ctx, { id }), deleteDraft(ctx, id)));
export const sendSalesDocument = defineAction(sendDocumentSchema, ["sales", "view"], async (ctx, input) => (await salesOnly(ctx, { id: input.id }), sendDocument(ctx, input)));
export const applySalesCredit = defineAction(applyCreditSchema, ["sales", "edit"], async (ctx, input) => (await salesOnly(ctx, { id: input.sourceId }), applyCredit(ctx, input)));
export const removeSalesApplication = defineAction(z.object({ id: z.string().min(1) }), ["sales", "edit"], async (ctx, { id }) => {
  const sourceId = await applicationSourceId(ctx, id);
  if (!sourceId) throw new NotFoundError("Application");
  await salesOnly(ctx, { id: sourceId });
  return removeApplication(ctx, id);
});
