import "server-only";

import { headers } from "next/headers";

import { db } from "@/lib/db";
import type { AuditAction, Prisma } from "@/generated/prisma/client";
import type { TenantContext } from "@/server/tenant";

type Tx = Prisma.TransactionClient;

export interface AuditInput {
  action: AuditAction;
  entity: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
  summary?: string;
}

/** Strip values that must never reach the audit trail. */
const REDACTED = new Set(["password", "token", "secret", "accessToken", "refreshToken", "fbrSandboxToken", "fbrProductionToken"]);

function sanitise(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === null || value === undefined) return undefined;
  const seen = new WeakSet<object>();

  const walk = (input: unknown): unknown => {
    if (input === null || input === undefined) return null;
    if (typeof input === "bigint") return input.toString();
    if (input instanceof Date) return input.toISOString();
    if (typeof input === "object") {
      // Prisma Decimal and anything else with a faithful toString.
      if ("toFixed" in (input as Record<string, unknown>)) return String(input);
      if (seen.has(input as object)) return "[circular]";
      seen.add(input as object);
      if (Array.isArray(input)) return input.map(walk);
      return Object.fromEntries(
        Object.entries(input as Record<string, unknown>)
          .filter(([key]) => !REDACTED.has(key))
          .map(([key, val]) => [key, walk(val)]),
      );
    }
    return input;
  };

  return walk(value) as Prisma.InputJsonValue;
}

/**
 * Non-negotiable #6: every create, update and void records who, what, when and
 * the before/after. Pass the transaction client so the log commits with the
 * change it describes.
 */
export async function recordAudit(
  ctx: TenantContext,
  input: AuditInput,
  tx: Tx | typeof db = db,
): Promise<void> {
  let ipAddress: string | undefined;
  let userAgent: string | undefined;
  try {
    const h = await headers();
    ipAddress =
      h.get("x-forwarded-for")?.split(",")[0]?.trim() ??
      h.get("x-real-ip") ??
      undefined;
    userAgent = h.get("user-agent") ?? undefined;
  } catch {
    // Outside a request (seed script, cron) there are no headers.
  }

  await tx.auditLog.create({
    data: {
      organizationId: ctx.organizationId,
      userId: ctx.userId,
      action: input.action,
      entity: input.entity,
      entityId: input.entityId,
      before: sanitise(input.before),
      after: sanitise(input.after),
      summary: input.summary,
      ipAddress,
      userAgent,
    },
  });
}
