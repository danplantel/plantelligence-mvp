/**
 * Mail-provider definitions for the branded-draft integration.
 *
 * These are NOT the login providers. The app signs advisors in with credentials
 * (or Google login); creating a draft in their mailbox is a separate, narrow
 * OAuth grant held per advisor in `MailboxConnection`.
 *
 * Server-only when the token helpers are used.
 */

export type MailboxProviderId = "google" | "microsoft";

export interface MailboxProviderConfig {
  id: MailboxProviderId;
  label: string;
  clientId: string;
  clientSecret: string;
  authorizeUrl: string;
  tokenUrl: string;
  scopes: string[];
  /** Extra query params on the authorize request (offline access, consent…). */
  extraAuthParams: Record<string, string>;
}

function googleConfig(): MailboxProviderConfig {
  return {
    id: "google",
    label: "Gmail",
    clientId: process.env.GOOGLE_MAIL_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || "",
    clientSecret:
      process.env.GOOGLE_MAIL_CLIENT_SECRET ||
      process.env.GOOGLE_CLIENT_SECRET ||
      "",
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    scopes: [
      "openid",
      "email",
      "https://www.googleapis.com/auth/gmail.compose",
    ],
    extraAuthParams: {
      access_type: "offline",
      prompt: "consent",
      include_granted_scopes: "true",
    },
  };
}

function microsoftConfig(): MailboxProviderConfig {
  const tenant = process.env.MICROSOFT_MAIL_TENANT || "common";
  return {
    id: "microsoft",
    label: "Outlook",
    clientId:
      process.env.MICROSOFT_MAIL_CLIENT_ID ||
      process.env.MICROSOFT_CLIENT_ID ||
      "",
    clientSecret:
      process.env.MICROSOFT_MAIL_CLIENT_SECRET ||
      process.env.MICROSOFT_CLIENT_SECRET ||
      "",
    authorizeUrl: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize`,
    tokenUrl: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`,
    scopes: [
      "openid",
      "email",
      "offline_access",
      "https://graph.microsoft.com/Mail.ReadWrite",
    ],
    extraAuthParams: {
      prompt: "consent",
      response_mode: "query",
    },
  };
}

export function getMailboxProvider(
  id: string | null | undefined,
): MailboxProviderConfig | null {
  if (id === "google") return googleConfig();
  if (id === "microsoft") return microsoftConfig();
  return null;
}

export function isMailboxProviderConfigured(
  config: MailboxProviderConfig | null,
): boolean {
  return Boolean(config && config.clientId && config.clientSecret);
}

export function mailboxRedirectUri(
  provider: MailboxProviderId,
  origin: string,
): string {
  return `${origin.replace(/\/$/, "")}/api/mailbox/callback/${provider}`;
}

/** Same-origin path only, so the OAuth return cannot become an open redirect. */
export function safeReturnTo(value: string | null | undefined): string {
  const fallback = "/communications/meetings";
  const candidate = (value || "").trim();
  if (!candidate.startsWith("/") || candidate.startsWith("//")) return fallback;
  return candidate;
}

export interface MailboxTokenResponse {
  accessToken: string;
  refreshToken?: string;
  expiresAt: Date;
  scope?: string;
}

function toTokenResponse(payload: {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
}): MailboxTokenResponse | null {
  if (!payload.access_token) return null;
  const expiresIn = Number(payload.expires_in) || 3600;
  return {
    accessToken: payload.access_token,
    ...(payload.refresh_token ? { refreshToken: payload.refresh_token } : {}),
    expiresAt: new Date(Date.now() + expiresIn * 1000),
    ...(payload.scope ? { scope: payload.scope } : {}),
  };
}

/** Exchange an authorization code for tokens. */
export async function exchangeMailboxCode(
  config: MailboxProviderConfig,
  input: { code: string; redirectUri: string },
): Promise<MailboxTokenResponse | null> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: input.code,
    redirect_uri: input.redirectUri,
    client_id: config.clientId,
    client_secret: config.clientSecret,
  });

  const response = await fetch(config.tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!response.ok) {
    console.error(
      `[mailbox] ${config.id} code exchange failed:`,
      response.status,
      await response.text().catch(() => ""),
    );
    return null;
  }
  return toTokenResponse(await response.json());
}

/** Refresh an expired access token. */
export async function refreshMailboxToken(
  config: MailboxProviderConfig,
  refreshToken: string,
): Promise<MailboxTokenResponse | null> {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: config.clientId,
    client_secret: config.clientSecret,
  });

  const response = await fetch(config.tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!response.ok) {
    console.error(
      `[mailbox] ${config.id} refresh failed:`,
      response.status,
      await response.text().catch(() => ""),
    );
    return null;
  }
  return toTokenResponse(await response.json());
}

/** The mailbox address the provider associates with this token. */
export async function fetchMailboxEmail(
  provider: MailboxProviderId,
  accessToken: string,
): Promise<string | null> {
  try {
    if (provider === "google") {
      const response = await fetch(
        "https://www.googleapis.com/oauth2/v3/userinfo",
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      if (!response.ok) return null;
      const payload = (await response.json()) as { email?: string };
      return payload.email?.trim() || null;
    }

    const response = await fetch(
      "https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName",
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (!response.ok) return null;
    const payload = (await response.json()) as {
      mail?: string;
      userPrincipalName?: string;
    };
    return (payload.mail || payload.userPrincipalName || "").trim() || null;
  } catch (error) {
    console.error(`[mailbox] ${provider} profile lookup failed:`, error);
    return null;
  }
}
