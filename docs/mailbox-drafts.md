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

# Optional: pin the OAuth callback to the origin registered with the provider,
# for deployments browsed on a different host (a www alias, a proxy, a preview
# URL). Leave unset when the browsed origin is the registered one.
MAILBOX_REDIRECT_ORIGIN=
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

One multi-tenant registration is all that is needed — it creates drafts in each
advisor's own mailbox.

**0. Pin the portal to the right directory.** `https://portal.azure.com` asks
Microsoft which directory the signed-in account belongs to, and reuses whatever
it decided last time. That answer can be a school or employer tenant you do not
control, which redirects every visit to that organisation's login. Open the
portal with the directory in the URL instead and bookmark it:

```
https://portal.azure.com/#@<tenant>.onmicrosoft.com/dashboard
```

A personal Microsoft account's directory is named after the address with `@` and
`.` stripped: `janedoe@gmail.com` → `janedoegmail.onmicrosoft.com`. The directory
id is the `issuer` returned by
`https://login.microsoftonline.com/<tenant>/v2.0/.well-known/openid-configuration`.

**1. Register the app.** *Microsoft Entra ID → App registrations → New
registration*:

- Name: `PlanTelligence Mailbox` (shown on the consent screen).
- Supported account types: *Accounts in any organizational directory and
  personal Microsoft accounts*. Single-tenant would be rejected by every
  customer's tenant.
- Redirect URI: platform **Web**, `<app-origin>/api/mailbox/callback/microsoft`
  — add one per origin (localhost, `www`, dev host); the route derives it from
  `new URL(request.url).origin`, so `plantel.pro` and `www.plantel.pro` are
  different entries. A mismatch is `AADSTS50011`, seen here as
  `?mailbox_error=exchange_failed`.

  Register **exactly** the host you browse. A stray `www.` is the usual cause of
  Microsoft's `invalid_request: The provided value for the input parameter
  'redirect_uri' is not valid` — `https://dev.plantel.pro/...` and
  `https://www.dev.plantel.pro/...` are two different registrations. To see what
  this deployment sends, the connect route logs one line per hand-off:

  ```
  [mailbox] microsoft redirect_uri: https://dev.plantel.pro/api/mailbox/callback/microsoft
  ```

  If a deployment genuinely must run on a host other than the registered one, set
  `MAILBOX_REDIRECT_ORIGIN=https://<registered-origin>`; it replaces the request
  origin in both the authorize call and the code exchange, so the two always
  agree. (The OAuth state cookie is still set on the browsed host, so both hosts
  must share cookies for the hand-off to complete.)
- Copy **Application (client) ID**.

**2. Client secret.** *Certificates & secrets → New client secret*. Copy the
**Value** column, not the Secret ID — it is shown once. Secrets expire; rotation
means a new value in the env, a redeploy, and advisors reconnect.

**3. Permissions.** *API permissions → Add a permission → Microsoft Graph →
Delegated* → `Mail.ReadWrite` only. `openid`, `email` and `offline_access` are
OIDC scopes the app sends at runtime. Grant admin consent if the tenant blocks
user consent (`AADSTS65001`, again surfacing as `exchange_failed`). `Mail.Send`
is never requested — drafts only.

**4. Environment and restart.** The three `MICROSOFT_MAIL_*` values are read at
boot, so the dev server must be restarted, not hot-reloaded.

**5. Verify.** `GET /api/mailbox/status` must report `"microsoft": true`; that
flag is what enables the Connect button.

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
   - Gmail: `oauth2/v3/userinfo` (`userinfo.email` is requested).
   - Microsoft: the address comes from the **id token** (`email`,
     `preferred_username`, `upn`), because `GET /me` needs `User.Read`, which
     this app deliberately does not request. `/me` remains a logged fallback —
     without the id token route it answers 403 and the connect fails as
     `?mailbox_error=email_unavailable`.
4. Once connected, the dialog shows **Create draft in Gmail / Outlook**:
   `POST /api/meetings/[id]/share/draft` builds the branded email format and calls
   the provider API.
   - Gmail: raw MIME (`multipart/alternative` with text + HTML) → `drafts.create`,
     then the draft itself opens (see *Deep links* below).
   - Microsoft: Graph message with `body.contentType = "HTML"` → the returned
     `webLink` opens the draft. That link is a **reading view** with an Edit
     button; no compose-mode variant of it exists (see *Outlook's missing edit
     deep link* below), so one click on **Edit** is expected.
5. Access tokens auto-refresh ~1 minute before expiry; a failed refresh returns
   "connect again", and the UI falls back to Connect.

## Outlook's missing edit deep link

Do not re-litigate this: every compose-shaped variant was tried against a real
draft in a live mailbox, and none opens the editor. Graph's `webLink`
(`/owa/?ItemID=…&viewmodel=ReadMessageItem`) is a reading view by design.

| Tried | Result |
| --- | --- |
| `#drafts?compose=<draftId>` | ignores the API draft id |
| `viewmodel=ComposeMessage` | reading view |
| `viewmodel=EditMessageItem` | reading view |
| `path=/mail/action/compose` | reading view |
| `/mail/0/deeplink/compose?ItemID=<id>` | blank compose |
| `/mail/0/drafts/id/<id>` | reading view |

The only editable landing is the compose deep link
(`https://outlook.office.com/mail/deeplink/compose?to=…&subject=…&body=…`), which
builds a *new* message rather than opening the saved draft — and for a consumer
mailbox it also forces a fresh sign-in. Keeping the branded draft plus one **Edit**
click is the better trade, so that is what the UI does.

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

- **Connect email providers** → one toggle per provider, Outlook first, each with
  its brand mark: **off** = not connected (a click starts OAuth **in the current
  tab**, so the callback returns the advisor to the page they started from), **on**
  = connected (the toggle shows the mailbox address, and a click forgets the
  connection with `DELETE /api/mailbox/{provider}`). A provider with no OAuth
  credentials renders as *Not available*. This panel is the ONLY place a
  connection is started or dropped.

  The callback appends `mailbox` / `mailbox_error` and `mailbox_provider` to
  `returnTo`; the section reads them once on mount and strips them with
  `history.replaceState`, so a refresh cannot replay anything. A **successful**
  connection adds no banner — the toggle turning on with the mailbox address is
  the confirmation — while a **failure** shows its code under the provider that
  failed, since nothing else on the panel would explain it.

  It is one component — `components/settings/email-providers-section.tsx`, fed by
  `hooks/useMailboxStatus.ts` — rendered in two places:

  - the **Share Meeting dialog**, under *Include resources*, returning to
    `/communications/meetings`, with the "on to connect, off to disconnect"
    caption (`showHint`, on by default);
  - **Settings → Profile**, in its own card, returning to `/settings?tab=profile`
    so the advisor lands back where they started — and with `showHint={false}`,
    because that card explains the panel itself.

  The Settings card explains what the connection is for — the *Share Meeting &
  Resources* dialog under *Communications → Meetings*, whose footer gains a
  *Send on Gmail* / *Send on Outlook* per connected mailbox — and, **in the same
  paragraph**, quotes the **Organization Email** the provider panel works with,
  with a **Change email** button that scrolls to and focuses that field on the
  same tab. Organization Email is genuinely part of the share: it is the address
  on the advisor's contact card and it is filtered out of the recipient list, so
  an invitation never lands in the sender's own inbox.
- **Footer** → *Close* (a ghost button that closes the dialog), *Copy email*, plus
  *Send on Gmail* / *Send on Outlook* for each **connected** mailbox: the branded
  draft is created and its deep link opens in a new tab. No Connect button lives
  in the footer, so an unconnected advisor sees *Close* and *Copy email* there and
  connects from the panel instead.
- *Copy email* stays the fallback for any client and for a blocked clipboard.

The separate **Outlook web draft** shortcut was removed: it duplicated the
mailbox action (compose deep link plus a synchronous clipboard write) and, for a
consumer mailbox on `outlook.live.com`, sent the advisor through a fresh sign-in
on `outlook.office.com`.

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
