"use server";

import { z } from "zod";

import { filingPeriodSchema, filingStepSchema, taxRateSchema } from "@/lib/validations/tax";
import { defineAction, idInput } from "@/server/action";
import * as tax from "@/server/services/tax";

const activeInput = z.object({ id: z.string().min(1), isActive: z.boolean() });

export const saveTaxRate = defineAction(taxRateSchema, ["tax", "edit"], async (ctx, input) => tax.saveTaxRate(ctx, input));
export const setTaxRateActive = defineAction(activeInput, ["tax", "edit"], async (ctx, { id, isActive }) => tax.setTaxRateActive(ctx, id, isActive));
export const deleteTaxRate = defineAction(idInput, ["tax", "delete"], async (ctx, { id }) => tax.deleteTaxRate(ctx, id));
export const createFilingPeriod = defineAction(filingPeriodSchema, ["tax", "create"], async (ctx, input) => tax.createFilingPeriod(ctx, input));
export const advanceFiling = defineAction(filingStepSchema, ["tax", "approve"], async (ctx, input) => tax.advanceFiling(ctx, input));
export const deleteFilingPeriod = defineAction(idInput, ["tax", "delete"], async (ctx, { id }) => tax.deleteFilingPeriod(ctx, id));
