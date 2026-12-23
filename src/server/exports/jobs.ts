import "server-only";

import { parseListParams } from "@/lib/list-params";
import { JOB_STATUS_LABELS } from "@/lib/validations/jobs";
import { JOB_SORTS, listJobs } from "@/server/services/jobs/jobs";

import { EXPORT_LIMIT, type Exporter } from "./types";

export const jobsExporter: Exporter = {
  module: "jobs",
  title: "Jobs",
  columns: [
    { key: "code", header: "Code" },
    { key: "name", header: "Job" },
    { key: "customer", header: "Customer" },
    { key: "status", header: "Status" },
    { key: "start", header: "Start" },
    { key: "end", header: "End" },
    { key: "budget", header: "Budget", numeric: true },
    { key: "revenue", header: "Revenue", numeric: true },
    { key: "cost", header: "Cost", numeric: true },
    { key: "profit", header: "Profit", numeric: true },
    { key: "margin", header: "Margin %", numeric: true },
  ],
  async rows(ctx, sp) {
    const p = parseListParams(sp, { sorts: JOB_SORTS, defaultSort: "code" });
    const { rows } = await listJobs(ctx, { ...p, page: 1, pageSize: EXPORT_LIMIT });
    return rows.map((j) => ({
      code: j.code,
      name: j.name,
      customer: j.party?.name ?? null,
      status: JOB_STATUS_LABELS[j.status],
      start: j.startDate?.toISOString().slice(0, 10) ?? null,
      end: j.endDate?.toISOString().slice(0, 10) ?? null,
      budget: j.budget.toFixed(2),
      revenue: j.revenue.toFixed(2),
      cost: j.cost.toFixed(2),
      profit: j.profit.toFixed(2),
      margin: j.margin?.toFixed(1) ?? null,
    }));
  },
};
