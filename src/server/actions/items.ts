"use server";

import { createItemSchema, updateItemSchema } from "@/lib/validations/items";
import { defineAction, idsInput } from "@/server/action";
import * as items from "@/server/services/items";

export const createItem = defineAction(createItemSchema, ["items", "create"], async (ctx, input) => items.createItem(ctx, input));
export const updateItem = defineAction(updateItemSchema, ["items", "edit"], async (ctx, input) => items.updateItem(ctx, input));
export const deactivateItems = defineAction(idsInput, ["items", "edit"], async (ctx, { ids }) => items.setItemsActive(ctx, ids, false));
export const reactivateItems = defineAction(idsInput, ["items", "edit"], async (ctx, { ids }) => items.setItemsActive(ctx, ids, true));
export const deleteItems = defineAction(idsInput, ["items", "delete"], async (ctx, { ids }) => items.deleteItems(ctx, ids));
