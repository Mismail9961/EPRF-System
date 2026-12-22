import "server-only";

import { db } from "@/lib/db";
import type { TenantContext } from "@/server/tenant";

export interface ChecklistStep {
  key: string;
  title: string;
  description: string;
  href: string;
  done: boolean;
}

/** Live setup progress — every flag is a real query, never a stored guess. */
export async function setupChecklist(ctx: TenantContext): Promise<{
  steps: ChecklistStep[];
  completed: number;
}> {
  const where = { organizationId: ctx.organizationId };

  const [organization, customers, items, bankAccounts, invoices] =
    await Promise.all([
      db.organization.findUnique({
        where: { id: ctx.organizationId },
        select: { logo: true, addressLine1: true, ntn: true, phone: true },
      }),
      db.party.count({ where: { ...where, type: { in: ["CUSTOMER", "BOTH"] } } }),
      db.item.count({ where }),
      db.bankAccount.count({ where: { ...where, kind: "BANK" } }),
      db.document.count({ where: { ...where, type: "INVOICE" } }),
    ]);

  const steps: ChecklistStep[] = [
    {
      key: "company",
      title: "Complete your company profile",
      description: "Address and tax registration numbers appear on every document.",
      href: "/settings/company",
      done: Boolean(organization?.addressLine1 && organization?.phone),
    },
    {
      key: "logo",
      title: "Upload your logo",
      description: "Shown on invoice, quotation and statement PDFs.",
      href: "/settings/company",
      done: Boolean(organization?.logo),
    },
    {
      key: "customer",
      title: "Add your first customer",
      description: "You need at least one customer before you can invoice.",
      href: "/customers/new",
      done: customers > 0,
    },
    {
      key: "item",
      title: "Add a product or service",
      description: "Items carry prices, tax rates and inventory accounts.",
      href: "/items/new",
      done: items > 0,
    },
    {
      key: "bank",
      title: "Add a bank account",
      description: "Link it to the chart of accounts so payments post correctly.",
      href: "/bank/accounts",
      done: bankAccounts > 0,
    },
    {
      key: "invoice",
      title: "Create your first invoice",
      description: "Posts to Accounts Receivable, Sales and Output Tax.",
      href: "/sales/invoice/new",
      done: invoices > 0,
    },
  ];

  return { steps, completed: steps.filter((s) => s.done).length };
}
