import crypto from "node:crypto";

import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth-options";
import {
  getMailboxProvider,
  isMailboxProviderConfigured,
  mailboxRedirectUri,
  safeReturnTo,
} from "@/lib/mailbox/providers";
import { listMailboxConnections } from "@/lib/mailbox/store.server";

export const dynamic = "force-dynamic";

/**
 * GET /api/mailbox/connect/[provider]?returnTo=/communications/meetings
 *
 * Starts the narrow mail-compose OAuth grant for Gmail or Microsoft 365. The
 * state is bound to an httpOnly cookie so the callback can verify it.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: { provider: string } },
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    const signIn = new URL("/signin", request.url);
    signIn.searchParams.set(
      "callbackUrl",
      `${request.nextUrl.pathname}${request.nextUrl.search}`,
    );
    return NextResponse.redirect(signIn);
  }

  const provider = getMailboxProvider(params.provider);
  if (!provider) {
    return NextResponse.json({ error: "Unknown provider" }, { status: 404 });
  }
  if (!isMailboxProviderConfigured(provider)) {
    return NextResponse.json(
      {
        error: `${provider.label} mailbox integration is not configured on this deployment`,
      },
      { status: 503 },
    );
  }

  const origin = new URL(request.url).origin;

  // ONE mailbox at a time. The settings panel closes the other provider's
  // toggle, but a bookmark or a stale tab could still land here: refuse the
  // grant and say why under the toggle the advisor clicked, instead of quietly
  // replacing the mailbox their invitations are sent from.
  const otherProvider = provider.id === "google" ? "microsoft" : "google";
  const connections = await listMailboxConnections(session.user.id).catch(
    () => [],
  );
  if (connections.some((row) => row.provider === otherProvider)) {
    const destination = new URL(
      safeReturnTo(request.nextUrl.searchParams.get("returnTo")),
      origin,
    );
    destination.searchParams.set("mailbox_error", "another_provider_connected");
    destination.searchParams.set("mailbox_provider", provider.id);
    return NextResponse.redirect(destination);
  }

  const state = crypto.randomUUID();
  const redirectUri = mailboxRedirectUri(provider.id, origin);
  // One line, so a provider-side "redirect_uri is not valid" is one glance away
  // from the value this deployment actually sends.
  console.info(`[mailbox] ${provider.id} redirect_uri: ${redirectUri}`);
  const authorize = new URL(provider.authorizeUrl);
  authorize.searchParams.set("client_id", provider.clientId);
  authorize.searchParams.set("redirect_uri", redirectUri);
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("scope", provider.scopes.join(" "));
  authorize.searchParams.set("state", state);
  for (const [key, value] of Object.entries(provider.extraAuthParams)) {
    authorize.searchParams.set(key, value);
  }

  const response = NextResponse.redirect(authorize);
  response.cookies.set(
    "mailbox_oauth_state",
    [
      provider.id,
      state,
      safeReturnTo(request.nextUrl.searchParams.get("returnTo")),
    ].join("|"),
    {
      httpOnly: true,
      sameSite: "lax",
      path: "/api/mailbox",
      maxAge: 600,
      secure: process.env.NODE_ENV === "production",
    },
  );
  return response;
}
