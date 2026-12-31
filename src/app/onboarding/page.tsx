import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { CreateCompanyForm } from "@/components/auth/create-company-form";
import { Logo } from "@/components/brand/logo";
import { auth } from "@/server/auth";
import { getTenant } from "@/server/tenant";

export const metadata: Metadata = { title: "Set up your company" };

export default async function OnboardingPage() {
  // Skip the cookie cache: a login deleted in the last few minutes is signed out, not offered a company.
  const session = await auth.api.getSession({ headers: await headers(), query: { disableCookieCache: true } });
  if (!session?.user) redirect("/login?expired=1");

  const tenant = await getTenant();
  if (tenant) redirect("/home");

  return (
    <div className="flex min-h-svh flex-col items-center justify-center px-5 py-12">
      <div className="w-full max-w-md space-y-8">
        <div className="space-y-5">
          <Logo />
          <div className="space-y-2">
            <h1 className="text-2xl font-semibold tracking-tight">
              One last step, {session.user.name.split(" ")[0] ?? "there"}
            </h1>
            <p className="text-muted-foreground text-sm leading-relaxed">
              Name your company and we will seed its chart of accounts, tax rates,
              units of measure and document numbering so you can start invoicing
              straight away.
            </p>
          </div>
        </div>

        <CreateCompanyForm />
      </div>
    </div>
  );
}
