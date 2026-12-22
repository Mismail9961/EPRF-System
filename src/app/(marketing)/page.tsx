import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ArrowRight } from "lucide-react";

import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { auth } from "@/server/auth";

export const metadata: Metadata = {
  title: "Ledgerly — Cloud Accounting & ERP",
};

export default async function LandingPage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (session?.user) redirect("/home");

  return (
    <div className="flex min-h-svh flex-col">
      <header className="flex items-center justify-between px-5 py-5 sm:px-10">
        <Logo />
        <div className="flex items-center gap-2">
          <Button asChild variant="ghost" size="sm">
            <Link href="/login">Sign in</Link>
          </Button>
          <Button asChild size="sm">
            <Link href="/signup">Get started</Link>
          </Button>
        </div>
      </header>

      <main className="flex flex-1 items-center px-5 py-16 sm:px-10">
        <div className="mx-auto max-w-3xl text-center">
          <p className="text-primary text-xs font-semibold tracking-[0.18em] uppercase">
            Cloud accounting &amp; ERP
          </p>
          <h1 className="mt-5 text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
            Run the whole business on one set of books.
          </h1>
          <p className="text-muted-foreground mx-auto mt-5 max-w-2xl text-base leading-relaxed text-pretty sm:text-lg">
            Quotations through to payment, purchasing, inventory, banking and
            payroll — all posting to a single double-entry ledger, so your Trial
            Balance always balances and every report traces back to its source
            document.
          </p>
          <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Button asChild size="lg">
              <Link href="/signup">
                Create your company
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link href="/login">Sign in to Ledgerly</Link>
            </Button>
          </div>
        </div>
      </main>

      <footer className="text-muted-foreground px-5 py-6 text-center text-xs sm:px-10">
        © {new Date().getFullYear()} Ledgerly.
      </footer>
    </div>
  );
}
