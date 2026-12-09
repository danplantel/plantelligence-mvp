import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth-options";
import {
  exchangeMailboxCode,
  fetchMailboxEmail,
  getMailboxProvider,
  isMailboxProviderConfigured,
  mailboxRedirectUri,
  safeReturnTo,
} from "@/lib/mailbox/providers";
import { saveMailboxConnection } from "@/lib/mailbox/store.server";

export const dynamic = "force-dynamic";

/** GET /api/mailbox/callback/[provider] — exchanges the code and stores tokens. */
export async function GET(
  request: NextRequest,
  { params }: { params: { provider: string } },
) {
  const origin = new URL(request.url).origin;
  const fail = (code: string) =>
    NextResponse.redirect(
      new URL(`/communications/meetings?mailbox_error=${code}`, origin),
    );

  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.redirect(new URL("/signin", origin));
  }

  const provider = getMailboxProvider(params.provider);
  if (!provider || !isMailboxProviderConfigured(provider)) {
    return fail("provider_unavailable");
  }
  if (request.nextUrl.searchParams.get("error")) {
    return fail("consent_denied");
  }

  const code = request.nextUrl.searchParams.get("code") || "";
  const state = request.nextUrl.searchParams.get("state") || "";
  const cookie = request.cookies.get("mailbox_oauth_state")?.value || "";
  const [cookieProvider, cookieState, returnTo] = cookie.split("|");

  if (!code) return fail("missing_code");
  if (cookieProvider !== provider.id || !state || cookieState !== state) {
    return fail("state_mismatch");
  }

  const tokens = await exchangeMailboxCode(provider, {
    code,
    redirectUri: mailboxRedirectUri(provider.id, origin),
  });
  if (!tokens) return fail("exchange_failed");

  const email = await fetchMailboxEmail(provider.id, tokens.accessToken);
  if (!email) return fail("email_unavailable");

  await saveMailboxConnection({
    userId: session.user.id,
    provider: provider.id,
    tokens,
    email,
  });

  const destination = new URL(safeReturnTo(returnTo), origin);
  destination.searchParams.set("mailbox", provider.id);
  const response = NextResponse.redirect(destination);
  response.cookies.set("mailbox_oauth_state", "", {
    path: "/api/mailbox",
    maxAge: 0,
  });
  return response;
}
