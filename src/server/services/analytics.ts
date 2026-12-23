import "server-only";

import { type MonthFigures, growth, marginOf, runway } from "@/lib/analytics";
import { todayIn, trailingMonths } from "@/lib/dashboard";
import { db } from "@/lib/db";
import { type Decimal, sum } from "@/lib/money";
import { can } from "@/lib/permissions";
import { balanceFor } from "@/lib/reports/statements";
import { statementAccounts } from "@/server/reports/shared";
import { salesByCustomer, salesByItem } from "@/server/reports/trade";
import type { TenantContext } from "@/server/tenant";

import { ledgerTotals } from "./accounts";

/**
 * Everything on /analytics, from the ledger. Comparisons use the last complete
 * month, because a month in progress always looks like a fall.
 */
export async function analytics(ctx: TenantContext) {
  const today = todayIn(ctx.timezone);
  // Twelve months to show, one more year behind them to compare with.
  const months = trailingMonths(today, 25);
  const grouped = await db.$queryRaw<{ month: string; type: string; subType: string; net: string }[]>`
    SELECT to_char(l.date, 'YYYY-MM') AS month, a.type::text AS type, a."subType"::text AS "subType", SUM(l.credit - l.debit)::text AS net
    FROM journal_line l JOIN ledger_account a ON a.id = l."ledgerAccountId"
    WHERE l."organizationId" = ${ctx.organizationId} AND l.date >= ${months[0]!.from}::date AND l.date <= ${today}::date
      AND (a.type::text IN ('INCOME', 'EXPENSE') OR a."subType"::text IN ('BANK', 'CASH'))
    GROUP BY 1, 2, 3`;
  const figures = new Map<string, MonthFigures>(
    months.map((x) => {
      const mine = grouped.filter((g) => g.month === x.key);
      const add = (test: (g: (typeof mine)[number]) => boolean) => sum(mine.filter(test).map((g) => g.net));
      return [x.key, {
        key: x.key,
        revenue: add((g) => g.type === "INCOME" && g.subType !== "OTHER_INCOME"),
        cogs: add((g) => g.type === "EXPENSE" && g.subType === "COST_OF_GOODS_SOLD").negated(),
        net: add((g) => g.type === "INCOME" || g.type === "EXPENSE"),
        cash: add((g) => g.subType === "BANK" || g.subType === "CASH").negated(),
      }];
    }),
  );
  const at = (i: number) => figures.get(months[i]!.key)!;

  const accounts = await statementAccounts(ctx);
  const bankIds = accounts.filter((a) => a.subType === "BANK" || a.subType === "CASH").map((a) => a.id);
  const shown = months.slice(-12);
  const window = { from: shown[0]!.from, to: today };
  const showSales = can(ctx.permissions, "sales", "view");
  const [cashTotals, spent, customers, items] = await Promise.all([
    ledgerTotals(ctx, { ledgerAccountId: { in: bankIds }, date: { lte: today } }),
    ledgerTotals(ctx, { ledgerAccount: { type: "EXPENSE", subType: { not: "COST_OF_GOODS_SOLD" } }, date: { gte: window.from, lte: today } }),
    showSales ? salesByCustomer(ctx, window) : null,
    showSales ? salesByItem(ctx, window) : null,
  ]);
  const cash = sum(accounts.filter((a) => bankIds.includes(a.id)).map((a) => balanceFor(a, cashTotals)));

  // Walk back from today's cash to each month end.
  let running = cash;
  const cashAt = new Map<string, Decimal>();
  for (const x of [...shown].reverse()) {
    cashAt.set(x.key, running);
    running = running.minus(figures.get(x.key)!.cash);
  }
  // Months before the company's first posting are not months of zero sales.
  const first = grouped.map((g) => g.month).sort()[0];
  const started = shown.filter((x) => first !== undefined && x.key >= first);

  const [last, before, yearAgo] = [at(23), at(22), at(11)];
  const complete = months.slice(21, 24).filter((x) => first !== undefined && x.key >= first).map((x) => figures.get(x.key)!.cash);
  return {
    today,
    window,
    lastMonth: months[23]!,
    months: started.map((x) => ({ ...x, ...figures.get(x.key)!, margin: marginOf(figures.get(x.key)!.revenue, figures.get(x.key)!.cogs), cashEnd: cashAt.get(x.key)! })),
    kpis: {
      revenue: last.revenue,
      revenueMoM: growth(last.revenue, before.revenue),
      revenueYoY: growth(last.revenue, yearAgo.revenue),
      margin: marginOf(last.revenue, last.cogs),
      marginBefore: marginOf(before.revenue, before.cogs),
      net: last.net,
      netBefore: before.net,
      cash,
      ...runway(cash, complete),
      burnMonths: complete.length,
    },
    customers: customers?.filter((c) => c.sales.greaterThan(0)).map((c) => ({ id: c.id, name: c.name, amount: c.sales })) ?? null,
    items: items?.filter((i) => i.profit.greaterThan(0)).map((i) => ({ id: i.id, name: i.name, amount: i.profit })) ?? null,
    expenses: accounts.filter((a) => spent.has(a.id)).map((a) => ({ id: a.id, name: a.name, amount: balanceFor(a, spent) })).filter((a) => a.amount.greaterThan(0)),
  };
}
