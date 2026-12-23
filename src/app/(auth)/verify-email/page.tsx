import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { MailCheck } from "lucide-react";

import { ResendVerification } from "@/components/auth/resend-verification";
import { Button } from "@/components/ui/button";
import { auth } from "@/server/auth";

export const metadata: Metadata = { title: "Confirm your email" };

export default async function VerifyEmailPage() {
  const session = await auth.api.getSession({ headers: await headers() });

  if (!session?.user) redirect("/login?expired=1");
  if (session.user.emailVerified) redirect("/home");

  return (
    <div className="space-y-6">
      <div className="bg-accent ring-primary/20 flex size-11 items-center justify-center rounded-xl ring-1">
        <MailCheck className="text-primary size-5" aria-hidden="true" />
      </div>

      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Confirm your email</h1>
        <p className="text-muted-foreground text-sm leading-relaxed">
          We sent a confirmation link to{" "}
          <span className="text-foreground font-medium">{session.user.email}</span>.
          Open it to verify your address. You can keep using Ledgerly in the
          meantime — some features, such as emailing documents to customers, stay
          switched off until it is confirmed.
        </p>
      </div>

      <div className="space-y-2.5">
        <ResendVerification email={session.user.email} />
        <Button asChild variant="ghost" className="w-full">
          <Link href="/home">Continue to Ledgerly</Link>
        </Button>
      </div>
    </div>
  );
}
