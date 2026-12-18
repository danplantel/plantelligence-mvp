/**
 * Portal URL redirects after a plan's slug is renamed in the Portal Edit Panel.
 *
 * The plan's portal URL is its slug. When it changes, the old slug stays as an
 * alias that redirects to the new one, so the tab the advisor is editing from
 * keeps working — but its address bar still shows the old URL. These helpers
 * build the equivalent URL on the new slug and move the tab there when the
 * advisor accepts the prompt.
 */

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * The current browser route's first segment — the plan slug the page is
 * addressed by. Falls back to the caller's value when there is no path segment
 * (e.g. a test or a non-route render).
 */
export function currentPortalRouteSlug(fallback = ""): string {
  if (typeof window === "undefined") return fallback;
  const first = window.location.pathname.split("/").filter(Boolean)[0];
  return first ? safeDecode(first) : fallback;
}

/**
 * Build the URL for the same portal page on a new plan slug.
 *
 * Keeps any sub-path, query string and hash (`?edit=true`, an open section,
 * comments, a modal anchor) and only swaps the first path segment. A relative
 * path is deliberate: the portal may be served from the app origin or a
 * subdomain, and the browser resolves it against whichever one is active.
 */
export function portalUrlRedirectTarget(
  slug: string,
  location: Pick<Location, "pathname" | "search" | "hash"> | null = null,
): string {
  const source =
    location ?? (typeof window !== "undefined" ? window.location : null);
  const pathname = source?.pathname ?? "/";
  const search = source?.search ?? "";
  const hash = source?.hash ?? "";
  // Drop the old plan segment but keep anything after it.
  const rest = pathname.replace(/^\/[^/]+/, "");
  return `/${encodeURIComponent(slug)}${rest}${search}${hash}`;
}

/** Move the current tab to its equivalent URL on the new plan slug. */
export function redirectPortalToSlug(slug: string): void {
  if (!slug || typeof window === "undefined") return;
  window.location.assign(portalUrlRedirectTarget(slug));
}
