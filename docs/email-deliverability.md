# Email Deliverability — Diagnosis Checklist

## The finding that started this

A blank message, typed by hand in Outlook — no links, no formatting, no signature —
was delivered to Gmail's **Spam** folder. A message sent the other way (Gmail →
Outlook) arrived in the Inbox.

That control test proves the message body is not the cause. The shared meeting
content has been reduced to a text-only message with at most two links and it
still lands in Spam, so nothing in `lib/share` can change the outcome. Delivery is
decided by the **sending account/domain** and by the **reputation of the domains
in the message**, including the portal link host.

This document is the checklist for confirming which one, and what to do about it.

---

## 1. Sender domain (the Outlook account)

Run these on the domain after the `@` in the advisor's address. Replace
`example.com` with that domain and `selector` with the provider's DKIM selector
(Microsoft 365 usually publishes `selector1` and `selector2`).

```bash
# SPF — must exist and must not exceed 10 DNS lookups
nslookup -type=TXT example.com

# DMARC — start with p=none to observe, then p=quarantine/reject
nslookup -type=TXT _dmarc.example.com

# DKIM — must include a p= public key
nslookup -type=TXT selector1._domainkey.example.com
nslookup -type=TXT selector2._domainkey.example.com
```

Then send one test message to a Gmail account you control and open
**Show original** in Gmail. The `Authentication-Results` header must show:

```
spf=pass   smtp.mailfrom=example.com
dkim=pass  header.d=example.com
dmarc=pass header.from=example.com
```

| Result | Meaning | Action |
| --- | --- | --- |
| `spf=none` / `softfail` | No usable SPF record | Publish `v=spf1 include:… -all` at the domain apex |
| `dkim=none` | DKIM not signing, or the wrong selector is published | Enable DKIM signing in the mail host's admin console and publish the keys |
| `dmarc=none` | No policy | Publish `v=DMARC1; p=none; rua=mailto:…` first, then tighten |
| All three `pass` but still Junk | Reputation of the domain or the link host | Sections 2 and 3 |

**Important:** DKIM must be aligned — `header.d=` must match the From domain.
Signing with a shared provider domain does not help.

---

## 2. Link domain (the portal)

Every share link points at the plan's hub host — normally the value of
`NEXT_PUBLIC_ROOT_DOMAIN` / `ROOT_DOMAIN` (`plantel.pro`), falling back to
`NEXT_PUBLIC_APP_URL` / `NEXTAUTH_URL`.

Check the exact host, not just the apex:

```bash
# What the link host actually resolves to
nslookup portal.example.com

# Is the domain on a major blocklist? (MXToolbox / Spamhaus DBL / URIBL)
# https://mxtoolbox.com/blacklists.aspx
# https://www.spamhaus.org/domain-reputation/
```

Also check Google Safe Browsing for the host. A new `*.vercel.app` preview host,
or a `.pro` domain with no sending history, is treated with suspicion by Gmail
regardless of message content.

Rules of thumb:

- Never share a preview/`vercel.app` link: set `NEXT_PUBLIC_ROOT_DOMAIN` in the
  deployment environment so links are on the real portal domain.
- Keep the number of links low (the plain format already does this).
- If the portal domain has ever been used for bulk mail, request delistings and
  warm it with low-volume, replied-to mail.

---

## 3. Recipient side

- A Gmail account that has never exchanged mail with the sender is the hardest
  case: first contact from an unknown domain is often routed to Spam.
- Have the recipient mark one message **Not spam** and add the sender/portal
  domain to contacts; subsequent mail from the same pair usually reaches the
  Inbox.
- Google Postmaster Tools (for the portal domain) and Microsoft SNDS (for the
  sender domain) expose reputation once volume exists.

---

## 4. What the Share dialog does now

The dialog does not send mail itself. It only ever produces content for the
advisor's own mailbox:

- **Copy email** — the branded email HTML and its plain-text twin go to the
  clipboard; the button is the outlined fallback in the dialog footer, next to the
  draft actions.
- **Plain draft: Outlook / Gmail** — a `mailto:` / Gmail compose deep link with a
  short text summary, while the designed email is copied to the clipboard for
  Ctrl+A, Ctrl+V in the draft body.
- **Create branded draft** — with a connected mailbox, the provider API
  (Gmail/Graph) stores the full HTML draft; nothing is sent. See
  [`mailbox-drafts.md`](./mailbox-drafts.md).

Because delivery is decided by the sender's domain and reputation, the outcome
still depends on the mailbox the advisor sends from — the checks in sections 1–3
apply to that domain.
