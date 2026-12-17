/**
 * Map a saved `MarketingAsset` flyer onto the props its templates expect.
 *
 * The Marketing modal stores everything inside the row's `data` JSON blob (see
 * `marketing-asset-modal.tsx`), while the template components want a flat set of
 * props. The dashboard's flyer download already does this mapping inline; the
 * public flyer page needs the same result, so it lives here once and is unit
 * tested rather than duplicated.
 *
 * Pure — no fetching. Logo values are passed through untouched: the templates
 * resolve R2 keys themselves through `useBrandingImageUrl`.
 */

import type { FlyerPreviewProps } from "@/components/pages/marketing/flyer-templates";
import { getFlyerCategoryDisclaimer } from "@/lib/disclaimer-constants";

export interface FlyerAssetPreviewSource {
  headline?: string | null;
  body?: string | null;
  bgColor?: string | null;
  startDate?: string | null;
  /** The saved blob written by the marketing asset modal. */
  data?: unknown;
}

export interface FlyerPreviewBranding {
  planName?: string | null;
  planLogo?: string | null;
  organizationLogo?: string | null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function readData(value: unknown): Record<string, unknown> {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

/**
 * Resolve the footer disclaimer exactly the way the dashboard download does:
 * a custom value wins, unless it is the generic platform sentence saved by
 * pre-category flyers — then the category's default is used instead.
 */
function resolveDisclaimer(data: Record<string, unknown>): string {
  const saved = text(data.disclaimerText);
  const category = getFlyerCategoryDisclaimer(text(data.flyerCategory)) || "";
  return saved &&
    !saved.startsWith("Securities and advisory services offered through")
    ? saved
    : category || saved;
}

export function buildFlyerPreviewProps(
  asset: FlyerAssetPreviewSource,
  branding: FlyerPreviewBranding = {},
): FlyerPreviewProps {
  const data = readData(asset.data);
  const template = text(data.flyerTemplate) || "MeetingTemplate1";

  return {
    headline: text(asset.headline),
    body: text(asset.body),
    ctaText: "",
    bgColor: text(asset.bgColor) || "#23919c",
    startDate: text(asset.startDate),
    planName: text(branding.planName),
    planLogo: text(branding.planLogo) || undefined,
    organizationLogo: text(branding.organizationLogo) || undefined,
    additionalLogos: Array.isArray(data.additionalLogos)
      ? (data.additionalLogos as unknown[])
          .filter((logo): logo is string => typeof logo === "string" && !!logo)
          .slice(0, 3)
      : [],
    disclaimerText: resolveDisclaimer(data),
    flyerImage: text(data.flyerImage),
    flyerQrUrl: text(data.flyerQrUrl),
    flyerQrDataUrl: text(data.flyerQrDataUrl),
    meetingTime: text(data.meetingTime),
    meetingLocation: text(data.meetingLocation),
    meetingType: text(data.meetingType),
    meetingSessions: Array.isArray(data.meetingSessions)
      ? (data.meetingSessions as FlyerPreviewProps["meetingSessions"])
      : [],
    flyerSubtitle: text(data.flyerSubtitle),
    flyerTemplate: template as FlyerPreviewProps["flyerTemplate"],
    flyerLanguage: data.flyerLanguage === "es" ? "es" : "en",
    showQrLink:
      typeof data.flyerShowQrLink === "boolean"
        ? data.flyerShowQrLink
        : undefined,
    scanText:
      typeof data.flyerScanText === "string" ? data.flyerScanText : undefined,
    // Older flyers pre-date the Color toggles; leaving them undefined keeps the
    // templates' original accent treatment.
    headlineColor:
      typeof data.flyerHeadlineColor === "boolean"
        ? data.flyerHeadlineColor
        : undefined,
    subtitleColor:
      typeof data.flyerSubtitleColor === "boolean"
        ? data.flyerSubtitleColor
        : undefined,
    bodyColor:
      typeof data.flyerBodyColor === "boolean" ? data.flyerBodyColor : undefined,
    flyerImagePosition:
      data.flyerImagePosition &&
      typeof data.flyerImagePosition === "object" &&
      typeof (data.flyerImagePosition as { x?: unknown }).x === "number" &&
      typeof (data.flyerImagePosition as { y?: unknown }).y === "number"
        ? (data.flyerImagePosition as { x: number; y: number })
        : { x: 50, y: 50 },
    flyerImageWidth:
      typeof data.flyerImageWidth === "number" ? data.flyerImageWidth : null,
    flyerImageHeight:
      typeof data.flyerImageHeight === "number" ? data.flyerImageHeight : null,
    contactPhone:
      typeof data.contactPhone === "string" ? data.contactPhone : undefined,
    contactEmail:
      typeof data.contactEmail === "string" ? data.contactEmail : undefined,
    benefitsCategory: text(data.flyerCategory) || undefined,
  };
}
