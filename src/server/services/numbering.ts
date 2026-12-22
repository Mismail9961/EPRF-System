import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { ConflictError } from "@/lib/errors";

type Tx = Prisma.TransactionClient;

/**
 * Document numbering.
 *
 * The counter is claimed with one atomic UPDATE ... RETURNING under a row lock,
 * inside the caller's transaction. Two concurrent invoice creates therefore get
 * different numbers, and a rolled-back document rolls its number back with it.
 */

interface ClaimedRow {
  prefix: string;
  padding: number;
  claimed: bigint | number;
}

export async function nextNumber(
  tx: Tx,
  organizationId: string,
  docType: string,
  on: Date = new Date(),
): Promise<string> {
  const rows = await tx.$queryRaw<ClaimedRow[]>`
    WITH target AS (
      SELECT
        "id",
        (
          ("resetPolicy"::text = 'YEARLY'
            AND ("lastResetAt" IS NULL
                 OR date_trunc('year', "lastResetAt") <> date_trunc('year', ${on}::timestamptz)))
          OR
          ("resetPolicy"::text = 'MONTHLY'
            AND ("lastResetAt" IS NULL
                 OR date_trunc('month', "lastResetAt") <> date_trunc('month', ${on}::timestamptz)))
        ) AS needs_reset
      FROM "number_series"
      WHERE "organizationId" = ${organizationId} AND "docType" = ${docType}
      FOR UPDATE
    )
    UPDATE "number_series" ns
    SET
      "nextNumber"  = CASE WHEN t.needs_reset THEN 2 ELSE ns."nextNumber" + 1 END,
      "lastResetAt" = CASE WHEN t.needs_reset THEN ${on}::timestamptz ELSE ns."lastResetAt" END,
      "updatedAt"   = NOW()
    FROM target t
    WHERE ns."id" = t."id"
    RETURNING ns."prefix" AS prefix, ns."padding" AS padding, ns."nextNumber" - 1 AS claimed
  `;

  const row = rows[0];
  if (!row) {
    throw new ConflictError(
      `No number series is configured for ${docType}. Add one in Settings → Document Numbers.`,
    );
  }

  const claimed = typeof row.claimed === "bigint" ? Number(row.claimed) : row.claimed;
  return `${row.prefix}${String(claimed).padStart(row.padding, "0")}`;
}

/** Preview the next number without consuming it (for a form's placeholder). */
export async function peekNumber(
  tx: Tx,
  organizationId: string,
  docType: string,
): Promise<string | null> {
  const series = await tx.numberSeries.findUnique({
    where: { organizationId_docType: { organizationId, docType } },
    select: { prefix: true, nextNumber: true, padding: true },
  });
  if (!series) return null;
  return `${series.prefix}${String(series.nextNumber).padStart(series.padding, "0")}`;
}
