import { describe, expect, it } from "vitest";

import { directUrl, shouldMigrate } from "../../scripts/migrate-on-deploy.mjs";

describe("migrate on deploy", () => {
  it("migrates production builds only", () => {
    expect(shouldMigrate({ VERCEL_ENV: "production" })).toBe(true);
    expect(shouldMigrate({ VERCEL_ENV: "preview" })).toBe(false);
    expect(shouldMigrate({})).toBe(false);
    expect(shouldMigrate({ MIGRATE_ON_BUILD: "1" })).toBe(true);
  });

  it("uses the direct endpoint, never Neon's pooler", () => {
    expect(directUrl({ DATABASE_URL_UNPOOLED: "postgresql://u:p@ep-a.c-1.us-east-2.aws.neon.tech/db", DATABASE_URL: "x" })).toBe("postgresql://u:p@ep-a.c-1.us-east-2.aws.neon.tech/db");
    expect(directUrl({ DATABASE_URL: "postgresql://u:p@ep-a-pooler.c-1.us-east-2.aws.neon.tech/db?sslmode=require&channel_binding=require" })).toBe(
      "postgresql://u:p@ep-a.c-1.us-east-2.aws.neon.tech/db?sslmode=require&channel_binding=require",
    );
    expect(directUrl({ DATABASE_URL: "postgresql://u:p@localhost:5432/db" })).toBe("postgresql://u:p@localhost:5432/db");
    expect(directUrl({})).toBeNull();
  });
});
