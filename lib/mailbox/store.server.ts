import prisma from "@/lib/prisma";

import { decryptToken, encryptToken } from "./crypto";
import {
  fetchMailboxEmail,
  getMailboxProvider,
  refreshMailboxToken,
  type MailboxProviderId,
  type MailboxTokenResponse,
} from "./providers";

/**
 * Local delegate types.
 *
 * `prisma generate` cannot be run in every environment (a running dev server can
 * hold the engine DLL on Windows), while the deployed build runs
 * `prisma migrate deploy` + `postinstall` generate. Declaring the delegate's
 * narrow shape here keeps type-checking honest without depending on a freshly
 * generated client.
 */
interface MailboxRow {
  provider: string;
  email: string;
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date;
}

interface MailboxDelegate {
  findMany(args: {
    where: { userId: string };
    orderBy?: { createdAt: "asc" | "desc" };
    select?: { provider: true; email: true };
  }): Promise<Pick<MailboxRow, "provider" | "email">[]>;
  findUnique(args: {
    where: { userId_provider: { userId: string; provider: string } };
  }): Promise<MailboxRow | null>;
  upsert(args: {
    where: { userId_provider: { userId: string; provider: string } };
    create: {
      userId: string;
      provider: string;
      email: string;
      accessToken: string;
      refreshToken: string | null;
      expiresAt: Date;
      scope: string | null;
    };
    update: {
      email: string;
      accessToken: string;
      refreshToken?: string;
      expiresAt: Date;
      scope: string | null;
    };
  }): Promise<unknown>;
  deleteMany(args: {
    where: { userId: string; provider: string };
  }): Promise<unknown>;
}

const mailbox = (prisma as unknown as { mailboxConnection: MailboxDelegate })
  .mailboxConnection;

export interface ConnectedMailbox {
  provider: MailboxProviderId;
  email: string;
}

export async function listMailboxConnections(
  userId: string,
): Promise<ConnectedMailbox[]> {
  const rows = await mailbox.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
    select: { provider: true, email: true },
  });
  return rows
    .map((row) => ({
      provider: row.provider as MailboxProviderId,
      email: row.email,
    }))
    .filter(
      (row) => row.provider === "google" || row.provider === "microsoft",
    );
}

export async function saveMailboxConnection(input: {
  userId: string;
  provider: MailboxProviderId;
  tokens: MailboxTokenResponse;
  email: string;
}): Promise<void> {
  const accessToken = encryptToken(input.tokens.accessToken);
  const refreshToken = input.tokens.refreshToken
    ? encryptToken(input.tokens.refreshToken)
    : null;

  await mailbox.upsert({
    where: {
      userId_provider: {
        userId: input.userId,
        provider: input.provider,
      },
    },
    create: {
      userId: input.userId,
      provider: input.provider,
      email: input.email,
      accessToken,
      refreshToken,
      expiresAt: input.tokens.expiresAt,
      scope: input.tokens.scope ?? null,
    },
    update: {
      email: input.email,
      accessToken,
      // A refresh response may omit the refresh token; keep the stored one.
      ...(refreshToken ? { refreshToken } : {}),
      expiresAt: input.tokens.expiresAt,
      scope: input.tokens.scope ?? null,
    },
  });
}

export async function deleteMailboxConnection(
  userId: string,
  provider: MailboxProviderId,
): Promise<void> {
  await mailbox.deleteMany({ where: { userId, provider } });
}

/**
 * A usable access token for this advisor/mailbox, refreshed when close to
 * expiry. Returns null when there is no connection or the refresh fails (the
 * UI then asks the advisor to reconnect).
 */
export async function getMailboxAccessToken(
  userId: string,
  provider: MailboxProviderId,
): Promise<{ accessToken: string; email: string } | null> {
  try {
  const row = await mailbox.findUnique({
    where: { userId_provider: { userId, provider } },
  });
  if (!row) return null;

  if (row.expiresAt.getTime() > Date.now() + 60_000) {
    return { accessToken: decryptToken(row.accessToken), email: row.email };
  }

  if (!row.refreshToken) return null;
  const config = getMailboxProvider(provider);
  if (!config) return null;

  const refreshed = await refreshMailboxToken(
    config,
    decryptToken(row.refreshToken),
  );
  if (!refreshed) return null;

  const email =
    row.email ||
    (await fetchMailboxEmail(provider, refreshed.accessToken)) ||
    "";
  await saveMailboxConnection({ userId, provider, tokens: refreshed, email });
  return { accessToken: refreshed.accessToken, email };
  } catch (error) {
    // A missing/rotated MAILBOX_TOKEN_SECRET or a corrupt envelope must read as
    // "not connected", so the UI offers Connect again instead of a 500.
    console.error("[mailbox] access token unavailable:", error);
    return null;
  }
}
