import type { MailboxProviderId } from "./providers";

/**
 * Branded draft creation.
 *
 * A compose deep link cannot carry HTML, so the branded body is written through
 * the provider's own API instead: Gmail drafts (`users.drafts.create` with a raw
 * RFC 2822 message) and Microsoft Graph (`POST /me/messages`, which lands in
 * Drafts). Both open in the advisor's own mailbox.
 */

const CRLF = "\r\n";

export interface DraftMessage {
  from?: string;
  to: string[];
  subject: string;
  /** HTML body for the Email/Calendar formats. */
  html?: string;
  /** Plain text part (always sent as the alternative). */
  text: string;
}

function encodeHeaderValue(value: string): string {
  return `=?UTF-8?B?${Buffer.from(value, "utf8").toString("base64")}?=`;
}

function base64Body(value: string): string {
  return Buffer.from(value, "utf8").toString("base64");
}

/** Build the raw RFC 2822 message Gmail expects (base64url-encoded by caller). */
export function buildMimeMessage(message: DraftMessage): string {
  const headers: string[] = [];
  if (message.from) headers.push(`From: ${message.from}`);
  if (message.to.length > 0) headers.push(`To: ${message.to.join(", ")}`);
  headers.push(`Subject: ${encodeHeaderValue(message.subject)}`);
  headers.push("MIME-Version: 1.0");

  if (!message.html) {
    headers.push(`Content-Type: text/plain; charset="UTF-8"`);
    headers.push("Content-Transfer-Encoding: base64");
    return [...headers, "", base64Body(message.text)].join(CRLF);
  }

  const boundary = `pt_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2)}`;
  headers.push(
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  );

  return [
    ...headers,
    "",
    `--${boundary}`,
    `Content-Type: text/plain; charset="UTF-8"`,
    "Content-Transfer-Encoding: base64",
    "",
    base64Body(message.text),
    `--${boundary}`,
    `Content-Type: text/html; charset="UTF-8"`,
    "Content-Transfer-Encoding: base64",
    "",
    base64Body(message.html),
    `--${boundary}--`,
    "",
  ].join(CRLF);
}

/** Gmail's `raw` field is base64url of the whole message. */
export function toGmailRaw(message: DraftMessage): string {
  return Buffer.from(buildMimeMessage(message), "utf8").toString("base64url");
}

/** Microsoft Graph message resource for `POST /me/messages`. */
export function buildGraphMessage(message: DraftMessage): Record<string, unknown> {
  return {
    subject: message.subject,
    body: {
      contentType: message.html ? "HTML" : "Text",
      content: message.html || message.text,
    },
    toRecipients: message.to.map((address) => ({
      emailAddress: { address },
    })),
  };
}

export interface CreatedDraft {
  provider: MailboxProviderId;
  draftId: string;
  /** Where the advisor opens the draft. */
  openUrl: string;
}

async function createGmailDraft(
  accessToken: string,
  message: DraftMessage,
): Promise<CreatedDraft | null> {
  const response = await fetch(
    "https://gmail.googleapis.com/gmail/v1/users/me/drafts",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ message: { raw: toGmailRaw(message) } }),
    },
  );

  if (!response.ok) {
    console.error(
      "[mailbox] Gmail draft create failed:",
      response.status,
      await response.text().catch(() => ""),
    );
    return null;
  }

  const payload = (await response.json()) as { id?: string };
  if (!payload.id) return null;
  return {
    provider: "google",
    draftId: payload.id,
    openUrl: "https://mail.google.com/mail/u/0/#drafts",
  };
}

async function createGraphDraft(
  accessToken: string,
  message: DraftMessage,
): Promise<CreatedDraft | null> {
  const response = await fetch(
    "https://graph.microsoft.com/v1.0/me/messages",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(buildGraphMessage(message)),
    },
  );

  if (!response.ok) {
    console.error(
      "[mailbox] Graph draft create failed:",
      response.status,
      await response.text().catch(() => ""),
    );
    return null;
  }

  const payload = (await response.json()) as { id?: string; webLink?: string };
  if (!payload.id) return null;
  return {
    provider: "microsoft",
    draftId: payload.id,
    openUrl:
      payload.webLink || "https://outlook.office.com/mail/drafts",
  };
}

export async function createMailboxDraft(
  provider: MailboxProviderId,
  accessToken: string,
  message: DraftMessage,
): Promise<CreatedDraft | null> {
  return provider === "google"
    ? createGmailDraft(accessToken, message)
    : createGraphDraft(accessToken, message);
}
