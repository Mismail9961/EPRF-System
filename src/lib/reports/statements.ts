import { D, type Decimal, sum } from "@/lib/money";

/** The three financial statements, built from account balances. Pure. */
export interface StatementAccount {
  id: string;
  code: string;
  name: string;
  type: "ASSET" | "LIABILITY" | "EQUITY" | "INCOME" | "EXPENSE";
  subType: string;
  systemKey?: string | null;
}

export interface Totals {
  debit: Decimal;
  credit: Decimal;
}
export type Balances = ReadonlyMap<string, Totals>;

export interface StatementLine {
  key: string;
  label: string;
  kind: "section" | "line" | "subtotal" | "total";
  accountId?: string;
  /** One value per column of balances passed in. */
  values: Decimal[];
}

const debitNature = (t: StatementAccount["type"]) => t === "ASSET" || t === "EXPENSE";
export function balanceFor(a: StatementAccount, b: Balances): Decimal {
  const t = b.get(a.id);
  if (!t) return D(0);
  return debitNature(a.type) ? t.debit.minus(t.credit) : t.credit.minus(t.debit);
}

function block(key: string, label: string, accounts: StatementAccount[], columns: Balances[], extra: StatementLine[] = []) {
  const lines: StatementLine[] = accounts
    .map((a) => ({ key: a.id, label: `${a.code} ${a.name}`, kind: "line" as const, accountId: a.id, values: columns.map((c) => balanceFor(a, c)) }))
    .filter((l) => l.values.some((v) => !v.isZero()));
  lines.push(...extra.filter((l) => l.values.some((v) => !v.isZero())));
  const totals = columns.map((_, i) => sum(lines.map((l) => l.values[i] ?? D(0))));
  const out: StatementLine[] = [{ key: `${key}-head`, label, kind: "section", values: [] }, ...lines, { key: `${key}-total`, label: `Total ${label.toLowerCase()}`, kind: "subtotal", values: totals }];
  return { lines: lines.length ? out : [], totals };
}

const combine = (columns: Balances[], f: (i: number) => Decimal) => columns.map((_, i) => f(i));

export function profitAndLoss(accounts: StatementAccount[], columns: Balances[]) {
  const pick = (type: string, test: (s: string) => boolean) => accounts.filter((a) => a.type === type && test(a.subType));
  const revenue = block("revenue", "Revenue", pick("INCOME", (s) => s !== "OTHER_INCOME"), columns);
  const cogs = block("cogs", "Cost of sales", pick("EXPENSE", (s) => s === "COST_OF_GOODS_SOLD"), columns);
  const opex = block("opex", "Operating expenses", pick("EXPENSE", (s) => s !== "COST_OF_GOODS_SOLD" && s !== "OTHER_EXPENSE"), columns);
  const otherIn = block("other-income", "Other income", pick("INCOME", (s) => s === "OTHER_INCOME"), columns);
  const otherOut = block("other-expense", "Other expenses", pick("EXPENSE", (s) => s === "OTHER_EXPENSE"), columns);
  const gross = combine(columns, (i) => revenue.totals[i]!.minus(cogs.totals[i]!));
  const operating = combine(columns, (i) => gross[i]!.minus(opex.totals[i]!));
  const net = combine(columns, (i) => operating[i]!.plus(otherIn.totals[i]!).minus(otherOut.totals[i]!));
  const lines: StatementLine[] = [
    ...revenue.lines,
    ...cogs.lines,
    { key: "gross", label: "Gross profit", kind: "total", values: gross },
    ...opex.lines,
    { key: "operating", label: "Operating profit", kind: "total", values: operating },
    ...otherIn.lines,
    ...otherOut.lines,
    { key: "net", label: "Net profit", kind: "total", values: net },
  ];
  return { lines, net, gross, revenue: revenue.totals };
}

/**
 * Balance sheet at a date. Income and expense accounts are never closed by a
 * journal, so their balances appear in equity: before this fiscal year as
 * profit brought forward, since then as this year's profit.
 */
export function balanceSheet(accounts: StatementAccount[], all: Balances, beforeYear: Balances) {
  const pick = (type: string, test: (s: string) => boolean = () => true) => accounts.filter((a) => a.type === type && test(a.subType));
  const profit = (b: Balances) => sum(pick("INCOME").map((a) => balanceFor(a, b))).minus(sum(pick("EXPENSE").map((a) => balanceFor(a, b))));
  const fixed = (s: string) => s === "FIXED_ASSET" || s === "OTHER_ASSET";
  const prior = profit(beforeYear);
  const current = profit(all).minus(prior);
  const currentAssets = block("current-assets", "Current assets", pick("ASSET", (s) => !fixed(s)), [all]);
  const fixedAssets = block("fixed-assets", "Fixed and other assets", pick("ASSET", fixed), [all]);
  const long = (s: string) => s === "LONG_TERM_LIABILITY";
  const currentLiab = block("current-liabilities", "Current liabilities", pick("LIABILITY", (s) => !long(s)), [all]);
  const longLiab = block("long-liabilities", "Long-term liabilities", pick("LIABILITY", long), [all]);
  const equity = block("equity", "Equity", pick("EQUITY"), [all], [
    { key: "prior-profit", label: "Profit brought forward", kind: "line", values: [prior] },
    { key: "current-profit", label: "Profit this fiscal year", kind: "line", values: [current] },
  ]);
  const assets = currentAssets.totals[0]!.plus(fixedAssets.totals[0]!);
  const claims = currentLiab.totals[0]!.plus(longLiab.totals[0]!).plus(equity.totals[0]!);
  const lines: StatementLine[] = [
    ...currentAssets.lines,
    ...fixedAssets.lines,
    { key: "assets", label: "Total assets", kind: "total", values: [assets] },
    ...currentLiab.lines,
    ...longLiab.lines,
    ...equity.lines,
    { key: "claims", label: "Total liabilities and equity", kind: "total", values: [claims] },
  ];
  return { lines, assets, claims, difference: assets.minus(claims) };
}

/**
 * Cash flow, direct method. `contra` holds, for every entry that touched a
 * cash or bank account, the totals of its other lines. Entries balance, so
 * credits less debits on those lines is exactly the change in cash, and
 * non-cash entries (depreciation, invoices) never appear.
 */
export function cashFlow(accounts: StatementAccount[], contra: Balances, opening: Decimal) {
  const flow = (a: StatementAccount) => {
    const t = contra.get(a.id);
    return t ? t.credit.minus(t.debit) : D(0);
  };
  const label = (a: StatementAccount) =>
    a.systemKey === "ACCOUNTS_RECEIVABLE" ? "Received from customers" : a.systemKey === "ACCOUNTS_PAYABLE" ? "Paid to suppliers" : a.systemKey === "SALARIES_PAYABLE" ? "Salaries paid" : `${a.code} ${a.name}`;
  const group = (key: string, title: string, test: (a: StatementAccount) => boolean) => {
    const lines: StatementLine[] = accounts.filter(test).map((a) => ({ key: a.id, label: label(a), kind: "line" as const, accountId: a.id, values: [flow(a)] })).filter((l) => !l.values[0]!.isZero());
    const total = sum(lines.map((l) => l.values[0]!));
    return { total, lines: lines.length ? [{ key: `${key}-head`, label: title, kind: "section" as const, values: [] }, ...lines, { key: `${key}-total`, label: `Net cash: ${title.toLowerCase()}`, kind: "subtotal" as const, values: [total] }] : [] };
  };
  const isOpening = (a: StatementAccount) => a.systemKey === "OPENING_BALANCE_EQUITY";
  const investing = (a: StatementAccount) => a.subType === "FIXED_ASSET" || a.subType === "OTHER_ASSET";
  const financing = (a: StatementAccount) => (a.type === "EQUITY" && !isOpening(a)) || a.subType === "LONG_TERM_LIABILITY";
  const groups = [
    group("operating", "Operating activities", (a) => !isOpening(a) && !investing(a) && !financing(a)),
    group("investing", "Investing activities", investing),
    group("financing", "Financing activities", financing),
    group("opening", "Opening balances entered", isOpening),
  ];
  const net = sum(groups.map((g) => g.total));
  const closing = opening.plus(net);
  const lines: StatementLine[] = [
    ...groups.flatMap((g) => g.lines),
    { key: "net", label: "Net change in cash", kind: "total", values: [net] },
    { key: "opening-cash", label: "Cash and bank at the start", kind: "line", values: [opening] },
    { key: "closing-cash", label: "Cash and bank at the end", kind: "total", values: [closing] },
  ];
  return { lines, net, closing };
}

/** Closing trial balance: each net balance on its own side. */
export function trialBalance(accounts: StatementAccount[], all: Balances, beforeYear: Balances) {
  let prior = D(0);
  const rows = accounts
    .map((a) => {
      const t = all.get(a.id) ?? { debit: D(0), credit: D(0) };
      let net = t.debit.minus(t.credit);
      if (a.type === "INCOME" || a.type === "EXPENSE") {
        // Prior years' income and expense belong to retained profit.
        const p = beforeYear.get(a.id);
        const before = p ? p.debit.minus(p.credit) : D(0);
        net = net.minus(before);
        prior = prior.plus(before);
      }
      return { account: a as StatementAccount | null, net };
    })
    .filter((r) => !r.net.isZero());
  if (!prior.isZero()) rows.push({ account: null, net: prior });
  const out = rows.map((r) => ({ account: r.account, debit: r.net.greaterThan(0) ? r.net : D(0), credit: r.net.lessThan(0) ? r.net.negated() : D(0) }));
  return { rows: out, debit: sum(out.map((r) => r.debit)), credit: sum(out.map((r) => r.credit)) };
}
