import { z } from "zod";

import { optionalId, optionalIsoDate, optionalMoney, optionalText, requiredText } from "./common";

export const JOB_STATUSES = ["PLANNED", "IN_PROGRESS", "ON_HOLD", "COMPLETED", "CANCELLED"] as const;
export type JobStatusValue = (typeof JOB_STATUSES)[number];
export const JOB_STATUS_LABELS: Record<JobStatusValue, string> = { PLANNED: "Planned", IN_PROGRESS: "In progress", ON_HOLD: "On hold", COMPLETED: "Completed", CANCELLED: "Cancelled" };

export const jobSchema = z
  .object({
    id: z.string().trim(),
    /** Blank takes the next number in the job series. */
    code: optionalText("Code", 40),
    name: requiredText("Name", 160),
    partyId: optionalId(),
    status: z.enum(JOB_STATUSES),
    startDate: optionalIsoDate("Start date"),
    endDate: optionalIsoDate("End date"),
    budget: optionalMoney("Budget"),
    description: optionalText("Description", 2000),
  })
  .refine((v) => !v.startDate || !v.endDate || v.endDate >= v.startDate, { message: "Ends before it starts.", path: ["endDate"] });
export type JobInput = z.infer<typeof jobSchema>;

export const jobStatusSchema = z.object({ id: z.string().min(1), status: z.enum(JOB_STATUSES) });
