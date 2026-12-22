"use server";

import { z } from "zod";

import {
  companyProfileSchema,
  exchangeRateSchema,
  fiscalYearSchema,
  inviteSchema,
  memberRoleSchema,
  numberSeriesSchema,
  pdfSettingsSchema,
  periodLockSchema,
  preferencesSchema,
  testEmailSchema,
} from "@/lib/validations/settings";
import { defineAction, idInput } from "@/server/action";
import { sendEmail } from "@/server/services/email";
import * as settings from "@/server/services/settings";
import * as team from "@/server/services/team";
import { recordAudit } from "@/server/audit";

export const updateCompanyProfile = defineAction(
  companyProfileSchema, ["settings", "edit"],
  async (ctx, input) => settings.updateCompanyProfile(ctx, input),
  { revalidate: "/settings" },
);

export const updatePreferences = defineAction(
  preferencesSchema, ["settings", "edit"],
  async (ctx, input) => settings.updatePreferences(ctx, input),
);

export const updatePdfSettings = defineAction(
  pdfSettingsSchema, ["settings", "edit"],
  async (ctx, input) => settings.updatePdfSettings(ctx, input),
);

export const saveExchangeRate = defineAction(
  exchangeRateSchema, ["settings", "edit"],
  async (ctx, input) => settings.upsertExchangeRate(ctx, input),
);

export const deleteExchangeRate = defineAction(
  idInput, ["settings", "edit"],
  async (ctx, { id }) => settings.deleteExchangeRate(ctx, id),
);

export const createFiscalYear = defineAction(
  fiscalYearSchema, ["settings", "edit"],
  async (ctx, input) => settings.createFiscalYear(ctx, input),
);

export const closeFiscalYear = defineAction(
  idInput, ["accounts", "approve"],
  async (ctx, { id }) => settings.setFiscalYearStatus(ctx, id, "CLOSED"),
);

export const reopenFiscalYear = defineAction(
  idInput, ["accounts", "approve"],
  async (ctx, { id }) => settings.setFiscalYearStatus(ctx, id, "OPEN"),
);

export const lockPeriod = defineAction(
  periodLockSchema, ["accounts", "approve"],
  async (ctx, input) => settings.setPeriodLock(ctx, input),
);

export const unlockPeriods = defineAction(
  z.object({}), ["accounts", "approve"],
  async (ctx) => settings.clearPeriodLock(ctx),
);

export const updateNumberSeries = defineAction(
  numberSeriesSchema, ["settings", "edit"],
  async (ctx, input) => settings.updateNumberSeries(ctx, input),
);

export const inviteMember = defineAction(
  inviteSchema, ["users", "create"],
  async (ctx, input) => team.inviteMember(ctx, input),
);

export const revokeInvitation = defineAction(
  idInput, ["users", "edit"],
  async (ctx, { id }) => team.revokeInvitation(ctx, id),
);

export const changeMemberRole = defineAction(
  memberRoleSchema, ["users", "edit"],
  async (ctx, input) => team.changeMemberRole(ctx, input),
);

export const removeMember = defineAction(
  idInput, ["users", "delete"],
  async (ctx, { id }) => team.removeMember(ctx, id),
);

export const sendTestEmail = defineAction(
  testEmailSchema, ["settings", "edit"],
  async (ctx, { to }) => {
    await sendEmail({
      to,
      subject: `Test email from ${ctx.organizationName}`,
      heading: "Email is working",
      body: `This test was sent from Ledgerly for ${ctx.organizationName}. Invoices, statements and payslips will be delivered the same way.`,
    });
    await recordAudit(ctx, { action: "CREATE", entity: "Email", entityId: to, summary: `Sent a test email to ${to}` });
    return { to };
  },
);
