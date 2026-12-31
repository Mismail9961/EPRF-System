import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@vercel/blob", () => ({ del: vi.fn(), list: vi.fn() }));
vi.mock("next/headers", () => ({ headers: vi.fn() }));

const { PURGE_ORDER } = await import("@/server/services/platform/delete");

/** Every model that holds an `onDelete: Restrict` relation, read from the Prisma schema. */
function modelsWithRestrict(): string[] {
  const dir = path.join(process.cwd(), "prisma", "schema");
  const found = new Set<string>();
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".prisma"))) {
    let model: string | null = null;
    for (const line of readFileSync(path.join(dir, file), "utf8").split("\n")) {
      const m = /^model (\w+)/.exec(line);
      if (m) model = m[1]!;
      if (model && /onDelete:\s*Restrict/.test(line)) found.add(model);
    }
  }
  return [...found].sort();
}

/** Line tables are deleted through their parent, which cascades to them. */
const THROUGH_PARENT: Record<string, string> = { PayslipLine: "Payslip", StockAdjustmentLine: "StockAdjustment", StockTransferLine: "StockTransfer" };

describe("Deleting a company (D48)", () => {
  it("purges every table that holds a Restrict relation before the company itself", () => {
    const purged = new Set<string>(PURGE_ORDER);
    const missing = modelsWithRestrict().filter((m) => !purged.has(m) && !purged.has(THROUGH_PARENT[m] ?? ""));
    expect(missing, "Add these models to PURGE_ORDER and purgeCompanyRows in src/server/services/platform/delete.ts").toEqual([]);
  });

  it("removes payslips before ledger accounts, and documents before bank accounts", () => {
    const at = (m: string) => PURGE_ORDER.indexOf(m as (typeof PURGE_ORDER)[number]);
    expect(at("Payslip")).toBeLessThan(at("LedgerAccount"));
    expect(at("JournalLine")).toBeLessThan(at("LedgerAccount"));
    expect(at("Payment")).toBeLessThan(at("BankAccount"));
    expect(at("BankAccount")).toBeLessThan(at("LedgerAccount"));
  });
});
