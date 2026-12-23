import { describe, expect, it } from "vitest";

import { D } from "@/lib/money";
import { type StatementAccount, type Totals, balanceSheet, cashFlow, profitAndLoss, trialBalance } from "@/lib/reports/statements";

const acc = (id: string, type: StatementAccount["type"], subType: string, systemKey?: string): StatementAccount => ({ id, code: id, name: id, type, subType, systemKey });
const accounts = [
  acc("cash", "ASSET", "CASH"),
  acc("ar", "ASSET", "ACCOUNTS_RECEIVABLE", "ACCOUNTS_RECEIVABLE"),
  acc("van", "ASSET", "FIXED_ASSET"),
  acc("dep", "ASSET", "FIXED_ASSET"),
  acc("loan", "LIABILITY", "LONG_TERM_LIABILITY"),
  acc("cap", "EQUITY", "EQUITY"),
  acc("sales", "INCOME", "SALES"),
  acc("interest", "INCOME", "OTHER_INCOME"),
  acc("cogs", "EXPENSE", "COST_OF_GOODS_SOLD"),
  acc("rent", "EXPENSE", "OPERATING_EXPENSE"),
  acc("depx", "EXPENSE", "OPERATING_EXPENSE"),
];
type Entry = [string, number][]; // signed: debit positive
const totals = (entries: Entry[], only: (id: string) => boolean = () => true) => {
  const m = new Map<string, Totals>();
  for (const [id, v] of entries.flat()) {
    if (!only(id)) continue;
    const t = m.get(id) ?? { debit: D(0), credit: D(0) };
    m.set(id, v > 0 ? { ...t, debit: t.debit.plus(v) } : { ...t, credit: t.credit.plus(-v) });
  }
  return m;
};
const lastYear: Entry[] = [[["cash", 1000], ["cap", -1000]], [["cash", 300], ["sales", -300]]];
const thisYear: Entry[] = [
  [["ar", 500], ["sales", -500]],
  [["cogs", 200], ["cash", -200]],
  [["cash", 350], ["ar", -350]],
  [["rent", 50], ["cash", -50]],
  [["van", 400], ["cash", -400]],
  [["cash", 600], ["loan", -600]],
  [["depx", 40], ["dep", -40]],
  [["cash", 10], ["interest", -10]],
];
const s = (d: { toString(): string } | undefined) => d?.toString();

describe("financial statements", () => {
  it("profit and loss: gross, operating and net profit", () => {
    const pl = profitAndLoss(accounts, [totals(thisYear), totals(lastYear)]);
    const at = (k: string) => pl.lines.find((l) => l.key === k)?.values.map(s);
    expect(at("gross")).toEqual(["300", "300"]);
    expect(at("operating")).toEqual(["210", "300"]);
    expect(at("net")).toEqual(["220", "300"]);
  });

  it("balance sheet balances and splits profit at the year start", () => {
    const bs = balanceSheet(accounts, totals([...lastYear, ...thisYear]), totals(lastYear));
    expect(s(bs.difference)).toBe("0");
    expect(s(bs.assets)).toBe("2120");
    expect(s(bs.lines.find((l) => l.key === "prior-profit")?.values[0])).toBe("300");
    expect(s(bs.lines.find((l) => l.key === "current-profit")?.values[0])).toBe("220");
  });

  it("cash flow ends at the ledger's cash balance and ignores depreciation", () => {
    const touching = thisYear.filter((e) => e.some(([id]) => id === "cash"));
    const cf = cashFlow(accounts, totals(touching, (id) => id !== "cash"), D(1300));
    expect(s(cf.closing)).toBe("1610");
    expect(cf.lines.some((l) => l.key === "dep" || l.key === "depx")).toBe(false);
    expect(s(cf.lines.find((l) => l.key === "investing-total")?.values[0])).toBe("-400");
    expect(s(cf.lines.find((l) => l.key === "financing-total")?.values[0])).toBe("600");
  });

  it("trial balance: sides agree and prior profit is one row", () => {
    const tb = trialBalance(accounts, totals([...lastYear, ...thisYear]), totals(lastYear));
    expect(s(tb.debit)).toBe(s(tb.credit));
    expect(s(tb.rows.find((r) => r.account === null)?.credit)).toBe("300");
    expect(s(tb.rows.find((r) => r.account?.id === "sales")?.credit)).toBe("500");
  });
});
