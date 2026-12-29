/**
 * Logo contrast for the Plans tables.
 *
 * A plan whose logo is white lettering on a transparent PNG disappears on the
 * dashboard's white surface in light mode. The fix is a contrast plate behind
 * the logo, but the plate must be chosen per logo — a dark logo needs the
 * opposite treatment, and a logo that ships its own opaque background needs no
 * plate at all (the artwork already paints its own backdrop).
 *
 * Everything here is derived from the logo's own pixels:
 *
 *   light     mostly bright, transparent artwork  → dark plate in light mode
 *   dark      mostly dark, transparent artwork    → light plate in dark mode
 *   mixed     no clear winner                     → no plate
 *   opaque    full-bleed artwork with its own background → no plate
 *   unknown   nothing measured yet / unreadable   → no plate
 *
 * Classification uses WCAG relative luminance, so "bright" means what a reader
 * perceives, not the raw RGB average.
 */

/** WCAG relative luminance at or above which artwork reads as light. */
export const LOGO_LIGHT_LUMINANCE = 0.6;
/** WCAG relative luminance at or below which artwork reads as dark. */
export const LOGO_DARK_LUMINANCE = 0.2;
/**
 * Share of the sampled rectangle that is opaque at or above which the artwork
 * is treated as carrying its own background (a full-bleed rectangle), so no
 * plate is needed. Transparent-background logos sample far below this — the
 * letters are a small fraction of the canvas.
 */
export const LOGO_OPAQUE_COVERAGE = 0.9;
/** Alpha at or above which a pixel counts as artwork rather than empty space. */
export const LOGO_OPAQUE_ALPHA = 128;
/** Longest edge of the canvas the logo is scaled onto before sampling. */
export const LOGO_SAMPLE_SIZE = 64;

export type LogoArtworkTone =
  | "light"
  | "dark"
  | "mixed"
  | "opaque"
  | "unknown";

export interface LogoArtworkSummary {
  /** Pixels opaque enough to be artwork. */
  opaque: number;
  /** Pixels sampled, artwork or empty space. */
  total: number;
  /** `opaque / total` — 1 for a full-bleed image, small for a cut-out wordmark. */
  opaqueShare: number;
  /** Mean WCAG relative luminance of the opaque pixels; 0 when there are none. */
  meanLuminance: number;
  /** Share of opaque pixels above {@link LOGO_LIGHT_LUMINANCE}. */
  brightShare: number;
  /** Share of opaque pixels below {@link LOGO_DARK_LUMINANCE}. */
  darkShare: number;
}

/**
 * WCAG 2.x relative luminance of an sRGB colour (0 = black, 1 = white).
 */
export function relativeLuminance(r: number, g: number, b: number): number {
  const channel = (value: number) => {
    const s = value / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return (
    0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
  );
}

/**
 * Summarise RGBA pixel data (as returned by `CanvasRenderingContext2D.getImageData`).
 * Pixels below `alphaThreshold` are treated as empty space and do not dilute the
 * luminance figures.
 */
export function summariseLogoArtwork(
  data: Uint8ClampedArray | ArrayLike<number>,
  alphaThreshold: number = LOGO_OPAQUE_ALPHA,
): LogoArtworkSummary {
  const total = Math.floor(data.length / 4);
  let opaque = 0;
  let luminanceSum = 0;
  let bright = 0;
  let dark = 0;

  for (let i = 0; i + 3 < data.length; i += 4) {
    const alpha = data[i + 3];
    if (alpha < alphaThreshold) continue;
    opaque += 1;
    const luminance = relativeLuminance(data[i], data[i + 1], data[i + 2]);
    luminanceSum += luminance;
    if (luminance >= LOGO_LIGHT_LUMINANCE) bright += 1;
    if (luminance <= LOGO_DARK_LUMINANCE) dark += 1;
  }

  return {
    opaque,
    total,
    opaqueShare: total > 0 ? opaque / total : 0,
    meanLuminance: opaque > 0 ? luminanceSum / opaque : 0,
    brightShare: opaque > 0 ? bright / opaque : 0,
    darkShare: opaque > 0 ? dark / opaque : 0,
  };
}

/**
 * Decide which contrast treatment a logo's artwork needs.
 */
export function classifyLogoArtwork(
  data: Uint8ClampedArray | ArrayLike<number>,
): LogoArtworkTone {
  const summary = summariseLogoArtwork(data);
  if (summary.opaque === 0) return "unknown";
  if (summary.opaqueShare >= LOGO_OPAQUE_COVERAGE) return "opaque";
  if (summary.meanLuminance >= LOGO_LIGHT_LUMINANCE) return "light";
  if (summary.meanLuminance <= LOGO_DARK_LUMINANCE) return "dark";
  return "mixed";
}

/**
 * Tailwind classes for the plate behind a logo tile.
 *
 * The plate is the inverse of the artwork: light artwork gets a dark slate
 * plate in light mode that disappears once the surface itself is dark, and
 * dark artwork gets a white plate in dark mode. Anything ambiguous gets nothing.
 */
export function logoPlateClass(tone: LogoArtworkTone): string {
  switch (tone) {
    case "light":
      return "bg-slate-900 dark:bg-transparent";
    case "dark":
      return "bg-transparent dark:bg-white";
    default:
      return "bg-transparent";
  }
}

/** Resolved tone per display URL, so a re-render never re-reads the pixels. */
const toneCache = new Map<string, Promise<LogoArtworkTone>>();

/** Forget cached analyses (tests only). */
export function clearLogoArtworkCache(): void {
  toneCache.clear();
}

/**
 * Only cross-origin http(s) images need `crossOrigin="anonymous"`: without it
 * the canvas would be tainted. Same-origin proxies and `data:` URLs never taint.
 */
function needsAnonymousCors(url: string): boolean {
  if (url.startsWith("data:") || url.startsWith("blob:")) return false;
  if (url.startsWith("/")) return false;
  if (typeof window === "undefined") return true;
  try {
    const parsed = new URL(url, window.location.href);
    return parsed.origin !== window.location.origin;
  } catch {
    return true;
  }
}

function loadLogoImage(
  url: string,
  crossOrigin: string | null,
): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    if (crossOrigin) image.crossOrigin = crossOrigin;
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Logo could not be loaded"));
    image.src = url;
  });
}

/**
 * Analyse a logo's pixels and return its {@link LogoArtworkTone}.
 *
 * Loads through an `Image` (not `fetch`) so the browser's HTTP cache answers the
 * same URL the `<img>` already requested, and never blocks on CORS: an image the
 * canvas refuses to read simply resolves to `"unknown"`, which draws no plate.
 * Failures are not cached so a later mount can retry.
 */
export function analyseLogoArtwork(
  src: string | null | undefined,
): Promise<LogoArtworkTone> {
  const url = typeof src === "string" ? src.trim() : "";
  if (!url) return Promise.resolve("unknown");
  if (typeof document === "undefined") return Promise.resolve("unknown");

  const cached = toneCache.get(url);
  if (cached) return cached;

  const pending = (async (): Promise<LogoArtworkTone> => {
    try {
      const image = await loadLogoImage(
        url,
        needsAnonymousCors(url) ? "anonymous" : null,
      );
      const width = image.naturalWidth || image.width;
      const height = image.naturalHeight || image.height;
      if (!width || !height) throw new Error("Logo has no size");

      const scale = Math.min(1, LOGO_SAMPLE_SIZE / Math.max(width, height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("Canvas unavailable");
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      return classifyLogoArtwork(data);
    } catch {
      toneCache.delete(url);
      return "unknown";
    }
  })();

  toneCache.set(url, pending);
  return pending;
}
