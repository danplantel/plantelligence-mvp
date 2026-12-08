/**
 * "Open in Gmail" compose deep link.
 *
 * Gmail has no desktop URI scheme; its web compose endpoint works with the
 * user's existing browser session and needs no OAuth, add-in or connection.
 *
 * Like `mailto:` and the Outlook Web link, it cannot carry HTML, so the draft is
 * built from the plain-text content (the same body the Outlook draft uses).
 */

const GMAIL_COMPOSE = "https://mail.google.com/mail/";
const MAX_SUBJECT_LENGTH = 180;

/** `https://mail.google.com/mail/?view=cm&fs=1&to=…&su=…&body=…` */
export function buildGmailComposeUrl(input: {
  to?: string[];
  subject: string;
  body: string;
}): string {
  const params = new URLSearchParams();
  params.set("view", "cm");
  // `fs=1` opens the compose window on its own, which is what advisors expect
  // from "Open in Gmail".
  params.set("fs", "1");

  const recipients = (input.to ?? [])
    .map((address) => (address || "").trim())
    .filter(Boolean)
    .join(",");
  if (recipients) params.set("to", recipients);

  params.set("su", (input.subject || "").slice(0, MAX_SUBJECT_LENGTH));
  // Omitted when empty: the draft body is filled by pasting the formatted
  // content copied at click time.
  if ((input.body || "").trim()) {
    params.set("body", input.body.replace(/\r?\n/g, "\r\n"));
  }

  // URLSearchParams writes spaces as "+"; %20 survives every client and keeps
  // the subject/body readable when the URL is copied or inspected.
  return `${GMAIL_COMPOSE}?${params.toString().replace(/\+/g, "%20")}`;
}
