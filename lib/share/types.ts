/**
 * Shared vocabulary for the "Copy for Email / Copy for Calendar Invite" feature.
 *
 * The shape is deliberately channel-agnostic: a meeting is turned into ONE payload
 * (meeting summary + plan branding + the plan's shareable resources), and the
 * payload is then rendered into whatever the clipboard/ICS needs. That keeps the
 * formatting pure and unit-testable, and lets a future flyer/video entry point
 * reuse the same builders.
 */

/**
 * Where the advisor is pasting.
 *
 *  - `email`    — light HTML, brand-coloured links (normal inbox mail).
 *  - `plain`    — text only, two links at most. Gmail and Outlook treat a
 *                 text-only personal message far more leniently than HTML, so
 *                 this is the fallback when a domain is new or flagged.
 *  - `calendar` — the branded invitation body.
 */
export type ShareChannel = "email" | "plain" | "calendar";

/**
 * What a resource actually is — the three libraries a plan can offer:
 * documents (anonymous document viewer), videos (inside the branded portal) and
 * marketing flyers (served by the public flyer link).
 */
export type ShareResourceKind = "document" | "video" | "flyer";

/**
 * One of the plan's Key Contacts, offered as a "Send to" checkbox.
 *
 * Only contacts with a usable email address are included — the dialog is a
 * delivery surface, so a row without an inbox cannot pre-fill a compose link.
 */
export interface ShareContact {
  /** Stable id — the Key Contact's own `id`, or a positional fallback. */
  id: string;
  name: string;
  /** Job title / role, shown under the name. */
  role?: string;
  email: string;
  /** R2 key, data URL or absolute URL for the avatar; absent = monogram. */
  headshot?: string;
  /** The plan's main contact; ticked by default when the dialog opens. */
  isMain: boolean;
}

export interface ShareResource {
  /** Stable id — `${kind}:${recordId}` so a document and video can never collide. */
  id: string;
  kind: ShareResourceKind;
  title: string;
  description?: string;
  /** Absolute URL the recipient opens. */
  url: string;
  /** Text of the link, e.g. "View PDF" or "Watch Video". */
  ctaLabel: string;
  /**
   * Artwork the email may draw above the title — a flyer's own photo, resolved
   * to something an inbox can load (absolute URL or a presigned link).
   */
  imageUrl?: string;
}

export interface ShareBranding {
  /** The advisor's organisation, shown as the small wordmark above the title. */
  organizationName: string;
  /** The employer/plan name, shown next to the date. */
  companyName: string;
  brandColor: string;
  secondaryColor: string;
}

export interface ShareMeetingSummary {
  id: string;
  title: string;
  meetingType: string;
  /** "Thursday, December 10, 2026" */
  dateLabel: string;
  /** YYYY-MM-DD, used by the ICS builder. */
  dateIso: string;
  /** "12:00 PM PT" */
  timeLabel: string;
  duration: string;
  /** Parsed duration in minutes; defaults to 60 when the label cannot be read. */
  durationMinutes: number;
  format: string;
  platform?: string;
  /** Join/registration link, when the meeting is virtual. */
  joinUrl?: string;
  /** Physical address for in-person meetings. */
  location?: string;
  /** e.g. "Precision Optical Employees" */
  audience?: string;
  description?: string;
  timezone?: string;
  /** ISO instant of the meeting start, when it can be derived. */
  startAtUtcIso?: string;
}

export interface MeetingSharePayload {
  meeting: ShareMeetingSummary;
  branding: ShareBranding;
  resources: ShareResource[];
  /** The plan's contacts that can receive the share, main contact first. */
  contacts?: ShareContact[];
  /** Absolute plan hub root, e.g. https://plantel.pro/acme-corp */
  portalUrl: string;
  /** Absolute News & Events page, the "View All Meeting Resources" destination. */
  portalResourcesUrl: string;
  /** Relative download path for the ICS file (session-authenticated). */
  icsPath: string;
}

export interface ShareContent {
  subject: string;
  html: string;
  text: string;
}

export interface ShareContentOptions {
  channel: ShareChannel;
  /**
   * Which resources to include, by id. `undefined` means "all of them" — the
   * dialog starts with every resource ticked, matching the design.
   */
  resourceIds?: string[];
}
