import { db } from "@/lib/db";
import { trailingMonths } from "@/lib/dashboard";
import { D, toDbString } from "@/lib/money";
import { type DocumentLineInput, EMPTY_LINE } from "@/lib/validations/documents";
import { toIsoDate } from "@/lib/validations/common";
import { createPayment } from "@/server/services/bank/payments";
import { createTransfer } from "@/server/services/bank/transfers";
import { applyCredit } from "@/server/services/documents/apply";
import { saveDocument } from "@/server/services/documents/save";
import { createExpense } from "@/server/services/expenses";
import { saveAttendance } from "@/server/services/payroll/attendance";
import { createLoan, paySlips } from "@/server/services/payroll/payments";
import { generateYear } from "@/server/services/payroll/periods";
import { approveRun, generateRun, postRun } from "@/server/services/payroll/runs";
import { createAdjustment } from "@/server/services/stock/adjustments";
import type { TenantContext } from "@/server/tenant";

import type { Masters } from "./company";
import { ITEMS, MONTHLY_EXPENSES } from "./data";

/** Same company every time: a small seeded generator, not Math.random. */
function random(seed: number) {
  let s = seed;
  const next = () => {
    s = (s * 1_103_515_245 + 12_345) % 2_147_483_648;
    return s / 2_147_483_648;
  };
  return { int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)), chance: (p: number) => next() < p };
}

const DAY = 86_400_000;
const addDays = (iso: string, days: number) => toIsoDate(new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY));

export async function trade(ctx: TenantContext, m: Masters, today: Date, log: (s: string) => void) {
  const rnd = random(20_260);
  const now = toIsoDate(today);
  const months = trailingMonths(today, 6);
  /** Everything runs in date order, because average cost depends on it. */
  const queue: { date: string; order: number; run: () => Promise<unknown> }[] = [];
  const at = (date: string, order: number, run: () => Promise<unknown>) => {
    if (date <= now) queue.push({ date, order, run });
  };

  const onHand = async (k: number) => D((await db.stockLevel.aggregate({ where: { organizationId: ctx.organizationId, itemId: m.items[k]! }, _sum: { quantity: true } }))._sum.quantity ?? 0).toNumber();
  const line = (item: number, qty: number, rate: number, extra: Partial<DocumentLineInput> = {}): DocumentLineInput => ({ ...EMPTY_LINE, itemId: m.items[item]!, description: ITEMS[item]!.name, quantity: String(qty), rate: String(rate), taxRateId: m.tax, ...extra });
  const document = (type: string, partyId: string, date: string, lines: DocumentLineInput[], extra: { due?: number; jobId?: string; approve?: boolean; fromDocumentId?: string } = {}) =>
    saveDocument(ctx, {
      id: "", type, fromDocumentId: extra.fromDocumentId ?? "", partyId, date, dueDate: extra.due === undefined ? "" : addDays(date, extra.due), validUntil: "", periodFrom: "", periodTo: "", reference: "",
      warehouseId: m.warehouse, jobId: extra.jobId ?? "", currency: ctx.baseCurrency, exchangeRate: "1", notes: "", internalNotes: "", terms: "", lines, approve: extra.approve ?? true,
    });
  const settle = async (direction: "RECEIVE" | "PAY", id: string, date: string, share: number, withhold = false) => {
    const doc = await db.document.findFirstOrThrow({ where: { id, organizationId: ctx.organizationId } });
    const gross = D(doc.total).minus(doc.amountPaid).minus(doc.amountCredited).times(share).toDecimalPlaces(2);
    if (gross.lessThanOrEqualTo(0)) return;
    const tax = withhold ? gross.times(m.wht.rate).dividedBy(100).toDecimalPlaces(2) : D(0);
    await createPayment(ctx, {
      direction, partyId: doc.partyId, bankAccountId: m.bank, date, method: "BANK_TRANSFER", reference: "", chequeNumber: "", chequeDueDate: "", currency: ctx.baseCurrency, exchangeRate: "1",
      amount: toDbString(gross.minus(tax)), withholdingTaxRateId: withhold ? m.wht.id : "", withholdingTaxAmount: withhold ? toDbString(tax) : "", notes: "", allocations: [{ documentId: id, amount: toDbString(gross) }],
    });
  };

  for (const y of new Set(months.map((x) => x.from.getUTCFullYear()))) await generateYear(ctx, y, 0);

  months.forEach((month, i) => {
    const day = (d: number) => toIsoDate(new Date(Date.UTC(month.from.getUTCFullYear(), month.from.getUTCMonth(), Math.min(d, month.to.getUTCDate()))));

    // Restock from each supplier, enough to cover the month's sales.
    [0, 1, 2, 3].forEach((s) => {
      const date = day(4 + s);
      at(date, 1, async () => {
        const lines: DocumentLineInput[] = [];
        for (const [k, it] of ITEMS.entries()) {
          if (it.type !== "INVENTORY" || it.supplier !== s) continue;
          // In the last month one line is left short, so Low Stock has something to say.
          const target = i === 5 && k % 3 === 0 ? 0 : Math.round(it.reorder * 1.8);
          const qty = target - (await onHand(k));
          if (qty > 0) lines.push(line(k, qty, Math.round(it.cost * (1 + i * 0.01))));
        }
        if (!lines.length) return;
        const bill = await document("BILL", m.suppliers[s]!, date, lines, { due: 30 });
        // The last month's bills are still owed.
        at(addDays(date, 18 + s * 3), 3, () => settle("PAY", bill.id, addDays(date, 18 + s * 3), i === 4 ? 0.6 : 1, s === 0));
      });
    });

    for (let n = 0; n < 12 + i; n++) {
      const date = day(2 + ((n * 3 + rnd.int(0, 2)) % 27));
      const customer = (n * 3 + i) % m.customers.length;
      const picks = [...new Set([rnd.int(0, 7), rnd.int(0, 7), rnd.int(3, 4)])];
      const service = rnd.chance(0.35);
      const late = rnd.int(12, 55);
      const partial = rnd.chance(0.2);
      at(date, 2, async () => {
        const lines: DocumentLineInput[] = [];
        for (const k of picks) {
          const want = ITEMS[k]!.sale > 100_000 ? 1 : ITEMS[k]!.sale > 20_000 ? 2 : 7;
          const qty = Math.min(want, await onHand(k));
          if (qty > 0) lines.push(line(k, qty, ITEMS[k]!.sale, n % 4 === 0 ? { discountType: "PERCENT", discountValue: "5" } : {}));
        }
        if (service || !lines.length) lines.push(line(8, 1, ITEMS[8]!.sale));
        const invoice = await document("INVOICE", m.customers[customer]!, date, lines, { due: 30, jobId: customer === 3 ? m.jobs[0] : customer === 5 ? m.jobs[1] : "" });
        at(addDays(date, late), 3, () => settle("RECEIVE", invoice.id, addDays(date, late), partial ? 0.5 : 1, customer === 4));
      });
    }
    at(day(1), 2, () => document("INVOICE", m.customers[6]!, day(1), [line(9, 1, ITEMS[9]!.sale)], { due: 15 }).then((d) => at(day(16), 3, () => settle("RECEIVE", d.id, day(16), 1))));

    for (const [code, amount, d, description] of MONTHLY_EXPENSES) {
      const varied = code === "6200" ? amount : amount + rnd.int(-4, 6) * 500;
      at(day(d), 4, () => createExpense(ctx, { date: day(d), bankAccountId: m.bank, expenseAccountId: m.account(code), amount: String(varied), taxRateId: "", jobId: "", partyId: "", reference: "", description, receiptUrl: "" }));
    }
    at(day(10), 4, () => createExpense(ctx, { date: day(10), bankAccountId: m.cash, expenseAccountId: m.account("6300"), amount: String(4_000 + rnd.int(0, 6) * 250), taxRateId: "", jobId: "", partyId: "", reference: "", description: "Tea, cleaning and small supplies", receiptUrl: "" }));

    // One absence and one evening of overtime, then the month's payroll.
    const weekday = (d: number) => {
      const x = new Date(`${day(d)}T00:00:00Z`);
      return toIsoDate(new Date(x.getTime() + (x.getUTCDay() === 6 ? 2 : x.getUTCDay() === 0 ? 1 : 0) * DAY));
    };
    const off = weekday(11 + (i % 3));
    at(off, 5, () => saveAttendance(ctx, { date: off, rows: m.employees.map((employeeId, k) => ({ employeeId, status: k === (i + 1) % 5 ? ("ABSENT" as const) : ("PRESENT" as const), overtimeHours: k === 3 ? "3" : "", leaveTypeId: "", note: "" })) }));
    const end = toIsoDate(month.to);
    at(end, 6, async () => {
      const period = await db.payrollPeriod.findFirstOrThrow({ where: { organizationId: ctx.organizationId, startDate: month.from } });
      const run = await generateRun(ctx, period.id);
      await approveRun(ctx, run.id);
      await postRun(ctx, run.id);
      const slips = await db.payslip.findMany({ where: { organizationId: ctx.organizationId, runId: run.id }, select: { id: true } });
      await paySlips(ctx, { payslipIds: slips.map((s) => s.id), bankAccountId: m.bank, date: end, reference: "" });
    });
  });

  // The less routine transactions, so that every screen has something real on it.
  const [first, second, third] = months.map((x) => toIsoDate(x.from)) as [string, string, string];
  at(addDays(first, 5), 4, () => createTransfer(ctx, { date: addDays(first, 5), fromBankAccountId: m.bank, toBankAccountId: m.cash, amount: "60000", fee: "", feeAccountId: "", reference: "", note: "Petty cash" }));
  at(addDays(second, 9), 5, () => createLoan(ctx, { employeeId: m.employees[4]!, principal: "60000", installmentAmount: "10000", startDate: addDays(second, 9), bankAccountId: m.bank, note: "Motorcycle repair" }));
  at(addDays(second, 20), 5, () => createAdjustment(ctx, { date: addDays(second, 20), warehouseId: m.warehouse, reason: "DAMAGE", note: "Water damage in the store", lines: [{ itemId: m.items[4]!, quantity: "-3", unitCost: "", newUnitCost: "", note: "" }] }));
  at(addDays(second, 27), 3, async () => {
    const date = addDays(second, 27);
    const source = await db.document.findFirst({ where: { organizationId: ctx.organizationId, type: "INVOICE", status: { in: ["APPROVED", "PARTIAL"] }, date: { gte: months[1]!.from }, lines: { some: { itemId: { in: m.items.slice(0, 8) } } } }, orderBy: { date: "desc" }, include: { lines: true } });
    const back = source?.lines.find((l) => l.itemId && m.items.slice(0, 8).includes(l.itemId));
    if (!source || !back) return;
    const { id } = await document("REFUND_INVOICE", source.partyId, date, [{ ...EMPTY_LINE, fromLineId: back.id, itemId: back.itemId!, description: back.description ?? "", quantity: "1", rate: back.rate.toString(), discountType: back.discountType, discountValue: back.discountValue.toString(), taxRateId: back.taxRateId ?? "" }], { fromDocumentId: source.id });
    const [credit, fresh] = await Promise.all([db.document.findUniqueOrThrow({ where: { id } }), db.document.findUniqueOrThrow({ where: { id: source.id } })]);
    const open = D(fresh.total).minus(fresh.amountPaid).minus(fresh.amountCredited);
    const amount = open.lessThan(credit.total) ? open : D(credit.total);
    if (amount.greaterThan(0)) await applyCredit(ctx, { sourceId: id, date, allocations: [{ documentId: source.id, amount: toDbString(amount) }] });
  });
  at(addDays(third, 3), 2, () => document("QUOTATION", m.customers[1]!, addDays(third, 3), [line(0, 4, ITEMS[0]!.sale), line(1, 4, ITEMS[1]!.sale)]));
  at(addDays(now, -6), 2, () => document("SALE_ORDER", m.customers[4]!, addDays(now, -6), [line(5, 4, ITEMS[5]!.sale), line(6, 2, ITEMS[6]!.sale)]));
  at(addDays(now, -4), 2, () => document("PURCHASE_ORDER", m.suppliers[2]!, addDays(now, -4), [line(5, 10, ITEMS[5]!.cost)]));
  at(addDays(now, -1), 2, () => document("INVOICE", m.customers[0]!, addDays(now, -1), [line(3, 5, ITEMS[3]!.sale)], { due: 30, approve: false }));

  // Paying and settling queue more work as they go, so take the earliest each time.
  let done = 0;
  while (queue.length) {
    queue.sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);
    await queue.shift()!.run();
    if (++done % 50 === 0) log(`  ${done} transactions posted`);
  }
  return done;
}
