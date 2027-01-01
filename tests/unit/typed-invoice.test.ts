import { describe, expect, it } from "vitest";

import { type DocumentInput, EMPTY_LINE, EMPTY_TYPED_PARTY, documentSchema } from "@/lib/validations/documents";

const invoice = (over: Partial<DocumentInput> = {}): DocumentInput => ({
  id: "", type: "INVOICE", fromDocumentId: "", partyMode: "EXISTING", partyId: "c1", typedParty: { ...EMPTY_TYPED_PARTY },
  date: "2026-12-30", dueDate: "", validUntil: "", periodFrom: "", periodTo: "", reference: "", warehouseId: "", currency: "PKR",
  exchangeRate: "", notes: "", internalNotes: "", terms: "", lines: [{ ...EMPTY_LINE, description: "Consulting", rate: "1000" }], approve: false,
  ...over,
});
const errorPaths = (v: DocumentInput) => {
  const r = documentSchema.safeParse(v);
  return r.success ? [] : r.error.issues.map((i) => i.path.join("."));
};

describe("Invoice with a typed customer", () => {
  it("needs a picked customer when not typing one", () => {
    expect(errorPaths(invoice({ partyId: "" }))).toEqual(["partyId"]);
  });

  it("needs no picked customer when one is typed, only a name", () => {
    expect(errorPaths(invoice({ partyMode: "TYPED", partyId: "", typedParty: { ...EMPTY_TYPED_PARTY, name: "Walk-in Buyer" } }))).toEqual([]);
    expect(errorPaths(invoice({ partyMode: "TYPED", partyId: "" }))).toEqual(["typedParty.name"]);
  });

  it("accepts a 7-digit NTN or 13-digit CNIC, dashes allowed, and refuses anything else", () => {
    const typed = (ntn: string) => invoice({ partyMode: "TYPED", typedParty: { ...EMPTY_TYPED_PARTY, name: "Buyer", ntn } });
    expect(errorPaths(typed("5154454"))).toEqual([]);
    expect(errorPaths(typed("42101-1234567-1"))).toEqual([]);
    expect(errorPaths(typed("5154454-1"))).toEqual([]);
    expect(errorPaths(typed("51544541"))).toEqual(["typedParty.ntn"]);
  });

  it("needs an NTN for a registered buyer", () => {
    expect(errorPaths(invoice({ partyMode: "TYPED", typedParty: { ...EMPTY_TYPED_PARTY, name: "Buyer", fbrRegistrationType: "REGISTERED" } }))).toEqual(["typedParty.ntn"]);
  });
});

describe("Invoice line typed without an item", () => {
  it("takes FBR details, and checks the HS code's shape", () => {
    const line = (hsCode: string) => invoice({ lines: [{ ...EMPTY_LINE, description: "LED bulbs", rate: "500", hsCode, fbrUom: "Numbers, pieces, units" }] });
    expect(errorPaths(line("8539.5200"))).toEqual([]);
    expect(errorPaths(line("85395200"))).toEqual(["lines.0.hsCode"]);
  });
});
