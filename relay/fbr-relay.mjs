#!/usr/bin/env node
/**
 * Ledgerly FBR relay — run on a small VPS with a fixed IP (guide §6.3, option B).
 *
 * PRAL answers only whitelisted IP addresses, and Vercel functions call out
 * from changing ones. Ledgerly (with FBR_RELAY_URL and FBR_RELAY_SECRET set)
 * sends each FBR call here as an HMAC-signed envelope; this forwards it to
 * gw.fbr.gov.pk from the VPS's own address and returns FBR's answer as is.
 *
 *   FBR_RELAY_SECRET=<same as Ledgerly's> PORT=8787 node fbr-relay.mjs
 *
 * Put it behind HTTPS (Caddy or nginx with a certificate): tokens travel in
 * the envelope. No dependencies; Node 20 or later. Nothing is logged but the
 * time, the FBR path and the status.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";

const SECRET = process.env.FBR_RELAY_SECRET?.trim();
const PORT = Number(process.env.PORT || 8787);
const MAX_BODY = 2 * 1024 * 1024;
const MAX_SKEW_S = 300;
const TIMEOUT_MS = 20_000;

if (!SECRET || SECRET.length < 32) {
  console.error("Set FBR_RELAY_SECRET to at least 32 random characters (openssl rand -hex 32).");
  process.exit(1);
}

const send = (res, status, payload) => {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(payload));
};

function verify(timestamp, signature, body) {
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > MAX_SKEW_S) return false;
  const expected = Buffer.from(createHmac("sha256", SECRET).update(`${timestamp}.${body}`).digest("hex"));
  const given = Buffer.from(String(signature || ""));
  return given.length === expected.length && timingSafeEqual(given, expected);
}

createServer((req, res) => {
  if (req.method === "GET" && req.url === "/health") return send(res, 200, { ok: true });
  if (req.method !== "POST" || req.url !== "/forward") return send(res, 404, { error: "Not found." });

  const chunks = [];
  let size = 0;
  req.on("data", (c) => {
    size += c.length;
    if (size > MAX_BODY) req.destroy();
    else chunks.push(c);
  });
  req.on("end", async () => {
    const body = Buffer.concat(chunks).toString("utf8");
    if (!verify(req.headers["x-ledgerly-timestamp"], req.headers["x-ledgerly-signature"], body)) return send(res, 401, { error: "Bad signature." });

    let env;
    try {
      env = JSON.parse(body);
    } catch {
      return send(res, 400, { error: "Bad envelope." });
    }
    let url;
    try {
      url = new URL(env.url);
    } catch {
      return send(res, 400, { error: "Bad URL." });
    }
    if (url.protocol !== "https:" || url.hostname !== "gw.fbr.gov.pk") return send(res, 400, { error: "Only gw.fbr.gov.pk is relayed." });
    if (env.method !== "GET" && env.method !== "POST") return send(res, 400, { error: "Bad method." });
    if (typeof env.token !== "string" || env.token.length < 10) return send(res, 400, { error: "Missing token." });

    const started = Date.now();
    try {
      const r = await fetch(url, {
        method: env.method,
        headers: { Authorization: `Bearer ${env.token}`, Accept: "application/json", ...(env.body ? { "Content-Type": "application/json" } : {}) },
        body: env.method === "POST" && typeof env.body === "string" ? env.body : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const text = await r.text();
      console.log(new Date().toISOString(), url.pathname, r.status, `${Date.now() - started}ms`);
      send(res, 200, { status: r.status, body: text });
    } catch (error) {
      console.log(new Date().toISOString(), url.pathname, "unreachable", `${Date.now() - started}ms`);
      send(res, 200, { status: null, body: error instanceof Error ? error.message : "FBR unreachable" });
    }
  });
}).listen(PORT, () => console.log(`Ledgerly FBR relay listening on :${PORT}`));
