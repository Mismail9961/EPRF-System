import "server-only";

import { db } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { D, type Decimal } from "@/lib/money";
import type { WarehouseInput } from "@/lib/validations/inventory";
import { nullable } from "@/lib/validations/common";
import { recordAudit } from "@/server/audit";
import { type TenantContext, scope } from "@/server/tenant";

/** Warehouses with what they hold: distinct items in stock and value at the current average. */
export async function listWarehouses(ctx: TenantContext, opts: { includeInactive?: boolean } = {}) {
  const [rows, levels] = await Promise.all([
    db.warehouse.findMany({ where: { ...scope(ctx), ...(opts.includeInactive ? {} : { isActive: true }) }, orderBy: [{ isActive: "desc" }, { isDefault: "desc" }, { name: "asc" }] }),
    db.stockLevel.findMany({ where: { ...scope(ctx), quantity: { not: 0 } }, select: { warehouseId: true, quantity: true, item: { select: { avgCost: true } } } }),
  ]);
  const stats = new Map<string, { items: number; value: Decimal }>();
  for (const l of levels) {
    const s = stats.get(l.warehouseId) ?? { items: 0, value: D(0) };
    s.items += 1;
    s.value = s.value.plus(D(l.quantity).times(D(l.item.avgCost)));
    stats.set(l.warehouseId, s);
  }
  return rows.map((w) => ({ ...w, items: stats.get(w.id)?.items ?? 0, value: stats.get(w.id)?.value ?? D(0) }));
}

export async function warehouseOptions(ctx: TenantContext) {
  const rows = await db.warehouse.findMany({ where: { ...scope(ctx), isActive: true }, orderBy: [{ isDefault: "desc" }, { name: "asc" }], select: { id: true, code: true, name: true } });
  return rows.map((w) => ({ value: w.id, label: w.name, hint: w.code }));
}

export async function saveWarehouse(ctx: TenantContext, input: WarehouseInput) {
  return db.$transaction(async (tx) => {
    const code = input.code.toUpperCase();
    const clash = await tx.warehouse.findFirst({ where: { ...scope(ctx), code, ...(input.id ? { NOT: { id: input.id } } : {}) }, select: { id: true } });
    if (clash) throw new ValidationError(`Code ${code} is taken.`, { code: ["Choose another code."] });
    const data = { code, name: input.name, addressLine1: nullable(input.addressLine1), city: nullable(input.city), phone: nullable(input.phone), isDefault: input.isDefault };
    if (input.id) {
      const before = await tx.warehouse.findFirst({ where: { id: input.id, ...scope(ctx) } });
      if (!before) throw new NotFoundError("Warehouse");
      if (before.isDefault && !input.isDefault) throw new ValidationError("Make another warehouse the default instead.", { isDefault: ["One warehouse must be the default."] });
      if (input.isDefault) await tx.warehouse.updateMany({ where: { ...scope(ctx), isDefault: true, NOT: { id: before.id } }, data: { isDefault: false } });
      await tx.warehouse.update({ where: { id: before.id }, data });
      await recordAudit(ctx, { action: "UPDATE", entity: "Warehouse", entityId: before.id, before, after: data, summary: `Updated warehouse ${input.name}` }, tx);
      return { id: before.id };
    }
    const any = await tx.warehouse.count({ where: scope(ctx) });
    const isDefault = input.isDefault || any === 0;
    if (isDefault) await tx.warehouse.updateMany({ where: { ...scope(ctx), isDefault: true }, data: { isDefault: false } });
    const w = await tx.warehouse.create({ data: { ...scope(ctx), ...data, isDefault } });
    await recordAudit(ctx, { action: "CREATE", entity: "Warehouse", entityId: w.id, after: data, summary: `Created warehouse ${input.name} (${code})` }, tx);
    return { id: w.id };
  });
}

export async function setWarehouseActive(ctx: TenantContext, id: string, isActive: boolean) {
  return db.$transaction(async (tx) => {
    const w = await tx.warehouse.findFirst({ where: { id, ...scope(ctx) } });
    if (!w) throw new NotFoundError("Warehouse");
    if (!isActive) {
      if (w.isDefault) throw new ConflictError("The default warehouse cannot be deactivated. Make another one the default first.");
      const held = await tx.stockLevel.count({ where: { ...scope(ctx), warehouseId: id, quantity: { not: 0 } } });
      if (held > 0) throw new ConflictError(`${w.name} still holds stock of ${held} item${held === 1 ? "" : "s"}. Transfer it out first.`);
    }
    await tx.warehouse.update({ where: { id }, data: { isActive } });
    await recordAudit(ctx, { action: "UPDATE", entity: "Warehouse", entityId: id, summary: `${isActive ? "Reactivated" : "Deactivated"} warehouse ${w.name}` }, tx);
    return { id };
  });
}
