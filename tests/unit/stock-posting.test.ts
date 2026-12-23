import { describe, expect, it } from "vitest";

import { D } from "@/lib/money";
import { buildAdjustmentLines } from "@/server/posting/stock";
import { prepareLines } from "@/server/services/ledger";

type Lines = ReturnType<typeof buildAdjustmentLines>;
const dr = (l: Lines, a: string) => l.filter((x) => x.accountId === a && x.debit).reduce((s, x) => s.plus(D(x.debit!)), D(0)).toFixed(2);
const cr = (l: Lines, a: string) => l.filter((x) => x.accountId === a && x.credit).reduce((s, x) => s.plus(D(x.credit!)), D(0)).toFixed(2);

describe("stock adjustment posting", () => {
  it("write-down: Dr Stock Adjustment / Cr Inventory", () => {
    const l = buildAdjustmentLines({ number: "ADJ-1", adjustmentAccountId: "ADJ", lines: [{ inventoryAccountId: "INV", value: "-345.50" }] });
    const r = prepareLines(l);
    expect(r.totalDebit).toBe(r.totalCredit);
    expect(dr(l, "ADJ")).toBe("345.50");
    expect(cr(l, "INV")).toBe("345.50");
  });

  it("write-up: Dr Inventory / Cr Stock Adjustment", () => {
    const l = buildAdjustmentLines({ number: "ADJ-2", adjustmentAccountId: "ADJ", lines: [{ inventoryAccountId: "INV", value: "120" }] });
    expect(dr(l, "INV")).toBe("120.00");
    expect(cr(l, "ADJ")).toBe("120.00");
  });

  it("mixed lines net per inventory account and against adjustment", () => {
    const l = buildAdjustmentLines({
      number: "ADJ-3",
      adjustmentAccountId: "ADJ",
      lines: [
        { inventoryAccountId: "INV", value: "500" },
        { inventoryAccountId: "INV", value: "-200" },
        { inventoryAccountId: "RAW", value: "-450" },
      ],
    });
    const r = prepareLines(l);
    expect(r.totalDebit).toBe(r.totalCredit);
    expect(dr(l, "INV")).toBe("300.00");
    expect(cr(l, "RAW")).toBe("450.00");
    expect(dr(l, "ADJ")).toBe("150.00");
  });

  it("a net-zero adjustment posts nothing", () => {
    expect(buildAdjustmentLines({ number: "ADJ-4", adjustmentAccountId: "ADJ", lines: [{ inventoryAccountId: "INV", value: "0" }] })).toEqual([]);
  });
});
