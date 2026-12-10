/**
 * Resource links inside the Share dialog's email preview.
 *
 * The payload is built on the server from `ROOT_DOMAIN` / marketing origin, so a
 * dev deployment whose env still says `plantel.pro` (or a localhost run) renders
 * preview links that point at PRODUCTION. Clicking one from the preview left the
 * dev environment entirely.
 *
 * The preview is a local sandbox of the email, so its links should behave as if
 * they were built on the origin the dialog is running on: an absolute link to a
 * Plantelligence host is rewritten to the current origin, keeping its path,
 * query and hash. Everything else is left alone — presigned R2 URLs for uploaded
 * files, third-party links, and relative paths (which already resolve here).
 */

/** The production hosts whose paths also exist on every dev deployment. */
const APP_HOSTS = /(^|\.)plantel\.pro$/i;

export function rewritePreviewHref(href: string, origin: string): string {
  const raw = (href || "").trim();
  if (!raw) return href;

  let url: URL;
  try {
    url = new URL(raw, origin);
  } catch {
    return href;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") return href;
  // Same origin already — leave the link exactly as the email built it.
  if (url.origin === new URL(origin).origin) return href;
  // Storage links (R2 presigned URLs) and other services stay untouched.
  if (!APP_HOSTS.test(url.hostname)) return href;

  return `${new URL(origin).origin}${url.pathname}${url.search}${url.hash}`;
}
