import "server-only";

import type { AccountType, ItemType, Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { type ListParams, paginate } from "@/lib/list-params";
import { D, type Decimal, isZero, toDbString } from "@/lib/money";
import { decimalString, nullable, parseDate } from "@/lib/validations/common";
import type { ItemInput } from "@/lib/validations/items";
import { recordAudit } from "@/server/audit";
import { buildItemOpeningLines } from "@/server/posting/item-opening";
import { recordMovement } from "@/server/services/inventory";
import { postJournal, systemAccountIds } from "@/server/services/ledger";
import { nextNumber, peekNumber } from "@/server/services/numbering";
import { type TenantContext, scope } from "@/server/tenant";

type Tx = Prisma.TransactionClient;

export const ITEM_SORTS = ["name", "sku", "salePrice", "createdAt"] as const;

export function itemWhere(ctx: TenantContext, p: ListParams): Prisma.ItemWhereInput {
  return {
    ...scope(ctx),
    ...(p.status === "inactive" ? { isActive: false } : p.status === "all" ? {} : { isActive: true }),
    ...(p.extra.type ? { type: p.extra.type as ItemType } : {}),
    ...(p.extra.category ? { categoryId: p.extra.category } : {}),
    ...(p.q
      ? {
          OR: [
            { name: { contains: p.q, mode: "insensitive" } },
            { sku: { contains: p.q, mode: "insensitive" } },
            { barcode: { contains: p.q } },
          ],
        }
      : {}),
  };
}

/** Quantity on hand per item across all warehouses. */
export async function stockOnHand(ctx: TenantContext, itemIds: string[]): Promise<Map<string, Decimal>> {
  if (itemIds.length === 0) return new Map();
  const groups = await db.stockLevel.groupBy({
    by: ["itemId"],
    where: { ...scope(ctx), itemId: { in: itemIds } },
    _sum: { quantity: true },
  });
  return new Map(groups.map((g) => [g.itemId, D(g._sum.quantity ?? 0)]));
}

export async function listItems(ctx: TenantContext, p: ListParams<(typeof ITEM_SORTS)[number]>) {
  const where = itemWhere(ctx, p);
  const lowOnly = p.extra.stock === "low";
  const [rows, total] = await Promise.all([
    db.item.findMany({
      where,
      orderBy: { [p.sort]: p.dir },
      ...(lowOnly ? {} : paginate(p)),
      include: { category: { select: { name: true } }, unit: { select: { symbol: true } } },
    }),
    db.item.count({ where }),
  ]);
  const onHand = await stockOnHand(ctx, rows.map((r) => r.id));
  let out = rows.map((r) => {
    const qty = onHand.get(r.id) ?? D(0);
    const low = r.type === "INVENTORY" && D(r.reorderLevel).greaterThan(0) && qty.lessThanOrEqualTo(D(r.reorderLevel));
    return { ...r, onHand: qty, stockValue: qty.times(D(r.avgCost)), low };
  });
  // "Low stock" depends on stock levels, so it filters after loading, then pages.
  if (lowOnly) {
    const all = out.filter((r) => r.low);
    out = all.slice((p.page - 1) * p.pageSize, p.page * p.pageSize);
    return { rows: out, total: all.length };
  }
  return { rows: out, total };
}

export async function getItem(ctx: TenantContext, id: string) {
  const item = await db.item.findFirst({
    where: { id, ...scope(ctx) },
    include: {
      category: { select: { id: true, name: true } },
      unit: { select: { id: true, name: true, symbol: true } },
      salesTaxRate: { select: { id: true, name: true } },
      purchaseTaxRate: { select: { id: true, name: true } },
      incomeAccount: { select: { id: true, code: true, name: true } },
      expenseAccount: { select: { id: true, code: true, name: true } },
      inventoryAccount: { select: { id: true, code: true, name: true } },
      stockLevels: { include: { warehouse: { select: { id: true, name: true, code: true } } }, orderBy: { warehouse: { name: "asc" } } },
      _count: { select: { documentLines: true, stockMovements: true } },
    },
  });
  if (!item) throw new NotFoundError("Item");
  const onHand = item.stockLevels.reduce((acc, l) => acc.plus(D(l.quantity)), D(0));
  return { ...item, onHand, stockValue: onHand.times(D(item.avgCost)) };
}

export async function itemMovements(ctx: TenantContext, itemId: string, take = 100) {
  return db.stockMovement.findMany({
    where: { ...scope(ctx), itemId },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take,
    include: { warehouse: { select: { name: true } } },
  });
}

async function assertRefs(tx: Tx, ctx: TenantContext, input: ItemInput) {
  const checks: [string, string, AccountType[]][] = [
    [input.incomeAccountId, "Income account", ["INCOME"]],
    [input.expenseAccountId, "Expense account", ["EXPENSE"]],
    [input.inventoryAccountId, "Inventory account", ["ASSET"]],
  ];
  for (const [id, label, types] of checks) {
    if (!id) continue;
    const a = await tx.ledgerAccount.findFirst({ where: { id, ...scope(ctx) }, select: { type: true } });
    if (!a) throw new NotFoundError(label);
    if (!types.includes(a.type)) throw new ConflictError(`${label} must be ${types.map((t) => t.toLowerCase()).join(" or ")} account.`);
  }
  const refs: [string, "itemCategory" | "unit" | "taxRate", string][] = [
    [input.categoryId, "itemCategory", "Category"],
    [input.unitId, "unit", "Unit"],
    [input.salesTaxRateId, "taxRate", "Sales tax"],
    [input.purchaseTaxRateId, "taxRate", "Purchase tax"],
  ];
  for (const [id, model, label] of refs) {
    if (!id) continue;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- three lookup models share { id, organizationId }
    const found = await (tx[model] as any).findFirst({ where: { id, ...scope(ctx) }, select: { id: true } });
    if (!found) throw new NotFoundError(label);
  }
  // Once PRAL's HS code list is synced (D43), only codes FBR knows are accepted.
  if (input.hsCode) {
    const [known, listed] = await Promise.all([
      tx.fbrReference.count({ where: { ...scope(ctx), kind: "HS_CODE", code: input.hsCode } }),
      tx.fbrReference.count({ where: { ...scope(ctx), kind: "HS_CODE" }, take: 1 }),
    ]);
    if (listed > 0 && known === 0) throw new ValidationError("FBR's HS code list has no such code.", { hsCode: [`${input.hsCode} is not in FBR's HS code list.`] });
  }
}

function itemData(input: ItemInput) {
  return {
    type: input.type,
    name: input.name,
    barcode: nullable(input.barcode),
    description: nullable(input.description),
    categoryId: nullable(input.categoryId),
    unitId: nullable(input.unitId),
    salePrice: input.salePrice ? decimalString(input.salePrice) : "0",
    purchasePrice: input.purchasePrice ? decimalString(input.purchasePrice) : "0",
    salesTaxRateId: nullable(input.salesTaxRateId),
    purchaseTaxRateId: nullable(input.purchaseTaxRateId),
    incomeAccountId: nullable(input.incomeAccountId),
    expenseAccountId: nullable(input.expenseAccountId),
    inventoryAccountId: input.type === "INVENTORY" ? nullable(input.inventoryAccountId) : null,
    reorderLevel: input.reorderLevel ? decimalString(input.reorderLevel) : "0",
    imageUrl: nullable(input.imageUrl),
    hsCode: nullable(input.hsCode),
    fbrUom: nullable(input.fbrUom),
    fbrSaleType: nullable(input.fbrSaleType),
    sroScheduleNo: nullable(input.sroScheduleNo),
    sroItemSerialNo: nullable(input.sroItemSerialNo),
    fbrRetailPrice: input.fbrRetailPrice ? decimalString(input.fbrRetailPrice) : null,
  };
}

function uniqueSku(e: unknown, sku: string): never {
  if (e && typeof e === "object" && "code" in e && (e as { code: string }).code === "P2002") {
    throw new ConflictError(`SKU ${sku} is already used by another item.`);
  }
  throw e;
}

export async function createItem(ctx: TenantContext, input: ItemInput) {
  try {
    return await db.$transaction(async (tx) => {
      await assertRefs(tx, ctx, input);
      const sku = input.sku || (await nextNumber(tx, ctx.organizationId, "ITEM", new Date()));
      const item = await tx.item.create({ data: { ...scope(ctx), ...itemData(input), sku } });

      const lines = input.opening.filter((o) => !isZero(D(o.quantity.replace(/,/g, "") || "0")));
      if (item.type === "INVENTORY" && lines.length > 0) {
        const date = parseDate(input.openingDate);
        let total = D(0);
        for (const o of lines) {
          const cost = o.unitCost ? decimalString(o.unitCost) : item.purchasePrice.toString();
          const moved = await recordMovement(tx, ctx, {
            itemId: item.id,
            warehouseId: o.warehouseId,
            date,
            type: "OPENING",
            direction: "in",
            quantity: decimalString(o.quantity),
            unitCost: cost,
            sourceType: "Item",
            sourceId: item.id,
            note: "Opening stock",
          });
          total = total.plus(moved.value);
        }
        if (!isZero(total)) {
          const acc = await systemAccountIds(tx, ctx.organizationId, ["INVENTORY", "OPENING_BALANCE_EQUITY"]);
          await postJournal(tx, ctx, {
            date,
            source: "OPENING_BALANCE",
            sourceType: "Item",
            sourceId: item.id,
            memo: `Opening stock for ${item.name}`,
            lines: buildItemOpeningLines({
              value: total,
              inventoryAccountId: item.inventoryAccountId ?? acc.INVENTORY,
              openingEquityId: acc.OPENING_BALANCE_EQUITY,
              itemName: item.name,
            }),
          });
        }
      }

      await recordAudit(ctx, { action: "CREATE", entity: "Item", entityId: item.id, after: { ...item, opening: input.opening }, summary: `Added item ${item.sku} ${item.name}` }, tx);
      return { id: item.id };
    });
  } catch (e) {
    uniqueSku(e, input.sku);
  }
}

export async function updateItem(ctx: TenantContext, input: ItemInput) {
  try {
    return await db.$transaction(async (tx) => {
      await assertRefs(tx, ctx, input);
      const before = await tx.item.findFirst({ where: { id: input.id, ...scope(ctx) }, include: { _count: { select: { stockMovements: true } } } });
      if (!before) throw new NotFoundError("Item");
      if (before.type !== input.type && before._count.stockMovements > 0) {
        throw new ConflictError("This item has stock movements, so it cannot stop being a stock item. Create a new item instead.");
      }
      const { _count: _ignored, ...beforeRow } = before;
      const after = await tx.item.update({ where: { id: before.id }, data: { ...itemData(input), sku: input.sku || before.sku } });
      await recordAudit(ctx, { action: "UPDATE", entity: "Item", entityId: after.id, before: beforeRow, after, summary: `Updated item ${after.sku} ${after.name}` }, tx);
      return { id: after.id };
    });
  } catch (e) {
    uniqueSku(e, input.sku);
  }
}

export async function setItemsActive(ctx: TenantContext, ids: string[], isActive: boolean) {
  return db.$transaction(async (tx) => {
    const rows = await tx.item.findMany({ where: { id: { in: ids }, ...scope(ctx) }, select: { id: true, name: true, isActive: true } });
    if (rows.length === 0) throw new NotFoundError("Item");
    await tx.item.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { isActive } });
    for (const r of rows) {
      await recordAudit(ctx, { action: "UPDATE", entity: "Item", entityId: r.id, before: { isActive: r.isActive }, after: { isActive }, summary: `${isActive ? "Reactivated" : "Deactivated"} ${r.name}` }, tx);
    }
    return { count: rows.length };
  });
}

/** Only an item never used on a document or stock movement can be deleted. */
export async function deleteItems(ctx: TenantContext, ids: string[]) {
  return db.$transaction(async (tx) => {
    const rows = await tx.item.findMany({
      where: { id: { in: ids }, ...scope(ctx) },
      include: { _count: { select: { documentLines: true, stockMovements: true, stockAdjustmentLines: true, stockTransferLines: true } } },
    });
    const used = rows.filter((r) => Object.values(r._count).some((n) => n > 0));
    if (used.length > 0) {
      throw new ConflictError(`${used.map((u) => u.name).slice(0, 3).join(", ")}${used.length > 3 ? " and others" : ""} have been used. Make them inactive instead.`);
    }
    for (const r of rows) {
      const { _count: _ignored, ...row } = r;
      await tx.item.delete({ where: { id: r.id } });
      await recordAudit(ctx, { action: "DELETE", entity: "Item", entityId: r.id, before: row, summary: `Deleted item ${r.name}` }, tx);
    }
    return { count: rows.length };
  });
}

export async function itemFormOptions(ctx: TenantContext) {
  const [categories, units, taxRates, accounts, warehouses, nextSku] = await Promise.all([
    db.itemCategory.findMany({ where: scope(ctx), orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.unit.findMany({ where: { ...scope(ctx), isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, symbol: true } }),
    db.taxRate.findMany({ where: { ...scope(ctx), isActive: true, kind: { in: ["SALES", "OTHER"] } }, orderBy: { rate: "asc" }, select: { id: true, name: true, isDefault: true } }),
    db.ledgerAccount.findMany({
      where: { ...scope(ctx), isActive: true, type: { in: ["INCOME", "EXPENSE", "ASSET"] } },
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true, type: true, subType: true },
    }),
    db.warehouse.findMany({ where: { ...scope(ctx), isActive: true }, orderBy: [{ isDefault: "desc" }, { name: "asc" }], select: { id: true, name: true } }),
    peekNumber(db, ctx.organizationId, "ITEM"),
  ]);
  const fbr = await db.fbrReference.findMany({ where: { ...scope(ctx), kind: { in: ["UOM", "SALE_TYPE"] } }, orderBy: { description: "asc" }, select: { kind: true, description: true } });
  return {
    categories, units, taxRates, accounts, warehouses, nextSku,
    fbr: {
      enabled: ctx.fbrEnabled,
      uoms: fbr.filter((r) => r.kind === "UOM").map((r) => r.description),
      saleTypes: fbr.filter((r) => r.kind === "SALE_TYPE").map((r) => r.description),
    },
  };
}

export const toMoneyString = (v: { toString(): string } | null) => (v ? toDbString(v.toString(), 2) : "");
