import type { Metadata } from "next";

import { JobForm } from "@/components/jobs/job-form";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { jobFormOptions } from "@/server/services/jobs/jobs";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "New job" };

export default async function NewJobPage({ searchParams }: { searchParams: Promise<{ party?: string }> }) {
  const ctx = await requirePagePermission("jobs", "create");
  const [{ customers, nextCode }, sp] = await Promise.all([jobFormOptions(ctx), searchParams]);
  return (
    <PageShell>
      <PageHeader title="New job" />
      <JobForm customers={customers} nextCode={nextCode} defaults={{ id: "", code: "", name: "", partyId: customers.some((c) => c.value === sp.party) ? sp.party! : "", status: "IN_PROGRESS", startDate: "", endDate: "", budget: "", description: "" }} />
    </PageShell>
  );
}
