# Mailbox Draft API — Required Configuration

**Status:** code complete, blocked on external credentials
**Scope:** branded-body drafts via Gmail API / Microsoft Graph
**Reference:** [`docs/mailbox-drafts.md`](../docs/mailbox-drafts.md)

The Share dialog can already create a draft whose body is the exact branded email
from the preview. The code paths are finished and tested; nothing works in a live
environment until the items below exist. This document is the checklist to make
the integration live.

---

## 1. Environment variables

Set these in the deployment environment (Vercel → Project → Settings → Environment
Variables, or the local `.env`). All are server-only except none — do not expose
them with `NEXT_PUBLIC_`.

### 1.1 Token encryption (required)

```bash
# 32 bytes, base64 or 64 hex characters. Encrypts stored OAuth tokens.
# Generate one: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
MAILBOX_TOKEN_SECRET=
```

- Missing or not 32 bytes → the draft endpoint reports **not connected**, and the
  connect flow cannot store tokens.
- Rotating it invalidates every stored connection: advisors must reconnect.

### 1.2 Google / Gmail

```bash
# Falls back to GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET when the dedicated pair is unset.
GOOGLE_MAIL_CLIENT_ID=
GOOGLE_MAIL_CLIENT_SECRET=
```

The existing login Google app can be reused, but the **mail** OAuth client must
have the redirect URI below registered. A separate client is cleaner because the
login client should not carry a mail scope.

### 1.3 Microsoft / Outlook

```bash
MICROSOFT_MAIL_CLIENT_ID=
MICROSOFT_MAIL_CLIENT_SECRET=
MICROSOFT_MAIL_TENANT=common   # "common" = work + personal; a tenant id restricts to one org
```

There is currently no Microsoft *login* provider, so this is a new Azure app
registration dedicated to draft creation.

---

## 2. Redirect URIs

Register the exact callback for each provider, using the same origin that serves
the dashboard and the meetings page:

```
https://<app-origin>/api/mailbox/callback/google
https://<app-origin>/api/mailbox/callback/microsoft
```

Local development may additionally register:

```
http://localhost:3000/api/mailbox/callback/google
http://localhost:3000/api/mailbox/callback/microsoft
```

The code derives the redirect URI from the **request origin** at connect time
([`mailboxRedirectUri()`](../lib/mailbox/providers.ts)). If the app is reached
through a proxy/host that differs from the origin registered at the provider, the
consent step fails with `redirect_uri_mismatch` — check `NEXT_PUBLIC_APP_URL` /
the deployed host.

---

## 3. Google Cloud console

1. **Enable the Gmail API** for the project that owns the OAuth client.
2. **OAuth consent screen**
   - User type: Internal (Workspace) or External.
   - Add scope: `https://www.googleapis.com/auth/gmail.compose`.
   - `openid` and `email` are added automatically by the flow.
3. **Test users** — while the app is in *Testing*, add every advisor's Google
   address. Otherwise they get `access_denied`.
4. **Verification** — `gmail.compose` is a restricted scope. Public availability
   requires Google's OAuth verification (privacy policy, scope justification,
   demo video). Plan for this before onboarding clients.

What the scope allows: create/read draft messages only. It does **not** allow
reading the inbox or sending mail, and the app never sends.

---

## 4. Microsoft Entra (Azure) app registration

1. **App registrations → New registration**
   - Supported account types: whichever the client needs (single tenant or
     multitenant + personal).
2. **Authentication → Add a platform → Web**
   - Redirect URI: `https://<app-origin>/api/mailbox/callback/microsoft`.
3. **Certificates & secrets → New client secret** → copy the value into
   `MICROSOFT_MAIL_CLIENT_SECRET` (it is shown once).
4. **API permissions → Microsoft Graph → Delegated permissions**
   - `openid`
   - `email`
   - `offline_access` (needed for refresh tokens)
   - `Mail.ReadWrite` (draft create)
5. **Grant admin consent** if the tenant requires it; otherwise each advisor
   consents on first connect.
6. If the client restricts app creation, an Exchange Online / Graph application
   access policy may also need to allow `Mail.ReadWrite`.

---

## 5. Database

The feature adds one table. Apply the migration and regenerate the client:

```bash
npx prisma migrate deploy    # applies 20261208130000_add_mailbox_connections
npx prisma generate
```

- **Vercel:** `pnpm build` already runs `prisma migrate deploy && next build`, and
  `postinstall` runs `prisma generate`, so a normal deploy is enough.
- **Windows local:** `prisma generate` fails with
  `EPERM … query_engine-windows.dll.node` while a dev server holds the engine.
  Stop `next dev` (and any other Node process using the project) and rerun.
- The application code types the new delegate locally, so `tsc` passes even
  before generate; runtime still needs the generated client.

Verify the table exists:

```sql
SELECT column_name, data_type
FROM information_schema.columns
WHERE table_name = 'MailboxConnection';
```

Expected columns: `id, userId, provider, email, accessToken, refreshToken,
expiresAt, scope, createdAt, updatedAt`, with a unique index on
`(userId, provider)`.

---

## 6. What "live" looks like

1. Open a meeting → **Share**.
2. Footer shows **Connect Gmail** / **Connect Outlook**.
3. Clicking one opens the provider consent screen (Gmail or Microsoft).
4. On return the meetings page shows "Gmail connected" (or the failure reason).
5. Reopen Share → the button becomes **Create draft in Gmail / Outlook**.
6. Clicking it creates a draft whose body is the branded email, and opens the
   provider's draft view.

Failure codes surfaced on return (`/communications/meetings?mailbox_error=…`):

| Code | Meaning | Fix |
| --- | --- | --- |
| `provider_unavailable` | client id/secret missing or crypto secret missing | section 1 |
| `consent_denied` | advisor cancelled the consent screen | retry |
| `missing_code` | provider returned without a code | retry; check redirect URI |
| `state_mismatch` | cookie expired or a different tab started the flow | retry in one tab |
| `exchange_failed` | client secret wrong / redirect URI mismatch / API not enabled | sections 2–4 |
| `email_unavailable` | profile lookup blocked (Graph `User.Read` or Gmail userinfo) | check scopes/consent |

---

## 7. Security checklist

- [ ] `MAILBOX_TOKEN_SECRET` set and backed up in the secret manager.
- [ ] Only compose/draft scopes granted; no `gmail.send`, no `Mail.Send`.
- [ ] Redirect URIs are HTTPS in production, no wildcards.
- [ ] Disconnect path tested (`DELETE /api/mailbox/[provider]`) and provider-side
      revoke documented for advisors.
- [ ] Secrets are not present in client bundles (`NEXT_PUBLIC_` prefix must not be
      used for any of them).

---

## 8. Code map

| Concern | File |
| --- | --- |
| Provider endpoints/scopes | [`lib/mailbox/providers.ts`](../lib/mailbox/providers.ts) |
| Token encryption | [`lib/mailbox/crypto.ts`](../lib/mailbox/crypto.ts) |
| Connection store + refresh | [`lib/mailbox/store.server.ts`](../lib/mailbox/store.server.ts) |
| MIME + Gmail/Graph draft call | [`lib/mailbox/drafts.server.ts`](../lib/mailbox/drafts.server.ts) |
| Start OAuth | [`app/api/mailbox/connect/[provider]/route.ts`](../app/api/mailbox/connect/[provider]/route.ts) |
| OAuth callback | [`app/api/mailbox/callback/[provider]/route.ts`](../app/api/mailbox/callback/[provider]/route.ts) |
| Connection status | [`app/api/mailbox/status/route.ts`](../app/api/mailbox/status/route.ts) |
| Disconnect | [`app/api/mailbox/[provider]/route.ts`](../app/api/mailbox/[provider]/route.ts) |
| Create draft | [`app/api/meetings/[id]/share/draft/route.ts`](../app/api/meetings/[id]/share/draft/route.ts) |
| Dialog UI | [`components/share/share-meeting-dialog.tsx`](../components/share/share-meeting-dialog.tsx) |
| Prisma model | [`prisma/schema.prisma`](../prisma/schema.prisma) (`MailboxConnection`) |
| Migration | [`prisma/migrations/20261208130000_add_mailbox_connections/migration.sql`](../prisma/migrations/20261208130000_add_mailbox_connections/migration.sql) |

---

## 9. Interim behaviour while unconfigured

Nothing breaks: without credentials the footer shows only the existing fallbacks.

- **Copy for Email / Plain text / Calendar** — clipboard only, no setup required.
- **Plain draft: Outlook / Gmail** — the `mailto:`/compose deep link with a text
  summary plus the designed email copied to the clipboard (Ctrl+A, Ctrl+V).
