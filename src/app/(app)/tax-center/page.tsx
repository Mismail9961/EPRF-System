import type { Metadata } from "next";

import { DateRangeForm } from "@/components/common/date-range-form";
import { Stat } from "@/components/common/display";
import { LinkTabs } from "@/components/common/link-tabs";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { FilingPeriodDialog } from "@/components/tax/tax-dialogs";
import { PeriodsTable, RatesTable, SummaryTable } from "@/components/tax/tax-tables";
import { formatters } from "@/lib/format";
import { can } from "@/lib/permissions";
import { parseDate } from "@/lib/validations/common";
import { listFilingPeriods, listTaxRates, taxAccountOptions, taxSummary } from "@/server/services/tax";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Tax Center" };

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const TABS = ["summary", "rates", "returns"] as const;

function monthWindow(today: string) {
  const [y, m] = today.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, "0");
  return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, "0")}`, name: new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en", { month: "long", year: "numeric", timeZone: "UTC" }) };
}

export default async function TaxCenterPage({ searchParams }: { searchParams: Promise<{ tab?: string; from?: string; to?: string }> }) {
  const ctx = await requirePagePermission("tax", "view");
  const sp = await searchParams;
  const tab = TABS.find((t) => t === sp.tab) ?? "summary";
  const f = formatters(ctx);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: ctx.timezone }).format(new Date());
  const month = monthWindow(today);
  const from = ISO.test(sp.from ?? "") ? sp.from! : month.from;
  const to = ISO.test(sp.to ?? "") ? sp.to! : month.to;
  const canEdit = can(ctx.permissions, "tax", "edit");
  const canDelete = can(ctx.permissions, "tax", "delete");

  const tabs = (
    <LinkTabs
      label="Tax Center sections"
      items={[
        { href: `/tax-center?from=${from}&to=${to}`, label: "Liability", active: tab === "summary" },
        { href: "/tax-center?tab=rates", label: "Tax rates", active: tab === "rates" },
        { href: "/tax-center?tab=returns", label: "Returns", active: tab === "returns" },
      ]}
    />
  );

  let body: React.ReactNode;
  if (tab === "summary") {
    const s = await taxSummary(ctx, parseDate(from), parseDate(to));
    body = (
      <>
        <DateRangeForm action="/tax-center" from={from} to={to} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Stat label="Output tax" value={f.money(s.output)} hint="Charged on sales" />
          <Stat label="Input tax" value={f.money(s.input)} hint="Paid on purchases" />
          <Stat label={s.net.isNegative() ? "Refundable" : "Net payable"} value={f.money(s.net.abs())} tone={s.net.isNegative() ? "default" : "danger"} hint="Output less input" />
        </div>
        {!s.withholdingDeducted.isZero() || !s.withholdingSuffered.isZero() ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Stat label="Withholding deducted" value={f.money(s.withholdingDeducted)} hint="Held from suppliers, owed to the tax authority" />
            <Stat label="Withholding suffered" value={f.money(s.withholdingSuffered)} hint="Held by customers, claimable" />
          </div>
        ) : null}
        <SummaryTable s={s} f={f} from={from} to={to} />
      </>
    );
  } else if (tab === "rates") {
    const [rates, accounts] = await Promise.all([listTaxRates(ctx), taxAccountOptions(ctx)]);
    const opt = (a: { id: string; code: string; name: string }) => ({ value: a.id, label: `${a.code} ${a.name}` });
    body = (
      <RatesTable
        rates={rates}
        canEdit={canEdit}
        canDelete={canDelete}
        liabilities={accounts.filter((a) => a.type === "LIABILITY").map(opt)}
        assets={accounts.filter((a) => a.type === "ASSET").map(opt)}
        defaultAccounts={{
          output: accounts.find((a) => a.systemKey === "OUTPUT_TAX")?.id ?? "",
          input: accounts.find((a) => a.systemKey === "INPUT_TAX")?.id ?? "",
        }}
      />
    );
  } else {
    const periods = await listFilingPeriods(ctx);
    body = (
      <PeriodsTable
        periods={periods}
        f={f}
        today={today}
        canApprove={can(ctx.permissions, "tax", "approve")}
        canDelete={canDelete}
        actions={can(ctx.permissions, "tax", "create") ? <FilingPeriodDialog defaults={{ name: month.name, startDate: month.from, endDate: month.to }} /> : null}
      />
    );
  }

  return (
    <PageShell>
      <PageHeader title="Tax Center" description="Tax collected and paid, read from the ledger, and the returns you file." />
      {tabs}
      {body}
    </PageShell>
  );
}
