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

/**
 * The mailbox this advisor has connected — at most ONE.
 *
 * One mailbox at a time is the product rule: the advisor picks a single
 * provider, and every "Send on …" action names it. `saveMailboxConnection`
 * deletes the other provider's row, so a clean database only ever holds one;
 * this read-side guard keeps an account that connected both before the rule
 * existed consistent too — the NEWEST connection is the one reported, instead
 * of handing the UI a pair of mailboxes it would have to guess between.
 */
export async function listMailboxConnections(
  userId: string,
): Promise<ConnectedMailbox[]> {
  const rows = await mailbox.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: { provider: true, email: true },
  });
  return rows
    .map((row) => ({
      provider: row.provider as MailboxProviderId,
      email: row.email,
    }))
    .filter(
      (row) => row.provider === "google" || row.provider === "microsoft",
    )
    .slice(0, 1);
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

  // ONE mailbox per advisor. Writing this provider's tokens replaces whichever
  // other mailbox was connected, so the database can never hold both: the next
  // read reports the mailbox that was just granted, and every send action names
  // it. Deleting AFTER the upsert means a failed write leaves the previous
  // connection intact rather than dropping the advisor to none.
  const otherProvider: MailboxProviderId =
    input.provider === "google" ? "microsoft" : "google";
  await mailbox.deleteMany({ where: { userId: input.userId, provider: otherProvider } });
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
