import { fitHeadlineLines } from "@/lib/marketing/fit-headline-lines";
import {
  flyerColorDefaultMode,
  type FlyerColorTextField,
} from "@/lib/marketing/flyer-color-fields";
import {
  hasAccentMarkup,
  parseAccentMarkup,
} from "@/lib/marketing/flyer-headline-markup";

/**
 * Helpers for the flyer editor's Color button and the live cue inside its
 * Headline input.
 *
 * A template renders only part of its headline in the accent colour — the
 * closing wrapped line on TopicalTemplate1, the closing two words on the photo
 * headlines — and that accent follows the Flyer Theme: brand themes use the
 * plan's accent (`accentColor`), while Light/Dark keep the template's own
 * preset colour. An explicit `{#accent}…{/}` selection (from the Color button
 * with text highlighted) overrides that designed portion.
 */

/** Each template's preset accent (used when Light/Dark pass no brand accent). */
export const FLYER_TEMPLATE_HEADLINE_ACCENTS: Record<string, string> = {
  TopicalTemplate1: "#ce8c2b",
  TopicalTemplate2: "#ED1C24",
  TopicalTemplate3: "#ce8c2b",
  TopicalTemplate4: "#ce8c2b",
  TopicalTemplate5: "#8cc3e6",
  MeetingTemplate1: "#ce8c2b",
  MeetingTemplate2: "#bb995a",
  MeetingTemplate3: "#c88828",
};

/** The actual accent a template's coloured headline text wears. */
export function flyerHeadlineAccentColor(
  template: string,
  accentColor?: string,
): string | undefined {
  const preset = FLYER_TEMPLATE_HEADLINE_ACCENTS[template];
  if (!preset) return undefined;
  return accentColor || preset;
}

export interface HeadlineColorSegment {
  text: string;
  accent: boolean;
}

/**
 * The single-line text the Headline field shows: accent markers are hidden and
 * explicit line breaks become spaces so "All Your Benefits.\nOne Place." reads
 * "All Your Benefits. One Place."
 */
export function headlineDisplayText(value: string): string {
  return parseAccentMarkup(value)
    .map((item) => (item.char === "\n" ? " " : item.char))
    .join("");
}

/** Group visible characters into plain/accent runs for the editor field. */
function markupSegments(value: string): HeadlineColorSegment[] {
  const segments: HeadlineColorSegment[] = [];
  for (const item of parseAccentMarkup(value)) {
    const char = item.char === "\n" ? " " : item.char;
    const last = segments[segments.length - 1];
    if (last && last.accent === item.accent) last.text += char;
    else segments.push({ text: char, accent: item.accent });
  }
  return segments;
}

/** Split text into word and whitespace tokens, preserving original spacing. */
function tokenizeLine(line: string): string[] {
  return line.match(/\S+|\s+/g) ?? [];
}

/**
 * Break the headline into plain/accent runs for the Headline field's colouring.
 * Explicit accent markers win; otherwise the template's designed portion is
 * used (the wrapped closing line/wording, or the closing two words).
 */
export function headlineColorSegments(
  value: string,
  template: string,
  field: FlyerColorTextField = "headline",
): HeadlineColorSegment[] {
  // Explicit `{#accent}` markers always win over a template's designed default.
  if (hasAccentMarkup(value)) return markupSegments(value);

  const display = headlineDisplayText(value);
  const mode = flyerColorDefaultMode(template, field);
  if (mode === "all") return [{ text: display, accent: true }];
  if (mode === "none") return [{ text: display, accent: false }];

  if (mode === "closing-line") {
    // Score the same wrapped lines the template prints so the cue matches the
    // preview even when a long headline wraps inside its column.
    const fitted = fitHeadlineLines(value, {
      maxWidth: 350 - 68 - 20,
      maxFont: 54,
      minFont: 24,
      maxLines: 3,
    });
    const accent = fitted.lines[fitted.lines.length - 1] ?? "";
    if (!accent) return [{ text: display, accent: false }];
    const trimmedEnd = display.trimEnd().length;
    const exactStart = display.lastIndexOf(accent, trimmedEnd);
    const accentStart =
      exactStart >= 0 && exactStart + accent.length === trimmedEnd
        ? exactStart
        : Math.max(0, trimmedEnd - accent.length);
    const accentEnd = Math.min(display.length, accentStart + accent.length);
    const segments: HeadlineColorSegment[] = [];
    if (accentStart > 0) {
      segments.push({ text: display.slice(0, accentStart), accent: false });
    }
    segments.push({ text: display.slice(accentStart, accentEnd), accent: true });
    if (accentEnd < display.length) {
      segments.push({ text: display.slice(accentEnd), accent: false });
    }
    return segments;
  }

  // `closing-words`
  const tokens = tokenizeLine(display);
  const totalWords = tokens.filter((token) => /\S/.test(token)).length;
  const tailStart = Math.max(0, totalWords - Math.min(2, totalWords));
  let wordIndex = 0;
  return tokens.map((token) => {
    if (!/\S/.test(token)) return { text: token, accent: false };
    const accent = wordIndex >= tailStart;
    wordIndex += 1;
    return { text: token, accent };
  });
}
