import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth-options";
import { isMailboxCryptoConfigured } from "@/lib/mailbox/crypto";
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
  /** Where the connect flow was started — Settings or the meetings page. */
  const returnFromCookie = () =>
    safeReturnTo(
      (request.cookies.get("mailbox_oauth_state")?.value || "").split("|")[2],
    );
  const fail = (code: string) => {
    // The redirect itself carries the code, but the terminal is where an advisor
    // (or whoever deploys this) looks first. One line per failure, always.
    console.warn(`[mailbox] callback failed: ${params.provider} → ${code}`);
    // Failures return to the page that started the grant too, naming the provider
    // so that page can show the error under the right toggle instead of a toast.
    const destination = new URL(returnFromCookie(), origin);
    destination.searchParams.set("mailbox_error", code);
    destination.searchParams.set("mailbox_provider", params.provider);
    return NextResponse.redirect(destination);
  };

  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.redirect(new URL("/signin", origin));
  }

  const provider = getMailboxProvider(params.provider);
  if (!provider || !isMailboxProviderConfigured(provider)) {
    return fail("provider_unavailable");
  }
  // Encrypting the tokens needs `MAILBOX_TOKEN_SECRET`. Check it BEFORE the code
  // exchange: otherwise the grant is consumed and the advisor gets a 500 page
  // with a stack trace instead of a toast naming what the deployment is missing.
  if (!isMailboxCryptoConfigured()) {
    return fail("token_storage_unconfigured");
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

  const email = await fetchMailboxEmail(
    provider.id,
    tokens.accessToken,
    tokens.idToken,
  );
  if (!email) return fail("email_unavailable");

  try {
    await saveMailboxConnection({
      userId: session.user.id,
      provider: provider.id,
      tokens,
      email,
    });
  } catch (error) {
    // A storage failure must not become an unhandled 500 either; the consent was
    // already granted, so the advisor can simply try Connect again.
    console.error("[mailbox] saving the connection failed:", error);
    return fail("save_failed");
  }

  const destination = new URL(safeReturnTo(returnTo), origin);
  destination.searchParams.set("mailbox", provider.id);
  destination.searchParams.set("mailbox_provider", provider.id);
  const response = NextResponse.redirect(destination);
  response.cookies.set("mailbox_oauth_state", "", {
    path: "/api/mailbox",
    maxAge: 0,
  });
  return response;
}
