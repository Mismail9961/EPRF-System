import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { ConflictError, ValidationError } from "@/lib/errors";
import { normaliseNtnCnic } from "@/lib/fbr/payload";
import { nullable } from "@/lib/validations/common";
import type { TypedPartyInput } from "@/lib/validations/documents";
import { EMPTY_ADDRESS, readAddress } from "@/lib/validations/parties";
import { storedTaxId } from "@/lib/validations/tax-ids";
import { recordAudit } from "@/server/audit";
import { canonicalFbrProvince } from "@/server/services/fbr/province";
import { nextNumber } from "@/server/services/numbering";
import { type TenantContext, scope } from "@/server/tenant";

type Tx = Prisma.TransactionClient;

const CUSTOMER_TYPES = ["CUSTOMER", "BOTH"] as const;

/**
 * A customer typed on a sales document instead of picked. The same buyer is
 * not added twice: an existing customer with the same NTN/CNIC, or else the
 * same name, is used, and any FBR details it lacks are filled in from what
 * was typed. Otherwise a new customer is added. Runs inside the document's
 * own transaction, so a document that fails to save adds no customer.
 */
export async function resolveTypedCustomer(tx: Tx, ctx: TenantContext, input: TypedPartyInput): Promise<string> {
  const name = input.name.trim();
  if (!name) throw new ValidationError("Enter the customer's name.", { "typedParty.name": ["Enter the customer's name."] });
  const ntn = normaliseNtnCnic(input.ntn);
  const where = { ...scope(ctx), type: { in: [...CUSTOMER_TYPES] } };

  const existing =
    // Saved NTNs may carry the check digit ("5154454-1") or not ("5154454"): match either.
    (ntn
      ? await tx.party.findFirst({
          where: { ...where, OR: [{ ntn: { in: [...new Set([input.ntn.trim(), ntn, storedTaxId(input.ntn) ?? ntn])] } }, ...(ntn.length === 7 ? [{ ntn: { startsWith: `${ntn}-` } }] : [])] },
          orderBy: { createdAt: "asc" },
        })
      : null) ??
    (await tx.party.findFirst({ where: { ...where, name: { equals: name, mode: "insensitive" } }, orderBy: { createdAt: "asc" } }));

  const province = await canonicalFbrProvince(ctx, input.fbrProvince, "typedParty.fbrProvince", tx);
  const typedAddress = { ...EMPTY_ADDRESS, line1: input.address.trim(), city: input.city.trim(), state: province ?? "" };

  if (existing) {
    if (!existing.isActive) throw new ConflictError(`${existing.name} is an inactive customer. Reactivate it, or pick another customer.`);
    if (ntn && existing.ntn && normaliseNtnCnic(existing.ntn) !== ntn) {
      throw new ConflictError(`A customer named ${existing.name} already has NTN ${existing.ntn}. Pick that customer, or check the NTN you typed.`);
    }
    const address = readAddress(existing.billingAddress);
    const fill: Prisma.PartyUpdateInput = {
      ...(!existing.ntn && ntn ? { ntn: storedTaxId(input.ntn) } : {}),
      ...(!existing.phone && input.phone ? { phone: input.phone.trim() } : {}),
      ...(!existing.fbrProvince && province ? { fbrProvince: province } : {}),
      ...(!existing.fbrRegistrationType && input.fbrRegistrationType ? { fbrRegistrationType: input.fbrRegistrationType } : {}),
      ...(!address.line1 && typedAddress.line1 ? { billingAddress: typedAddress } : {}),
    };
    if (Object.keys(fill).length > 0) {
      const after = await tx.party.update({ where: { id: existing.id }, data: fill });
      await recordAudit(ctx, { action: "UPDATE", entity: "Party", entityId: existing.id, before: existing, after, summary: `Filled in details for customer ${existing.name} from an invoice` }, tx);
    }
    return existing.id;
  }

  const created = await tx.party.create({
    data: {
      ...scope(ctx),
      type: "CUSTOMER",
      code: await nextNumber(tx, ctx.organizationId, "CUSTOMER", new Date()),
      name,
      ntn: storedTaxId(input.ntn),
      phone: nullable(input.phone),
      billingAddress: typedAddress,
      shippingAddress: typedAddress,
      fbrProvince: province,
      fbrRegistrationType: input.fbrRegistrationType || null,
    },
  });
  await recordAudit(ctx, { action: "CREATE", entity: "Party", entityId: created.id, after: created, summary: `Added customer ${created.name} from an invoice` }, tx);
  return created.id;
}
