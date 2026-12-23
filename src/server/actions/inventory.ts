"use server";

import { z } from "zod";

import { adjustmentSchema, stockTransferSchema, stockVoidSchema, warehouseSchema } from "@/lib/validations/inventory";
import { defineAction } from "@/server/action";
import * as adjustments from "@/server/services/stock/adjustments";
import * as transfers from "@/server/services/stock/transfers";
import * as warehouses from "@/server/services/stock/warehouses";

export const saveWarehouse = defineAction(warehouseSchema, ["inventory", "create"], async (ctx, input) => warehouses.saveWarehouse(ctx, input));
export const setWarehouseActive = defineAction(z.object({ id: z.string().min(1), isActive: z.boolean() }), ["inventory", "edit"], async (ctx, { id, isActive }) =>
  warehouses.setWarehouseActive(ctx, id, isActive),
);

export const createAdjustment = defineAction(adjustmentSchema, ["inventory", "create"], async (ctx, input) => adjustments.createAdjustment(ctx, input));
export const voidAdjustment = defineAction(stockVoidSchema, ["inventory", "delete"], async (ctx, { id, reason }) => adjustments.voidAdjustment(ctx, id, reason));

export const createStockTransfer = defineAction(stockTransferSchema, ["inventory", "create"], async (ctx, input) => transfers.createStockTransfer(ctx, input));
export const voidStockTransfer = defineAction(stockVoidSchema, ["inventory", "delete"], async (ctx, { id, reason }) => transfers.voidStockTransfer(ctx, id, reason));
