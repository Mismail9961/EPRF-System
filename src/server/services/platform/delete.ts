import "server-only";

import { headers } from "next/headers";
import { del, list } from "@vercel/blob";

import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { parsePlatformAdmins } from "@/lib/platform";
import type { DeleteCompanyInput, DeleteUserInput } from "@/lib/validations/admin";
import type { PlatformAdmin } from "@/server/platform";
import { purgeCompanyLedger } from "@/server/services/ledger";

type Tx = Prisma.TransactionClient;

/**
 * Deleting from Ledgerly Admin (PLAN.md D48): a whole company, or a login
 * that belongs to no company. The one place Ledgerly hard-deletes posted
 * records, because the company they belong to is itself going.
 */

const isListedAdmin = (email: string) => parsePlatformAdmins(process.env.PLATFORM_ADMIN_EMAILS).has(email.trim().toLowerCase());

/**
 * Tables whose rows block deleting another table's rows (onDelete: Restrict),
 * removed first and in this order, so the company's own cascade meets
 * nothing that holds it up. `tests/unit/platform-delete.test.ts` fails if a
 * Restrict relation is added that this list does not cover.
 */
export const PURGE_ORDER = [
  "Payslip", // and its PayslipLine rows (ledger accounts, loans, employees)
  "LeaveRequest", // leave types
  "StockAdjustment", // and its lines (items, warehouses)
  "StockTransfer", // and its lines (items, warehouses)
  "Expense", // bank and expense accounts
  "RecurringExpense", // bank and expense accounts
  "DocumentLine", // items
  "JournalLine", // ledger accounts, through ledger.ts
  "Transfer", // bank accounts
  "Payment", // parties, bank accounts
  "Document", // parties
  "BankAccount", // ledger accounts
  "LedgerAccount", // its own parent accounts
] as const;

async function purgeCompanyRows(tx: Tx, organizationId: string): Promise<number> {
  const where = { organizationId };
  await tx.payslip.deleteMany({ where });
  await tx.leaveRequest.deleteMany({ where });
  await tx.stockAdjustment.deleteMany({ where });
  await tx.stockTransfer.deleteMany({ where });
  await tx.expense.deleteMany({ where });
  await tx.recurringExpense.deleteMany({ where });
  await tx.documentLine.deleteMany({ where });
  const journalLines = await purgeCompanyLedger(tx, organizationId);
  await tx.transfer.deleteMany({ where });
  await tx.payment.deleteMany({ where });
  await tx.document.deleteMany({ where });
  await tx.bankAccount.deleteMany({ where });
  await tx.ledgerAccount.updateMany({ where, data: { parentId: null } });
  await tx.ledgerAccount.deleteMany({ where });
  return journalLines;
}

async function requestIp(): Promise<string | null> {
  try {
    return (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() || null;
  } catch {
    return null;
  }
}

/** Members whose only company is this one: deleting it leaves them with no access. */
async function membersLeftWithoutCompany(client: Tx | typeof db, organizationId: string) {
  const members = await client.member.findMany({
    where: { organizationId },
    orderBy: { createdAt: "asc" },
    select: { user: { select: { id: true, name: true, email: true, _count: { select: { members: true } } } } },
  });
  return members.map((m) => m.user).filter((u) => u._count.members === 1).map(({ id, name, email }) => ({ id, name, email, admin: isListedAdmin(email) }));
}

/** What the delete dialog shows before anything happens. Null when there is no such company. */
export async function companyDeletionPreview(_admin: PlatformAdmin, organizationId: string) {
  const org = await db.organization.findUnique({ where: { id: organizationId }, select: { id: true, name: true } });
  if (!org) return null;
  const where = { organizationId };
  const [documents, journalEntries, parties, items, members, liveInvoices, waiting, orphans] = await Promise.all([
    db.document.count({ where }),
    db.journalEntry.count({ where }),
    db.party.count({ where }),
    db.item.count({ where }),
    db.member.count({ where }),
    db.document.count({ where: { ...where, fbrEnvironment: "PRODUCTION", fbrStatus: "ACCEPTED" } }),
    db.document.count({ where: { ...where, fbrStatus: { in: ["QUEUED", "OFFLINE"] }, status: { not: "VOID" } } }),
    membersLeftWithoutCompany(db, organizationId),
  ]);
  return { id: org.id, name: org.name, documents, journalEntries, parties, items, members, liveInvoices, waiting, orphans };
}
export type CompanyDeletionPreview = NonNullable<Awaited<ReturnType<typeof companyDeletionPreview>>>;

/** Files the company uploaded are stored under its id (src/app/api/upload). Best effort: the company is already gone. */
async function deleteCompanyFiles(organizationId: string): Promise<number> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return 0;
  let removed = 0;
  try {
    let cursor: string | undefined;
    do {
      const page = await list({ prefix: `${organizationId}/`, cursor, limit: 1000 });
      if (page.blobs.length > 0) {
        await del(page.blobs.map((b) => b.url));
        removed += page.blobs.length;
      }
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
  } catch (e) {
    console.error(`[admin] files of deleted company ${organizationId} were not all removed`, e);
  }
  return removed;
}

export async function deleteCompany(admin: PlatformAdmin, input: DeleteCompanyInput) {
  const ip = await requestIp();
  const result = await db.$transaction(
    async (tx) => {
      const org = await tx.organization.findUnique({ where: { id: input.id }, select: { id: true, name: true, slug: true, ntn: true } });
      if (!org) throw new NotFoundError("Company");
      if (input.confirmName !== org.name.trim()) {
        throw new ValidationError("The name does not match.", { confirmName: [`Type ${org.name} exactly to confirm.`] });
      }

      // Never delete an administrator's own login, nor the one doing this.
      const orphans = (await membersLeftWithoutCompany(tx, org.id)).filter((u) => !u.admin && u.id !== admin.userId);
      const counts = {
        documents: await tx.document.count({ where: { organizationId: org.id } }),
        journalEntries: await tx.journalEntry.count({ where: { organizationId: org.id } }),
        members: await tx.member.count({ where: { organizationId: org.id } }),
      };

      const journalLines = await purgeCompanyRows(tx, org.id);
      await tx.organization.delete({ where: { id: org.id } });
      // Anyone signed in to it lands on their next company, or on onboarding.
      await tx.session.updateMany({ where: { activeOrganizationId: org.id }, data: { activeOrganizationId: null } });

      const deletedUsers = input.deleteOrphanedUsers && orphans.length > 0 ? orphans : [];
      if (deletedUsers.length > 0) await tx.user.deleteMany({ where: { id: { in: deletedUsers.map((u) => u.id) }, members: { none: {} } } });

      const userNote = deletedUsers.length > 0 ? ` and ${deletedUsers.length} user${deletedUsers.length === 1 ? "" : "s"} left with no company (${deletedUsers.map((u) => u.email).join(", ")})` : "";
      await tx.platformAuditLog.create({
        data: {
          adminEmail: admin.email,
          action: "DELETE",
          entity: "Organization",
          entityId: org.id,
          entityName: org.name,
          summary: `Deleted company ${org.name}${org.ntn ? ` (NTN ${org.ntn})` : ""}${userNote}`,
          details: { ...counts, journalLines, slug: org.slug, deletedUsers: deletedUsers.map((u) => ({ id: u.id, email: u.email })) },
          ipAddress: ip,
        },
      });
      return { id: org.id, name: org.name, deletedUsers: deletedUsers.length };
    },
    { timeout: 120_000, maxWait: 10_000 },
  );
  const files = await deleteCompanyFiles(result.id);
  console.info(`[admin] ${admin.email} deleted company ${result.name} (${result.id}), ${result.deletedUsers} user(s), ${files} file(s)`);
  return result;
}

/** A login with no company has no access to anything; only such a login can be deleted here. */
export async function deleteUser(admin: PlatformAdmin, input: DeleteUserInput) {
  const ip = await requestIp();
  return db.$transaction(async (tx) => {
    const user = await tx.user.findUnique({
      where: { id: input.id },
      select: { id: true, name: true, email: true, createdAt: true, members: { select: { organization: { select: { name: true } } } } },
    });
    if (!user) throw new NotFoundError("User");
    if (input.confirmEmail !== user.email.trim().toLowerCase()) {
      throw new ValidationError("The email does not match.", { confirmEmail: [`Type ${user.email} exactly to confirm.`] });
    }
    if (user.id === admin.userId) throw new ConflictError("You cannot delete the login you are signed in with.");
    if (isListedAdmin(user.email)) throw new ConflictError("This is a Ledgerly administrator's login. Remove the address from PLATFORM_ADMIN_EMAILS first.");
    if (user.members.length > 0) {
      throw new ConflictError(`${user.email} still belongs to ${user.members.map((m) => m.organization.name).join(", ")}. Delete the company, or remove them from it, first.`);
    }

    // Sessions, sign-in methods and invitations they sent go with the login;
    // what they posted in a company keeps its rows, with the author cleared.
    await tx.user.delete({ where: { id: user.id } });
    await tx.platformAuditLog.create({
      data: { adminEmail: admin.email, action: "DELETE", entity: "User", entityId: user.id, entityName: user.email, summary: `Deleted user ${user.name} <${user.email}>, who belonged to no company`, ipAddress: ip },
    });
    console.info(`[admin] ${admin.email} deleted user ${user.email} (${user.id})`);
    return { id: user.id, email: user.email };
  });
}

/** The latest deletions, for the console. */
export function recentAdminActions(_admin: PlatformAdmin, take = 10) {
  return db.platformAuditLog.findMany({ orderBy: { createdAt: "desc" }, take, select: { id: true, adminEmail: true, entity: true, entityName: true, summary: true, createdAt: true } });
}
