#!/usr/bin/env node
/**
 * Runs `prisma migrate deploy` during a Vercel **production** build, before
 * `next build`, so new code never goes live ahead of the database schema it
 * reads. If a migration fails, the build fails and Vercel keeps the previous
 * deployment live. Preview and local builds skip it: a preview must never
 * change a database another deployment uses.
 *
 * Migrations need Neon's direct endpoint (PgBouncer in transaction mode breaks
 * Prisma Migrate): DATABASE_URL_UNPOOLED when set, otherwise DATABASE_URL with
 * the "-pooler" part of its host taken out, which is Neon's direct endpoint.
 */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** Neon pooled host "ep-x-pooler.region.aws.neon.tech" → direct "ep-x.region.aws.neon.tech". */
export function directUrl(env) {
  if (env.DATABASE_URL_UNPOOLED?.trim()) return env.DATABASE_URL_UNPOOLED.trim();
  const pooled = env.DATABASE_URL?.trim();
  if (!pooled) return null;
  const url = new URL(pooled);
  url.hostname = url.hostname.replace(/-pooler(?=\.)/, "");
  return url.toString();
}

export function shouldMigrate(env) {
  return env.VERCEL_ENV === "production" || env.MIGRATE_ON_BUILD === "1";
}

function main() {
  const env = process.env;
  if (!shouldMigrate(env)) {
    console.log(`[migrate-on-deploy] Skipped (VERCEL_ENV=${env.VERCEL_ENV ?? "unset"}): only production builds migrate.`);
    return;
  }
  const url = directUrl(env);
  if (!url) {
    console.error("[migrate-on-deploy] DATABASE_URL is not set for this production build, so the schema cannot be brought up to date. Failing the build so the live site keeps its current version.");
    process.exit(1);
  }
  console.log(`[migrate-on-deploy] Applying pending migrations to ${new URL(url).hostname} …`);
  const r = spawnSync("npx", ["prisma", "migrate", "deploy"], { stdio: "inherit", env: { ...env, DATABASE_URL_UNPOOLED: url } });
  if (r.status !== 0) {
    console.error("[migrate-on-deploy] prisma migrate deploy failed. Failing the build so the live site keeps its current version.");
    process.exit(r.status ?? 1);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
