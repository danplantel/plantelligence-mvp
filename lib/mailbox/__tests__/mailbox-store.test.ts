import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Mailbox storage — ONE connected mailbox per advisor.
 *
 * The rule is enforced where the rows are written (`saveMailboxConnection`
 * drops the other provider) and where they are read (`listMailboxConnections`
 * reports the newest only), so the UI and every send action can never have to
 * choose between two mailboxes.
 */

const mocks = vi.hoisted(() => ({
  prisma: {
    mailboxConnection: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      upsert: vi.fn(),
      deleteMany: vi.fn(),
    },
  },
}));

vi.mock("@/lib/prisma", () => ({ default: mocks.prisma }));
// The token envelope needs a 32-byte key in the environment; the store's
// bookkeeping is what this suite is about.
vi.mock("../crypto", () => ({
  encryptToken: (value: string) => `enc:${value}`,
  decryptToken: (value: string) => value.replace(/^enc:/, ""),
  isMailboxCryptoConfigured: () => true,
}));

import {
  listMailboxConnections,
  saveMailboxConnection,
} from "../store.server";

const tokens = {
  accessToken: "access-token",
  refreshToken: "refresh-token",
  expiresAt: new Date("2030-01-01T00:00:00Z"),
  scope: "mail.read mail.send",
};

describe("mailbox store — one mailbox per advisor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.prisma.mailboxConnection.findMany.mockResolvedValue([]);
    mocks.prisma.mailboxConnection.upsert.mockResolvedValue(undefined);
    mocks.prisma.mailboxConnection.deleteMany.mockResolvedValue(undefined);
  });

  it("reports only the newest connection when two are on file", async () => {
    mocks.prisma.mailboxConnection.findMany.mockResolvedValue([
      { provider: "google", email: "advisor@gmail.com" },
      { provider: "microsoft", email: "advisor@outlook.com" },
    ]);

    await expect(listMailboxConnections("user-1")).resolves.toEqual([
      { provider: "google", email: "advisor@gmail.com" },
    ]);
    // Newest first, so the one kept is the one most recently granted.
    expect(mocks.prisma.mailboxConnection.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { createdAt: "desc" } }),
    );
  });

  it("drops Outlook when Gmail is connected", async () => {
    await saveMailboxConnection({
      userId: "user-1",
      provider: "google",
      email: "advisor@gmail.com",
      tokens,
    });

    expect(mocks.prisma.mailboxConnection.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId_provider: { userId: "user-1", provider: "google" },
        },
      }),
    );
    expect(mocks.prisma.mailboxConnection.deleteMany).toHaveBeenCalledWith({
      where: { userId: "user-1", provider: "microsoft" },
    });
  });

  it("drops Gmail when Outlook is connected", async () => {
    await saveMailboxConnection({
      userId: "user-1",
      provider: "microsoft",
      email: "advisor@outlook.com",
      tokens,
    });

    expect(mocks.prisma.mailboxConnection.deleteMany).toHaveBeenCalledWith({
      where: { userId: "user-1", provider: "google" },
    });
  });

  it("keeps the previous mailbox when the write fails", async () => {
    mocks.prisma.mailboxConnection.upsert.mockRejectedValue(
      new Error("boom"),
    );

    await expect(
      saveMailboxConnection({
        userId: "user-1",
        provider: "google",
        email: "advisor@gmail.com",
        tokens,
      }),
    ).rejects.toThrow("boom");
    // The other provider is deleted only AFTER the new row lands, so a failed
    // connect never leaves the advisor with no mailbox at all.
    expect(mocks.prisma.mailboxConnection.deleteMany).not.toHaveBeenCalled();
  });
});
