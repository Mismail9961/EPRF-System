import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { JobForm } from "@/components/jobs/job-form";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { isAppError } from "@/lib/errors";
import { toIsoDate } from "@/lib/validations/common";
import { getJob, jobFormOptions } from "@/server/services/jobs/jobs";
import { requirePagePermission } from "@/server/tenant";

export const metadata: Metadata = { title: "Edit job" };

export default async function EditJobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePagePermission("jobs", "edit");
  const job = await getJob(ctx, id).catch((err: unknown) => {
    if (isAppError(err) && err.status === 404) notFound();
    throw err;
  });
  const { customers, nextCode } = await jobFormOptions(ctx);
  // Keep an inactive customer selectable while it is the one on the job.
  if (job.party && !customers.some((c) => c.value === job.party!.id)) customers.unshift({ value: job.party.id, label: job.party.name, hint: "inactive" });
  return (
    <PageShell>
      <PageHeader title={`Edit ${job.code}`} />
      <JobForm
        customers={customers}
        nextCode={nextCode}
        defaults={{ id: job.id, code: job.code, name: job.name, partyId: job.partyId ?? "", status: job.status, startDate: toIsoDate(job.startDate), endDate: toIsoDate(job.endDate), budget: job.budget.isZero() ? "" : job.budget.toString(), description: job.description ?? "" }}
      />
    </PageShell>
  );
}
