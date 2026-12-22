import type { Metadata } from "next";
import Link from "next/link";
import { ShieldAlert } from "lucide-react";

import { EmptyState, PageShell } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { MODULE_LABELS, MODULES, ROLE_LABELS, type Module } from "@/lib/permissions";
import { requireTenantPage } from "@/server/tenant";

export const metadata: Metadata = { title: "No access" };

export default async function ForbiddenPage({
  searchParams,
}: {
  searchParams: Promise<{ module?: string; action?: string }>;
}) {
  const ctx = await requireTenantPage();
  const sp = await searchParams;
  const mod = (MODULES as readonly string[]).includes(sp.module ?? "") ? (sp.module as Module) : null;
  const area = mod ? MODULE_LABELS[mod] : "this page";

  return (
    <PageShell>
      <EmptyState
        icon={ShieldAlert}
        title={`Your role cannot open ${area}`}
        description={`You are signed in as ${ROLE_LABELS[ctx.role]} in ${ctx.organizationName}. Ask an owner or admin to change your role in Settings → Users & roles.`}
        action={
          <Button asChild>
            <Link href="/home">Go to Home</Link>
          </Button>
        }
      />
    </PageShell>
  );
}
