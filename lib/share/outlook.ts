/**
 * "Open in Outlook" deep links.
 *
 * `mailto:` is the only no-auth, no-add-in way to open a pre-filled draft in the
 * user's default mail client (desktop Outlook on Windows/Mac). Outlook Web has a
 * compose deep link that works with the user's existing browser session.
 *
 * Neither can carry HTML — both render the body as plain text — so the draft is
 * built from the plain-text content. That is also the most deliverable shape, so
 * the primary action and the inbox actually agree with each other.
 */

/**
 * Body cap for compose links. Gmail and Outlook silently drop the `body`
 * parameter once the URL passes ~2 KB, so the summary must stay well under it
 * even after URL-encoding (spaces and line breaks roughly triple in size).
 */
const MAX_BODY_LENGTH = 1200;
const MAX_SUBJECT_LENGTH = 180;

const OUTLOOK_WEB_COMPOSE =
  "https://outlook.office.com/mail/deeplink/compose";

/**
 * Trim a body at a line boundary (never cutting a URL) and always end with the
 * portal link, so the draft stays useful when it is truncated.
 */
export function clampComposeBody(text: string, portalUrl: string): string {
  const normalized = (text || "").replace(/\r?\n/g, "\r\n").trimEnd();
  if (normalized.length <= MAX_BODY_LENGTH) return normalized;

  const cutAt = normalized.lastIndexOf("\r\n", MAX_BODY_LENGTH);
  const head = normalized
    .slice(0, cutAt > 0 ? cutAt : MAX_BODY_LENGTH)
    .trimEnd();
  return `${head}\r\n\r\nView all meeting resources: ${portalUrl}`;
}

function composeParams(input: {
  to?: string[];
  subject: string;
  body: string;
}): URLSearchParams {
  const params = new URLSearchParams();
  params.set("subject", (input.subject || "").slice(0, MAX_SUBJECT_LENGTH));
  // An empty body is omitted entirely: the draft is filled by pasting the
  // formatted content copied at click time (compose links cannot carry HTML).
  if ((input.body || "").trim()) {
    // RFC 6068 expects CRLF line breaks in the body parameter.
    params.set("body", input.body.replace(/\r?\n/g, "\r\n"));
  }
  return params;
}

/** `mailto:` URL for the default mail client, opening a compose window. */
export function buildMailtoUrl(input: {
  to?: string[];
  subject: string;
  body: string;
}): string {
  const recipients = (input.to ?? [])
    .map((address) => (address || "").trim())
    .filter(Boolean)
    .map((address) => encodeURIComponent(address))
    .join(",");

  // URLSearchParams encodes spaces as "+", which mail clients show literally;
  // %20 is the safe form inside a mailto body.
  const query = composeParams(input).toString().replace(/\+/g, "%20");
  return `mailto:${recipients}?${query}`;
}

/** Outlook on the web compose deep link (M365 / Outlook.com session). */
export function buildOutlookWebComposeUrl(input: {
  to?: string[];
  subject: string;
  body: string;
}): string {
  const params = composeParams(input);
  const recipients = (input.to ?? [])
    .map((address) => (address || "").trim())
    .filter(Boolean)
    .join(",");
  if (recipients) params.set("to", recipients);
  return `${OUTLOOK_WEB_COMPOSE}?${params.toString()}`;
}
