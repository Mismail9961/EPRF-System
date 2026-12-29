import net from "node:net";

import { PrismaPg } from "@prisma/adapter-pg";
import { attachDatabasePool } from "@vercel/functions";
import { Pool } from "pg";

import { PrismaClient } from "@/generated/prisma/client";

/**
 * Prisma singleton over node-postgres, talking to Neon's POOLED endpoint
 * (`DATABASE_URL`, `-pooler` host). Migrations use the direct endpoint
 * (`DATABASE_URL_UNPOOLED`) via prisma.config.ts.
 *
 * Nothing outside `src/server/**` may import this module — an ESLint rule
 * enforces it — because every business query must be tenant-scoped through
 * `src/server/tenant.ts`. See PLAN.md §4.
 */
const connectionString = process.env.DATABASE_URL;

// `next build` loads this module while it collects page data but never queries,
// so a build (a Vercel preview, say) need not have a database. The app itself
// still refuses to start without one.
if (!connectionString && process.env.NEXT_PHASE !== "phase-production-build") {
  throw new Error(
    "DATABASE_URL is not set. Run `neon env pull` (writes .env.local) or copy .env.example.",
  );
}

// Node's happy-eyeballs gives each resolved address only 250ms to complete
// the TCP handshake. From a far-away dev machine the round trip to the Neon
// region exceeds that, so connects fail with ETIMEDOUT after ~750ms even
// though the database is reachable. Allow a realistic handshake time.
// (Only raises a ceiling; in-region production connects in a few ms.)
if (net.getDefaultAutoSelectFamilyAttemptTimeout() < 2_000) {
  net.setDefaultAutoSelectFamilyAttemptTimeout(2_000);
}

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function createClient(): PrismaClient {
  const pool = new Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
  // On Vercel Fluid compute, close idle clients before the instance is
  // suspended so connections are not leaked. No-op elsewhere.
  attachDatabasePool(pool);

  return new PrismaClient({
    adapter: new PrismaPg(pool),
    // Posting a document runs one interactive transaction of many small
    // queries (lock check, numbering, lines, stock, audit). Prisma's 5s default
    // is too tight when the database is a few hundred ms away (PLAN.md D21).
    transactionOptions: { maxWait: 10_000, timeout: 30_000 },
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

export const db: PrismaClient = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = db;
}
