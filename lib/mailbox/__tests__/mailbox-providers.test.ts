import { describe, expect, it, vi } from "vitest";

import {
  decodeJwtPayload,
  getMailboxProvider,
  mailboxEmailFromIdToken,
  mailboxRedirectUri,
  safeReturnTo,
} from "../providers";

/** Build an unsigned JWT with the given payload (signature is not inspected). */
function jwt(payload: Record<string, unknown>): string {
  const part = (value: Record<string, unknown>) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "RS256", typ: "JWT" })}.${part(payload)}.signature`;
}

describe("getMailboxProvider", () => {
  it("requests only the compose scope for Gmail", () => {
    const google = getMailboxProvider("google");
    expect(google?.scopes).toContain(
      "https://www.googleapis.com/auth/gmail.compose",
    );
    expect(google?.extraAuthParams.access_type).toBe("offline");
  });

  it("requests offline mail read/write for Microsoft", () => {
    const microsoft = getMailboxProvider("microsoft");
    expect(microsoft?.scopes).toContain(
      "https://graph.microsoft.com/Mail.ReadWrite",
    );
    expect(microsoft?.scopes).toContain("offline_access");
  });

  it("rejects unknown providers", () => {
    expect(getMailboxProvider("yahoo")).toBeNull();
    expect(getMailboxProvider("")).toBeNull();
  });
});

describe("mailboxRedirectUri", () => {
  it("points at the provider callback on the requesting origin", () => {
    expect(mailboxRedirectUri("google", "https://app.example.com/")).toBe(
      "https://app.example.com/api/mailbox/callback/google",
    );
  });

  it("can be pinned to the origin registered with the provider", () => {
    // A deployment browsed on a `www.` alias still has to send the ONE callback
    // URL its app registration lists.
    vi.stubEnv("MAILBOX_REDIRECT_ORIGIN", "https://dev.plantel.pro/");
    try {
      expect(mailboxRedirectUri("microsoft", "https://www.dev.plantel.pro")).toBe(
        "https://dev.plantel.pro/api/mailbox/callback/microsoft",
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("safeReturnTo", () => {
  it("allows same-origin paths only", () => {
    expect(safeReturnTo("/communications/meetings?planId=1")).toBe(
      "/communications/meetings?planId=1",
    );
    expect(safeReturnTo("https://evil.example")).toBe("/communications/meetings");
    expect(safeReturnTo("//evil.example")).toBe("/communications/meetings");
    expect(safeReturnTo(null)).toBe("/communications/meetings");
  });
});

describe("decodeJwtPayload", () => {
  it("reads the payload of a well-formed token", () => {
    expect(decodeJwtPayload(jwt({ tid: "tenant-1" }))).toEqual({
      tid: "tenant-1",
    });
  });

  it("returns null for anything that is not a token", () => {
    expect(decodeJwtPayload(undefined)).toBeNull();
    expect(decodeJwtPayload("")).toBeNull();
    expect(decodeJwtPayload("not-a-jwt")).toBeNull();
    expect(decodeJwtPayload("header.%%%.signature")).toBeNull();
  });
});

describe("mailboxEmailFromIdToken", () => {
  it("prefers the email claim", () => {
    expect(
      mailboxEmailFromIdToken(
        jwt({ email: "advisor@outlook.com", preferred_username: "other@x.com" }),
      ),
    ).toBe("advisor@outlook.com");
  });

  it("falls back to the preferred username", () => {
    expect(
      mailboxEmailFromIdToken(jwt({ preferred_username: "advisor@contoso.com" })),
    ).toBe("advisor@contoso.com");
  });

  it("skips a guest UPN, which no mail client can open", () => {
    expect(
      mailboxEmailFromIdToken(
        jwt({
          preferred_username: "someone_gmail.com#EXT#@tenant.onmicrosoft.com",
          upn: "real@contoso.com",
        }),
      ),
    ).toBe("real@contoso.com");
  });

  it("takes the first address out of an array claim", () => {
    expect(
      mailboxEmailFromIdToken(jwt({ otherMails: ["a@x.com", "b@y.com"] })),
    ).toBe("a@x.com");
  });

  it("returns null when the token names no mailbox", () => {
    expect(mailboxEmailFromIdToken(jwt({ sub: "abc" }))).toBeNull();
    expect(mailboxEmailFromIdToken(null)).toBeNull();
    expect(mailboxEmailFromIdToken("garbage")).toBeNull();
  });
});
