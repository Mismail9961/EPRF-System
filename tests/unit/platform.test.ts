import { describe, expect, it } from "vitest";

import { fbrStage, isPlatformAdmin, monthBuckets, monthLabel, parseFbrStage, parsePlatformAdmins, platformFbrReadiness, profileGaps } from "@/lib/platform";

describe("platform admins", () => {
  it("parses a comma, semicolon or space separated list, case-insensitively", () => {
    expect([...parsePlatformAdmins(" Ops@Example.com, second@example.com;third@example.com  fourth@example.com,,")]).toEqual([
      "ops@example.com", "second@example.com", "third@example.com", "fourth@example.com",
    ]);
    expect(parsePlatformAdmins(undefined).size).toBe(0);
    expect(parsePlatformAdmins("not-an-address").size).toBe(0);
  });

  it("needs a verified address on the list", () => {
    const list = "ops@example.com";
    expect(isPlatformAdmin({ email: "OPS@example.com", emailVerified: true }, list)).toBe(true);
    expect(isPlatformAdmin({ email: "ops@example.com", emailVerified: false }, list)).toBe(false);
    expect(isPlatformAdmin({ email: "someone@example.com", emailVerified: true }, list)).toBe(false);
    expect(isPlatformAdmin(null, list)).toBe(false);
  });

  it("grants nobody when the variable is unset or empty", () => {
    expect(isPlatformAdmin({ email: "ops@example.com", emailVerified: true }, undefined)).toBe(false);
    expect(isPlatformAdmin({ email: "ops@example.com", emailVerified: true }, "")).toBe(false);
  });
});

describe("FBR stage", () => {
  const base = { fbrEnabled: false, fbrEnvironment: "SANDBOX" as const, fbrSandboxTokenSetAt: null, fbrProductionTokenSetAt: null };
  const at = new Date("2026-12-01T00:00:00Z");

  it("reads the stage from the company's settings", () => {
    expect(fbrStage(base)).toBe("not-started");
    expect(fbrStage({ ...base, fbrSandboxTokenSetAt: at })).toBe("token-saved");
    expect(fbrStage({ ...base, fbrProductionTokenSetAt: at })).toBe("token-saved");
    expect(fbrStage({ ...base, fbrEnabled: true, fbrSandboxTokenSetAt: at })).toBe("testing");
    expect(fbrStage({ ...base, fbrEnabled: true, fbrEnvironment: "PRODUCTION", fbrProductionTokenSetAt: at })).toBe("live");
  });

  it("accepts only known stages from the URL", () => {
    expect(parseFbrStage("live")).toBe("live");
    expect(parseFbrStage("LIVE")).toBeNull();
    expect(parseFbrStage(undefined)).toBeNull();
  });
});

describe("profile gaps", () => {
  const complete = { ntn: "1234567", addressLine1: "1 Mall Road", fbrProvince: "PUNJAB", fbrBusinessNature: "Retailer", fbrSector: "Wholesale / Retails" };

  it("is empty for a company FBR can be switched on for", () => {
    expect(profileGaps(complete)).toEqual([]);
    expect(profileGaps({ ...complete, ntn: "35202-1234567-1" })).toEqual([]);
  });

  it("names what is missing", () => {
    expect(profileGaps({ ntn: "12345", addressLine1: " ", fbrProvince: null, fbrBusinessNature: "Retailer", fbrSector: null })).toEqual([
      "NTN", "Address", "Province", "Business nature / sector",
    ]);
  });
});

describe("deployment readiness", () => {
  it("flags each missing variable", () => {
    const r = platformFbrReadiness({});
    expect(r.filter((x) => !x.ok).map((x) => x.variable)).toEqual(["FBR_TOKEN_KEY", "FBR_OUTBOUND_IPS", "CRON_SECRET"]);
    expect(r.find((x) => x.variable === "FBR_RELAY_URL")?.detail).toBe("Direct from this server");
  });

  it("passes a complete set and lists the IPs", () => {
    const r = platformFbrReadiness({ FBR_TOKEN_KEY: "k", FBR_OUTBOUND_IPS: "1.2.3.4, 5.6.7.8", CRON_SECRET: "c", FBR_RELAY_URL: "https://relay", FBR_RELAY_SECRET: "s" });
    expect(r.every((x) => x.ok)).toBe(true);
    expect(r.find((x) => x.variable === "FBR_OUTBOUND_IPS")?.detail).toBe("1.2.3.4, 5.6.7.8");
  });

  it("fails a relay with no secret", () => {
    const r = platformFbrReadiness({ FBR_RELAY_URL: "https://relay" });
    expect(r.find((x) => x.variable === "FBR_RELAY_URL")?.ok).toBe(false);
  });
});

describe("month buckets", () => {
  it("counts dates into the trailing months, oldest first, ignoring the rest", () => {
    const now = new Date("2026-03-15T10:00:00Z");
    const b = monthBuckets(
      [new Date("2026-03-01T00:00:00Z"), new Date("2026-03-31T23:59:59Z"), new Date("2026-01-10T00:00:00Z"), new Date("2025-12-31T23:59:59Z"), new Date("2026-04-01T00:00:00Z")],
      now,
      3,
    );
    expect(b).toEqual([{ month: "2026-01", count: 1 }, { month: "2026-02", count: 0 }, { month: "2026-03", count: 2 }]);
  });

  it("crosses a year boundary", () => {
    expect(monthBuckets([], new Date("2026-01-05T00:00:00Z"), 2).map((b) => b.month)).toEqual(["2025-12", "2026-01"]);
  });

  it("labels a month", () => {
    expect(monthLabel("2026-03")).toBe("Mar 2026");
  });
});
