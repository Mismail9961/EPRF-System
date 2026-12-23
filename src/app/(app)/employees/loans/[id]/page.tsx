import { notFound, redirect } from "next/navigation";

import { loanEmployee } from "@/server/services/payroll/payments";
import { requirePagePermission } from "@/server/tenant";

/** Loans live on their employee's page; journal drill-downs land here. */
export default async function LoanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePagePermission("payroll", "view");
  const employeeId = await loanEmployee(ctx, id);
  if (!employeeId) notFound();
  redirect(`/employees/${employeeId}#loans`);
}
