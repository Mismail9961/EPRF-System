import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { D, sum } from "@/lib/money";
import { type StatementLine, balanceFor, balanceSheet, cashFlow, profitAndLoss, trialBalance } from "@/lib/reports/statements";
import type { ReportRow } from "@/lib/reports/types";
import { SOURCE_LABELS, sourceHref } from "@/lib/source-links";
import { ledgerTotals, naturalBalance } from "@/server/services/accounts";
import { scope } from "@/server/tenant";

import { type ReportParams, type ReportRunner, date, dayBefore, iso, m, money, pct, percent, statementAccounts, text, totalRow, truncated, yearStart } from "./shared";

const accountHref = (id: string, p: ReportParams, from = p.fromIso) => `/accounts/${id}?from=${from}&to=${p.toIso}`;

function statementRows(lines: StatementLine[], keys: string[], href: (id: string) => string, extra?: (l: StatementLine) => Record<string, string | null>): ReportRow[] {
  return lines.map((l) => ({
    id: l.key,
    kind: l.kind,
    href: l.accountId ? href(l.accountId) : undefined,
    cells: { name: l.label, ...(l.kind === "section" ? {} : Object.fromEntries(keys.map((k, i) => [k, m(l.values[i] ?? 0)]))), ...(l.kind !== "section" && extra ? extra(l) : {}) },
  }));
}

/** The window of the same length just before, or the same dates a year earlier. */
function comparison(p: ReportParams): { from: Date; to: Date } {
  if (p.filters.compare === "year") {
    const back = (d: Date) => {
      const last = new Date(Date.UTC(d.getUTCFullYear() - 1, d.getUTCMonth() + 1, 0)).getUTCDate();
      return new Date(Date.UTC(d.getUTCFullYear() - 1, d.getUTCMonth(), Math.min(d.getUTCDate(), last)));
    };
    return { from: back(p.from), to: back(p.to) };
  }
  // A whole number of calendar months compares with the months before it, whatever their length.
  const wholeMonths = p.from.getUTCDate() === 1 && new Date(p.to.getTime() + 86_400_000).getUTCDate() === 1;
  if (wholeMonths) {
    const months = (p.to.getUTCFullYear() - p.from.getUTCFullYear()) * 12 + p.to.getUTCMonth() - p.from.getUTCMonth() + 1;
    return { from: new Date(Date.UTC(p.from.getUTCFullYear(), p.from.getUTCMonth() - months, 1)), to: dayBefore(p.from) };
  }
  return { from: new Date(p.from.getTime() - (p.to.getTime() - p.from.getTime()) - 86_400_000), to: dayBefore(p.from) };
}

export const profitAndLossReport: ReportRunner = async (ctx, p) => {
  const accounts = await statementAccounts(ctx);
  const now = await ledgerTotals(ctx, { date: { gte: p.from, lte: p.to } });
  const href = (id: string) => accountHref(id, p);
  if (!p.filters.compare) {
    const pl = profitAndLoss(accounts, [now]);
    return { columns: [text("name", "Account"), money("amount", "Amount"), percent("share", "% of revenue")], rows: statementRows(pl.lines, ["amount"], href, (l) => ({ share: pct(l.values[0]!, pl.revenue[0]!) })) };
  }
  const c = comparison(p);
  const pl = profitAndLoss(accounts, [now, await ledgerTotals(ctx, { date: { gte: c.from, lte: c.to } })]);
  return {
    columns: [text("name", "Account"), money("amount", "This period"), money("previous", `${iso(c.from)} to ${iso(c.to)}`), money("change", "Change"), percent("changePct", "Change %")],
    rows: statementRows(pl.lines, ["amount", "previous"], href, (l) => {
      const change = l.values[0]!.minus(l.values[1]!);
      return { change: m(change), changePct: pct(change, l.values[1]!.abs()) };
    }),
  };
};

async function closingBalances(ctx: Parameters<ReportRunner>[0], p: ReportParams) {
  const start = await yearStart(ctx, p.to);
  const [accounts, all, before] = await Promise.all([statementAccounts(ctx), ledgerTotals(ctx, { date: { lte: p.to } }), ledgerTotals(ctx, { date: { lt: start } })]);
  return { start, accounts, all, before };
}

export const balanceSheetReport: ReportRunner = async (ctx, p) => {
  const { start, accounts, all, before } = await closingBalances(ctx, p);
  const bs = balanceSheet(accounts, all, before);
  return {
    columns: [text("name", "Account"), money("amount", "Balance")],
    rows: statementRows(bs.lines, ["amount"], (id) => accountHref(id, p, iso(start))),
    notes: [bs.difference.isZero() ? "Assets equal liabilities and equity." : `Out of balance by ${m(bs.difference)}.`],
  };
};

export const trialBalanceReport: ReportRunner = async (ctx, p) => {
  const { start, accounts, all, before } = await closingBalances(ctx, p);
  const tb = trialBalance(accounts, all, before);
  return {
    columns: [text("name", "Account"), money("debit", "Debit"), money("credit", "Credit")],
    rows: [
      ...tb.rows.map((r) => ({
        id: r.account?.id ?? "prior",
        href: r.account ? accountHref(r.account.id, p, iso(start)) : undefined,
        cells: { name: r.account ? `${r.account.code} ${r.account.name}` : "Profit brought forward from earlier years", debit: r.debit.isZero() ? null : m(r.debit), credit: r.credit.isZero() ? null : m(r.credit) },
      })),
      totalRow({ debit: m(tb.debit), credit: m(tb.credit) }),
    ],
    notes: [tb.debit.equals(tb.credit) ? "Debits equal credits." : `Out of balance by ${m(tb.debit.minus(tb.credit))}.`],
  };
};

export const cashFlowReport: ReportRunner = async (ctx, p) => {
  const accounts = await statementAccounts(ctx);
  const cash = accounts.filter((a) => a.subType === "BANK" || a.subType === "CASH").map((a) => a.id);
  const range = { gte: p.from, lte: p.to };
  const [contra, before] = await Promise.all([
    ledgerTotals(ctx, { date: range, ledgerAccountId: { notIn: cash }, journalEntry: { lines: { some: { ledgerAccountId: { in: cash } } } } }),
    ledgerTotals(ctx, { date: { lt: p.from }, ledgerAccountId: { in: cash } }),
  ]);
  const opening = sum(accounts.filter((a) => cash.includes(a.id)).map((a) => balanceFor(a, before)));
  const cf = cashFlow(accounts, contra, opening);
  return { columns: [text("name", "Activity"), money("amount", "Amount")], rows: statementRows(cf.lines, ["amount"], (id) => accountHref(id, p)) };
};

const LINE_INCLUDE = {
  journalEntry: { select: { id: true, entryNo: true, source: true, sourceType: true, sourceId: true, memo: true } },
  party: { select: { name: true, type: true } },
  ledgerAccount: { select: { code: true, name: true } },
} satisfies Prisma.JournalLineInclude;

const describe = (l: { description: string | null; party: { name: string } | null; journalEntry: { memo: string | null } }) => [l.party?.name, l.description ?? l.journalEntry.memo].filter(Boolean).join(" · ");

export const generalLedgerReport: ReportRunner = async (ctx, p) => {
  const only = p.filters.account ? { ledgerAccountId: p.filters.account } : {};
  const range = { gte: p.from, lte: p.to };
  const [accounts, before, during, lines] = await Promise.all([
    statementAccounts(ctx),
    ledgerTotals(ctx, { ...only, date: { lt: p.from } }),
    ledgerTotals(ctx, { ...only, date: range }),
    db.journalLine.findMany({ where: { ...scope(ctx), ...only, date: range }, orderBy: [{ ledgerAccount: { code: "asc" } }, { date: "asc" }, { journalEntry: { createdAt: "asc" } }, { lineNo: "asc" }], take: p.limit + 1, include: LINE_INCLUDE }),
  ]);
  const cut = lines.length > p.limit;
  const byAccount = new Map<string, typeof lines>();
  for (const l of lines.slice(0, p.limit)) byAccount.set(l.ledgerAccountId, [...(byAccount.get(l.ledgerAccountId) ?? []), l]);
  const rows: ReportRow[] = [];
  let debit = D(0);
  let credit = D(0);
  for (const a of accounts) {
    const o = before.get(a.id);
    const t = during.get(a.id);
    const opening = o ? naturalBalance(a.type, o.debit, o.credit) : D(0);
    if (!t && opening.isZero()) continue;
    debit = debit.plus(t?.debit ?? 0);
    credit = credit.plus(t?.credit ?? 0);
    rows.push({ id: `${a.id}-head`, kind: "section", cells: { date: null, entry: `${a.code} ${a.name}` } });
    rows.push({ id: `${a.id}-open`, cells: { entry: "Opening balance", balance: m(opening) } });
    let running = opening;
    for (const l of byAccount.get(a.id) ?? []) {
      running = running.plus(naturalBalance(a.type, D(l.debit), D(l.credit)));
      rows.push({ id: l.id, href: sourceHref(l.journalEntry, l.party), cells: { entry: l.journalEntry.entryNo, date: iso(l.date), source: SOURCE_LABELS[l.journalEntry.source] ?? l.journalEntry.source, description: describe(l), debit: l.debit.isZero() ? null : m(l.debit), credit: l.credit.isZero() ? null : m(l.credit), balance: m(running) } });
    }
    rows.push({ id: `${a.id}-close`, kind: "subtotal", cells: { entry: "Closing balance", debit: m(t?.debit ?? 0), credit: m(t?.credit ?? 0), balance: m(opening.plus(t ? naturalBalance(a.type, t.debit, t.credit) : D(0))) } });
  }
  if (rows.length) rows.push(totalRow({ debit: m(debit), credit: m(credit) }, "Total", "entry"));
  return { columns: [text("entry", "Entry"), date("date", "Date"), text("source", "Source"), text("description", "Description"), money("debit", "Debit"), money("credit", "Credit"), money("balance", "Balance")], rows, notes: cut ? [truncated(p.limit)] : [] };
};

export const dayBookReport: ReportRunner = async (ctx, p) => {
  const where = { ...scope(ctx), date: { gte: p.from, lte: p.to } };
  const [lines, totals] = await Promise.all([
    db.journalLine.findMany({ where, orderBy: [{ date: "asc" }, { journalEntry: { createdAt: "asc" } }, { journalEntryId: "asc" }, { lineNo: "asc" }], take: p.limit + 1, include: LINE_INCLUDE }),
    db.journalLine.aggregate({ where, _sum: { debit: true, credit: true } }),
  ]);
  const rows: ReportRow[] = [];
  let entry = "";
  for (const l of lines.slice(0, p.limit)) {
    if (l.journalEntry.id !== entry) {
      entry = l.journalEntry.id;
      rows.push({ id: `${entry}-head`, kind: "section", href: sourceHref(l.journalEntry, l.party), cells: { entry: l.journalEntry.entryNo, date: iso(l.date), account: [SOURCE_LABELS[l.journalEntry.source] ?? l.journalEntry.source, l.journalEntry.memo].filter(Boolean).join(": ") } });
    }
    rows.push({ id: l.id, cells: { account: `${l.ledgerAccount.code} ${l.ledgerAccount.name}`, party: l.party?.name ?? null, debit: l.debit.isZero() ? null : m(l.debit), credit: l.credit.isZero() ? null : m(l.credit) } });
  }
  if (rows.length) rows.push(totalRow({ debit: m(totals._sum.debit ?? 0), credit: m(totals._sum.credit ?? 0) }, "Total", "entry"));
  return { columns: [text("entry", "Entry"), date("date", "Date"), text("account", "Account"), text("party", "Party"), money("debit", "Debit"), money("credit", "Credit")], rows, notes: lines.length > p.limit ? [truncated(p.limit)] : [] };
};

export const expenseAnalysisReport: ReportRunner = async (ctx, p) => {
  const c = comparison({ ...p, filters: {} });
  const accounts = (await statementAccounts(ctx)).filter((a) => a.type === "EXPENSE");
  const ids = { ledgerAccountId: { in: accounts.map((a) => a.id) } };
  const [now, prev] = await Promise.all([ledgerTotals(ctx, { ...ids, date: { gte: p.from, lte: p.to } }), ledgerTotals(ctx, { ...ids, date: { gte: c.from, lte: c.to } })]);
  const rows = accounts.map((a) => ({ a, amount: balanceFor(a, now), previous: balanceFor(a, prev) })).filter((r) => !r.amount.isZero() || !r.previous.isZero()).sort((x, y) => y.amount.comparedTo(x.amount));
  const total = sum(rows.map((r) => r.amount));
  const before = sum(rows.map((r) => r.previous));
  return {
    columns: [text("name", "Account"), money("amount", "Amount"), percent("share", "Share"), money("previous", "Period before"), money("change", "Change")],
    rows: rows.length
      ? [
          ...rows.map((r) => ({ id: r.a.id, href: accountHref(r.a.id, p), cells: { name: `${r.a.code} ${r.a.name}`, amount: m(r.amount), share: pct(r.amount, total), previous: m(r.previous), change: m(r.amount.minus(r.previous)) } })),
          totalRow({ amount: m(total), share: pct(total, total), previous: m(before), change: m(total.minus(before)) }),
        ]
      : [],
    notes: [`The period before is ${iso(c.from)} to ${iso(c.to)}.`],
  };
};
