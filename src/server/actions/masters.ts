"use server";

import { z } from "zod";

import { categorySchema, paymentTermSchema, unitSchema } from "@/lib/validations/masters";
import { defineAction } from "@/server/action";
import * as masters from "@/server/services/masters";

export const saveUnit = defineAction(unitSchema, ["items", "edit"], async (ctx, input) => masters.saveUnit(ctx, input));
export const savePaymentTerm = defineAction(paymentTermSchema, ["settings", "edit"], async (ctx, input) => masters.savePaymentTerm(ctx, input));
export const saveCategory = defineAction(categorySchema, ["items", "edit"], async (ctx, input) => masters.saveCategory(ctx, input));

export const deleteMaster = defineAction(
  z.object({ kind: z.enum(["unit", "term", "category"]), id: z.string().min(1) }),
  ["settings", "edit"],
  async (ctx, { kind, id }) => masters.deleteMaster(ctx, kind, id),
);
