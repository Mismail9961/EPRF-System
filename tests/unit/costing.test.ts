import { describe, expect, it } from "vitest";

import { applyInbound, applyOutbound, costState } from "@/server/posting/costing";

describe("weighted-average costing", () => {
  it("averages two receipts", () => {
    let s = costState(0, 0);
    s = applyInbound(s, 10, 100); // 1,000
    s = applyInbound(s, 30, 120); // 3,600
    expect(s.quantity.toFixed(4)).toBe("40.0000");
    expect(s.value.toFixed(4)).toBe("4600.0000");
    expect(s.avgCost.toFixed(6)).toBe("115.000000");
  });

  it("issues at the current average and leaves it unchanged", () => {
    let s = applyInbound(costState(0, 0), 40, 115);
    const out = applyOutbound(s, 15);
    expect(out.unitCost.toFixed(2)).toBe("115.00");
    expect(out.movementValue.toFixed(4)).toBe("1725.0000");
    s = out;
    expect(s.avgCost.toFixed(2)).toBe("115.00");
    expect(s.value.toFixed(4)).toBe("2875.0000");
  });

  it("releases the remaining value with the last unit, so nothing is stranded", () => {
    let s = applyInbound(costState(0, 0), 3, 10);
    s = applyInbound(s, 1, 11); // 41 / 4 = 10.25
    const a = applyOutbound(s, 1);
    const b = applyOutbound(a, 1);
    const c = applyOutbound(b, 2);
    expect(c.quantity.isZero()).toBe(true);
    expect(c.value.isZero()).toBe(true);
    expect(a.movementValue.plus(b.movementValue).plus(c.movementValue).toFixed(4)).toBe("41.0000");
  });

  it("restarts the average from the receipt cost when stock was at zero", () => {
    const s = applyInbound(costState(0, 99), 5, 20);
    expect(s.avgCost.toFixed(2)).toBe("20.00");
    expect(s.value.toFixed(2)).toBe("100.00");
  });

  it("handles a three-decimal average", () => {
    const s = applyInbound(applyInbound(costState(0, 0), 3, 10), 3, 10.01);
    expect(s.avgCost.toFixed(6)).toBe("10.005000");
  });
});

import { D } from "@/lib/money";
import { buildItemOpeningLines } from "@/server/posting/item-opening";
import { prepareLines } from "@/server/services/ledger";

describe("item opening stock posting", () => {
  it("Dr Inventory / Cr Opening Balance Equity at the costed value", () => {
    // Two warehouses: 10 @ 100 and 5 @ 130 → 1,650
    let s = applyInbound(costState(0, 0), 10, 100);
    const first = s.movementValue;
    s = applyInbound(s, 5, 130);
    const lines = buildItemOpeningLines({ value: first.plus(s.movementValue), inventoryAccountId: "inv", openingEquityId: "obe", itemName: "Widget" });
    const r = prepareLines(lines);
    expect(r.totalDebit).toBe("1650.0000");
    expect(r.totalCredit).toBe("1650.0000");
    expect(lines[0]).toMatchObject({ accountId: "inv", debit: "1650.0000" });
    expect(s.avgCost.equals(D("110"))).toBe(true);
  });
});
