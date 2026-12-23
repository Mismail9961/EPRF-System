import path from "node:path";
import { defineConfig } from "prisma/config";

// Prisma does not auto-load env files when a prisma.config.ts is present.
// Mirror Next.js precedence: .env.local (written by `neon env pull` /
// `neon deploy`) wins over .env. Neither file is required — CI and Vercel
// inject the variables directly.
for (const file of [".env.local", ".env"]) {
  try {
    process.loadEnvFile(path.join(process.cwd(), file));
  } catch {
    // optional
  }
}

export default defineConfig({
  schema: path.join("prisma", "schema"),

  // Migrations run over Neon's direct (non-pooled) endpoint; PgBouncer in
  // transaction mode breaks Prisma Migrate. `neon env pull` names it
  // DATABASE_URL_UNPOOLED. Falls back to DATABASE_URL for plain local Postgres.
  datasource: {
    url: process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL,
  },

  migrations: {
    seed: "tsx --tsconfig prisma/tsconfig.json prisma/seed.ts",
  },
});
