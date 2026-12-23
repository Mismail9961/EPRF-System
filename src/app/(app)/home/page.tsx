import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Circle,
  CreditCard,
  FileText,
  Receipt,
  Wallet,
} from "lucide-react";

import { EmptyState, PageHeader, PageShell } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { can } from "@/lib/permissions";
import { recentActivity } from "@/server/services/activity";
import { setupChecklist } from "@/server/services/setup-checklist";
import { requireTenantPage } from "@/server/tenant";

export const metadata: Metadata = { title: "Home" };

const QUICK_ACTIONS = [
  { title: "New Invoice", href: "/sales/invoice/new", icon: FileText, module: "sales" },
  { title: "New Bill", href: "/purchase/bill/new", icon: Receipt, module: "purchase" },
  { title: "Receive Payment", href: "/bank/receive-payment/new", icon: Wallet, module: "bank" },
  { title: "New Expense", href: "/expenses/new", icon: CreditCard, module: "expense" },
] as const;

export default async function HomePage() {
  const ctx = await requireTenantPage();

  const [{ steps, completed }, activity] = await Promise.all([
    setupChecklist(ctx),
    recentActivity(ctx),
  ]);

  const firstName = ctx.userName.split(" ")[0] ?? ctx.userName;
  const progress = Math.round((completed / steps.length) * 100);
  const actions = QUICK_ACTIONS.filter((action) =>
    can(ctx.permissions, action.module, "create"),
  );

  return (
    <PageShell>
      <PageHeader
        title={`Welcome back, ${firstName}`}
        description={`You are working in ${ctx.organizationName}. Everything you post here lands on this company's ledger.`}
      />

      {actions.length > 0 ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {actions.map((action) => (
            <Button
              key={action.href}
              asChild
              variant="outline"
              className="h-auto justify-start gap-3 px-4 py-3.5"
            >
              <Link href={action.href}>
                <span className="bg-accent text-accent-foreground flex size-8 shrink-0 items-center justify-center rounded-lg">
                  <action.icon className="size-4" aria-hidden="true" />
                </span>
                <span className="font-medium">{action.title}</span>
                <ArrowRight
                  className="text-muted-foreground ml-auto size-4"
                  aria-hidden="true"
                />
              </Link>
            </Button>
          ))}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader>
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <CardTitle className="text-base">Finish setting up</CardTitle>
                <CardDescription>
                  {completed === steps.length
                    ? "Your company is fully set up."
                    : `${completed} of ${steps.length} steps done.`}
                </CardDescription>
              </div>
              <Badge variant={completed === steps.length ? "default" : "secondary"}>
                {progress}%
              </Badge>
            </div>
            <Progress aria-label="Setup progress" value={progress} className="mt-3 h-1.5" />
          </CardHeader>
          <CardContent className="space-y-1">
            {steps.map((step) => (
              <Link
                key={step.key}
                href={step.href}
                className="hover:bg-muted/60 focus-visible:ring-ring/60 -mx-2 flex items-start gap-3 rounded-lg px-2 py-2.5 transition-colors focus-visible:ring-2 focus-visible:outline-none"
              >
                {step.done ? (
                  <CheckCircle2
                    className="text-success mt-0.5 size-[1.125rem] shrink-0"
                    aria-hidden="true"
                  />
                ) : (
                  <Circle
                    className="text-muted-foreground/60 mt-0.5 size-[1.125rem] shrink-0"
                    aria-hidden="true"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <p
                    className={
                      step.done
                        ? "text-muted-foreground text-sm line-through"
                        : "text-sm font-medium"
                    }
                  >
                    {step.title}
                  </p>
                  {!step.done ? (
                    <p className="text-muted-foreground mt-0.5 text-xs leading-relaxed">
                      {step.description}
                    </p>
                  ) : null}
                </div>
              </Link>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recent activity</CardTitle>
            <CardDescription>
              Everything created, changed or voided in this company.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {activity.length === 0 ? (
              <EmptyState
                title="Nothing recorded yet"
                description="Once you and your team start posting documents, the audit trail shows up here."
              />
            ) : (
              <ul className="space-y-3.5">
                {activity.map((entry) => (
                  <li key={entry.id} className="flex items-start gap-3">
                    <span className="bg-muted text-muted-foreground mt-0.5 rounded px-1.5 py-0.5 text-[0.625rem] font-semibold tracking-wide uppercase">
                      {entry.action}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm">
                        {entry.summary ?? entry.entity}
                      </p>
                      <p className="text-muted-foreground text-xs">
                        {entry.actor} &middot; {entry.when}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </PageShell>
  );
}
