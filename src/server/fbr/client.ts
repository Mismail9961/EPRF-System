import "server-only";

import { createHash, createHmac } from "node:crypto";

import { FBR_ENDPOINTS, FBR_GATEWAY, FBR_TIMEOUT_MS, type FbrEnvironmentName } from "@/lib/fbr/constants";
import { type FbrOutcome, parseFbrResponse } from "@/lib/fbr/response";

/**
 * The only code that talks to PRAL. PRAL accepts calls only from IP
 * addresses the business whitelisted in IRIS, and Vercel functions leave
 * from changing addresses (guide §6.3), so a call goes either straight to
 * gw.fbr.gov.pk (a host with static IPs, or Vercel Static IPs) or through
 * the small relay in `relay/fbr-relay.mjs` on a VPS with a fixed IP, when
 * FBR_RELAY_URL is set. The relay is called with an HMAC-signed request.
 *
 * Tokens travel only in the Authorization header (direct) or the signed
 * envelope over HTTPS (relay). Nothing here logs them.
 */

export interface FbrHttpResult {
  /** 0 when FBR (or the relay) could not be reached at all. */
  status: number;
  text: string;
  durationMs: number;
  /** Why the call failed to arrive, when status is 0. */
  networkError?: string;
}

export interface FbrDeps {
  fetch: typeof fetch;
  env: NodeJS.ProcessEnv;
  now: () => number;
}

const defaultDeps = (): FbrDeps => ({ fetch: globalThis.fetch.bind(globalThis), env: process.env, now: Date.now });

export function signRelayRequest(secret: string, timestamp: string, body: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}

export const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

export async function fbrHttp(
  request: { method: "GET" | "POST"; url: string; token: string; body?: string },
  deps: FbrDeps = defaultDeps(),
): Promise<FbrHttpResult> {
  if (!request.url.startsWith(`${FBR_GATEWAY}/`)) throw new Error("FBR calls go to the PRAL gateway only.");
  const started = deps.now();
  const relay = deps.env.FBR_RELAY_URL?.trim();
  try {
    if (relay) {
      const secret = deps.env.FBR_RELAY_SECRET?.trim();
      if (!secret) return { status: 0, text: "", durationMs: 0, networkError: "FBR_RELAY_URL is set but FBR_RELAY_SECRET is not." };
      const envelope = JSON.stringify({ method: request.method, url: request.url, token: request.token, body: request.body ?? null });
      const timestamp = String(Math.floor(deps.now() / 1000));
      const res = await deps.fetch(`${relay.replace(/\/$/, "")}/forward`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Ledgerly-Timestamp": timestamp, "X-Ledgerly-Signature": signRelayRequest(secret, timestamp, envelope) },
        body: envelope,
        signal: AbortSignal.timeout(FBR_TIMEOUT_MS + 5_000),
        cache: "no-store",
      });
      const text = await res.text();
      if (!res.ok) return { status: 0, text: "", durationMs: deps.now() - started, networkError: `The FBR relay answered ${res.status}: ${text.slice(0, 200)}` };
      const parsed = JSON.parse(text) as { status?: unknown; body?: unknown };
      if (typeof parsed.status !== "number") return { status: 0, text: "", durationMs: deps.now() - started, networkError: parsed.body ? String(parsed.body).slice(0, 200) : "The FBR relay could not reach FBR." };
      return { status: parsed.status, text: typeof parsed.body === "string" ? parsed.body : "", durationMs: deps.now() - started };
    }

    const res = await deps.fetch(request.url, {
      method: request.method,
      headers: { Authorization: `Bearer ${request.token}`, Accept: "application/json", ...(request.body ? { "Content-Type": "application/json" } : {}) },
      body: request.body,
      signal: AbortSignal.timeout(FBR_TIMEOUT_MS),
      cache: "no-store",
    });
    return { status: res.status, text: await res.text(), durationMs: deps.now() - started };
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return { status: 0, text: "", durationMs: deps.now() - started, networkError: timedOut ? "FBR did not answer in time." : `Could not reach FBR: ${error instanceof Error ? error.message : String(error)}` };
  }
}

/** Validate or post one invoice. A network failure is a "retry" outcome, never a thrown error. */
export async function sendInvoice(
  kind: "validate" | "post",
  environment: FbrEnvironmentName,
  token: string,
  body: string,
  deps?: FbrDeps,
): Promise<{ http: FbrHttpResult; outcome: FbrOutcome; url: string }> {
  const url = FBR_ENDPOINTS[environment][kind];
  const http = await fbrHttp({ method: "POST", url, token, body }, deps);
  const outcome: FbrOutcome = http.status === 0 ? { kind: "retry", message: `${http.networkError ?? "Could not reach FBR."} Ledgerly will try again.`, body: null } : parseFbrResponse(http.status, http.text);
  return { http, outcome, url };
}

/** A GET or POST to a reference / registration endpoint, read as JSON. */
export async function fbrJson(
  request: { method: "GET" | "POST"; url: string; token: string; body?: string },
  deps?: FbrDeps,
): Promise<{ http: FbrHttpResult; json: unknown; error: string | null }> {
  const http = await fbrHttp(request, deps);
  if (http.status === 0) return { http, json: null, error: http.networkError ?? "Could not reach FBR." };
  if (http.status === 401 || http.status === 403) return { http, json: null, error: "FBR did not accept the token. Paste a fresh one in Settings → FBR Digital Invoicing." };
  if (http.status >= 400) return { http, json: null, error: `FBR answered ${http.status}.` };
  try {
    return { http, json: JSON.parse(http.text), error: null };
  } catch {
    return { http, json: null, error: "FBR sent an answer Ledgerly could not read." };
  }
}
