import path from "node:path";
import { defineConfig } from "prisma/config";

// Prisma does not auto-load .env when a prisma.config.ts is present.
try {
  process.loadEnvFile(path.join(process.cwd(), ".env"));
} catch {
  // .env is optional — CI injects DATABASE_URL directly.
}

export default defineConfig({
  schema: path.join("prisma", "schema"),

  // Migrations run over a direct (non-pooled) connection; Neon's pooled
  // endpoint cannot run DDL reliably. Falls back to DATABASE_URL locally.
  datasource: {
    url: process.env.DIRECT_DATABASE_URL ?? process.env.DATABASE_URL,
  },

  migrations: {
    seed: "tsx prisma/seed.ts",
  },
});
