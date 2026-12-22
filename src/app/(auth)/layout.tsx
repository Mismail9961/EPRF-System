import Link from "next/link";
import { BarChart3, FileText, Landmark, ShieldCheck } from "lucide-react";

import { Logo } from "@/components/brand/logo";

const HIGHLIGHTS = [
  {
    icon: FileText,
    title: "Quote to cash, end to end",
    body: "Quotations, orders, delivery notes, invoices and credit notes — each one converts into the next with partial quantities tracked.",
  },
  {
    icon: Landmark,
    title: "A real double-entry ledger",
    body: "Every posted document writes balanced journal lines. Your Trial Balance always balances, because the reports read the ledger.",
  },
  {
    icon: BarChart3,
    title: "Reports you can drill into",
    body: "P&L, Balance Sheet, aging, inventory valuation and payroll summaries — every figure traces back to its source document.",
  },
  {
    icon: ShieldCheck,
    title: "Built for teams",
    body: "Invite your accountant, sales and payroll staff with per-module permissions. Switch between companies from one login.",
  },
] as const;

export default function AuthLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="grid min-h-svh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      {/* Form side */}
      <div className="flex flex-col px-5 py-8 sm:px-10 lg:px-14">
        <header className="flex items-center justify-between">
          <Link href="/" className="rounded-md focus-visible:ring-ring/60 focus-visible:ring-2 focus-visible:outline-none">
            <Logo />
            <span className="sr-only">Ledgerly home</span>
          </Link>
        </header>

        <main className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-[26rem]">{children}</div>
        </main>

        <footer className="text-muted-foreground text-xs">
          © {new Date().getFullYear()} Ledgerly. Cloud accounting &amp; ERP.
        </footer>
      </div>

      {/* Brand side */}
      <aside className="bg-primary text-primary-foreground relative hidden overflow-hidden lg:flex lg:flex-col lg:justify-center lg:px-14 lg:py-16">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.16]"
          style={{
            backgroundImage:
              "radial-gradient(circle at 18% 12%, white 0, transparent 45%), radial-gradient(circle at 85% 80%, white 0, transparent 40%)",
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-10"
          style={{
            backgroundImage:
              "linear-gradient(to right, white 1px, transparent 1px), linear-gradient(to bottom, white 1px, transparent 1px)",
            backgroundSize: "56px 56px",
          }}
        />

        <div className="relative max-w-xl">
          <p className="text-primary-foreground/70 text-xs font-semibold tracking-[0.18em] uppercase">
            Cloud accounting &amp; ERP
          </p>
          <h2 className="mt-4 text-[2.125rem] leading-[1.15] font-semibold tracking-tight text-balance">
            Run the whole business on one set of books.
          </h2>
          <p className="text-primary-foreground/80 mt-4 text-[0.9375rem] leading-relaxed">
            Sales, purchasing, inventory, banking and payroll — all posting to the
            same ledger, so the numbers agree no matter which report you open.
          </p>

          <ul className="mt-10 space-y-6">
            {HIGHLIGHTS.map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex gap-4">
                <span className="bg-primary-foreground/12 ring-primary-foreground/20 mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg ring-1">
                  <Icon className="size-[1.125rem]" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-[0.9375rem] font-medium">{title}</p>
                  <p className="text-primary-foreground/70 mt-1 text-sm leading-relaxed">
                    {body}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </aside>
    </div>
  );
}
