import crypto from "node:crypto";

/**
 * AES-256-GCM envelope for mailbox OAuth tokens.
 *
 * Tokens grant draft-write access to an advisor's mailbox, so they must never be
 * stored in plaintext. `MAILBOX_TOKEN_SECRET` must be 32 bytes, given either as
 * 64 hex characters or base64. Rotating it invalidates existing connections,
 * which then have to be reconnected.
 */

const ENVELOPE_VERSION = "v1";

function readKey(): Buffer | null {
  const raw = (process.env.MAILBOX_TOKEN_SECRET || "").trim();
  if (!raw) return null;
  const key = /^[0-9a-fA-F]{64}$/.test(raw)
    ? Buffer.from(raw, "hex")
    : Buffer.from(raw, "base64");
  return key.length === 32 ? key : null;
}

export function isMailboxCryptoConfigured(): boolean {
  return readKey() !== null;
}

function requireKey(): Buffer {
  const key = readKey();
  if (!key) {
    throw new Error(
      "MAILBOX_TOKEN_SECRET must be a 32-byte key (64 hex chars or base64)",
    );
  }
  return key;
}

function toBytes(value: Buffer): Uint8Array {
  return Uint8Array.from(value);
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export function encryptToken(plaintext: string): string {
  const key = requireKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", toBytes(key), toBytes(iv));
  const encrypted = concatBytes(
    cipher.update(plaintext, "utf8") as unknown as Uint8Array,
    cipher.final() as unknown as Uint8Array,
  );
  const tag = cipher.getAuthTag();
  return [
    ENVELOPE_VERSION,
    iv.toString("base64url"),
    tag.toString("base64url"),
    Buffer.from(encrypted).toString("base64url"),
  ].join(".");
}

export function decryptToken(envelope: string): string {
  const key = requireKey();
  const [version, ivPart, tagPart, dataPart] = (envelope || "").split(".");
  if (version !== ENVELOPE_VERSION || !ivPart || !tagPart || !dataPart) {
    throw new Error("Unsupported mailbox token envelope");
  }

  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    toBytes(key),
    toBytes(Buffer.from(ivPart, "base64url")),
  );
  decipher.setAuthTag(toBytes(Buffer.from(tagPart, "base64url")));
  const decrypted = concatBytes(
    decipher.update(
      toBytes(Buffer.from(dataPart, "base64url")),
    ) as unknown as Uint8Array,
    decipher.final() as unknown as Uint8Array,
  );
  return new TextDecoder().decode(decrypted);
}
