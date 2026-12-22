import "server-only";

import { db } from "@/lib/db";
import { ConflictError, NotFoundError } from "@/lib/errors";
import { nullable } from "@/lib/validations/common";
import type { CategoryInput, PaymentTermInput, UnitInput } from "@/lib/validations/masters";
import { recordAudit } from "@/server/audit";
import { type TenantContext, scope } from "@/server/tenant";

/** Units, payment terms and item categories: small lookup lists. */

export async function listMasters(ctx: TenantContext) {
  const [units, terms, categories] = await Promise.all([
    db.unit.findMany({ where: scope(ctx), orderBy: { name: "asc" }, include: { _count: { select: { items: true } } } }),
    db.paymentTerm.findMany({ where: scope(ctx), orderBy: { days: "asc" }, include: { _count: { select: { parties: true } } } }),
    db.itemCategory.findMany({ where: scope(ctx), orderBy: { name: "asc" }, include: { _count: { select: { items: true } } } }),
  ]);
  return { units, terms, categories };
}

function uniqueGuard(error: unknown, label: string): never {
  if (error && typeof error === "object" && "code" in error && (error as { code: string }).code === "P2002") {
    throw new ConflictError(`A ${label} with that name already exists.`);
  }
  throw error;
}

export async function saveUnit(ctx: TenantContext, input: UnitInput) {
  try {
    return await db.$transaction(async (tx) => {
      const data = { name: input.name, symbol: input.symbol, precision: Number(input.precision) };
      if (input.id) {
        const before = await tx.unit.findFirst({ where: { id: input.id, ...scope(ctx) } });
        if (!before) throw new NotFoundError("Unit");
        const after = await tx.unit.update({ where: { id: input.id }, data });
        await recordAudit(ctx, { action: "UPDATE", entity: "Unit", entityId: after.id, before, after, summary: `Updated unit ${after.name}` }, tx);
        return { id: after.id };
      }
      const created = await tx.unit.create({ data: { ...scope(ctx), ...data } });
      await recordAudit(ctx, { action: "CREATE", entity: "Unit", entityId: created.id, after: created, summary: `Added unit ${created.name}` }, tx);
      return { id: created.id };
    });
  } catch (e) {
    uniqueGuard(e, "unit");
  }
}

export async function savePaymentTerm(ctx: TenantContext, input: PaymentTermInput) {
  try {
    return await db.$transaction(async (tx) => {
      if (input.isDefault) {
        await tx.paymentTerm.updateMany({ where: { ...scope(ctx), isDefault: true }, data: { isDefault: false } });
      }
      const data = { name: input.name, days: Number(input.days), isDefault: input.isDefault };
      if (input.id) {
        const before = await tx.paymentTerm.findFirst({ where: { id: input.id, ...scope(ctx) } });
        if (!before) throw new NotFoundError("Payment term");
        const after = await tx.paymentTerm.update({ where: { id: input.id }, data });
        await recordAudit(ctx, { action: "UPDATE", entity: "PaymentTerm", entityId: after.id, before, after, summary: `Updated payment term ${after.name}` }, tx);
        return { id: after.id };
      }
      const created = await tx.paymentTerm.create({ data: { ...scope(ctx), ...data } });
      await recordAudit(ctx, { action: "CREATE", entity: "PaymentTerm", entityId: created.id, after: created, summary: `Added payment term ${created.name}` }, tx);
      return { id: created.id };
    });
  } catch (e) {
    uniqueGuard(e, "payment term");
  }
}

export async function saveCategory(ctx: TenantContext, input: CategoryInput) {
  try {
    return await db.$transaction(async (tx) => {
      const data = { name: input.name, description: nullable(input.description) };
      if (input.id) {
        const before = await tx.itemCategory.findFirst({ where: { id: input.id, ...scope(ctx) } });
        if (!before) throw new NotFoundError("Category");
        const after = await tx.itemCategory.update({ where: { id: input.id }, data });
        await recordAudit(ctx, { action: "UPDATE", entity: "ItemCategory", entityId: after.id, before, after, summary: `Updated category ${after.name}` }, tx);
        return { id: after.id };
      }
      const created = await tx.itemCategory.create({ data: { ...scope(ctx), ...data } });
      await recordAudit(ctx, { action: "CREATE", entity: "ItemCategory", entityId: created.id, after: created, summary: `Added category ${created.name}` }, tx);
      return { id: created.id };
    });
  } catch (e) {
    uniqueGuard(e, "category");
  }
}

/** Deleting a lookup that records still use is refused, so nothing is orphaned. */
export async function deleteMaster(ctx: TenantContext, kind: "unit" | "term" | "category", id: string) {
  return db.$transaction(async (tx) => {
    if (kind === "unit") {
      const row = await tx.unit.findFirst({ where: { id, ...scope(ctx) }, include: { _count: { select: { items: true, documentLines: true } } } });
      if (!row) throw new NotFoundError("Unit");
      if (row._count.items + row._count.documentLines > 0) throw new ConflictError(`${row.name} is used by items or documents, so it cannot be deleted.`);
      await tx.unit.delete({ where: { id } });
      await recordAudit(ctx, { action: "DELETE", entity: "Unit", entityId: id, before: row, summary: `Deleted unit ${row.name}` }, tx);
    } else if (kind === "term") {
      const row = await tx.paymentTerm.findFirst({ where: { id, ...scope(ctx) }, include: { _count: { select: { parties: true } } } });
      if (!row) throw new NotFoundError("Payment term");
      if (row._count.parties > 0) throw new ConflictError(`${row.name} is assigned to customers or suppliers, so it cannot be deleted.`);
      await tx.paymentTerm.delete({ where: { id } });
      await recordAudit(ctx, { action: "DELETE", entity: "PaymentTerm", entityId: id, before: row, summary: `Deleted payment term ${row.name}` }, tx);
    } else {
      const row = await tx.itemCategory.findFirst({ where: { id, ...scope(ctx) }, include: { _count: { select: { items: true } } } });
      if (!row) throw new NotFoundError("Category");
      if (row._count.items > 0) throw new ConflictError(`${row.name} has items in it, so it cannot be deleted.`);
      await tx.itemCategory.delete({ where: { id } });
      await recordAudit(ctx, { action: "DELETE", entity: "ItemCategory", entityId: id, before: row, summary: `Deleted category ${row.name}` }, tx);
    }
    return { id };
  });
}
