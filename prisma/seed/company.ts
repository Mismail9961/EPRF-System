import type { TenantContext } from "@/server/tenant";
import { EMPTY_ADDRESS, type PartyInput } from "@/lib/validations/parties";

import { db } from "@/lib/db";
import { saveBankAccount } from "@/server/services/bank/accounts";
import { createItem } from "@/server/services/items";
import { createManualJournal } from "@/server/services/journals";
import { saveJob } from "@/server/services/jobs/jobs";
import { saveParty } from "@/server/services/parties";
import { saveEmployee } from "@/server/services/payroll/employees";
import { saveOrgUnit } from "@/server/services/payroll/setup";

import { CUSTOMERS, EMPLOYEES, ITEMS, SUPPLIERS } from "./data";

export async function buildMasters(ctx: TenantContext, start: string) {
  const org = { organizationId: ctx.organizationId };
  const accounts = new Map((await db.ledgerAccount.findMany({ where: org, select: { id: true, code: true } })).map((a) => [a.code, a.id]));
  const account = (code: string) => {
    const id = accounts.get(code);
    if (!id) throw new Error(`Account ${code} is missing from the chart of accounts.`);
    return id;
  };
  const [tax, wht, warehouse, unit, term, cash] = await Promise.all([
    db.taxRate.findFirstOrThrow({ where: { ...org, isDefault: true } }),
    db.taxRate.findFirstOrThrow({ where: { ...org, kind: "WITHHOLDING" }, orderBy: { rate: "asc" } }),
    db.warehouse.findFirstOrThrow({ where: { ...org, isDefault: true } }),
    db.unit.findFirstOrThrow({ where: { ...org, name: "Piece" } }),
    db.paymentTerm.findFirstOrThrow({ where: { ...org, isDefault: true } }),
    db.bankAccount.findFirstOrThrow({ where: org }),
  ]);

  const bank = await saveBankAccount(ctx, { id: "", name: "Business Current Account", kind: "BANK", bankName: "Demo Bank", accountNumber: "0001234567", iban: "", branch: "Main Branch", currency: ctx.baseCurrency, openingBalance: "", openingDate: "", isDefault: true });
  const ledgerOf = async (id: string) => (await db.bankAccount.findUniqueOrThrow({ where: { id }, select: { ledgerAccountId: true } })).ledgerAccountId;
  await createManualJournal(ctx, {
    date: start,
    memo: "Owner's opening capital",
    lines: [
      { accountId: await ledgerOf(bank.id), debit: "4500000", credit: "", description: "Paid into the bank", partyId: "" },
      { accountId: await ledgerOf(cash.id), debit: "150000", credit: "", description: "Cash float", partyId: "" },
      { accountId: account("3100"), debit: "", credit: "4650000", description: "Owner's capital", partyId: "" },
    ],
  });

  const party = (kind: PartyInput["kind"], name: string, city: string, creditLimit = "", opening = ""): PartyInput => ({
    id: "", kind, alsoOther: false, code: "", name, displayName: "", email: "", phone: "", mobile: "", website: "", ntn: "", strn: "",
    billingAddress: { ...EMPTY_ADDRESS, city, country: "Pakistan" }, shippingSame: true, shippingAddress: EMPTY_ADDRESS,
    paymentTermId: term.id, creditLimit, currency: "", openingBalance: opening, openingBalanceDate: opening ? start : "", notes: "",
  });
  const customers: string[] = [];
  for (const [i, [name, city, limit]] of CUSTOMERS.entries()) customers.push((await saveParty(ctx, party("CUSTOMER", name, city, limit, i === 7 ? "95000" : ""))).id);
  const suppliers: string[] = [];
  for (const [name, city] of SUPPLIERS) suppliers.push((await saveParty(ctx, party("SUPPLIER", name, city))).id);

  const items: string[] = [];
  for (const i of ITEMS) {
    const stock = i.type === "INVENTORY";
    const { id } = await createItem(ctx, {
      id: "", type: i.type, name: i.name, sku: i.sku, barcode: "", description: "", categoryId: "", unitId: stock ? unit.id : "", salePrice: String(i.sale), purchasePrice: stock ? String(i.cost) : "",
      salesTaxRateId: tax.id, purchaseTaxRateId: stock ? tax.id : "", incomeAccountId: "", expenseAccountId: "", inventoryAccountId: "", reorderLevel: stock ? String(i.reorder) : "", imageUrl: "",
      openingDate: stock ? start : "", opening: stock ? [{ warehouseId: warehouse.id, quantity: String(i.opening), unitCost: String(i.cost) }] : [],
    });
    items.push(id);
  }

  const units = new Map<string, string>();
  for (const [kind, key] of [["department", "department"], ["designation", "designation"]] as const) {
    for (const name of new Set(EMPLOYEES.map((e) => e[key]))) units.set(`${kind}:${name}`, (await saveOrgUnit(ctx, { kind, id: "", name })).id);
  }
  const allowances = await db.salaryComponent.findMany({ where: { ...org, kind: "ADDITION", isRecurring: true, isSystem: false }, orderBy: { sortOrder: "asc" }, take: 2 });
  const employees: string[] = [];
  for (const e of EMPLOYEES) {
    const { id } = await saveEmployee(ctx, {
      id: "", code: e.code, firstName: e.firstName, lastName: e.lastName, email: "", phone: "", cnic: "", dateOfBirth: "", gender: "", addressLine1: "", city: "Karachi",
      departmentId: units.get(`department:${e.department}`)!, designationId: units.get(`designation:${e.designation}`)!, joiningDate: start, leavingDate: "", status: "ACTIVE",
      bankName: "", bankAccountNumber: "", iban: "", basicSalary: e.basic, payFrequency: "MONTHLY", notes: "",
      components: allowances.map((c) => ({ componentId: c.id, calcType: "PERCENT_OF_BASIC" as const, value: "10" })),
    });
    employees.push(id);
  }

  const jobs: string[] = [];
  for (const [name, customer, budget] of [["School computer lab", 3, "1200000"], ["Clinic network upgrade", 5, "600000"]] as const) {
    jobs.push((await saveJob(ctx, { id: "", code: "", name, partyId: customers[customer]!, status: "IN_PROGRESS", startDate: start, endDate: "", budget, description: "" })).id);
  }
  return { account, tax: tax.id, wht, warehouse: warehouse.id, bank: bank.id, cash: cash.id, customers, suppliers, items, employees, jobs };
}
export type Masters = Awaited<ReturnType<typeof buildMasters>>;
