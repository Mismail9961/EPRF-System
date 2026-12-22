"use server";

import { z } from "zod";

import { accountSchema, journalSchema, openingBalancesSchema, reverseJournalSchema } from "@/lib/validations/accounts";
import { defineAction, idInput } from "@/server/action";
import * as accounts from "@/server/services/accounts";
import * as journals from "@/server/services/journals";

export const saveAccount = defineAction(accountSchema, ["accounts", "edit"], async (ctx, input) => accounts.saveAccount(ctx, input));

export const setAccountActive = defineAction(
  z.object({ id: z.string().min(1), isActive: z.boolean() }),
  ["accounts", "edit"],
  async (ctx, { id, isActive }) => accounts.setAccountActive(ctx, id, isActive),
);

export const deleteAccount = defineAction(idInput, ["accounts", "delete"], async (ctx, { id }) => accounts.deleteAccount(ctx, id));

export const createJournal = defineAction(journalSchema, ["accounts", "create"], async (ctx, input) => journals.createManualJournal(ctx, input));

export const reverseJournal = defineAction(reverseJournalSchema, ["accounts", "delete"], async (ctx, input) => journals.reverseManualJournal(ctx, input));

export const saveOpeningBalances = defineAction(openingBalancesSchema, ["accounts", "approve"], async (ctx, input) => journals.saveOpeningBalances(ctx, input));
