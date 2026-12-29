"use server";

import { z } from "zod";

import { fbrEnvironmentInput, fbrScenarioSchema, fbrSettingsSchema, fbrTokenSchema } from "@/lib/validations/fbr";
import { ForbiddenError, NotFoundError } from "@/lib/errors";
import { DOC_TYPES } from "@/lib/documents/config";
import { defineAction, idInput } from "@/server/action";
import { recordAudit } from "@/server/audit";
import { checkWithFbr, processFbrQueue, sendToFbr, setFbrScenario } from "@/server/services/fbr/invoice";
import { checkBuyerWithFbr, searchHsCodes, syncFbrReference } from "@/server/services/fbr/reference";
import { removeFbrToken, saveFbrToken, testFbrConnection, updateFbrSettings } from "@/server/services/fbr/settings";
import { documentTypeOf } from "@/server/services/documents/queries";
import type { TenantContext } from "@/server/tenant";

/** FBR settings are Owner/Admin territory: settings → edit (guide §6.6). */
export const saveFbrSettings = defineAction(fbrSettingsSchema, ["settings", "edit"], async (ctx, input) => updateFbrSettings(ctx, input), { revalidate: "/settings/fbr" });
export const storeFbrToken = defineAction(fbrTokenSchema, ["settings", "edit"], async (ctx, input) => saveFbrToken(ctx, input), { revalidate: "/settings/fbr" });
export const deleteFbrToken = defineAction(fbrEnvironmentInput, ["settings", "edit"], async (ctx, { environment }) => removeFbrToken(ctx, environment), { revalidate: "/settings/fbr" });
export const checkFbrConnection = defineAction(fbrEnvironmentInput, ["settings", "edit"], async (ctx, { environment }) => testFbrConnection(ctx, environment));
export const refreshFbrReference = defineAction(z.object({}), ["settings", "edit"], async (ctx) => syncFbrReference(ctx), { revalidate: "/settings/fbr" });

export const sendQueuedToFbr = defineAction(z.object({}), ["settings", "edit"], async (ctx) => {
  const results = await processFbrQueue(ctx, 50);
  await recordAudit(ctx, { action: "POST", entity: "Organization", entityId: ctx.organizationId, summary: `Sent ${results.length} queued document${results.length === 1 ? "" : "s"} to FBR` });
  return { sent: results.length, accepted: results.filter((r) => r.status === "ACCEPTED").length };
}, { revalidate: "/settings/fbr" });

async function salesOnly(ctx: TenantContext, id: string) {
  const type = await documentTypeOf(ctx, id);
  if (!type) throw new NotFoundError("Document");
  if (DOC_TYPES[type]?.direction !== "SALES") throw new ForbiddenError("Only sales documents go to FBR.");
}

/** Validate a draft with FBR without approving it. */
export const checkDocumentWithFbr = defineAction(idInput, ["sales", "edit"], async (ctx, { id }) => (await salesOnly(ctx, id), checkWithFbr(ctx, id)));
/** Send, or send again, an approved document that FBR has not accepted. */
export const sendDocumentToFbr = defineAction(idInput, ["sales", "approve"], async (ctx, { id }) => (await salesOnly(ctx, id), sendToFbr(ctx, id)));
export const setDocumentFbrScenario = defineAction(fbrScenarioSchema, ["sales", "edit"], async (ctx, { id, scenarioId }) => (await salesOnly(ctx, id), setFbrScenario(ctx, id, scenarioId)));

export const checkCustomerWithFbr = defineAction(idInput, ["customers", "edit"], async (ctx, { id }) => checkBuyerWithFbr(ctx, id));
export const findHsCodes = defineAction(z.object({ q: z.string().trim().max(60) }), ["items", "view"], async (ctx, { q }) => searchHsCodes(ctx, q));
