import "server-only";

import { db } from "@/lib/db";
import { ValidationError } from "@/lib/errors";
import { FBR_REFERENCE_ENDPOINTS, FBR_SCENARIOS, type FbrEnvironmentName } from "@/lib/fbr/constants";
import { scenarioSent } from "@/lib/fbr/rules";
import { isNtnOrCnic, normaliseNtnCnic } from "@/lib/fbr/payload";
import { nullable } from "@/lib/validations/common";
import type { FbrSettingsInput, FbrTokenInput } from "@/lib/validations/fbr";
import { recordAudit } from "@/server/audit";
import { fbrJson } from "@/server/fbr/client";
import { encryptToken } from "@/server/fbr/crypto";
import { LIVE_FBR_STATUSES, loadFbrConfig, logFbrCall } from "@/server/fbr/settings";
import { canonicalFbrProvince } from "@/server/services/fbr/province";
import { type TenantContext, scope } from "@/server/tenant";

const envName = (e: FbrEnvironmentName) => (e === "SANDBOX" ? "sandbox" : "production");

/** Settings → FBR Digital Invoicing. Turning it on needs the details every invoice will carry. */
export async function updateFbrSettings(ctx: TenantContext, input: FbrSettingsInput) {
  const config = await loadFbrConfig(ctx.organizationId);
  const province = await canonicalFbrProvince(ctx, input.fbrProvince, "fbrProvince");
  // A change of environment is a deliberate act: production makes every approved
  // invoice a live tax record; back to sandbox stops live sales being reported.
  if (input.fbrEnvironment !== config.fbrEnvironment && (input.fbrEnabled || config.fbrEnabled) && !input.confirmEnvironmentChange) {
    throw new ValidationError("Confirm the change of environment.", {
      confirmEnvironmentChange: [input.fbrEnvironment === "PRODUCTION" ? "Tick this to confirm invoices will be reported to FBR as live tax invoices." : "Tick this to confirm sales will no longer be reported to FBR for real."],
    });
  }
  if (input.fbrEnvironment !== config.fbrEnvironment) {
    const waiting = await db.document.count({ where: { ...scope(ctx), fbrStatus: { in: [...LIVE_FBR_STATUSES] }, status: { not: "VOID" } } });
    if (waiting > 0) {
      throw new ValidationError("Documents are still waiting to reach FBR.", {
        fbrEnvironment: [`${waiting} document${waiting === 1 ? " is" : "s are"} queued for FBR ${envName(config.fbrEnvironment)}. Send ${waiting === 1 ? "it" : "them"} before changing environment.`],
      });
    }
  }
  if (input.fbrEnabled) {
    const fieldErrors: Record<string, string[]> = {};
    if (!province) fieldErrors.fbrProvince = ["Choose the province the company is registered in."];
    if (!config.hasToken[input.fbrEnvironment]) fieldErrors.fbrEnvironment = [`Save the ${envName(input.fbrEnvironment)} token below first.`];
    if (!isNtnOrCnic(normaliseNtnCnic(config.ntn))) fieldErrors.fbrEnabled = ["Set the company's 7-digit NTN in Settings → Company profile first."];
    if (!config.addressLine1) fieldErrors.fbrEnabled = [...(fieldErrors.fbrEnabled ?? []), "Add the company address in Settings → Company profile first."];
    if (Object.keys(fieldErrors).length > 0) throw new ValidationError("FBR Digital Invoicing cannot be switched on yet.", fieldErrors);
  }
  return db.$transaction(async (tx) => {
    const before = await tx.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, omit: { fbrSandboxToken: true, fbrProductionToken: true } });
    const after = await tx.organization.update({
      where: { id: ctx.organizationId },
      data: {
        fbrEnabled: input.fbrEnabled,
        fbrEnvironment: input.fbrEnvironment,
        fbrProvince: province,
        fbrBusinessNature: nullable(input.fbrBusinessNature),
        fbrSector: nullable(input.fbrSector),
        fbrSoftwareRegNo: nullable(input.fbrSoftwareRegNo),
        fbrDefaultScenarioId: nullable(input.fbrDefaultScenarioId),
        fbrLogoUrl: nullable(input.fbrLogoUrl),
      },
      omit: { fbrSandboxToken: true, fbrProductionToken: true },
    });
    const switched = before.fbrEnvironment !== after.fbrEnvironment ? ` and switched to ${envName(after.fbrEnvironment)}` : "";
    await recordAudit(ctx, { action: "UPDATE", entity: "Organization", entityId: ctx.organizationId, before, after, summary: `Updated FBR Digital Invoicing settings${switched}${before.fbrEnabled !== after.fbrEnabled ? (after.fbrEnabled ? "; turned it on" : "; turned it off") : ""}` }, tx);
    return { id: after.id };
  });
}

/** Store a token. It is encrypted before it reaches the database, and is never read back to the browser. */
export async function saveFbrToken(ctx: TenantContext, input: FbrTokenInput) {
  // The commonest mix-up: the sandbox token pasted into production, or the reverse.
  const config = await loadFbrConfig(ctx.organizationId);
  const other: FbrEnvironmentName = input.environment === "SANDBOX" ? "PRODUCTION" : "SANDBOX";
  if (config.hasToken[other] && config.token(other) === input.token) {
    throw new ValidationError("That token is already saved.", { token: [`This is the ${envName(other)} token. IRIS issues a separate ${envName(input.environment)} token; paste that one here.`] });
  }
  const cipher = encryptToken(input.token);
  await db.$transaction(async (tx) => {
    await tx.organization.update({
      where: { id: ctx.organizationId },
      data: input.environment === "SANDBOX" ? { fbrSandboxToken: cipher, fbrSandboxTokenSetAt: new Date() } : { fbrProductionToken: cipher, fbrProductionTokenSetAt: new Date() },
    });
    await recordAudit(ctx, { action: "UPDATE", entity: "Organization", entityId: ctx.organizationId, summary: `Saved a new FBR ${envName(input.environment)} token` }, tx);
  });
  return { environment: input.environment };
}

export async function removeFbrToken(ctx: TenantContext, environment: FbrEnvironmentName) {
  const config = await loadFbrConfig(ctx.organizationId);
  if (config.fbrEnabled && config.fbrEnvironment === environment) {
    throw new ValidationError(`FBR Digital Invoicing is running on the ${envName(environment)} token. Switch it off or change environment first.`);
  }
  await db.$transaction(async (tx) => {
    await tx.organization.update({
      where: { id: ctx.organizationId },
      data: environment === "SANDBOX" ? { fbrSandboxToken: null, fbrSandboxTokenSetAt: null } : { fbrProductionToken: null, fbrProductionTokenSetAt: null },
    });
    await recordAudit(ctx, { action: "DELETE", entity: "Organization", entityId: ctx.organizationId, summary: `Removed the FBR ${envName(environment)} token` }, tx);
  });
  return { environment };
}

/** One harmless call (the province list) proves the token, the IP whitelist and the route to PRAL. */
export async function testFbrConnection(ctx: TenantContext, environment: FbrEnvironmentName) {
  const config = await loadFbrConfig(ctx.organizationId);
  const token = config.token(environment);
  const url = FBR_REFERENCE_ENDPOINTS.PROVINCE;
  const r = await fbrJson({ method: "GET", url, token });
  await logFbrCall({ organizationId: ctx.organizationId, url, environment, http: r.http, error: r.error });
  await recordAudit(ctx, { action: "UPDATE", entity: "Organization", entityId: ctx.organizationId, summary: `Tested the FBR ${envName(environment)} connection: ${r.error ?? "connected"}` });
  if (r.error) {
    const hint = r.http.status === 0 ? " If the token is right, check that the server's IP addresses are whitelisted in IRIS." : "";
    return { ok: false, message: `${r.error}${hint}` };
  }
  return { ok: true, message: `Connected to FBR ${envName(environment)} in ${r.http.durationMs} ms.` };
}

/** Everything the settings page shows. No token, not even its ciphertext. */
export async function fbrOverview(ctx: TenantContext) {
  const config = await loadFbrConfig(ctx.organizationId);
  const [byStatus, scenarios, log, references] = await Promise.all([
    db.document.groupBy({ by: ["fbrStatus"], where: { ...scope(ctx), fbrStatus: { not: null }, status: { not: "VOID" } }, _count: { _all: true } }),
    db.document.findMany({ where: { ...scope(ctx), fbrEnvironment: "SANDBOX", fbrStatus: "ACCEPTED" }, select: { fbrScenarioId: true, fbrRequest: true } }),
    db.fbrApiLog.findMany({ where: scope(ctx), orderBy: { createdAt: "desc" }, take: 25, include: { document: { select: { id: true, number: true, type: true } } } }),
    db.fbrReference.groupBy({ by: ["kind"], where: scope(ctx), _count: { _all: true } }),
  ]);
  // What was sent decides; an invoice on the company default has no scenario of its own.
  const passed = new Set(scenarios.map((s) => scenarioSent(s.fbrRequest) ?? s.fbrScenarioId).filter((s): s is string => s !== null));
  const { token: _token, ...safe } = config;
  void _token;
  return {
    config: safe,
    counts: Object.fromEntries(byStatus.map((b) => [b.fbrStatus!, b._count._all])) as Partial<Record<"QUEUED" | "ACCEPTED" | "REJECTED" | "OFFLINE", number>>,
    scenarios: FBR_SCENARIOS.map((id) => ({ id, passed: passed.has(id) })),
    log,
    references: Object.fromEntries(references.map((r) => [r.kind, r._count._all])) as Record<string, number>,
    outbound: {
      ips: (process.env.FBR_OUTBOUND_IPS ?? "").split(",").map((s) => s.trim()).filter(Boolean),
      host: process.env.FBR_HOSTING_COMPANY?.trim() || null,
      country: process.env.FBR_HOSTING_COUNTRY?.trim() || null,
      relay: Boolean(process.env.FBR_RELAY_URL?.trim()),
      keyConfigured: Boolean(process.env.FBR_TOKEN_KEY?.trim()),
    },
  };
}
