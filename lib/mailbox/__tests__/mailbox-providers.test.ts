import { describe, expect, it } from "vitest";

import {
  getMailboxProvider,
  mailboxRedirectUri,
  safeReturnTo,
} from "../providers";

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
