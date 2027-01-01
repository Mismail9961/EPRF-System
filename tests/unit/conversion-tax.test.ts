import { describe, expect, it } from "vitest";

import { carriedTaxRateId } from "@/lib/documents/convert";

describe("Tax carried onto a converted line", () => {
  const order = { taxRateId: "gst18" };

  it("keeps the order's tax when the source is a goods received note, which carries none", () => {
    // PO at 18% -> GRN (priced, no tax) -> bill: the bill must still charge 18%.
    expect(carriedTaxRateId({ sourceCarriesTax: false, source: { taxRateId: null }, upstream: order, itemTax: "gst17" })).toBe("gst18");
  });

  it("uses the source's own tax when the source carries tax", () => {
    expect(carriedTaxRateId({ sourceCarriesTax: true, source: { taxRateId: "zero" }, upstream: order, itemTax: "gst18" })).toBe("zero");
    expect(carriedTaxRateId({ sourceCarriesTax: true, source: { taxRateId: null }, upstream: order, itemTax: "gst18" })).toBe("");
  });

  it("falls back to the item's tax when a taxless source has no order behind it", () => {
    expect(carriedTaxRateId({ sourceCarriesTax: false, source: { taxRateId: null }, upstream: null, itemTax: "gst18" })).toBe("gst18");
    expect(carriedTaxRateId({ sourceCarriesTax: false, source: { taxRateId: null }, upstream: null, itemTax: null })).toBe("");
  });
});
