import { format } from "date-fns";

import { toR2BrandingKey } from "@/lib/branding-image-url";
import { toScheduleDayKey } from "@/lib/date";
import {
  getBenefitPortalSegment,
  getBenefitsHubAbsoluteUrl,
} from "@/lib/marketing/hub-url";
import { getRequestOrigin } from "@/lib/marketing/host";
import { getPresignedReadUrl, isR2Configured } from "@/lib/r2";
import { computeStartAtUtc } from "@/lib/meeting-start-at";
import {
  formatTime12h,
  getTimezoneAbbr,
} from "@/lib/meetings/meeting-schedule-shared";
import { loadPlanPortalContacts } from "@/lib/plan-portal-contacts.server";
import prisma from "@/lib/prisma";
import { resolvePlanAccess } from "@/lib/teammates/access.server";

import { buildShareContacts } from "./contacts";
import { durationMinutesFromLabel } from "./ics";
import type {
  MeetingSharePayload,
  ShareResource,
} from "./types";

/**
 * How many of each resource kind one share offers.
 *
 * Kept small on purpose: a pasted email with a handful of outbound links is far
 * more likely to be filtered as bulk mail, and the design's own mock lists three
 * resources. Anything beyond this stays one click away on the plan's
 * "View all meeting resources" page.
 */
const MAX_DOCUMENTS = 3;
const MAX_VIDEOS = 2;
const MAX_FLYERS = 3;

/** `Video.pagePlacement` values that are already portal route segments. */
const PORTAL_PLACEMENT_SEGMENTS = new Set([
  "retirement",
  "health-insurance",
  "life-insurance",
  "wellness-programs",
]);

export type MeetingShareLoadResult =
  | { ok: true; payload: MeetingSharePayload }
  | { ok: false; status: 401 | 404 };

function trimOrEmpty(value: string | null | undefined): string {
  return (value || "").trim();
}

function isHttpUrl(value: string | null | undefined): boolean {
  const trimmed = trimOrEmpty(value);
  return /^https?:\/\//i.test(trimmed);
}

/**
 * The flyer's artwork, as something an inbox can load.
 *
 * The marketing asset stores its photo as an R2 key (or occasionally an
 * absolute URL), and the email needs a URL a recipient without a session can
 * fetch — so a stored key is presigned here. A `data:` URL is refused: it would
 * bloat the message body past every client's clipping limit.
 */
async function resolveFlyerImageUrl(raw: unknown): Promise<string> {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value || value.startsWith("data:")) return "";
  if (/^https?:\/\//i.test(value)) return value;
  const key = toR2BrandingKey(value);
  if (!key || !isR2Configured()) return "";
  const signed = await getPresignedReadUrl({
    key,
    // A meeting invitation is read well inside a week; the object stays put, so
    // a re-share mints a fresh link.
    expiresInSeconds: 60 * 60 * 24 * 7,
  });
  return signed ?? "";
}

/** Absolute plan hub URL, falling back to the request origin in local/dev. */
function resolvePortalUrl(slug: string, origin: string): string {
  try {
    return getBenefitsHubAbsoluteUrl(slug);
  } catch {
    return `${origin.replace(/\/$/, "")}/${encodeURIComponent(slug)}`;
  }
}

/**
 * Everything the share dialog needs about ONE meeting.
 *
 * Authorization mirrors `GET /api/clients/[id]/meetings`: the caller must be the
 * plan owner or an assigned teammate with `meetings` view access. A denial is
 * reported as 404 so the route never confirms that an unassigned meeting exists.
 */
export async function loadMeetingSharePayload(input: {
  meetingId: string;
  userId: string;
  /** Request headers, used to derive the public origin when no root domain is set. */
  headers: { get(name: string): string | null };
  /** Fallback origin (the request URL's origin). */
  fallbackOrigin: string;
}): Promise<MeetingShareLoadResult> {
  const meeting = await prisma.meeting.findUnique({
    where: { id: input.meetingId },
    include: { clientRecord: true },
  });
  if (!meeting) return { ok: false, status: 404 };

  // Legacy rows created before plan-scoped meetings stored only the company name.
  let client = meeting.clientRecord;
  if (!client) {
    if (meeting.clientId) return { ok: false, status: 404 };
    if (meeting.userId !== input.userId) return { ok: false, status: 404 };
    client = await prisma.client.findFirst({
      where: { userId: input.userId, companyName: meeting.client },
    });
  }
  if (!client) return { ok: false, status: 404 };

  const access = await resolvePlanAccess({
    userId: input.userId,
    clientIdOrSlug: client.id,
    permission: "meetings",
    level: "view",
  });
  if (!access.allowed) return { ok: false, status: 404 };

  const origin = (
    getRequestOrigin(input.headers) || input.fallbackOrigin
  ).replace(/\/$/, "");
  const slug = trimOrEmpty(client.slug) || client.id;
  const portalUrl = resolvePortalUrl(slug, origin);
  const portalResourcesUrl = `${portalUrl}/news-events`;

  const [owner, documentRows, videoRows, flyerRows] = await Promise.all([
    prisma.user.findUnique({
      where: { id: client.userId },
      select: { organizationName: true },
    }),
    prisma.document.findMany({
      where: { clientId: client.id },
      orderBy: [{ sortOrder: "asc" }, { uploadedAt: "desc" }],
      select: {
        id: true,
        title: true,
        fileName: true,
        fileUrl: true,
        storageKey: true,
        shortDescription: true,
        archivedAt: true,
      },
    }),
    prisma.video.findMany({
      where: { clientId: client.id },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        title: true,
        description: true,
        videoUrl: true,
        pagePlacement: true,
      },
    }),
    // Flyers live on `MarketingAsset` (the Marketing page's library), not on the
    // legacy `MarketingFlyer` render table, so the share list must read them here.
    prisma.marketingAsset.findMany({
      where: { clientId: client.id, type: "flyer" },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        headline: true,
        status: true,
        data: true,
      },
    }),
  ]);

  const resources: ShareResource[] = [];

  for (const document of documentRows) {
    if (resources.length >= MAX_DOCUMENTS) break;
    if (document.archivedAt != null) continue;
    const hasFile =
      trimOrEmpty(document.fileUrl) || trimOrEmpty(document.storageKey);
    if (!hasFile) continue;

    const title =
      trimOrEmpty(document.title) || trimOrEmpty(document.fileName) || "Document";
    const description = trimOrEmpty(document.shortDescription);
    resources.push({
      id: `document:${document.id}`,
      kind: "document",
      title,
      ...(description ? { description } : {}),
      // A clean, branded portal path rather than the `/api/…?clientSlug=…`
      // viewer URL: recipients (and spam filters) see a link that belongs to the
      // plan's own portal. The route forwards to the viewer.
      url: `${portalUrl}/resources/${document.id}`,
      ctaLabel: "View PDF",
    });
  }

  let videoCount = 0;
  for (const video of videoRows) {
    if (videoCount >= MAX_VIDEOS) break;
    const videoUrl = trimOrEmpty(video.videoUrl);
    if (!videoUrl) continue;
    videoCount += 1;

    // Plan videos play inside the branded portal, so point at the page that hosts
    // them. `pagePlacement` usually already IS a portal segment ("retirement",
    // "health-insurance", …); the helper only handles benefit-category spellings.
    const placement = trimOrEmpty(video.pagePlacement);
    const segment = PORTAL_PLACEMENT_SEGMENTS.has(placement)
      ? placement
      : getBenefitPortalSegment(placement, null);
    const description = trimOrEmpty(video.description);
    resources.push({
      id: `video:${video.id}`,
      kind: "video",
      title: trimOrEmpty(video.title) || "Video",
      ...(description ? { description } : {}),
      url: segment ? `${portalUrl}/${segment}` : portalResourcesUrl,
      ctaLabel: "Watch Video",
    });
  }

  let flyerCount = 0;
  for (const flyer of flyerRows) {
    if (flyerCount >= MAX_FLYERS) break;
    if (flyer.status === "Archived") continue;
    const flyerData =
      flyer.data && typeof flyer.data === "object"
        ? (flyer.data as Record<string, unknown>)
        : {};
    const subtitle =
      typeof flyerData.flyerSubtitle === "string"
        ? trimOrEmpty(flyerData.flyerSubtitle)
        : "";
    flyerCount += 1;
    // The email draws the flyer's own photo above its title, so the artwork is
    // resolved here rather than left as an R2 key the inbox cannot load.
    const imageUrl = await resolveFlyerImageUrl(flyerData.flyerImage);
    // The public flyer page resolves the plan from the slug and re-renders the
    // saved template for the recipient.
    resources.push({
      id: `flyer:${flyer.id}`,
      kind: "flyer",
      title: trimOrEmpty(flyer.headline) || subtitle || "Flyer",
      url: `${portalUrl}/flyers/${flyer.id}`,
      ctaLabel: "View Flyer",
      ...(imageUrl ? { imageUrl } : {}),
    });
  }

  const dateKey = toScheduleDayKey(meeting.date);
  const dateLabel = dateKey
    ? format(new Date(`${dateKey}T12:00:00`), "EEEE, MMMM d, yyyy")
    : format(new Date(meeting.date), "EEEE, MMMM d, yyyy");

  const timezoneAbbr = meeting.timezone
    ? getTimezoneAbbr(meeting.timezone)
    : "";
  const timeOfDay = formatTime12h(meeting.time);
  const timeLabel = [timeOfDay, timezoneAbbr].filter(Boolean).join(" ");

  const startAtUtc =
    meeting.startAtUtc ??
    computeStartAtUtc(dateKey, meeting.time, meeting.timezone);

  const isVirtual = trimOrEmpty(meeting.format) !== "In-Person";
  const joinCandidate = [
    meeting.registrationUrl,
    meeting.meetingLink,
    isHttpUrl(meeting.hubLocation) ? meeting.hubLocation : "",
  ]
    .map((value) => trimOrEmpty(value))
    .find((value) => value.length > 0);
  const joinUrl = isVirtual ? joinCandidate : undefined;

  const addressParts = [
    trimOrEmpty(meeting.address),
    [trimOrEmpty(meeting.city), trimOrEmpty(meeting.state)]
      .filter(Boolean)
      .join(", "),
    trimOrEmpty(meeting.zip),
  ].filter(Boolean);
  const location = addressParts.join(", ");

  // Same list (and order) the public hub renders, so the "Main contact" ticking
  // by default is the person My Benefits Team features — not whoever the stored
  // `keyContacts` blob happens to list first.
  //
  // The signed-in advisor's own card is dropped: they are sending the share, so
  // they are never a recipient of it. Their addresses come from the account
  // (login + organization email), which is what the seeded row stores.
  const [portalContacts, sharer] = await Promise.all([
    loadPlanPortalContacts(client.id),
    prisma.user.findUnique({
      where: { id: input.userId },
      select: { email: true, organizationEmail: true },
    }),
  ]);
  const selfEmails = [sharer?.email, sharer?.organizationEmail]
    .filter(
      (value): value is string => typeof value === "string" && !!value.trim(),
    )
    .map((value) => value.trim());
  const portalMainContact = portalContacts[0];

  const payload: MeetingSharePayload = {
    meeting: {
      id: meeting.id,
      title: trimOrEmpty(meeting.meeting) || trimOrEmpty(meeting.meetingType),
      meetingType: trimOrEmpty(meeting.meetingType),
      dateLabel,
      dateIso: dateKey,
      timeLabel,
      duration: trimOrEmpty(meeting.duration) || "1 hour",
      durationMinutes: durationMinutesFromLabel(meeting.duration),
      format: trimOrEmpty(meeting.format) || "Virtual",
      ...(trimOrEmpty(meeting.platform)
        ? { platform: trimOrEmpty(meeting.platform) }
        : {}),
      ...(joinUrl ? { joinUrl } : {}),
      ...(location ? { location } : {}),
      audience: `${client.companyName} Employees`,
      ...(trimOrEmpty(meeting.description)
        ? { description: trimOrEmpty(meeting.description) }
        : {}),
      ...(trimOrEmpty(meeting.timezone)
        ? { timezone: trimOrEmpty(meeting.timezone) }
        : {}),
      ...(startAtUtc ? { startAtUtcIso: startAtUtc.toISOString() } : {}),
    },
    branding: {
      organizationName:
        trimOrEmpty(owner?.organizationName) || client.companyName,
      companyName: client.companyName,
      brandColor: client.brandColor,
      secondaryColor: client.secondaryColor,
    },
    resources,
    // The plan's Key Contacts, main contact first — the dialog starts with only
    // the main contact ticked and offers the rest as opt-in recipients.
    // `mainIsFirst`: the portal's Main Contact is the first card of its list, so
    // a primary flag left on a stale row must not outrank that ordering. The
    // explicit `mainContact` identity keeps the badge off anyone else when that
    // first card is the advisor's own (and therefore excluded).
    contacts: buildShareContacts(portalContacts, {
      mainIsFirst: true,
      excludeEmails: selfEmails,
      ...(portalMainContact
        ? {
            mainContact: {
              id:
                portalMainContact.id === undefined ||
                portalMainContact.id === null
                  ? ""
                  : String(portalMainContact.id),
              email:
                typeof portalMainContact.email === "string"
                  ? portalMainContact.email
                  : "",
            },
          }
        : {}),
    }),
    portalUrl,
    portalResourcesUrl,
    icsPath: `/api/meetings/${meeting.id}/ics`,
  };

  return { ok: true, payload };
}
