"use server";

import { z } from "zod";

import { dateOnly } from "@/lib/dates";
import { todayIn } from "@/lib/dashboard";
import { expenseSchema, recurringExpenseSchema, voidExpenseSchema } from "@/lib/validations/expenses";
import { defineAction, idInput } from "@/server/action";
import * as expenses from "@/server/services/expenses";

export const createExpense = defineAction(expenseSchema, ["expense", "create"], async (ctx, input) => expenses.createExpense(ctx, input));

export const voidExpense = defineAction(voidExpenseSchema, ["expense", "delete"], async (ctx, { id, reason }) => expenses.voidExpense(ctx, id, reason));

export const saveRecurringExpense = defineAction(recurringExpenseSchema, ["expense", "create"], async (ctx, input) => expenses.saveRecurringExpense(ctx, input));

export const setRecurringExpenseActive = defineAction(
  z.object({ id: z.string().min(1), isActive: z.boolean() }),
  ["expense", "edit"],
  async (ctx, { id, isActive }) => expenses.setRecurringActive(ctx, id, isActive),
);

export const deleteRecurringExpense = defineAction(idInput, ["expense", "delete"], async (ctx, { id }) => expenses.deleteRecurringExpense(ctx, id));

/** Post every recurring expense that has fallen due, up to today in the company's timezone. */
export const runDueRecurringExpenses = defineAction(z.object({}), ["expense", "create"], async (ctx) =>
  expenses.runDueRecurringExpenses(ctx, dateOnly(todayIn(ctx.timezone))),
);
