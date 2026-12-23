"use server";

import { jobSchema, jobStatusSchema } from "@/lib/validations/jobs";
import { defineAction, idInput } from "@/server/action";
import * as jobs from "@/server/services/jobs/jobs";
import { requirePermission } from "@/server/tenant";

export const saveJob = defineAction(jobSchema, ["jobs", "create"], async (ctx, input) => {
  if (input.id) await requirePermission("jobs", "edit");
  return jobs.saveJob(ctx, input);
});
export const setJobStatus = defineAction(jobStatusSchema, ["jobs", "edit"], async (ctx, { id, status }) => jobs.setJobStatus(ctx, id, status));
export const deleteJob = defineAction(idInput, ["jobs", "delete"], async (ctx, { id }) => jobs.deleteJob(ctx, id));
