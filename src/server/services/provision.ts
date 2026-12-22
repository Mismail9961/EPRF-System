import "server-only";

import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { COA_TEMPLATE } from "@/server/services/coa-template";

/**
 * Everything a brand-new tenant needs before it can record a transaction:
 * Chart of Accounts, tax rates, units, payment terms, document number series,
 * a default warehouse and cash account, the current fiscal year, and payroll
 * defaults. Runs once, inside a single transaction, and is idempotent.
 */

type Tx = Prisma.TransactionClient;

export const NUMBER_SERIES_DEFAULTS: ReadonlyArray<{ docType: string; prefix: string }> = [
  // Sales
  { docType: "QUOTATION", prefix: "QT-" },
  { docType: "SALE_ORDER", prefix: "SO-" },
  { docType: "DELIVERY_NOTE", prefix: "DN-" },
  { docType: "RETURN_DELIVERY_NOTE", prefix: "RDN-" },
  { docType: "INVOICE", prefix: "INV-" },
  { docType: "ADVANCE_INVOICE", prefix: "AINV-" },
  { docType: "ARREARS_INVOICE", prefix: "ARINV-" },
  { docType: "REFUND_INVOICE", prefix: "CRN-" },
  // Purchase
  { docType: "PURCHASE_REQUISITION", prefix: "PR-" },
  { docType: "PURCHASE_ORDER", prefix: "PO-" },
  { docType: "GOODS_RECEIVED_NOTE", prefix: "GRN-" },
  { docType: "RETURN_GOODS_RECEIVED_NOTE", prefix: "RGRN-" },
  { docType: "BILL", prefix: "BILL-" },
  { docType: "ADVANCE_BILL", prefix: "ABILL-" },
  { docType: "ARREARS_BILL", prefix: "ARBILL-" },
  { docType: "REFUND_BILL", prefix: "DBN-" },
  // Money
  { docType: "PAYMENT_RECEIVE", prefix: "RCPT-" },
  { docType: "PAYMENT_PAY", prefix: "PMT-" },
  { docType: "EXPENSE", prefix: "EXP-" },
  { docType: "JOURNAL", prefix: "JV-" },
  { docType: "TRANSFER", prefix: "TRF-" },
  // Inventory
  { docType: "STOCK_ADJUSTMENT", prefix: "ADJ-" },
  { docType: "STOCK_TRANSFER", prefix: "STR-" },
  // Masters
  { docType: "CUSTOMER", prefix: "CUS-" },
  { docType: "SUPPLIER", prefix: "SUP-" },
  { docType: "ITEM", prefix: "ITM-" },
  { docType: "EMPLOYEE", prefix: "EMP-" },
  { docType: "LOAN", prefix: "LN-" },
  { docType: "JOB", prefix: "JOB-" },
];

const UNITS: ReadonlyArray<{ name: string; symbol: string; precision: number }> = [
  { name: "Piece", symbol: "Pcs", precision: 0 },
  { name: "Box", symbol: "Box", precision: 0 },
  { name: "Carton", symbol: "Ctn", precision: 0 },
  { name: "Dozen", symbol: "Dzn", precision: 0 },
  { name: "Pack", symbol: "Pack", precision: 0 },
  { name: "Set", symbol: "Set", precision: 0 },
  { name: "Kilogram", symbol: "Kg", precision: 3 },
  { name: "Gram", symbol: "g", precision: 2 },
  { name: "Litre", symbol: "L", precision: 3 },
  { name: "Meter", symbol: "m", precision: 2 },
  { name: "Square Feet", symbol: "sqft", precision: 2 },
  { name: "Roll", symbol: "Roll", precision: 0 },
  { name: "Bag", symbol: "Bag", precision: 0 },
  { name: "Hour", symbol: "Hr", precision: 2 },
  { name: "Day", symbol: "Day", precision: 2 },
];

const PAYMENT_TERMS: ReadonlyArray<{ name: string; days: number; isDefault?: boolean }> = [
  { name: "Due on Receipt", days: 0 },
  { name: "Net 7", days: 7 },
  { name: "Net 15", days: 15 },
  { name: "Net 30", days: 30, isDefault: true },
  { name: "Net 45", days: 45 },
  { name: "Net 60", days: 60 },
  { name: "Net 90", days: 90 },
];

const LEAVE_TYPES: ReadonlyArray<{ name: string; daysPerYear: number; isPaid: boolean }> = [
  { name: "Annual Leave", daysPerYear: 14, isPaid: true },
  { name: "Casual Leave", daysPerYear: 10, isPaid: true },
  { name: "Sick Leave", daysPerYear: 8, isPaid: true },
  { name: "Unpaid Leave", daysPerYear: 0, isPaid: false },
];

interface TaxRateSeed {
  name: string;
  rate: string;
  kind: "SALES" | "WITHHOLDING" | "OTHER";
  isDefault?: boolean;
}

function taxRatesFor(country: string): readonly TaxRateSeed[] {
  if (country === "PK") {
    return [
      { name: "Sales Tax 18%", rate: "18", kind: "SALES", isDefault: true },
      { name: "Sales Tax 17%", rate: "17", kind: "SALES" },
      { name: "Zero Rated 0%", rate: "0", kind: "SALES" },
      { name: "Exempt", rate: "0", kind: "SALES" },
      { name: "Withholding Tax 4.5%", rate: "4.5", kind: "WITHHOLDING" },
      { name: "Withholding Tax 10%", rate: "10", kind: "WITHHOLDING" },
    ];
  }
  return [
    { name: "Standard Rate", rate: "15", kind: "SALES", isDefault: true },
    { name: "Reduced Rate", rate: "5", kind: "SALES" },
    { name: "Zero Rated 0%", rate: "0", kind: "SALES" },
    { name: "Exempt", rate: "0", kind: "SALES" },
    { name: "Withholding Tax", rate: "10", kind: "WITHHOLDING" },
  ];
}

/**
 * Default salaried income-tax slabs. Shipped as a starting point — the Finance
 * Act changes yearly, so Payroll Settings flags these for review. Amounts are
 * annual taxable income; `fixedAmount` is the tax on everything below `from`.
 */
function taxSlabsFor(country: string): ReadonlyArray<{
  fromAmount: string;
  toAmount: string | null;
  rate: string;
  fixedAmount: string;
}> {
  if (country === "PK") {
    return [
      { fromAmount: "0", toAmount: "600000", rate: "0", fixedAmount: "0" },
      { fromAmount: "600000", toAmount: "1200000", rate: "5", fixedAmount: "0" },
      { fromAmount: "1200000", toAmount: "2200000", rate: "15", fixedAmount: "30000" },
      { fromAmount: "2200000", toAmount: "3200000", rate: "25", fixedAmount: "180000" },
      { fromAmount: "3200000", toAmount: "4100000", rate: "30", fixedAmount: "430000" },
      { fromAmount: "4100000", toAmount: null, rate: "35", fixedAmount: "700000" },
    ];
  }
  return [{ fromAmount: "0", toAmount: null, rate: "0", fixedAmount: "0" }];
}

/** Current fiscal year window for an org whose year starts in `startMonth`. */
export function currentFiscalYear(
  startMonth: number,
  today = new Date(),
): { name: string; startDate: Date; endDate: Date } {
  const month = today.getUTCMonth() + 1;
  const year = today.getUTCFullYear();
  const startYear = month >= startMonth ? year : year - 1;

  const startDate = new Date(Date.UTC(startYear, startMonth - 1, 1));
  const endDate = new Date(Date.UTC(startYear + 1, startMonth - 1, 0));

  const name =
    startMonth === 1
      ? `${startYear}`
      : `${startYear}-${String((startYear + 1) % 100).padStart(2, "0")}`;

  return { name, startDate, endDate };
}

async function seedChartOfAccounts(tx: Tx, organizationId: string): Promise<Map<string, string>> {
  const byCode = new Map<string, string>();

  for (const account of COA_TEMPLATE) {
    const parentId = account.parentCode ? byCode.get(account.parentCode) : undefined;
    if (account.parentCode && !parentId) {
      throw new Error(
        `COA template is out of order: ${account.code} needs parent ${account.parentCode}.`,
      );
    }

    const created = await tx.ledgerAccount.create({
      data: {
        organizationId,
        code: account.code,
        name: account.name,
        type: account.type,
        subType: account.subType,
        systemKey: account.systemKey,
        description: account.description,
        parentId: parentId ?? null,
        isSystem: Boolean(account.systemKey),
      },
      select: { id: true },
    });

    byCode.set(account.code, created.id);
  }

  return byCode;
}

export async function provisionOrganization(organizationId: string): Promise<void> {
  const organization = await db.organization.findUnique({
    where: { id: organizationId },
    select: { id: true, country: true, baseCurrency: true, fiscalYearStartMonth: true },
  });

  if (!organization) {
    throw new Error(`Cannot provision unknown organization ${organizationId}.`);
  }

  const alreadyProvisioned = await db.ledgerAccount.count({
    where: { organizationId },
  });
  if (alreadyProvisioned > 0) return;

  const { country, baseCurrency, fiscalYearStartMonth } = organization;

  await db.$transaction(
    async (tx) => {
      const accounts = await seedChartOfAccounts(tx, organizationId);
      const accountId = (code: string): string => {
        const id = accounts.get(code);
        if (!id) throw new Error(`Seeded COA is missing account ${code}.`);
        return id;
      };

      // --- Tax rates, pointing at the input/output tax accounts ---
      for (const rate of taxRatesFor(country)) {
        await tx.taxRate.create({
          data: {
            organizationId,
            name: rate.name,
            rate: rate.rate,
            kind: rate.kind,
            isDefault: rate.isDefault ?? false,
            outputAccountId:
              rate.kind === "WITHHOLDING" ? accountId("2210") : accountId("2200"),
            inputAccountId:
              rate.kind === "WITHHOLDING" ? accountId("1430") : accountId("1420"),
          },
        });
      }

      await tx.unit.createMany({
        data: UNITS.map((u) => ({ organizationId, ...u })),
      });

      await tx.paymentTerm.createMany({
        data: PAYMENT_TERMS.map((t) => ({
          organizationId,
          name: t.name,
          days: t.days,
          isDefault: t.isDefault ?? false,
        })),
      });

      await tx.numberSeries.createMany({
        data: NUMBER_SERIES_DEFAULTS.map((s) => ({
          organizationId,
          docType: s.docType,
          prefix: s.prefix,
          nextNumber: 1,
          padding: 4,
        })),
      });

      await tx.itemCategory.createMany({
        data: [
          { organizationId, name: "General" },
          { organizationId, name: "Services" },
        ],
      });

      await tx.warehouse.create({
        data: {
          organizationId,
          code: "MAIN",
          name: "Main Warehouse",
          isDefault: true,
        },
      });

      await tx.bankAccount.create({
        data: {
          organizationId,
          name: "Cash in Hand",
          kind: "CASH",
          ledgerAccountId: accountId("1100"),
          currency: baseCurrency,
          isDefault: true,
        },
      });

      const fiscalYear = currentFiscalYear(fiscalYearStartMonth);
      const createdYear = await tx.fiscalYear.create({
        data: {
          organizationId,
          name: fiscalYear.name,
          startDate: fiscalYear.startDate,
          endDate: fiscalYear.endDate,
        },
        select: { id: true },
      });

      await tx.taxSlab.createMany({
        data: taxSlabsFor(country).map((slab, index) => ({
          organizationId,
          fiscalYearId: createdYear.id,
          fromAmount: slab.fromAmount,
          toAmount: slab.toAmount,
          rate: slab.rate,
          fixedAmount: slab.fixedAmount,
          sortOrder: index,
        })),
      });

      await tx.payrollSettings.create({
        data: {
          organizationId,
          salariesExpenseAccountId: accountId("6100"),
          salariesPayableAccountId: accountId("2400"),
          taxPayableAccountId: accountId("2410"),
          pfPayableAccountId: accountId("2420"),
          loanReceivableAccountId: accountId("1440"),
        },
      });

      await tx.salaryComponent.createMany({
        data: [
          {
            organizationId, name: "House Rent Allowance", kind: "ADDITION",
            calcType: "PERCENT_OF_BASIC", defaultValue: "45", isRecurring: true,
            isTaxable: true, ledgerAccountId: accountId("6100"), sortOrder: 10,
          },
          {
            organizationId, name: "Conveyance Allowance", kind: "ADDITION",
            calcType: "FIXED", defaultValue: "0", isRecurring: true,
            isTaxable: true, ledgerAccountId: accountId("6110"), sortOrder: 20,
          },
          {
            organizationId, name: "Medical Allowance", kind: "ADDITION",
            calcType: "PERCENT_OF_BASIC", defaultValue: "10", isRecurring: true,
            isTaxable: false, ledgerAccountId: accountId("6110"), sortOrder: 30,
          },
          {
            organizationId, name: "Overtime", kind: "ADDITION", calcType: "FIXED",
            defaultValue: "0", isRecurring: false, isTaxable: true,
            ledgerAccountId: accountId("6100"), isSystem: true, sortOrder: 40,
          },
          {
            organizationId, name: "Bonus", kind: "ADDITION", calcType: "FIXED",
            defaultValue: "0", isRecurring: false, isTaxable: true,
            ledgerAccountId: accountId("6110"), sortOrder: 50,
          },
          {
            organizationId, name: "Income Tax", kind: "DEDUCTION", calcType: "FIXED",
            defaultValue: "0", isRecurring: true, isTaxable: false,
            ledgerAccountId: accountId("2410"), isSystem: true, sortOrder: 60,
          },
          {
            organizationId, name: "Provident Fund", kind: "DEDUCTION",
            calcType: "PERCENT_OF_BASIC", defaultValue: "0", isRecurring: true,
            isTaxable: false, ledgerAccountId: accountId("2420"), sortOrder: 70,
          },
          {
            organizationId, name: "Loan Repayment", kind: "DEDUCTION", calcType: "FIXED",
            defaultValue: "0", isRecurring: true, isTaxable: false,
            ledgerAccountId: accountId("1440"), isSystem: true, sortOrder: 80,
          },
          {
            organizationId, name: "Absence Deduction", kind: "DEDUCTION", calcType: "FIXED",
            defaultValue: "0", isRecurring: false, isTaxable: false,
            ledgerAccountId: accountId("6100"), isSystem: true, sortOrder: 90,
          },
        ],
      });

      await tx.leaveType.createMany({
        data: LEAVE_TYPES.map((l) => ({ organizationId, ...l })),
      });
    },
    { timeout: 60_000, maxWait: 15_000 },
  );
}
