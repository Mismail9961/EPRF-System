import Link from "next/link";

import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";

export function Closing() {
  return (
    <section className="relative overflow-hidden bg-[var(--ink)] text-white">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.08]"
        style={{
          backgroundImage: "linear-gradient(to bottom, white 1px, transparent 1px)",
          backgroundSize: "100% 2.75rem",
        }}
      />
      <div className="relative mx-auto flex max-w-6xl flex-col gap-10 px-5 py-20 sm:px-8 lg:flex-row lg:items-end lg:justify-between lg:py-24">
        <div className="max-w-2xl">
          <h2 className="font-display text-4xl leading-[1.05] font-semibold tracking-[-0.03em] text-balance sm:text-5xl">
            Open your books today.
          </h2>
          <p className="mt-5 text-lg leading-relaxed text-white/75">
            Create your company, add a customer and send your first invoice in
            the same sitting. The trial balance will balance.
          </p>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Button
            asChild
            size="lg"
            className="h-12 bg-white px-6 text-[0.9375rem] text-[var(--ink)] hover:bg-white/90"
          >
            <Link href="/signup">Create your company</Link>
          </Button>
          <Button
            asChild
            size="lg"
            variant="outline"
            className="h-12 border-white/30 bg-transparent px-6 text-[0.9375rem] text-white hover:bg-white/10 hover:text-white"
          >
            <Link href="/login">Sign in</Link>
          </Button>
        </div>
      </div>
    </section>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t">
      <div className="text-muted-foreground mx-auto flex max-w-6xl flex-col gap-6 px-5 py-10 text-sm sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <Logo className="text-foreground" />
        <nav aria-label="Footer">
          <ul className="flex flex-wrap gap-x-6 gap-y-2">
            <li><a className="hover:text-foreground" href="#modules">Modules</a></li>
            <li><a className="hover:text-foreground" href="#how-it-works">How it works</a></li>
            <li><a className="hover:text-foreground" href="#faq">Questions</a></li>
            <li><Link className="hover:text-foreground" href="/login">Sign in</Link></li>
          </ul>
        </nav>
        <p>© {new Date().getFullYear()} Ledgerly</p>
      </div>
    </footer>
  );
}
