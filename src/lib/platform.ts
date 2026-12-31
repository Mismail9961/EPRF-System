/**
 * The platform console (PLAN.md D45): the operator of a Ledgerly deployment
 * sees every company's FBR onboarding. Who counts as an operator is set
 * outside the database, in PLATFORM_ADMIN_EMAILS, so no tenant can grant it.
 */

import { isNtnOrCnic, normaliseNtnCnic } from "@/lib/fbr/payload";

/** Lower-cased, trimmed, de-duplicated addresses from a comma- or space-separated list. */
export function parsePlatformAdmins(raw: string | undefined | null): ReadonlySet<string> {
  return new Set(
    (raw ?? "")
      .split(/[\s,;]+/)
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.includes("@")),
  );
}

/** Only a verified address counts: anyone can sign up with an unverified one. */
export function isPlatformAdmin(
  user: { email: string; emailVerified: boolean } | null | undefined,
  raw: string | undefined | null = process.env.PLATFORM_ADMIN_EMAILS,
): boolean {
  if (!user?.emailVerified) return false;
  return parsePlatformAdmins(raw).has(user.email.trim().toLowerCase());
}

/** How far a company has got with FBR Digital Invoicing, read from its settings alone. */
export const FBR_STAGES = ["not-started", "token-saved", "testing", "live"] as const;
export type FbrStage = (typeof FBR_STAGES)[number];

export const FBR_STAGE_LABELS: Record<FbrStage, string> = {
  "not-started": "Not started",
  "token-saved": "Token saved",
  testing: "Sandbox on",
  live: "Live",
};

export interface FbrStageInput {
  fbrEnabled: boolean;
  fbrEnvironment: "SANDBOX" | "PRODUCTION";
  fbrSandboxTokenSetAt: Date | null;
  fbrProductionTokenSetAt: Date | null;
}

export function fbrStage(o: FbrStageInput): FbrStage {
  if (o.fbrEnabled) return o.fbrEnvironment === "PRODUCTION" ? "live" : "testing";
  if (o.fbrSandboxTokenSetAt || o.fbrProductionTokenSetAt) return "token-saved";
  return "not-started";
}

export function parseFbrStage(value: string | undefined | null): FbrStage | null {
  return (FBR_STAGES as readonly string[]).includes(value ?? "") ? (value as FbrStage) : null;
}

/** What the company itself still has to fix before FBR can be switched on (mirrors updateFbrSettings). */
export function profileGaps(o: { ntn: string | null; addressLine1: string | null; fbrProvince: string | null; fbrBusinessNature: string | null; fbrSector: string | null }): string[] {
  const gaps: string[] = [];
  if (!isNtnOrCnic(normaliseNtnCnic(o.ntn))) gaps.push("NTN");
  if (!o.addressLine1?.trim()) gaps.push("Address");
  if (!o.fbrProvince) gaps.push("Province");
  if (!o.fbrBusinessNature || !o.fbrSector) gaps.push("Business nature / sector");
  return gaps;
}

/** API-log outcomes that point at the connection (token, IP whitelist, network), not at an invoice's data. */
export const CONNECTION_FAILURE_OUTCOMES = ["unauthorized", "retry", "error"] as const;

/** Deployment-wide FBR settings every company depends on (README → FBR Digital Invoicing). */
export function platformFbrReadiness(env: Record<string, string | undefined>) {
  const set = (k: string) => Boolean(env[k]?.trim());
  const ips = (env.FBR_OUTBOUND_IPS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const relay = set("FBR_RELAY_URL");
  return [
    { label: "Token encryption key", variable: "FBR_TOKEN_KEY", ok: set("FBR_TOKEN_KEY"), detail: set("FBR_TOKEN_KEY") ? "Set" : "No company can save a token until it is set." },
    { label: "Outbound IPs to whitelist", variable: "FBR_OUTBOUND_IPS", ok: ips.length > 0, detail: ips.length > 0 ? ips.join(", ") : "Companies have no addresses to whitelist in IRIS." },
    { label: "Route to PRAL", variable: "FBR_RELAY_URL", ok: !relay || set("FBR_RELAY_SECRET"), detail: !relay ? "Direct from this server" : set("FBR_RELAY_SECRET") ? "Through the relay" : "FBR_RELAY_URL is set but FBR_RELAY_SECRET is not, so every call fails." },
    { label: "Retry queue and nightly refresh", variable: "CRON_SECRET", ok: set("CRON_SECRET"), detail: set("CRON_SECRET") ? "Set" : "Offline invoices are not retried and reference lists are not refreshed." },
  ];
}

/** Counts per calendar month (UTC), oldest first, for the `months` months ending with `now`'s month. */
export function monthBuckets(dates: Date[], now: Date, months: number): { month: string; count: number }[] {
  const key = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  const buckets = Array.from({ length: months }, (_, i) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (months - 1 - i), 1));
    return { month: key(d), count: 0 };
  });
  const index = new Map(buckets.map((b, i) => [b.month, i]));
  for (const d of dates) {
    const i = index.get(key(d));
    if (i !== undefined) buckets[i]!.count += 1;
  }
  return buckets;
}

/** "2026-03" → "Mar 2026". */
export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, 1)).toLocaleString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
}
