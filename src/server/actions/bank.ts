"use server";

import { z } from "zod";

import {
  applyUnappliedSchema,
  bankAccountSchema,
  bankEntrySchema,
  chequeStatusSchema,
  matchStatementSchema,
  paymentSchema,
  startReconciliationSchema,
  statementImportSchema,
  toggleClearedSchema,
  transferSchema,
  voidSchema,
} from "@/lib/validations/bank";
import { defineAction, idInput } from "@/server/action";
import * as accounts from "@/server/services/bank/accounts";
import * as payments from "@/server/services/bank/payments";
import * as rec from "@/server/services/bank/reconciliation";
import * as transfers from "@/server/services/bank/transfers";

const accountInput = z.object({ bankAccountId: z.string().min(1) });

// Accounts
export const saveBankAccount = defineAction(bankAccountSchema, ["bank", "create"], async (ctx, input) => accounts.saveBankAccount(ctx, input));
export const setBankAccountActive = defineAction(z.object({ id: z.string().min(1), isActive: z.boolean() }), ["bank", "edit"], async (ctx, { id, isActive }) =>
  accounts.setBankAccountActive(ctx, id, isActive),
);

// Payments
export const createPayment = defineAction(paymentSchema, ["bank", "create"], async (ctx, input) => payments.createPayment(ctx, input));
export const voidPayment = defineAction(voidSchema, ["bank", "delete"], async (ctx, { id, reason }) => payments.voidPayment(ctx, id, reason));
export const applyUnapplied = defineAction(applyUnappliedSchema, ["bank", "edit"], async (ctx, input) => payments.applyUnapplied(ctx, input));

// Transfers and cheques
export const createTransfer = defineAction(transferSchema, ["bank", "create"], async (ctx, input) => transfers.createTransfer(ctx, input));
export const voidTransfer = defineAction(voidSchema, ["bank", "delete"], async (ctx, { id, reason }) => transfers.voidTransfer(ctx, id, reason));
export const updateChequeStatus = defineAction(chequeStatusSchema, ["bank", "edit"], async (ctx, input) => transfers.updateChequeStatus(ctx, input));

// Reconciliation
export const startReconciliation = defineAction(startReconciliationSchema, ["bank", "edit"], async (ctx, input) => rec.startReconciliation(ctx, input));
export const setCleared = defineAction(toggleClearedSchema, ["bank", "edit"], async (ctx, input) => rec.setCleared(ctx, input));
export const completeReconciliation = defineAction(idInput, ["bank", "approve"], async (ctx, { id }) => rec.completeReconciliation(ctx, id));
export const reopenReconciliation = defineAction(idInput, ["bank", "approve"], async (ctx, { id }) => rec.reopenReconciliation(ctx, id));
export const discardReconciliation = defineAction(idInput, ["bank", "edit"], async (ctx, { id }) => rec.discardReconciliation(ctx, id));

// Statement lines
export const importStatement = defineAction(statementImportSchema, ["bank", "create"], async (ctx, input) => rec.importStatement(ctx, input));
export const matchStatementLine = defineAction(matchStatementSchema, ["bank", "edit"], async (ctx, { statementLineId, transactionId }) =>
  rec.matchStatementLine(ctx, statementLineId, transactionId),
);
export const unmatchStatementLine = defineAction(idInput, ["bank", "edit"], async (ctx, { id }) => rec.unmatchStatementLine(ctx, id));
export const autoMatchStatement = defineAction(accountInput, ["bank", "edit"], async (ctx, { bankAccountId }) => rec.autoMatch(ctx, bankAccountId));
export const clearUnmatchedStatementLines = defineAction(accountInput, ["bank", "delete"], async (ctx, { bankAccountId }) =>
  rec.clearUnmatchedStatementLines(ctx, bankAccountId),
);
export const recordBankEntry = defineAction(bankEntrySchema, ["bank", "create"], async (ctx, input) => rec.recordBankEntry(ctx, input));
