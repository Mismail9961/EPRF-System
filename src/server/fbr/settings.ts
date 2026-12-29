import "server-only";

import type { FbrEnvironment, FbrStatus, Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { ValidationError } from "@/lib/errors";
import type { FbrEnvironmentName } from "@/lib/fbr/constants";
import type { FbrOutcome } from "@/lib/fbr/response";

import { type FbrHttpResult, sha256 } from "./client";
import { decryptToken } from "./crypto";

/**
 * A company's FBR configuration as the server uses it. The token fields are
 * read only here and in the token setter; everything else gets `hasToken`.
 */
export async function loadFbrConfig(organizationId: string) {
  const o = await db.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: {
      name: true, legalName: true, ntn: true, addressLine1: true, addressLine2: true, city: true,
      fbrEnabled: true, fbrEnvironment: true, fbrSandboxToken: true, fbrProductionToken: true, fbrSandboxTokenSetAt: true, fbrProductionTokenSetAt: true,
      fbrProvince: true, fbrBusinessNature: true, fbrSector: true, fbrSoftwareRegNo: true, fbrDefaultScenarioId: true, fbrLogoUrl: true, fbrReferenceSyncedAt: true,
    },
  });
  const { fbrSandboxToken, fbrProductionToken, ...rest } = o;
  return {
    ...rest,
    hasToken: { SANDBOX: Boolean(fbrSandboxToken), PRODUCTION: Boolean(fbrProductionToken) } as Record<FbrEnvironmentName, boolean>,
    /** Decrypts at the moment of use. Throws a ValidationError a user can act on. */
    token(environment: FbrEnvironmentName): string {
      const stored = environment === "SANDBOX" ? fbrSandboxToken : fbrProductionToken;
      if (!stored) throw new ValidationError(`No FBR ${environment === "SANDBOX" ? "sandbox" : "production"} token is saved. Paste it in Settings → FBR Digital Invoicing.`);
      return decryptToken(stored);
    },
  };
}
export type FbrConfig = Awaited<ReturnType<typeof loadFbrConfig>>;

/** Every call to PRAL is logged: endpoint, hash of the body, status and errors. Never the token or the body. */
export async function logFbrCall(
  entry: {
    organizationId: string;
    documentId?: string | null;
    url: string;
    environment: FbrEnvironment;
    body?: string | null;
    http: FbrHttpResult;
    outcome?: FbrOutcome;
    error?: string | null;
  },
  tx: Prisma.TransactionClient | typeof db = db,
) {
  const o = entry.outcome;
  await tx.fbrApiLog.create({
    data: {
      organizationId: entry.organizationId,
      documentId: entry.documentId ?? null,
      endpoint: new URL(entry.url).pathname,
      environment: entry.environment,
      requestHash: entry.body ? sha256(entry.body) : null,
      httpStatus: entry.http.status || null,
      statusCode: o && (o.kind === "valid" || o.kind === "invalid") ? o.statusCode : null,
      outcome: o?.kind ?? (entry.error ? "error" : "ok"),
      errors: o?.kind === "invalid" ? (o.problems as unknown as Prisma.InputJsonValue) : o?.kind === "retry" || o?.kind === "unauthorized" ? [{ item: "Invoice", message: o.message }] : entry.error ? [{ item: "Request", message: entry.error }] : undefined,
      durationMs: entry.http.durationMs,
    },
  });
}

export const LIVE_FBR_STATUSES: FbrStatus[] = ["QUEUED", "OFFLINE"];
