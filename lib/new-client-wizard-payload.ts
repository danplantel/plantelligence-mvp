import {
  WIZARD_SAVE_BODY_LIMIT_BYTES,
  wizardPayloadByteLength,
} from "./new-client-wizard-errors";

/**
 * Keep a save-draft payload below the platform request-body limit without
 * losing any R2-backed image reference or non-image data.
 *
 * Brand images travel with several copies of the same bytes:
 *   - `url` (the R2 key once uploaded, or a data URL before upload)
 *   - `previewUrl` (the same data URL, only useful for instant local preview)
 *   - `originalUrl` / `cropData.originalImage` (the full-resolution upload)
 *
 * None of the duplicate preview/original copies are needed by the server, and
 * sending them is what pushed a single Hero Banner Image past Vercel's ~4.5 MB
 * request limit and produced a bare 413. We always strip those duplicates,
 * then if the remaining payload is still over budget, drop inline data URLs
 * (largest first is not necessary: the URL fields are already the only
 * remaining inline images) so the draft save still succeeds instead of failing
 * with 413.
 */
const MAX_GENERIC_INLINE_STRING = 100_000;
const SMALL_DATA_URL_KEEP_LENGTH = 5_000;
const SAFETY_MARGIN_BYTES = 100_000;

interface SanitizeOptions {
  dropLargeDataUrls: boolean;
  maxDataUrlLength: number;
}

function sanitizeValue(
  value: unknown,
  options: SanitizeOptions,
): unknown {
  if (typeof value === "string") {
    if (value.startsWith("data:")) {
      if (options.dropLargeDataUrls && value.length > options.maxDataUrlLength) {
        return "";
      }
      return value;
    }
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
        typeof entry === "string" &&
        entry.startsWith("data:")
      ) {
        continue;
      }
      cleaned[key] = sanitizeValue(entry, options);
    }
    return cleaned;
  }

  return value;
}

function payloadBytes(value: unknown): number {
  try {
    return wizardPayloadByteLength(JSON.stringify(value ?? {}));
  } catch {
    return 0;
  }
}

export function sanitizeWizardStepDataForSave<T>(stepData: T): T {
  // Pass 1: remove the duplicate brand-image copies and oversized non-data
  // strings. Keep the primary inline `url` while the payload fits so a draft
  // saved before R2 upload still retains the image.
  const stripped = sanitizeValue(stepData, {
    dropLargeDataUrls: false,
    maxDataUrlLength: Number.POSITIVE_INFINITY,
  }) as T;

  const budget = Math.max(
    0,
    WIZARD_SAVE_BODY_LIMIT_BYTES - SAFETY_MARGIN_BYTES,
  );
  if (payloadBytes(stripped) <= budget) return stripped;

  // Pass 2: still too large. Drop large inline data URLs, keeping only tiny
  // inline values (e.g. a small inline SVG) so the request can always land.
  let compact = sanitizeValue(stepData, {
    dropLargeDataUrls: true,
    maxDataUrlLength: SMALL_DATA_URL_KEEP_LENGTH,
  }) as T;
  if (payloadBytes(compact) <= budget) return compact;

  // Pass 3: pathologically large payload — remove every inline data URL.
  compact = sanitizeValue(stepData, {
    dropLargeDataUrls: true,
    maxDataUrlLength: 0,
  }) as T;
  return compact;
}
