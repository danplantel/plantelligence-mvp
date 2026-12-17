import { uploadBrandingToR2, type BrandingSlot } from "@/lib/branding-r2";
import type { BrandImageData, CropMetadata } from "@/types/new-client-wizard";
import { BENEFITS_SAVE_BODY_LIMIT_BYTES, benefitsPayloadByteLength } from "./benefits-errors";

/**
 * Keep a Benefit save payload below the platform request-body limit.
 *
 * Brand images travel with several copies of the same bytes:
 *   - `url` (the R2 key once uploaded, or a data URL before upload)
 *   - `previewUrl` (the same data URL, only useful for instant local preview)
 *   - `originalUrl` / `cropData.originalImage` (the full-resolution upload)
 *
 * The duplicate preview/original copies are never read by the server. We strip
 * them first; draft auto-save can also drop inline data URLs entirely so the
 * write still lands and the previously saved asset stays untouched, while the
 * final `saveBenefit` uploads the images to R2 first and then still refuses an
 * oversized payload with actionable copy instead of letting it fail as a bare
 * 413.
 */
const MAX_GENERIC_INLINE_STRING = 100_000;
const SAFETY_MARGIN_BYTES = 100_000;

interface SanitizeOptions {
  /**
   * Draft auto-save (PATCH-style): keys holding an inline data URL are OMITTED
   * rather than blanked, so the server keeps the previously saved image.
   */
  dropInlineDataUrlFields?: boolean;
}

function isDataUrl(value: unknown): value is string {
  return typeof value === "string" && value.startsWith("data:");
}

function sanitizeValue(value: unknown, options: SanitizeOptions): unknown {
  if (typeof value === "string") {
    if (value.length > MAX_GENERIC_INLINE_STRING) return "";
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, options));
  }

  if (value && typeof value === "object") {
    const cleaned: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      // The full-resolution source behind a crop is never read by the server
      // and is the largest field in a brand-image object.
      if (key === "originalImage") continue;
      if (
        (key === "previewUrl" || key === "originalUrl") &&
        isDataUrl(entry)
      ) {
        continue;
      }
      if (options.dropInlineDataUrlFields) {
        if (isDataUrl(entry)) continue;
        // An image object (`{ url: "data:…", … }`) cannot be half-sent under a
        // PATCH-style draft write, so omit the whole slot.
        if (
          entry &&
          typeof entry === "object" &&
          !Array.isArray(entry) &&
          isDataUrl((entry as Record<string, unknown>).url)
        ) {
          continue;
        }
      }
      cleaned[key] = sanitizeValue(entry, options);
    }
    return cleaned;
  }

  return value;
}

function payloadBytes(value: unknown): number {
  try {
    return benefitsPayloadByteLength(JSON.stringify(value ?? {}));
  } catch {
    return 0;
  }
}

export function sanitizeBenefitsPayloadForSave<T>(
  value: T,
  options: SanitizeOptions = {},
): T {
  const stripped = sanitizeValue(value, options) as T;
  if (
    payloadBytes(stripped) <=
    BENEFITS_SAVE_BODY_LIMIT_BYTES - SAFETY_MARGIN_BYTES
  ) {
    return stripped;
  }

  // Only a PATCH-style draft write may omit inline images when it is still
  // over budget. A final save uploads to R2 first and preflights the size, so
  // it must fail with actionable copy rather than silently dropping an image
  // or a document out of the save.
  if (options.dropInlineDataUrlFields) {
    return sanitizeValue(value, {
      ...options,
      dropInlineDataUrlFields: true,
    }) as T;
  }
  return stripped;
}

/**
 * Upload a data-URL image to R2 when possible, returning the storage key.
 * Values that are already keys/URLs, empty values, and environments where R2
 * is unavailable are returned unchanged.
 */
export async function uploadBenefitDataUrl(params: {
  value: string | null | undefined;
  clientId?: string | null;
  fileName: string;
  slot: BrandingSlot;
}): Promise<string | null | undefined> {
  const { value, clientId, fileName, slot } = params;
  if (value === undefined || value === null || value === "") return value;
  if (!isDataUrl(value) || !clientId) return value;
  try {
    const key = await uploadBrandingToR2({
      dataUrlOrFile: value,
      fileName,
      clientId,
      slot,
    });
    return key || value;
  } catch {
    return value;
  }
}

interface HeavyImageFields {
  url?: string;
  previewUrl?: string;
  originalUrl?: string;
  cropData?: CropMetadata;
}

/**
 * Drop the duplicate full-resolution copies local preview components do not
 * need after an R2 upload, so the store and localStorage draft stay lean.
 */
export function stripHeavyImageFields<T extends HeavyImageFields>(image: T): T {
  const { previewUrl, originalUrl, cropData, ...rest } = image;
  const next: Record<string, unknown> = { ...rest };
  if (previewUrl && !isDataUrl(previewUrl)) next.previewUrl = previewUrl;
  if (originalUrl && !isDataUrl(originalUrl)) next.originalUrl = originalUrl;
  if (cropData) {
    const { originalImage, ...cropRest } = cropData;
    void originalImage;
    next.cropData = cropRest;
  }
  return next as T;
}

/**
 * Upload the images inside a single `BrandImageData` slot to R2 and strip the
 * duplicate inline copies.
 */
export async function uploadBenefitBrandImage<
  T extends BrandImageData | null | undefined,
>(image: T, params: { clientId?: string | null; fileName?: string; slot: BrandingSlot }): Promise<T> {
  if (!image) return image;
  const uploadedUrl = await uploadBenefitDataUrl({
    value: image.url,
    clientId: params.clientId,
    fileName: params.fileName || image.fileName || "benefit-image.png",
    slot: params.slot,
  });
  return stripHeavyImageFields({
    ...image,
    url: uploadedUrl || image.url,
  }) as T;
}
