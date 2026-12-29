import "server-only";

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

import { ValidationError } from "@/lib/errors";

/**
 * FBR tokens are bearer tokens valid for five years, so they are stored as
 * AES-256-GCM ciphertext under a key that lives outside the database
 * (FBR_TOKEN_KEY, 32 random bytes in base64). They are decrypted only on the
 * server, at the moment of a call to PRAL, and never sent to the browser.
 */

const PREFIX = "v1";

export function tokenKey(env: NodeJS.ProcessEnv = process.env): Buffer {
  const raw = env.FBR_TOKEN_KEY?.trim();
  if (!raw) throw new ValidationError("FBR tokens cannot be stored yet: the server has no FBR_TOKEN_KEY. Ask whoever runs Ledgerly to set it.");
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new ValidationError("The server's FBR_TOKEN_KEY must be 32 bytes in base64 (openssl rand -base64 32).");
  return key;
}

export function encryptToken(token: string, key: Buffer = tokenKey()): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return [PREFIX, iv.toString("base64"), cipher.getAuthTag().toString("base64"), data.toString("base64")].join(":");
}

export function decryptToken(stored: string, key: Buffer = tokenKey()): string {
  const [prefix, iv, tag, data] = stored.split(":");
  if (prefix !== PREFIX || !iv || !tag || !data) throw new ValidationError("The saved FBR token is unreadable. Paste it again in Settings → FBR Digital Invoicing.");
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64"));
    decipher.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8");
  } catch {
    throw new ValidationError("The saved FBR token could not be decrypted (was FBR_TOKEN_KEY changed?). Paste it again in Settings → FBR Digital Invoicing.");
  }
}
