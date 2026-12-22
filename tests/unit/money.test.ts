import { describe, expect, it } from "vitest";

import { amountInWords, calculateDocumentTotals, calculateLine, formatMoney } from "@/lib/money";

describe("calculateLine", () => {
  it("applies a percent discount before tax", () => {
    const r = calculateLine({ quantity: "3", rate: "1000", discountType: "PERCENT", discountValue: "10", taxPercent: "18" });
    expect(r.gross.toFixed(4)).toBe("3000.0000");
    expect(r.discountAmount.toFixed(4)).toBe("300.0000");
    expect(r.taxable.toFixed(4)).toBe("2700.0000");
    expect(r.taxAmount.toFixed(4)).toBe("486.0000");
    expect(r.lineTotal.toFixed(4)).toBe("3186.0000");
  });

  it("caps an amount discount at the gross", () => {
    const r = calculateLine({ quantity: "1", rate: "50", discountType: "AMOUNT", discountValue: "80" });
    expect(r.discountAmount.toFixed(2)).toBe("50.00");
    expect(r.lineTotal.toFixed(2)).toBe("0.00");
  });

  it("keeps fractional quantities exact", () => {
    const r = calculateLine({ quantity: "0.1", rate: "0.2" });
    expect(r.gross.toFixed(4)).toBe("0.0200");
  });

  it("rounds tax to 4 dp", () => {
    const r = calculateLine({ quantity: "1", rate: "33.3333", taxPercent: "17" });
    expect(r.taxAmount.toFixed(4)).toBe("5.6667");
  });
});

describe("calculateDocumentTotals", () => {
  it("sums lines and breaks tax out per rate", () => {
    const t = calculateDocumentTotals([
      { quantity: "2", rate: "100", taxPercent: "18", taxRateId: "gst", taxName: "GST 18%" },
      { quantity: "1", rate: "500", discountType: "PERCENT", discountValue: "20", taxPercent: "18", taxRateId: "gst", taxName: "GST 18%" },
      { quantity: "4", rate: "25", taxPercent: "5", taxRateId: "red", taxName: "Reduced 5%" },
      { quantity: "1", rate: "10" },
    ]);
    expect(t.subtotal.toFixed(2)).toBe("810.00");
    expect(t.discountTotal.toFixed(2)).toBe("100.00");
    expect(t.taxTotal.toFixed(2)).toBe("113.00");
    expect(t.total.toFixed(2)).toBe("823.00");
    expect(t.taxBreakdown).toHaveLength(2);
    expect(t.taxBreakdown.find((b) => b.taxRateId === "gst")?.amount.toFixed(2)).toBe("108.00");
  });
});

describe("amountInWords", () => {
  it("uses lakh and crore for PKR", () => {
    expect(amountInWords("123456.78", "PKR")).toBe(
      "Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six and Seventy Eight Paisa Only",
    );
    expect(amountInWords("25000000", "PKR")).toBe("Rupees Two Crore Fifty Lakh Only");
  });

  it("uses million for USD", () => {
    expect(amountInWords("1250000", "USD")).toMatch(/One Million Two Hundred Fifty Thousand/);
  });

  it("handles zero", () => {
    expect(amountInWords("0", "PKR")).toBe("Rupees Zero Only");
  });
});

describe("formatMoney", () => {
  it("groups thousands and keeps 2 dp", () => {
    expect(formatMoney("1234567.5", { withSymbol: false })).toBe("1,234,567.50");
  });
  it("parenthesises negatives when asked", () => {
    expect(formatMoney("-50", { withSymbol: false, parenthesiseNegative: true })).toBe("(50.00)");
  });
});
