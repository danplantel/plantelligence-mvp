# Branded Mail Drafts (Gmail API + Microsoft Graph)

## Why

A compose deep link (`mailto:`, Gmail `view=cm`, Outlook Web) accepts **plain text
only** — it cannot carry HTML. To open a draft whose body is already the branded
email from the Share dialog, the message must be created through the provider's
API:

| Provider | API | Scope |
| --- | --- | --- |
| Gmail | `POST /gmail/v1/users/me/drafts` (raw RFC 2822) | `gmail.compose` |
| Microsoft 365 | `POST /graph/v1.0/me/messages` (lands in Drafts) | `Mail.ReadWrite` |

The scope is draft composition **only**. No send permission is requested, and
the app never sends from the advisor's mailbox.

## Configuration

### 1. Environment

```bash
# 32 bytes, base64 or 64 hex chars — encrypts stored OAuth tokens.
# Generate with: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
MAILBOX_TOKEN_SECRET=

# Google (falls back to GOOGLE_CLIENT_ID/SECRET when the dedicated pair is unset)
GOOGLE_MAIL_CLIENT_ID=
GOOGLE_MAIL_CLIENT_SECRET=

# Microsoft (tenant "common" covers work + personal accounts)
MICROSOFT_MAIL_CLIENT_ID=
MICROSOFT_MAIL_CLIENT_SECRET=
MICROSOFT_MAIL_TENANT=common
```

### 2. Redirect URIs

Register these on each provider, using the app origin (the same origin that serves
the dashboard):

```
https://<app-origin>/api/mailbox/callback/google
https://<app-origin>/api/mailbox/callback/microsoft
```

### 3. Google Cloud

1. Enable the **Gmail API**.
2. OAuth consent screen → add scope
   `https://www.googleapis.com/auth/gmail.compose`.
3. While the app is in **Testing**, add each advisor's Google address as a test
   user. `gmail.compose` is a restricted scope, so public availability needs
   Google verification.

### 4. Azure / Microsoft Entra

1. App registration → **Web** platform, add the Microsoft redirect URI.
2. API permissions → Microsoft Graph → **Delegated**:
   `Mail.ReadWrite`, `offline_access`, `openid`, `email`.
3. Grant admin consent if the tenant requires it.

### 5. Database

```bash
npx prisma migrate deploy   # applies 20261208130000_add_mailbox_connections
npx prisma generate
```

On Windows the generate step fails with `EPERM … query_engine-windows.dll.node`
while a dev server holds the engine; stop the server first.

## How it works

1. Share dialog → footer → **Connect Gmail / Connect Outlook**.
2. `GET /api/mailbox/connect/[provider]` redirects to the provider with
   `state` bound to an httpOnly cookie and `access_type=offline` (Google) /
   `offline_access` (Microsoft).
3. `GET /api/mailbox/callback/[provider]` verifies the state, exchanges the code,
   looks up the mailbox address, encrypts the tokens with AES-256-GCM and stores
   one row per `(userId, provider)` in `MailboxConnection`.
4. Once connected, the dialog shows **Create draft in Gmail / Outlook**:
   `POST /api/meetings/[id]/share/draft` builds the branded email format and calls
   the provider API.
   - Gmail: raw MIME (`multipart/alternative` with text + HTML) → `drafts.create`,
     then the draft itself opens (see *Deep links* below).
   - Microsoft: Graph message with `body.contentType = "HTML"` → the returned
     `webLink` opens the draft.
5. Access tokens auto-refresh ~1 minute before expiry; a failed refresh returns
   "connect again", and the UI falls back to Connect.

## Deep links

Bare `https://mail.google.com/mail/u/0/#drafts` lands on the **drafts list**, so
the advisor still has to find the draft. `gmailDraftOpenUrl()` in
`lib/mailbox/drafts.server.ts` builds a URL that selects the draft:

```
https://mail.google.com/mail/?authuser=<mailbox>#drafts/<threadId>
```

Three Gmail details matter, and each one produced a wrong screen before it was
understood:

- The account is chosen with `?authuser=<address>`, **not** with a path segment.
  `/mail/u/<address>/` is not a valid selector — the `u/` slot only accepts an
  index (`u/0`, `u/1`, …) and an address there answers
  *"Temporary Error (404) — your account is temporarily unavailable"*.
  `authuser` also degrades gracefully: an address that is not signed in to this
  browser falls back to the default mailbox instead of erroring.
- `#drafts?compose=<id>` takes Gmail's **internal** compose id, which is not the
  id `drafts.create` returns. Passing the API draft id there opens a blank new
  message beside the real draft, so this parameter is not used at all.
- The **thread id** is the one identifier shared by the API and the web client
  (its hash routes accept API thread ids), so `#drafts/<threadId>` selects the
  draft and Gmail opens it for editing. `drafts.create` returns it at
  `message.threadId`; the draft route does not need to forward anything new.

`u/0` is used only when no mailbox address is known ("whichever account Gmail
has first") — the callback stores `connection.email` and the draft route forwards
it as `mailboxEmail`. With no thread id at all, the URL stops at the drafts list
rather than opening an empty compose window.

### Compose size (mini vs. full screen)

Gmail does not expose the compose-window size in the URL — unlike the classic
`?view=cm&fs=1` compose link, a draft deep link carries no size flag. Gmail
reopens whatever size the account used last, so an advisor who expands a draft
once (the ⤢ icon) gets every later draft from this app expanded too. The success
toast says exactly that, since it is the only lever available.

Microsoft's draft already carries its own `webLink`, so no URL is built there.

## What the UI shows

- **Connected** → *Create draft in Gmail/Outlook* (branded body included).
- **Not connected** → *Connect Gmail/Outlook* (one-time OAuth).
- **Provider not configured** (env missing) → the button is shown disabled, with a
  tooltip saying the app is not configured for that mailbox.
- The plain-draft links and the Copy options remain as fallbacks, unchanged.

## Security notes

- Tokens are encrypted at rest; rotating `MAILBOX_TOKEN_SECRET` invalidates all
  connections (advisors reconnect).
- The OAuth `state` is a random nonce in an httpOnly, same-site cookie, and
  `returnTo` is restricted to same-origin paths.
- Only compose/draft scopes are requested — no read, send, or mailbox-wide access.
- Disconnect with `DELETE /api/mailbox/[provider]` (removes the stored row); the
  app should also be revoked from the provider's account permissions page.

## Verification

`node scripts/tests/run-meetings-tests.mjs` covers:

- token envelope round-trip, tamper rejection, key-length validation;
- MIME construction (headers, encoded subject, multipart alternative, plain-only,
  base64url raw) and the Graph message mapping;
- the Gmail draft deep link (account-addressed, escaped alias, `u/0` fallback);
- provider scopes, redirect URI and same-origin `returnTo` guard.
