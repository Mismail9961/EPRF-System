import { FBR_ERROR_HINTS, FBR_RETRY_DELAYS_MS } from "./constants";
import type { FbrProblem } from "./payload";

/**
 * What a PRAL answer means for Ledgerly. Only "retry" is ever retried: a
 * validation failure is final until the document changes (guide §6.2).
 */
export type FbrOutcome =
  | { kind: "valid"; invoiceNumber: string | null; dated: string | null; statusCode: string | null; body: unknown }
  | { kind: "invalid"; statusCode: string | null; problems: FbrProblem[]; body: unknown }
  | { kind: "unauthorized"; message: string; body: unknown }
  | { kind: "retry"; message: string; body: unknown };

type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

/** PRAL's keys are not consistently cased (`validationResponse`, `ValidationResponse`). */
function pick(o: Json, ...keys: string[]): unknown {
  const wanted = new Set(keys.map((k) => k.toLowerCase()));
  for (const [k, v] of Object.entries(o)) if (wanted.has(k.toLowerCase())) return v;
  return undefined;
}

const str = (v: unknown): string | null => (typeof v === "string" ? v : typeof v === "number" ? String(v) : null);

export function explain(code: string | null, message: string): string {
  const hint = code ? FBR_ERROR_HINTS[code] : undefined;
  const base = message.trim() || "FBR refused this invoice.";
  return hint && !base.includes(hint) ? `${base} ${hint}` : base;
}

function problemsFrom(v: Json): FbrProblem[] {
  const problems: FbrProblem[] = [];
  const headerCode = str(pick(v, "errorCode"));
  const headerError = str(pick(v, "error")) ?? "";
  if (headerError.trim()) problems.push({ item: "Invoice", ...(headerCode ? { code: headerCode } : {}), message: explain(headerCode, headerError) });
  const items = pick(v, "invoiceStatuses");
  if (Array.isArray(items)) {
    for (const it of items) {
      if (!isObject(it)) continue;
      if (str(pick(it, "statusCode")) === "00") continue;
      const code = str(pick(it, "errorCode"));
      const error = str(pick(it, "error")) ?? "";
      problems.push({ item: `Line ${str(pick(it, "itemSNo")) ?? "?"}`, ...(code ? { code } : {}), message: explain(code, error) });
    }
  }
  if (problems.length === 0) problems.push({ item: "Invoice", message: "FBR marked this invoice invalid without saying why." });
  return problems;
}

export function parseFbrResponse(httpStatus: number, text: string): FbrOutcome {
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text.slice(0, 2000);
  }

  if (httpStatus === 401 || httpStatus === 403) {
    return { kind: "unauthorized", message: "FBR did not accept the token. Paste a fresh one in Settings → FBR Digital Invoicing.", body };
  }
  if (httpStatus >= 500 || httpStatus === 408 || httpStatus === 429) {
    return { kind: "retry", message: `FBR answered ${httpStatus}. Ledgerly will try again.`, body };
  }
  if (!isObject(body)) {
    return httpStatus >= 200 && httpStatus < 300
      ? { kind: "retry", message: "FBR sent an answer Ledgerly could not read. Ledgerly will try again.", body }
      : { kind: "invalid", statusCode: null, problems: [{ item: "Invoice", message: `FBR refused the request (${httpStatus}).` }], body };
  }

  const vr = pick(body, "validationResponse");
  if (isObject(vr)) {
    const statusCode = str(pick(vr, "statusCode"));
    if (statusCode === "00") {
      return { kind: "valid", invoiceNumber: str(pick(body, "invoiceNumber")), dated: str(pick(body, "dated")), statusCode, body };
    }
    return { kind: "invalid", statusCode, problems: problemsFrom(vr), body };
  }

  if (httpStatus >= 400) return { kind: "invalid", statusCode: null, problems: problemsFrom(body), body };
  return { kind: "retry", message: "FBR's answer had no validation result. Ledgerly will try again.", body };
}

/** Delay before the next try after `attempts` failed tries (1 → 1 s, 2 → 5 s … then 10 min). */
export function retryDelayMs(attempts: number): number {
  const i = Math.max(0, Math.min(attempts - 1, FBR_RETRY_DELAYS_MS.length - 1));
  return FBR_RETRY_DELAYS_MS[i]!;
}
