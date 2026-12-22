import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { Closing, SiteFooter } from "@/components/marketing/closing";
import { Faq } from "@/components/marketing/faq";
import { Hero } from "@/components/marketing/hero";
import { LocalFit } from "@/components/marketing/local-fit";
import { Modules } from "@/components/marketing/modules";
import { Reports } from "@/components/marketing/reports";
import { SiteHeader } from "@/components/marketing/site-header";
import { Workflow } from "@/components/marketing/workflow";
import { auth } from "@/server/auth";

export const metadata: Metadata = {
  title: { absolute: "Ledgerly" },
  description:
    "Quotations, invoices, bills, stock and payroll, all posted to one double-entry ledger that always balances.",
};

export default async function LandingPage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (session?.user) redirect("/home");

  return (
    <div className="flex min-h-svh flex-col">
      <a
        href="#main"
        className="bg-primary text-primary-foreground sr-only z-50 rounded-md px-4 py-2 focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <SiteHeader />
      <main id="main" className="flex-1">
        <Hero />
        <Modules />
        <Workflow />
        <Reports />
        <LocalFit />
        <Faq />
        <Closing />
      </main>
      <SiteFooter />
    </div>
  );
}
