/**
 * The Portal Header's single call to action.
 *
 * A plan's header used to have exactly one behaviour: a Login button on a Benefit
 * Hub page, which scrolled to that hub's "How Can We Help You Today?" section and
 * the Account Access card inside it. Section 1 of the editing panel now lets the
 * advisor pick between a Login button (with its own Login URL), a booking button,
 * or nothing — stored as ONE plan-level value in
 * `Client.employeePortalPreview.headerCta`:
 *
 *   { mode: "login", loginUrl? }          → the Login button (default)
 *   { mode: "schedule", url, label? }     → "Schedule a Call" (label overridable)
 *   { mode: "none" }                      → no header button at all
 *
 * The Login button opens its `loginUrl` in a new tab — it no longer scrolls to the
 * Account Access card, because a plan may keep its login somewhere else entirely.
 * An absent or unrecognized value means "login" (with no destination), so existing
 * plans keep rendering the button they rendered before.
 */

export type PortalHeaderCtaMode = "login" | "schedule" | "none";

export interface PortalHeaderCta {
  mode: PortalHeaderCtaMode;
  /** `schedule` only: the booking destination. */
  url?: string;
  /** `schedule` only: the button's own label. Defaults to [`DEFAULT_SCHEDULE_CTA_LABEL`]. */
  label?: string;
  /**
   * `login` only: where the Login button sends participants. Opens in a new tab.
   */
  loginUrl?: string;
}

/** The wording the booking button carries when the advisor does not override it. */
export const DEFAULT_SCHEDULE_CTA_LABEL = "Schedule a Call";

/** What a plan with nothing stored renders — the pre-existing Login button. */
export const DEFAULT_PORTAL_HEADER_CTA: PortalHeaderCta = { mode: "login" };

const PORTAL_HEADER_CTA_MODES: PortalHeaderCtaMode[] = [
  "login",
  "schedule",
  "none",
];

/** The three choices, with the copy the editing panel prints for each. */
export const PORTAL_HEADER_CTA_OPTIONS: {
  value: PortalHeaderCtaMode;
  label: string;
  description: string;
}[] = [
  {
    value: "login",
    label: "Login",
    description:
      "A Login button on your Benefit Hub pages that opens your login page in a new tab.",
  },
  {
    value: "schedule",
    label: "Schedule a Call",
    description:
      "A booking button on your Benefit Hub pages. Without a link it scrolls to your team's contact card instead.",
  },
  {
    value: "none",
    label: "None",
    description: "No button in the header.",
  },
];

/**
 * Read a stored value into the shape the header renders from.
 *
 * Every unrecognized input collapses to `login` rather than throwing, because this
 * value arrives from a JSON blob that older rows wrote with different shapes.
 */
export function normalizePortalHeaderCta(raw: unknown): PortalHeaderCta {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_PORTAL_HEADER_CTA };

  const value = raw as Record<string, unknown>;
  const rawMode = value.mode as PortalHeaderCtaMode | undefined;
  const mode = PORTAL_HEADER_CTA_MODES.includes(rawMode as PortalHeaderCtaMode)
    ? (rawMode as PortalHeaderCtaMode)
    : "login";

  // `url` / `label` / `loginUrl` are kept on every mode, not just the one that
  // uses them: the header ignores the fields that do not apply, and keeping them
  // means an advisor who switches modes still finds their links where they left
  // them.
  const url = typeof value.url === "string" ? value.url.trim() : "";
  const label = typeof value.label === "string" ? value.label.trim() : "";
  const loginUrl =
    typeof value.loginUrl === "string" ? value.loginUrl.trim() : "";
  return {
    mode,
    ...(url ? { url } : {}),
    ...(label ? { label } : {}),
    ...(loginUrl ? { loginUrl } : {}),
  };
}

/**
 * The destination the button's current mode uses: the Login URL for `login`, the
 * booking link for `schedule`, nothing for `none`.
 */
export function portalHeaderCtaLink(cta: PortalHeaderCta): string {
  if (cta.mode === "login") return (cta.loginUrl || "").trim();
  if (cta.mode === "schedule") return (cta.url || "").trim();
  return "";
}

/**
 * Whether the CTA still needs its Login URL.
 *
 * A Login button with nowhere to send participants is a dead end, so the Login
 * URL is required while Login is selected. The editors flag the field and block
 * the save until it is filled (or the advisor picks another mode).
 */
export function portalHeaderCtaNeedsLoginUrl(cta: PortalHeaderCta): boolean {
  return cta.mode === "login" && !(cta.loginUrl || "").trim();
}

/** The button's text, or "" when the plan asked for no button. */
export function portalHeaderCtaLabel(cta: PortalHeaderCta): string {
  if (cta.mode === "none") return "";
  if (cta.mode === "login") return "Login";
  return (cta.label || "").trim() || DEFAULT_SCHEDULE_CTA_LABEL;
}

/**
 * Where a booking button points, and whether that leaves the portal.
 *
 * Mirrors the rules the help cards use for their CTAs: a leading "/" or "#" stays in
 * the portal, an explicit scheme is honoured, and a bare domain is treated as https
 * — so an advisor who types "calendly.com/me" still gets a working link.
 */
export function resolvePortalHeaderCtaHref(
  rawUrl?: string | null,
): { href: string; external: boolean } {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed) return { href: "", external: false };
  if (trimmed.startsWith("/")) return { href: trimmed, external: false };
  if (
    trimmed.startsWith("#") ||
    trimmed.startsWith("mailto:") ||
    trimmed.startsWith("tel:")
  ) {
    return { href: trimmed, external: false };
  }
  if (
    trimmed.startsWith("//") ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
  ) {
    return { href: trimmed, external: true };
  }
  return { href: `https://${trimmed}`, external: true };
}
