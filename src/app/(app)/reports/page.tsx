import type { Metadata } from "next";
import Link from "next/link";

import { PageHeader, PageShell } from "@/components/layout/page-header";
import { REPORTS, REPORT_GROUPS } from "@/lib/reports/catalog";
import { canSeeReport } from "@/server/reports/run";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Reports" };

export default async function ReportsPage() {
  const ctx = await requirePagePermission("reports", "view");
  const visible = REPORTS.filter((r) => canSeeReport(ctx, r));
  return (
    <PageShell>
      <PageHeader title="Reports" description="Every figure comes from the ledger and links to the postings behind it. Each report exports to PDF, Excel and CSV." />
      <div className="grid grid-cols-1 gap-x-10 gap-y-8 lg:grid-cols-2">
        {REPORT_GROUPS.map((g) => {
          const list = visible.filter((r) => r.group === g);
          if (!list.length) return null;
          return (
            <section key={g} aria-labelledby={`group-${g}`}>
              <h2 id={`group-${g}`} className="mb-2 font-semibold">{g}</h2>
              <ul className="divide-y border-y">
                {list.map((r) => (
                  <li key={r.slug}>
                    <Link href={`/reports/${r.slug}`} className="hover:bg-muted/50 focus-visible:ring-ring/60 -mx-2 grid gap-0.5 rounded-md px-2 py-2.5 focus-visible:ring-2 focus-visible:outline-none sm:grid-cols-[13rem_minmax(0,1fr)] sm:gap-4">
                      <span className="text-sm font-medium">{r.title}</span>
                      <span className="text-muted-foreground text-sm">{r.description}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </PageShell>
  );
}
