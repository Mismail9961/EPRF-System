import Link from "next/link";

import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-6 px-5 text-center">
      <Logo />
      <div className="space-y-2">
        <p className="text-primary text-sm font-semibold">404</p>
        <h1 className="text-2xl font-semibold tracking-tight">
          We could not find that page
        </h1>
        <p className="text-muted-foreground max-w-md text-sm leading-relaxed text-balance">
          The link may be out of date, or the record may have been voided or
          moved to another company.
        </p>
      </div>
      <div className="flex gap-2">
        <Button asChild>
          <Link href="/home">Go to Home</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/reports">Open Reports</Link>
        </Button>
      </div>
    </div>
  );
}
