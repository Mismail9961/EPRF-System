import { createHmac, randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import { FBR_ENDPOINTS, FBR_RETRY_DELAYS_MS } from "@/lib/fbr/constants";
import { type FbrInvoiceInput, buildFbrInvoice, fbrRateLabel, normaliseNtnCnic, serializeFbrPayload } from "@/lib/fbr/payload";
import { parseFbrResponse, retryDelayMs } from "@/lib/fbr/response";
import { editWindowEndsAt, formatRemaining, offlineDeadline, parseReferenceList, scenarioSent, withinEditWindow } from "@/lib/fbr/rules";
import { type FbrDeps, fbrHttp, sendInvoice, signRelayRequest } from "@/server/fbr/client";
import { decryptToken, encryptToken } from "@/server/fbr/crypto";

const base = (): FbrInvoiceInput => ({
  type: "INVOICE",
  date: "2026-12-28",
  currency: "PKR",
  environment: "SANDBOX",
  scenarioId: "SN001",
  refInvoiceNumber: null,
  seller: { ntnCnic: "1234567", name: "Your Company (Pvt) Ltd", province: "Sindh", address: "Karachi" },
  buyer: { ntnCnic: "765-4321", name: "Buyer Traders", province: "Punjab", address: "Lahore", registrationType: "REGISTERED" },
  lines: [
    {
      lineNo: 1,
      description: "Product name\nsecond line is not sent",
      quantity: "10.0000",
      net: "10000.0000",
      taxAmount: "1800.0000",
      discountAmount: "0",
      taxPercent: "18.0000",
      hsCode: "0101.2100",
      uom: "Numbers, pieces, units",
      saleType: null,
      sroScheduleNo: null,
      sroItemSerialNo: null,
      retailPrice: null,
    },
  ],
});

describe("FBR payload", () => {
  it("builds the PRAL v1.12 sale invoice from the guide's sample", () => {
    const r = buildFbrInvoice(base());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const json = JSON.parse(serializeFbrPayload(r.payload));
    expect(json).toMatchObject({
      invoiceType: "Sale Invoice",
      invoiceDate: "2026-12-28",
      sellerNTNCNIC: "1234567",
      buyerNTNCNIC: "7654321",
      buyerRegistrationType: "Registered",
      invoiceRefNo: "",
      scenarioId: "SN001",
    });
    expect(json.items[0]).toEqual({
      hsCode: "0101.2100",
      productDescription: "Product name",
      rate: "18%",
      uoM: "Numbers, pieces, units",
      quantity: 10,
      totalValues: 11800,
      valueSalesExcludingST: 10000,
      fixedNotifiedValueOrRetailPrice: 0,
      salesTaxApplicable: 1800,
      salesTaxWithheldAtSource: 0,
      extraTax: "",
      furtherTax: 0,
      sroScheduleNo: "",
      fedPayable: 0,
      discount: 0,
      saleType: "Goods at standard rate (default)",
      sroItemSerialNo: "",
    });
  });

  it("writes amounts as exact bare numbers, never through a float", () => {
    const input = base();
    input.lines[0]!.net = "0.1000";
    input.lines[0]!.taxAmount = "0.2000";
    input.lines[0]!.quantity = "1.2345";
    const r = buildFbrInvoice(input);
    if (!r.ok) throw new Error("expected ok");
    const text = serializeFbrPayload(r.payload);
    expect(text).toContain('"totalValues":0.30');
    expect(text).toContain('"quantity":1.2345');
    expect(text).not.toContain("\\u0000");
  });

  it("omits the scenario in production and carries the original number on a debit note", () => {
    const input = { ...base(), type: "REFUND_INVOICE" as const, environment: "PRODUCTION" as const, scenarioId: null, refInvoiceNumber: "7000007DI1747119701593" };
    const r = buildFbrInvoice(input);
    if (!r.ok) throw new Error(JSON.stringify(r.problems));
    expect(r.payload.invoiceType).toBe("Debit Note");
    expect(r.payload.invoiceRefNo).toBe("7000007DI1747119701593");
    expect("scenarioId" in r.payload).toBe(false);
  });

  it("refuses locally what FBR would refuse, naming the line", () => {
    const input = base();
    input.currency = "USD";
    input.scenarioId = null;
    input.seller.province = null;
    input.buyer.ntnCnic = "";
    input.lines[0]!.hsCode = "0101";
    input.lines[0]!.uom = null;
    input.lines[0]!.taxPercent = null;
    const r = buildFbrInvoice(input);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    const said = r.problems.map((p) => `${p.item}: ${p.message}`).join("\n");
    expect(said).toMatch(/Invoice: .*PKR/);
    expect(said).toMatch(/Invoice: .*sandbox scenario/);
    expect(said).toMatch(/Seller: .*province/);
    expect(said).toMatch(/Buyer: A registered customer needs/);
    expect(said).toMatch(/Line 1: HS code 0101 should look like/);
    expect(said).toMatch(/Line 1: .*unit of measure/);
    expect(said).toMatch(/Line 1: .*sales tax rate/);
  });

  it("lets an unregistered buyer go without an NTN, and needs the original invoice for a debit note", () => {
    const input = { ...base(), type: "REFUND_INVOICE" as const };
    input.buyer = { ...input.buyer, ntnCnic: null, registrationType: "UNREGISTERED" };
    const r = buildFbrInvoice(input);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.problems).toHaveLength(1);
    expect(r.problems[0]!.message).toMatch(/original invoice/);
  });

  it("prints third-schedule retail value and exempt rates as FBR names them", () => {
    const input = base();
    input.lines[0]!.retailPrice = "1250.50";
    const r = buildFbrInvoice(input);
    if (!r.ok) throw new Error("expected ok");
    expect(serializeFbrPayload(r.payload)).toContain('"fixedNotifiedValueOrRetailPrice":12505.00');
    expect(fbrRateLabel("0.0000", "Exempt goods")).toBe("Exempt");
    expect(fbrRateLabel("0", "Goods at zero-rate")).toBe("0%");
    expect(fbrRateLabel("17.5000", "Goods at Reduced Rate")).toBe("17.5%");
    expect(normaliseNtnCnic(" 42101-1234567-1 ")).toBe("4210112345671");
    // FBR's API takes the 7-digit NTN: the check digit after the dash is dropped.
    expect(normaliseNtnCnic("5154454-1")).toBe("5154454");
  });
});

describe("FBR responses", () => {
  it("reads an accepted post", () => {
    const o = parseFbrResponse(200, JSON.stringify({
      invoiceNumber: "7000007DI1747119701593",
      dated: "2026-12-28 15:20:11",
      validationResponse: { statusCode: "00", status: "Valid", error: "", invoiceStatuses: [{ itemSNo: "1", statusCode: "00", status: "Valid", invoiceNo: "7000007DI1747119701593-1", errorCode: "", error: "" }] },
    }));
    expect(o).toMatchObject({ kind: "valid", invoiceNumber: "7000007DI1747119701593", statusCode: "00" });
  });

  it("turns an invalid answer into per-line problems with plain-word hints, and never retries it", () => {
    const o = parseFbrResponse(200, JSON.stringify({
      ValidationResponse: { StatusCode: "01", Status: "Invalid", ErrorCode: "0001", Error: "Seller not registered", InvoiceStatuses: [{ ItemSNo: "2", StatusCode: "01", ErrorCode: "0052", Error: "HS code mismatch" }] },
    }));
    expect(o.kind).toBe("invalid");
    if (o.kind !== "invalid") return;
    expect(o.problems).toHaveLength(2);
    expect(o.problems[0]).toMatchObject({ item: "Invoice", code: "0001" });
    expect(o.problems[0]!.message).toMatch(/Company profile/);
    expect(o.problems[1]).toMatchObject({ item: "Line 2", code: "0052" });
  });

  it("retries only timeouts, 5xx and unreadable answers", () => {
    expect(parseFbrResponse(401, "").kind).toBe("unauthorized");
    expect(parseFbrResponse(500, "oops").kind).toBe("retry");
    expect(parseFbrResponse(503, "").kind).toBe("retry");
    expect(parseFbrResponse(200, "<html>").kind).toBe("retry");
    expect(parseFbrResponse(400, JSON.stringify({ error: "Bad payload" })).kind).toBe("invalid");
  });

  it("backs off 1 s, 5 s, 30 s, 2 min, 10 min, then stays at 10 min", () => {
    expect([1, 2, 3, 4, 5, 6, 50].map(retryDelayMs)).toEqual([...FBR_RETRY_DELAYS_MS, 600_000, 600_000]);
  });
});

describe("FBR time rules", () => {
  const at = new Date("2026-12-28T10:00:00Z");
  it("allows a cancel within 72 hours of acceptance only", () => {
    expect(editWindowEndsAt(at).toISOString()).toBe("2026-12-31T10:00:00.000Z");
    expect(withinEditWindow(at, new Date("2026-12-31T09:59:59Z"))).toBe(true);
    expect(withinEditWindow(at, new Date("2026-12-31T10:00:00Z"))).toBe(false);
    expect(withinEditWindow(null, at)).toBe(false);
  });
  it("gives an offline invoice 24 hours", () => {
    expect(offlineDeadline(at).toISOString()).toBe("2026-12-29T10:00:00.000Z");
    expect(formatRemaining(2 * 86_400_000 + 5 * 3_600_000)).toBe("2 days 5 hours");
    expect(formatRemaining(61 * 60_000)).toBe("1 hour 1 minute");
    expect(formatRemaining(20_000)).toBe("1 minute");
    expect(formatRemaining(0)).toBe("none");
  });
});

describe("FBR sandbox scenario sent", () => {
  it("reads the scenario from the request FBR was sent, so a company default counts as passed", () => {
    const built = buildFbrInvoice({ ...base(), scenarioId: "SN002" });
    expect(built.ok).toBe(true);
    if (built.ok) expect(scenarioSent(serializeFbrPayload(built.payload))).toBe("SN002");
  });
  it("has no scenario for a production request, nothing, or unreadable text", () => {
    expect(scenarioSent(JSON.stringify({ invoiceType: "Sale Invoice" }))).toBeNull();
    expect(scenarioSent(null)).toBeNull();
    expect(scenarioSent("not json")).toBeNull();
    expect(scenarioSent(JSON.stringify({ scenarioId: "X1" }))).toBeNull();
  });
});

describe("FBR reference lists", () => {
  it("reads each list's own field names", () => {
    expect(parseReferenceList("PROVINCE", [{ stateProvinceCode: 7, stateProvinceDesc: "Sindh" }, { stateProvinceCode: 8, stateProvinceDesc: "Punjab" }])).toEqual([{ code: "7", description: "Sindh" }, { code: "8", description: "Punjab" }]);
    expect(parseReferenceList("HS_CODE", [{ hS_CODE: "0101.2100", description: "Live horses" }])).toEqual([{ code: "0101.2100", description: "Live horses" }]);
    expect(parseReferenceList("SALE_TYPE", [{ transactioN_TYPE_ID: 75, transactioN_DESC: "Goods at standard rate (default)" }])).toEqual([{ code: "75", description: "Goods at standard rate (default)" }]);
    expect(parseReferenceList("UOM", [{ uoM_ID: 13, description: "KG" }, { uoM_ID: 13, description: "KG" }])).toEqual([{ code: "13", description: "KG" }]);
    expect(parseReferenceList("DOC_TYPE", [{ docTypeId: 4, docDescription: "Sale Invoice" }])).toEqual([{ code: "4", description: "Sale Invoice" }]);
    expect(parseReferenceList("SRO_ITEM", "not a list")).toEqual([]);
  });
});

describe("FBR token encryption", () => {
  const key = randomBytes(32);
  it("round-trips and never stores the token in clear", () => {
    const stored = encryptToken("eyJ-secret-token-value", key);
    expect(stored).not.toContain("secret");
    expect(encryptToken("eyJ-secret-token-value", key)).not.toBe(stored);
    expect(decryptToken(stored, key)).toBe("eyJ-secret-token-value");
  });
  it("refuses a tampered value or the wrong key", () => {
    const stored = encryptToken("token-abc", key);
    const parts = stored.split(":");
    parts[3] = Buffer.from("token-xyz").toString("base64");
    expect(() => decryptToken(parts.join(":"), key)).toThrow(/could not be decrypted/);
    expect(() => decryptToken(stored, randomBytes(32))).toThrow(/could not be decrypted/);
  });
});

describe("FBR transport", () => {
  const recorder = (respond: (url: string, init: RequestInit) => Response | Promise<Response>) => {
    const calls: { url: string; init: RequestInit }[] = [];
    const deps: FbrDeps = {
      env: {} as NodeJS.ProcessEnv,
      now: () => 1_767_000_000_000,
      fetch: (async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return respond(url, init);
      }) as unknown as typeof fetch,
    };
    return { calls, deps };
  };

  it("posts straight to PRAL with the bearer token, choosing the _sb URL for sandbox", async () => {
    const { calls, deps } = recorder(() => new Response(JSON.stringify({ invoiceNumber: "X1", validationResponse: { statusCode: "00" } }), { status: 200 }));
    const r = await sendInvoice("post", "SANDBOX", "tok", '{"a":1}', deps);
    expect(r.outcome.kind).toBe("valid");
    expect(calls[0]!.url).toBe(FBR_ENDPOINTS.SANDBOX.post);
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe("Bearer tok");
  });

  it("signs relay envelopes so the relay can check them", async () => {
    const { calls, deps } = recorder(() => new Response(JSON.stringify({ status: 200, body: "[]" }), { status: 200 }));
    deps.env = { FBR_RELAY_URL: "https://relay.example/", FBR_RELAY_SECRET: "s".repeat(40) } as unknown as NodeJS.ProcessEnv;
    const r = await fbrHttp({ method: "GET", url: "https://gw.fbr.gov.pk/pdi/v1/provinces", token: "tok" }, deps);
    expect(r).toMatchObject({ status: 200, text: "[]" });
    const call = calls[0]!;
    expect(call.url).toBe("https://relay.example/forward");
    const headers = call.init.headers as Record<string, string>;
    const body = String(call.init.body);
    const expected = createHmac("sha256", "s".repeat(40)).update(`${headers["X-Ledgerly-Timestamp"]}.${body}`).digest("hex");
    expect(headers["X-Ledgerly-Signature"]).toBe(expected);
    expect(signRelayRequest("s".repeat(40), headers["X-Ledgerly-Timestamp"]!, body)).toBe(expected);
    expect(JSON.parse(body)).toMatchObject({ method: "GET", token: "tok" });
  });

  it("treats a network failure as a retry, not an error", async () => {
    const { deps } = recorder(() => {
      throw Object.assign(new Error("timeout"), { name: "TimeoutError" });
    });
    const r = await sendInvoice("validate", "PRODUCTION", "tok", "{}", deps);
    expect(r.http.status).toBe(0);
    expect(r.outcome.kind).toBe("retry");
    expect(r.url).toBe(FBR_ENDPOINTS.PRODUCTION.validate);
  });

  it("calls nothing but the PRAL gateway", async () => {
    const { deps } = recorder(() => new Response("{}"));
    await expect(fbrHttp({ method: "GET", url: "https://example.com/x", token: "t" }, deps)).rejects.toThrow(/PRAL gateway/);
  });
});
