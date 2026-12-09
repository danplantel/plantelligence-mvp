import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  decryptToken,
  encryptToken,
  isMailboxCryptoConfigured,
} from "../crypto";

describe("mailbox token crypto", () => {
  const previous = process.env.MAILBOX_TOKEN_SECRET;

  beforeEach(() => {
    process.env.MAILBOX_TOKEN_SECRET = "a".repeat(64);
  });

  afterEach(() => {
    if (previous === undefined) delete process.env.MAILBOX_TOKEN_SECRET;
    else process.env.MAILBOX_TOKEN_SECRET = previous;
  });

  it("round-trips a token without storing it in plaintext", () => {
    const envelope = encryptToken("ya29.secret-token");
    expect(envelope.startsWith("v1.")).toBe(true);
    expect(envelope).not.toContain("ya29.secret-token");
    expect(decryptToken(envelope)).toBe("ya29.secret-token");
  });

  it("produces a different envelope each time", () => {
    expect(encryptToken("same")).not.toBe(encryptToken("same"));
  });

  it("refuses a tampered envelope instead of returning garbage", () => {
    const envelope = encryptToken("token");
    const parts = envelope.split(".");
    // Tamper with the FIRST payload character: every bit of it is significant.
    // The trailing character can carry unused base64 padding bits, so flipping
    // it sometimes decoded to the same bytes and the "tamper" was a no-op.
    const first = parts[3].slice(0, 1);
    parts[3] = `${first === "A" ? "B" : "A"}${parts[3].slice(1)}`;
    expect(() => decryptToken(parts.join("."))).toThrow();
  });

  it("rejects a secret that is not 32 bytes", () => {
    delete process.env.MAILBOX_TOKEN_SECRET;
    expect(isMailboxCryptoConfigured()).toBe(false);
    expect(() => encryptToken("x")).toThrow(/MAILBOX_TOKEN_SECRET/);

    process.env.MAILBOX_TOKEN_SECRET = "short";
    expect(isMailboxCryptoConfigured()).toBe(false);
  });
});
