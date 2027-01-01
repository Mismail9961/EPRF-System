import { describe, expect, it } from "vitest";

import { fbrSettingsSchema, fbrTokenSchema } from "@/lib/validations/fbr";
import { EMPTY_ADDRESS, type PartyInput, partySchema } from "@/lib/validations/parties";
import { companyProfileSchema } from "@/lib/validations/settings";
import { fbrTaxId, storedTaxId, taxIdProblem } from "@/lib/validations/tax-ids";

const paths = (r: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) => (r.success ? [] : r.error!.issues.map((i) => i.path.join(".")));

describe("Tax ids", () => {
  it("accepts a 7-digit NTN and a 13-digit CNIC, with spaces or dashes", () => {
    expect(taxIdProblem("NTN_OR_CNIC", "5154454")).toBeNull();
    expect(taxIdProblem("NTN_OR_CNIC", "42101-1234567-1")).toBeNull();
    expect(taxIdProblem("NTN_OR_CNIC", " 42101 1234567 1 ")).toBeNull();
    expect(taxIdProblem("NTN_OR_CNIC", "")).toBeNull();
  });

  it("accepts the NTN as FBR's certificate writes it, with the check digit after the dash", () => {
    expect(taxIdProblem("NTN_OR_CNIC", "5154454-1")).toBeNull();
    expect(taxIdProblem("NTN", "5154454-1")).toBeNull();
    expect(taxIdProblem("NTN_OR_CNIC", " 5154454 - 1 ")).toBeNull();
    // Eight digits with no dash is ambiguous, so it is still refused.
    expect(taxIdProblem("NTN_OR_CNIC", "51544541")).toMatch(/7-digit/);
  });

  it("keeps the check digit for display but sends FBR the 7-digit NTN", () => {
    expect(storedTaxId("5154454-1")).toBe("5154454-1");
    expect(storedTaxId(" 5154454 - 1 ")).toBe("5154454-1");
    expect(storedTaxId("5154454")).toBe("5154454");
    expect(storedTaxId("42101-1234567-1")).toBe("4210112345671");
    expect(fbrTaxId("5154454-1")).toBe("5154454");
    expect(fbrTaxId("5154454")).toBe("5154454");
    expect(fbrTaxId("42101-1234567-1")).toBe("4210112345671");
  });

  it("refuses letters, wrong lengths and sample numbers", () => {
    expect(taxIdProblem("NTN_OR_CNIC", "A154454")).toMatch(/digits only/);
    expect(taxIdProblem("NTN_OR_CNIC", "5154.454")).toMatch(/digits only/);
    expect(taxIdProblem("NTN_OR_CNIC", "515445")).toMatch(/7-digit/);
    expect(taxIdProblem("NTN_OR_CNIC", "0210112345671")).toMatch(/never starts with 0/);
    expect(taxIdProblem("NTN_OR_CNIC", "0000000")).toMatch(/sample/);
    expect(taxIdProblem("NTN_OR_CNIC", "1234567")).toMatch(/sample/);
    expect(taxIdProblem("NTN", "4210112345671")).toMatch(/7 digits/);
  });

  it("takes a 13-digit STRN, or the NTN where FBR issued that as the STRN", () => {
    expect(taxIdProblem("STRN", "17-00-3765-432-19")).toBeNull();
    expect(taxIdProblem("STRN", "5154454")).toBeNull();
    expect(taxIdProblem("STRN", "170037654")).toMatch(/13 digits/);
  });

  it("stores digits only", () => {
    expect(storedTaxId("42101-1234567-1")).toBe("4210112345671");
    expect(storedTaxId("  ")).toBeNull();
  });
});

describe("Company profile", () => {
  const company = (ntn: string, strn: string) => companyProfileSchema.safeParse({ name: "Co", legalName: "", ntn, strn, addressLine1: "", addressLine2: "", city: "", state: "", postalCode: "", phone: "", email: "", website: "", logo: "" });
  it("needs an NTN with an STRN, and a 7-digit STRN must be the NTN", () => {
    expect(paths(company("5154454", "1700376543219"))).toEqual([]);
    expect(paths(company("", "1700376543219"))).toEqual(["ntn"]);
    expect(paths(company("5154454", "7654329"))).toEqual(["strn"]);
    expect(paths(company("5154454-1", ""))).toEqual([]);
    expect(paths(company("5154454-1", "5154454"))).toEqual([]);
  });
});

describe("Customer FBR details", () => {
  const party = (over: Partial<PartyInput>) =>
    partySchema.safeParse({
      id: "", kind: "CUSTOMER", alsoOther: false, code: "", name: "Buyer", displayName: "", email: "", phone: "", mobile: "", website: "", ntn: "", strn: "",
      billingAddress: EMPTY_ADDRESS, shippingSame: true, shippingAddress: EMPTY_ADDRESS, paymentTermId: "", creditLimit: "", currency: "", openingBalance: "", openingBalanceDate: "",
      notes: "", fbrProvince: "", fbrRegistrationType: "", ...over,
    } satisfies PartyInput);
  it("needs an NTN for a registered buyer and for anyone with an STRN", () => {
    expect(paths(party({ fbrRegistrationType: "REGISTERED" }))).toEqual(["ntn"]);
    expect(paths(party({ strn: "1700376543219" }))).toEqual(["ntn"]);
    expect(paths(party({ ntn: "5154454", strn: "1700376543219", fbrRegistrationType: "REGISTERED" }))).toEqual([]);
  });
  it("refuses an unregistered buyer with an STRN", () => {
    expect(paths(party({ ntn: "5154454", strn: "1700376543219", fbrRegistrationType: "UNREGISTERED" }))).toEqual(["fbrRegistrationType"]);
  });
});

describe("FBR settings", () => {
  const settings = { fbrEnabled: false, fbrEnvironment: "SANDBOX", fbrProvince: "", fbrBusinessNature: "", fbrSector: "", fbrSoftwareRegNo: "", fbrDefaultScenarioId: "", fbrLogoUrl: "", confirmEnvironmentChange: false };
  it("keeps the software registration number and free text clean", () => {
    expect(paths(fbrSettingsSchema.safeParse({ ...settings, fbrSoftwareRegNo: "PRAL-2026/0042" }))).toEqual([]);
    expect(paths(fbrSettingsSchema.safeParse({ ...settings, fbrSoftwareRegNo: "abc 123" }))).toEqual(["fbrSoftwareRegNo"]);
    expect(paths(fbrSettingsSchema.safeParse({ ...settings, fbrBusinessNature: "<script>" }))).toEqual(["fbrBusinessNature"]);
  });
  it("refuses a token pasted with Bearer, quotes or spaces", () => {
    const token = (t: string) => paths(fbrTokenSchema.safeParse({ environment: "SANDBOX", token: t }));
    const real = "aBc123-._~+/=".repeat(3);
    expect(token(real)).toEqual([]);
    expect(token(`Bearer ${real}`)).toEqual(["token"]);
    expect(token(`"${real}"`)).toEqual(["token"]);
    expect(token("short")).toEqual(["token"]);
  });
});
