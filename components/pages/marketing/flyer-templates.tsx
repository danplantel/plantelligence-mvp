"use client";

import { useBrandingImageUrl } from "@/hooks/useBrandingImageUrl";
import { formatPhoneWithExtension } from "@/lib/phone-utils";
import {
  fitHeadlineLines,
  wrapHeadlineText,
  wrapSingleLine,
} from "@/lib/marketing/fit-headline-lines";
import {
  flyerSupportsColoredText,
} from "@/lib/marketing/flyer-color-fields";
import { flyerHeadlineAccentColor } from "@/lib/marketing/flyer-headline-color";
import {
  hasAccentMarkup,
  mapAccentMarkup,
  truncateAccentMarkup,
} from "@/lib/marketing/flyer-headline-markup";

export { fitHeadlineLines, wrapSingleLine };

export type FlyerTemplateId = "TopicalTemplate1" | "TopicalTemplate2" | "TopicalTemplate3" | "TopicalTemplate4" | "TopicalTemplate5" | "MeetingTemplate1" | "MeetingTemplate2" | "MeetingTemplate3";

/**
 * Regions of the flyer that map to an editor field. Preview-only chrome reads
 * `data-flyer-field` from a click to scroll/focus the matching Step 4 field.
 */
export type FlyerEditableField =
  | "headline"
  | "subtitle"
  | "body"
  | "contactPhone"
  | "contactEmail"
  | "scanText"
  | "qrLink"
  | "headerImage"
  | "headerLogos"
  | "disclaimer";

/** Percentage-based focal point (0-100) for the custom flyer header image. */
export interface FlyerImagePosition {
  x: number;
  y: number;
}

/** One meeting/session shown on multi-session meeting flyers. */
export interface FlyerMeetingSession {
  id?: string;
  /** Card label, e.g. "SESSION 1". */
  label?: string;
  /** Pre-formatted time, e.g. "10:00 AM". */
  time?: string;
  /** Location / room / platform. */
  location?: string;
  /** ISO date for the session. */
  date?: string;
  /** Benefits category tied to this meeting (e.g. "Group Health"). */
  category?: string;
}

export interface FlyerPreviewProps {
  headline: string;
  body: string;
  ctaText: string;
  bgColor: string;
  startDate: string;
  planName: string;
  planLogo?: string;
  organizationLogo?: string;
  /**
   * Up to three extra sponsor/carrier logos shown to the right of the vertical
   * divider in the header of templates that support a logo band
   * (currently `TopicalTemplate1`). The divider itself only renders when at
   * least one additional logo is present.
   */
  additionalLogos?: string[];
  disclaimerText?: string;
  flyerImage?: string;
  flyerQrUrl?: string;
  flyerQrDataUrl?: string;
  meetingTime?: string;
  meetingLocation?: string;
  /** Meeting type (e.g. "Open Enrollment Meeting") — used by MeetingTemplate2's eyebrow. */
  meetingType?: string;
  /**
   * Contact number for the footer's "Questions?" line. Left undefined the
   * template shows its default number; an empty string hides it.
   */
  contactPhone?: string;
  /**
   * Contact email for the footer's "Questions?" block. A phone and an email can
   * be printed together (email on the line beneath the phone), one on its own,
   * or neither (the contact block disappears).
   */
  contactEmail?: string;
  /** Multiple selected meetings — MeetingTemplate2 renders them as session cards. */
  meetingSessions?: FlyerMeetingSession[];
  flyerSubtitle?: string;
  flyerTemplate: FlyerTemplateId;
  flyerLanguage?: "en" | "es";
  /**
   * Accent for the headline/subtitle text when the flyer wears a brand theme:
   * the plan's Primary or Secondary colour. Left undefined for the Light and
   * Dark themes, which keep the templates' own gold.
   */
  accentColor?: string;
  /**
   * Whether the headline wears the template's accent colour. Primary / Secondary
   * / Custom supply `accentColor`; Light and Dark keep the template's own
   * present colour. Left undefined the templates colour the headline as before
   * (true), so saved flyers written before the toggle render unchanged.
   */
  headlineColor?: boolean;
  /** Same Color switch for the Subtitle field (`{#accent}` runs). */
  subtitleColor?: boolean;
  /** Same Color switch for the Body Text field (`{#accent}` runs). */
  bodyColor?: boolean;
  /**
   * Prints a help-line badge in the footer offering the OTHER language — an
   * "Ayuda en español" bubble on an English flyer, "Listen in English" on a
   * Spanish one — so the flyer can name a second language without switching
   * its own copy (that is `flyerLanguage`). Every design now ends in
   * `QRFooter`, so the editor offers it for every flyer template.
   */
  showHelpLine?: boolean;
  /** Prints the QR code's destination URL on the footer band (defaults true). */
  showQrLink?: boolean;
  /** Overrides the large scan call-to-action in the QR footer. */
  scanText?: string;
  /** Focal point (percentage) for the custom header image — centered by default. */
  flyerImagePosition?: FlyerImagePosition;
  /** Natural width of the custom flyer image (px). Required for accurate positioning. */
  flyerImageWidth?: number | null;
  /** Natural height of the custom flyer image (px). Required for accurate positioning. */
  flyerImageHeight?: number | null;
  /** Benefits category this flyer template belongs to (e.g. "Retirement"). */
  benefitsCategory?: string;
  /** Unique suffix appended to SVG id attributes to avoid collisions when multiple previews coexist. */
  idSuffix?: string;
  /** Override the default SVG className (e.g. strip border/shadow for thumbnails). */
  className?: string;
}

/**
 * Templates whose footer (`QRFooter`) can print the help-line badge.
 * Every flyer template now ends in `QRFooter`, so every template offers it.
 */
export const FLYER_TEMPLATES_WITH_HELP_LINE: readonly FlyerTemplateId[] = [
  "TopicalTemplate1",
  "TopicalTemplate2",
  "TopicalTemplate3",
  "TopicalTemplate4",
  "TopicalTemplate5",
  "MeetingTemplate1",
  "MeetingTemplate2",
  "MeetingTemplate3",
];

/**
 * Templates whose white header band has room for up to three extra advisor
 * logos beside the plan sponsor's mark (the others print no logo row, so the
 * editor hides the section for them).
 */
export const FLYER_TEMPLATES_WITH_HEADER_LOGOS: readonly FlyerTemplateId[] = [
  "TopicalTemplate1",
  "TopicalTemplate5",
  "MeetingTemplate2",
  "MeetingTemplate3",
];

/**
 * Templates whose headline has an accent treatment the advisor can toggle off
 * with the Color button under the Headline input. Light and Dark keep the
 * template's own preset colour; a brand theme moves it to `accentColor`.
 */
export const FLYER_TEMPLATES_WITH_HEADLINE_COLOR: readonly FlyerTemplateId[] = [
  "TopicalTemplate1",
  "TopicalTemplate2",
  "TopicalTemplate3",
  "TopicalTemplate4",
  "TopicalTemplate5",
  "MeetingTemplate1",
  "MeetingTemplate2",
  "MeetingTemplate3",
].filter((id) => flyerSupportsColoredText(id, "headline")) as FlyerTemplateId[];

/** Default benefits category for each flyer template. All current templates map to "Retirement". */
export const FLYER_TEMPLATE_BENEFITS_CATEGORY: Record<FlyerTemplateId, string> = {
  TopicalTemplate1: "Retirement",
  TopicalTemplate2: "Retirement",
  TopicalTemplate3: "Retirement",
  TopicalTemplate4: "Retirement",
  TopicalTemplate5: "Retirement",
  MeetingTemplate1: "Retirement",
  MeetingTemplate2: "Retirement",
  MeetingTemplate3: "Retirement",
};

/** Per-template copy limits. Templates without an entry keep the shared caps. */
export interface FlyerTemplateCharLimits {
  headline?: number;
  subtitle?: number;
  body?: number;
  disclaimer?: number;
}

export const FLYER_TEMPLATE_CHAR_LIMITS: Partial<
  Record<FlyerTemplateId, FlyerTemplateCharLimits>
> = {
  TopicalTemplate1: { headline: 30, subtitle: 30, body: 125, disclaimer: 425 },
  // The Benefits Hub template prints no subtitle; its three-line body block
  // holds the same 125 visible characters as TopicalTemplate1.
  TopicalTemplate5: { body: 125 },
  // Meeting flyers cap each field at what its layout can actually show: the
  // hero headline wraps over a few lines and the single-meeting body is short.
  MeetingTemplate1: { headline: 60, subtitle: 60, body: 200, disclaimer: 425 },
  MeetingTemplate2: { headline: 44, subtitle: 38, body: 180, disclaimer: 425 },
  MeetingTemplate3: { headline: 48, subtitle: 38, body: 150, disclaimer: 425 },
};

// ── Shared helpers ────────────────────────────────────────────

export function truncateText(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return text.slice(0, maxLen - 3) + "...";
}

export function adjustColor(hex: string, amount: number): string {
  const num = parseInt(hex.replace("#", ""), 16);
  const r = Math.min(255, Math.max(0, ((num >> 16) & 0xff) + amount));
  const g = Math.min(255, Math.max(0, ((num >> 8) & 0xff) + amount));
  const b = Math.min(255, Math.max(0, (num & 0xff) + amount));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}

/**
 * Whether a theme surface is light enough to need dark ink.
 *
 * The flyer themes are the plan's own brand colours, so this cannot be a fixed
 * list — a light plan colour and a navy one both have to stay readable. Uses
 * Rec. 601 perceived brightness, which is what reads correctly at flyer sizes
 * (a saturated teal is "dark" here, so its white headings stay legible).
 */
export function isLightSurface(hex: string): boolean {
  return surfaceBrightness(hex) > 150;
}

/**
 * Rec. 601 perceived brightness of a hex colour, 0 (black) – 255 (white).
 *
 * Used both to pick ink for a surface and to decide how much contrast a colour
 * still needs: a deep blue (#1a0ea4 ≈ 35) needs far more help behind it than a
 * mid blue (#0b57cf ≈ 78).
 */
export function surfaceBrightness(hex: string): number {
  const match = /^#?([0-9a-f]{6})$/i.exec((hex || "").trim());
  if (!match) return 0;
  const num = parseInt(match[1], 16);
  return (
    0.299 * ((num >> 16) & 0xff) +
    0.587 * ((num >> 8) & 0xff) +
    0.114 * (num & 0xff)
  );
}

/** Parse `#rrggbb` into channels; `null` when the value is not a hex colour. */
function readChannels(hex: string): [number, number, number] | null {
  const match = /^#?([0-9a-f]{6})$/i.exec((hex || "").trim());
  if (!match) return null;
  const num = parseInt(match[1], 16);
  return [(num >> 16) & 0xff, (num >> 8) & 0xff, num & 0xff];
}

/** WCAG relative luminance (0–1) — what contrast ratios are measured with. */
export function relativeLuminance(hex: string): number {
  const channels = readChannels(hex);
  if (!channels) return 0;
  const [r, g, b] = channels.map((value) => {
    const scaled = value / 255;
    return scaled <= 0.03928
      ? scaled / 12.92
      : Math.pow((scaled + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two colours (1:1 – 21:1). */
export function contrastRatio(foreground: string, background: string): number {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  const [light, dark] = a >= b ? [a, b] : [b, a];
  return (light + 0.05) / (dark + 0.05);
}

/**
 * Split wrapped headline lines into a lead and an emphasised tail.
 *
 * The meeting flyers highlight the last two words of the headline in the accent
 * colour — previously that fell out of a hardcoded "Join Us for" prefix. Doing it
 * by words keeps the effect whatever the advisor types, and keeps the wrap: each
 * line returns the slice of the lead and the slice of the tail that belongs to it.
 */
export function splitHeadlineEmphasis(
  lines: string[],
): { lead: string; tail: string }[] {
  const wordsByLine = lines.map((line) =>
    line.split(/\s+/).filter((word) => word.length > 0),
  );
  const totalWords = wordsByLine.reduce((sum, words) => sum + words.length, 0);
  const tailStart = Math.max(0, totalWords - Math.min(2, totalWords));

  let cursor = 0;
  return wordsByLine.map((words) => {
    const start = cursor;
    cursor += words.length;
    const lead: string[] = [];
    const tail: string[] = [];
    words.forEach((word, index) => {
      if (start + index >= tailStart) tail.push(word);
      else lead.push(word);
    });
    return { lead: lead.join(" "), tail: tail.join(" ") };
  });
}

/** Blend `from` toward `to` by `amount` (0 = from, 1 = to). */
export function mixHex(from: string, to: string, amount: number): string {
  const a = readChannels(from);
  const b = readChannels(to);
  if (!a || !b) return from;
  const t = Math.max(0, Math.min(1, amount));
  const channel = (index: number) =>
    Math.round(a[index] + (b[index] - a[index]) * t);
  return `#${((channel(0) << 16) | (channel(1) << 8) | channel(2))
    .toString(16)
    .padStart(6, "0")}`;
}

/**
 * The colour a headline accent should actually be drawn in.
 *
 * A brand accent is chosen for logos and buttons, not for 40px type over a
 * photograph: a deep blue (#1a0ea4) all but vanishes on the hero. Rather than
 * fight that with the scrim, the accent is tinted toward white until it clears
 * the contrast floor against the scrim, so the coloured line still reads as the
 * brand colour — just light enough to see.
 */
export function readableAccent(
  color: string,
  background: string,
  minRatio = 4.5,
): string {
  if (!readChannels(color)) return "#ffffff";
  if (contrastRatio(color, background) >= minRatio) return color;
  for (let step = 1; step <= 8; step += 1) {
    const candidate = mixHex(color, "#ffffff", (step / 8) * 0.9);
    if (contrastRatio(candidate, background) >= minRatio) return candidate;
  }
  return "#ffffff";
}

/**
 * The ink a coloured label should use on a given surface.
 *
 * Same idea as {@link readableAccent}, but it moves toward whichever end the
 * surface calls for: white on a dark band, the flyers' dark ink on a light one.
 * That is what keeps the gold QR URL legible when the flyer itself is gold —
 * the label stays in the accent's family, just deep enough to read.
 */
export function readableInk(
  color: string,
  background: string,
  minRatio = 3,
): string {
  // Whichever end of the scale actually wins on this background — a mid-tone
  // like gold is "dark" by brightness yet dark ink still contrasts far better.
  const target =
    contrastRatio("#05091f", background) >= contrastRatio("#ffffff", background)
      ? "#05091f"
      : "#ffffff";
  if (!readChannels(color)) return target;
  if (contrastRatio(color, background) >= minRatio) return color;
  for (let step = 1; step <= 8; step += 1) {
    const candidate = mixHex(color, target, (step / 8) * 0.9);
    if (contrastRatio(candidate, background) >= minRatio) return candidate;
  }
  return target;
}

/** Ink for text drawn on a theme surface (the flyer's header/footer bands). */
function themeInk(hex: string): string {
  return isLightSurface(hex) ? "#05091f" : "#ffffff";
}

/**
 * Deepen a theme colour for use as a photographic scrim.
 *
 * `factor` multiplies each channel (0.6 = 60%), so the hue survives — an
 * additive darken would drift a brand colour toward grey. An unparseable value
 * falls back to the templates' navy rather than to black.
 */
export function darkenSurface(hex: string, factor: number): string {
  const match = /^#?([0-9a-f]{6})$/i.exec((hex || "").trim());
  if (!match) return "#0b1733";
  const num = parseInt(match[1], 16);
  const channel = (shift: number) =>
    Math.max(0, Math.min(255, Math.round(((num >> shift) & 0xff) * factor)));
  return `#${((channel(16) << 16) | (channel(8) << 8) | channel(0))
    .toString(16)
    .padStart(6, "0")}`;
}

function useFlyerHelpers(startDate: string, meetingTime?: string) {
  const formatDate = (d: string) => {
    if (!d) return "";
    try {
      // If the date includes a time component, parse as full ISO date
      // so timezone offsets (e.g. "Z" suffix) are handled correctly
      if (d.includes("T")) {
        const parsed = new Date(d);
        if (!isNaN(parsed.getTime())) {
          return parsed.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
        }
      }
      // Plain date string (e.g. "2026-07-29") — use local parts constructor
      const clean = d.split("T")[0].split(" ")[0];
      const [y, m, day] = clean.split("-").map(Number);
      const parsed = new Date(y, m - 1, day);
      if (isNaN(parsed.getTime())) return d;
      return parsed.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
    } catch { return d; }
  };
  const formatTime12h = (t: string) => {
    if (!t) return "";
    try {
      const [h, m] = t.split(":").map(Number);
      if (isNaN(h) || isNaN(m)) return t;
      const ampm = h >= 12 ? "PM" : "AM";
      const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
      return `${h12}:${m.toString().padStart(2, "0")} ${ampm}`;
    } catch { return t; }
  };
  const wrapText = (text: string, maxChars: number): string[] => {
    // ── 1. Extract color spans and strip markers to get plain text ──
    const spans: Array<{ start: number; end: number; hex: string }> = [];
    let plainText = "";
    let rawIdx = 0;
    let colorStack: Array<{ hex: string; plainStart: number }> = [];
    while (rawIdx < text.length) {
      // Check for bold marker (ignore for wrapping — just copy through)
      const colStart = text.slice(rawIdx).match(/^\{#([0-9a-fA-F]{6}|accent)\}/);
      const colEndMatch = rawIdx > 0 ? text.slice(rawIdx).match(/^\{\/\}/) : null;
      if (colStart) {
        colorStack.push({ hex: colStart[1], plainStart: plainText.length });
        rawIdx += colStart[0].length;
      } else if (colEndMatch && colorStack.length > 0) {
        const span = colorStack.pop()!;
        spans.push({ start: span.plainStart, end: plainText.length, hex: span.hex });
        rawIdx += colEndMatch[0].length;
      } else {
        plainText += text[rawIdx];
        rawIdx++;
      }
    }
    // ── 2. Wrap the clean plain text ──
    const paragraphs = plainText.split("\n");
    const plainLines: string[] = [];
    for (const rawParagraph of paragraphs) {
      // A line opened with "- " is the advisor's bullet marker: print it as a
      // real bullet glyph. One character for one, so the span offsets above hold.
      const paragraph = rawParagraph.replace(/^(\s*)-\s+/, "$1\u2022 ");
      if (paragraph === "") { plainLines.push(""); continue; }
      const words = paragraph.split(" ");
      let current = "";
      for (const word of words) {
        const test = (current + " " + word).trim();
        if (test.length > maxChars) {
          plainLines.push(current.trim());
          current = word;
        } else {
          current = test;
        }
      }
      if (current.trim()) plainLines.push(current.trim());
    }
    if (plainLines.length === 0) return [text];
    // ── 3. Map spans back into wrapped lines ──
    let charOffset = 0;
    return plainLines.map((line, li) => {
      const lineStart = charOffset;
      const lineEnd = charOffset + line.length;
      charOffset += line.length + 1; // +1 for the space/line separator
      let result = "";
      let cursor = 0;
      for (const span of spans) {
        const s = Math.max(span.start, lineStart);
        const e = Math.min(span.end, lineEnd);
        if (s < e) {
          // Copy text before this span
          result += line.slice(cursor, s - lineStart);
          result += `{#${span.hex}}${line.slice(s - lineStart, e - lineStart)}{/}`;
          cursor = e - lineStart;
        }
      }
      result += line.slice(cursor);
      return result;
    });
  };
  return {
    formattedDate: formatDate(startDate),
    formattedTime: formatTime12h(meetingTime || ""),
    wrapText,
  };
}

// ── Body text parsing helpers (bullet-point support) ──────────

export type BodyPart = { kind: "text"; text: string } | { kind: "bullet"; text: string };

/** Check if body text contains explicit bullet markers (`- `, `* `, `• `) */
export function hasUserBullets(body: string): boolean {
  if (!body) return false;
  return body.split("\n").some((line) => /^\s*-\s/.test(line));
}

/** Parse body text into segments, preserving bullet-point structure */
export function parseBodySegments(body: string): BodyPart[] {
  if (!body) return [];
  const lines = body.split("\n");
  const parts: BodyPart[] = [];
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) {
      // Preserve empty lines (from /n/n double newlines) as blank text parts
      parts.push({ kind: "text", text: "" });
      continue;
    }
    const match = trimmed.match(/^-\s+(.+)/);
    if (match) {
      parts.push({ kind: "bullet", text: match[1] });
    } else {
      parts.push({ kind: "text", text: trimmed });
    }
  }
  return parts;
}

type FlyerCopyToken = {
  raw: string;
  width: number;
  kind: "bold" | "italic" | "colorOpen" | "colorClose" | "bullet" | "text";
};

/**
 * Split flyer copy into content characters and the marker tokens that only
 * format it: `**` bold, `_…_` italic, `{#rrggbb}…{/}` color, the leading `- `
 * of a bullet line, and line breaks themselves. Content tokens carry width 1;
 * markers carry width 0.
 */
function flyerCopyTokens(text: string): FlyerCopyToken[] {
  const tokens: FlyerCopyToken[] = [];
  let italicOpen = false;
  for (let i = 0; i < text.length; ) {
    const rest = text.slice(i);
    if (rest.startsWith("**")) {
      tokens.push({ raw: "**", width: 0, kind: "bold" });
      i += 2;
      continue;
    }
    if (rest.startsWith("{/}")) {
      tokens.push({ raw: "{/}", width: 0, kind: "colorClose" });
      i += 3;
      continue;
    }
    const color = rest.match(/^\{#(?:[0-9a-fA-F]{6}|accent)\}/);
    if (color) {
      tokens.push({ raw: color[0], width: 0, kind: "colorOpen" });
      i += color[0].length;
      continue;
    }
    const atLineStart = i === 0 || text[i - 1] === "\n";
    if (atLineStart && text[i] === "-" && /[ \t]/.test(text[i + 1] ?? "")) {
      // The dash AND the space after it are the bullet marker — neither counts.
      const spaces = text.slice(i + 1).match(/^[ \t]+/)?.[0].length ?? 0;
      const raw = text.slice(i, i + 1 + spaces);
      tokens.push({ raw, width: 0, kind: "bullet" });
      i += raw.length;
      continue;
    }
    if (text[i] === "_") {
      // An underscore is an italic marker when it opens a pair on this line or
      // closes the pair already opened.
      const lineEnd = text.indexOf("\n", i);
      const lineRest = text.slice(i + 1, lineEnd === -1 ? undefined : lineEnd);
      if (italicOpen || lineRest.includes("_")) {
        italicOpen = !italicOpen;
        tokens.push({ raw: "_", width: 0, kind: "italic" });
        i += 1;
        continue;
      }
    }
    if (text[i] === "\n") {
      // Line breaks (Enter / new bullets) are structure, not typed content.
      italicOpen = false;
      tokens.push({ raw: "\n", width: 0, kind: "text" });
      i += 1;
      continue;
    }
    tokens.push({ raw: text[i], width: 1, kind: "text" });
    i += 1;
  }
  return tokens;
}

/**
 * Count a flyer copy field the way the advisor reads it. The marker characters
 * that only format the text — `**` around bold, `_` around italic,
 * `{#rrggbb}…{/}` around color, and the leading `-` of a bullet line — do not
 * count toward the limit.
 */
export function flyerTextLength(text: string): number {
  if (!text) return 0;
  return flyerCopyTokens(text).reduce((sum, token) => sum + token.width, 0);
}

/**
 * Trim a flyer copy field to at most `max` visible characters, keeping the
 * formatting markers intact (and closing any that the cut left open so the
 * flyer still renders the surviving text correctly).
 */
export function clampFlyerText(text: string, max: number): string {
  if (!text || flyerTextLength(text) <= max) return text;
  let visible = 0;
  let out = "";
  let openBold = false;
  let openItalic = false;
  let openColor = false;
  for (const token of flyerCopyTokens(text)) {
    if (token.kind === "bold") {
      openBold = !openBold;
      out += token.raw;
      continue;
    }
    if (token.kind === "italic") {
      openItalic = !openItalic;
      out += token.raw;
      continue;
    }
    if (token.kind === "colorOpen") {
      openColor = true;
      out += token.raw;
      continue;
    }
    if (token.kind === "colorClose") {
      openColor = false;
      out += token.raw;
      continue;
    }
    if (token.kind === "bullet") {
      out += token.raw;
      continue;
    }
    if (token.width > 0 && visible >= max) break;
    out += token.raw;
    visible += token.width;
  }
  if (openColor) out += "{/}";
  if (openItalic) out += "_";
  if (openBold) out += "**";
  return out;
}

/**
 * Toggle a formatting marker (`**` bold, `_` italic) around the current
 * selection. A collapsed caret inserts an empty pair with the caret parked in
 * the middle, so the advisor can just keep typing.
 */
export function toggleFlyerMarker(
  value: string,
  start: number,
  end: number,
  marker: string,
): { value: string; start: number; end: number } {
  const before = value.slice(0, start);
  const selected = value.slice(start, end);
  const after = value.slice(end);
  if (
    selected.length >= marker.length * 2 &&
    selected.startsWith(marker) &&
    selected.endsWith(marker)
  ) {
    const inner = selected.slice(marker.length, selected.length - marker.length);
    return { value: before + inner + after, start, end: start + inner.length };
  }
  if (before.endsWith(marker) && after.startsWith(marker)) {
    return {
      value: before.slice(0, -marker.length) + selected + after.slice(marker.length),
      start: start - marker.length,
      end: end - marker.length,
    };
  }
  if (start === end) {
    return {
      value: before + marker + marker + after,
      start: start + marker.length,
      end: start + marker.length,
    };
  }
  return {
    value: before + marker + selected + marker + after,
    start: start + marker.length,
    end: end + marker.length,
  };
}

/**
 * Toggle a `- ` bullet on every line the selection touches. If every touched
 * line already carries one, the bullets are removed instead.
 */
export function toggleFlyerBullets(
  value: string,
  start: number,
  end: number,
): { value: string; start: number; end: number } {
  const lineStart = value.lastIndexOf("\n", start - 1) + 1;
  const rawEnd = value.indexOf("\n", end);
  const lineEnd = rawEnd === -1 ? value.length : rawEnd;
  const lines = value.slice(lineStart, lineEnd).split("\n");
  const allBulleted = lines.every(
    (line) => line.trim() === "" || /^(\s*)-\s/.test(line),
  );
  const nextLines = lines.map((line) => {
    if (line.trim() === "") return line;
    if (allBulleted) return line.replace(/^(\s*)-\s/, "$1");
    return /^(\s*)-\s/.test(line) ? line : `- ${line}`;
  });
  const nextBlock = nextLines.join("\n");
  return {
    value: value.slice(0, lineStart) + nextBlock + value.slice(lineEnd),
    start: lineStart,
    end: lineStart + nextBlock.length,
  };
}

/**
 * Parse **bold**, _italic_ and color markers as SVG tspan elements.
 * `{#accent}…{/}` resolves to the supplied Flyer Theme accent; without one it
 * prints plain (inheriting the parent text's fill).
 */
export function renderFormattedText(line: string, accentColor?: string): React.ReactNode[] {
  if (!line.includes("**") && !line.includes("_") && !line.includes("{#")) return [line];
  const parts = line.split(/(\*\*[^*]+\*\*|_[^_]+_|\{[^}]+\}[^{]*\{\/\})/g);
  return parts.filter(Boolean).map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <tspan key={i} fontWeight="bold">{part.slice(2, -2)}</tspan>;
    }
    if (part.startsWith("_") && part.endsWith("_") && part.length > 2) {
      return <tspan key={i} fontStyle="italic">{part.slice(1, -1)}</tspan>;
    }
    const colorMatch = part.match(/^\{#([0-9a-fA-F]{6}|accent)\}(.*)\{\/\}$/);
    if (colorMatch) {
      if (colorMatch[1] === "accent") {
        return accentColor ? (
          <tspan key={i} fill={accentColor}>{colorMatch[2]}</tspan>
        ) : (
          <tspan key={i}>{colorMatch[2]}</tspan>
        );
      }
      return <tspan key={i} fill={`#${colorMatch[1]}`}>{colorMatch[2]}</tspan>;
    }
    // Plain text — inherits fontWeight and fill from parent <text>
    return part;
  });
}

/**
 * Render parsed body parts as SVG elements.
 * - `bullet` parts get a filled circle + text
 * - `text` parts get plain text
 * Long segments are wrapped across multiple lines.
 */
export function renderBodyParts(
  parts: BodyPart[],
  opts: {
    x: number;
    startY: number;
    lineHeight: number;
    maxChars: number;
    color?: string;
    fontSize?: number;
    fontWeight?: number | string;
    textAnchor?: "start" | "middle" | "end";
    bulletColor?: string;
    maxLines?: number;
    accentColor?: string;
  },
): React.ReactNode[] {
  const {
    x, startY, lineHeight, maxChars,
    color = "#333", fontSize = 14, fontWeight = 400,
    textAnchor = "start",
    bulletColor = "#333",
    maxLines = 20,
    accentColor,
  } = opts;

  const elements: React.ReactNode[] = [];
  let lineIndex = 0;
  let partIndex = 0;

  for (const part of parts) {
    if (lineIndex >= maxLines) break;

    if (part.kind === "bullet") {
      // Wrap the bullet text
      const wrapped = wrapHeadlineText(part.text, maxChars - 2); // -2 for bullet indent
      for (let i = 0; i < wrapped.length && lineIndex < maxLines; i++, lineIndex++, partIndex++) {
        const y = startY + lineIndex * lineHeight;
        if (i === 0) {
          // First line: bullet dot + text
          elements.push(
            <g key={`p${partIndex}`}>
              <polygon points={`${x + 2},${y - 9} ${x + 2},${y - 1} ${x + 10},${y - 5}`} fill={bulletColor} />
              <text x={x + 18} y={y} fill={color} fontSize={fontSize} fontWeight={fontWeight} textAnchor={textAnchor}>
                {renderFormattedText(wrapped[i], accentColor)}
              </text>
            </g>,
          );
        } else {
          // Continuation lines: indented text only (no bullet)
          elements.push(
            <text key={`p${partIndex}`} x={x + 18} y={y} fill={color} fontSize={fontSize} fontWeight={fontWeight} textAnchor={textAnchor}>
              {renderFormattedText(wrapped[i], accentColor)}
            </text>,
          );
        }
      }
    } else if (part.text === "") {
      // Empty line (from /n/n double newline) — render a blank line with spacing
      if (lineIndex < maxLines) {
        lineIndex++;
        // Push a transparent space to occupy the line height
        elements.push(
          <text key={`p${partIndex}`} x={x} y={startY + (lineIndex - 1) * lineHeight} fill="transparent" fontSize={1}>
            {""}
          </text>,
        );
        partIndex++;
      }
    } else {
      // Plain text — wrap normally
      const wrapped = wrapHeadlineText(part.text, maxChars);
      for (let i = 0; i < wrapped.length && lineIndex < maxLines; i++, lineIndex++, partIndex++) {
        const y = startY + lineIndex * lineHeight;
        elements.push(
          <text key={`p${partIndex}`} x={x} y={y} fill={color} fontSize={fontSize} fontWeight={fontWeight} textAnchor={textAnchor}>
            {renderFormattedText(wrapped[i], accentColor)}
          </text>,
        );
      }
    }
  }

  return elements;
}

// ── Flyer footer disclaimer — wraps long category-specific text onto up to two centered lines ──
const FLYER_DISCLAIMER_DEFAULT =
  "Securities and advisory services offered through LPL Financial, a registered investment advisor, Member FINRA/SIPC.";

function FlyerDisclaimer({ text }: { text?: string }) {
  const resolved = text || FLYER_DISCLAIMER_DEFAULT;
  const lines = wrapSingleLine(resolved, 118).slice(0, 2);
  const lineHeight = 11;
  const startY = 808 - ((lines.length - 1) * lineHeight) / 2;
  return (
    <g data-flyer-field="disclaimer">
      <rect x="0" y="792" width="612" height="28" fill="#f8f8f8" />
      {lines.map((line, i) => (
        <text key={i} x="306" y={startY + i * lineHeight} textAnchor="middle" fill="#111" fontSize="9" fontWeight="700">
          {line}
        </text>
      ))}
    </g>
  );
}

/**
 * A single user-supplied header logo for TopicalTemplate1.
 *
 * Kept as its own component so `useBrandingImageUrl` can be called once per
 * logo (hooks cannot run inside a `.map` in the parent). Returns nothing when
 * the value cannot be resolved so missing slots collapse without a gap.
 */
function AdditionalLogo({
  src,
  x,
  y,
  width,
  height,
}: {
  src: string;
  x: number;
  y: number;
  width: number;
  height: number;
}) {
  const { url } = useBrandingImageUrl(src);
  if (!url) return null;
  return (
    <image
      href={url}
      x={x}
      y={y}
      width={width}
      height={height}
      preserveAspectRatio="xMidYMid meet"
    />
  );
}

// ── QR footer — full-bleed band with a boxed QR + scan copy ──
// The footer every flyer template now ends in. The QR sits on a white card at
// the left and the copy is stacked to its right. Callers can
// supply custom copy (a single scan line, a contact line and an optional gold
// pill) or use the default two-line "Benefits Hub" treatment with a URL + rule.
// The band is navy by default and flips to a light surface for the light footer.
function QRFooter({
  footerY,
  totalHeight,
  flyerQrUrl,
  flyerQrDataUrl,
  bgColor,
  flyerLanguage = "en",
  scanLine1,
  scanLine2,
  scanText,
  contactLine,
  contactPhone,
  contactEmail,
  pillLabel,
  showUrl = true,
  showRule = true,
  headingFontFamily,
  urlLine,
  showHelpLine = false,
}: {
  footerY: number;
  totalHeight: number;
  flyerQrUrl?: string;
  flyerQrDataUrl?: string;
  bgColor: string;
  flyerLanguage?: "en" | "es";
  /** Prints the help-line badge (the other language) on the contact row. */
  showHelpLine?: boolean;
  /** Advisor-editable large scan text; falls back to the template's copy when empty. */
  scanText?: string;
  scanLine1?: string;
  scanLine2?: string;
  contactLine?: string;
  /** Overrides the default "Questions? 877-757-3263" line; "" hides it. */
  contactPhone?: string;
  /** Optional email printed under the phone (or alone after "Questions?"). */
  contactEmail?: string;
  pillLabel?: string;
  showUrl?: boolean;
  showRule?: boolean;
  /** Optional font for the scan line (MeetingTemplate2 uses the serif face). */
  headingFontFamily?: string;
  /**
   * QR destination shown in the accent colour under the scan line of a compact
   * footer whose band is too short for the full URL/rule/contact stack.
   */
  urlLine?: string;
}) {
  const isSpanish = flyerLanguage === "es";
  // The band IS the theme: `bgColor` carries Primary / Secondary / Light / Dark,
  // so the footer follows the plan's brand instead of a fixed navy.
  const bandSurface = (bgColor || "").trim() || "#05091f";
  const isLight = isLightSurface(bandSurface);
  const barFill = bandSurface;
  const headingColor = themeInk(bandSurface);
  const mutedColor = isLight ? "#3a3b47" : "#d9d7e0";
  const ruleColor = isLight ? "#9a97a8" : "#605d7a";
  const accentColor = "#ce8c2b";
  /**
   * The QR URL is gold by design. A gold flyer theme would swallow it, so the
   * label steps away from the band only as far as it must to clear 3:1 —
   * deepening on a gold band, lightening on a very dark one, so it always keeps
   * the accent's family rather than snapping to plain white or black.
   */
  const urlColor = readableInk(accentColor, barFill, 3);

  const customScanText = (scanText ?? "").trim();
  const line1 =
    customScanText ||
    scanLine1 ||
    (isSpanish ? "Escanee para explorar" : "Scan to explore");
  // A custom single-line scan message replaces the template's second line too,
  // so the designed subtitle ("your Benefits Hub.") is never appended to it.
  const line2 = customScanText
    ? ""
    : (scanLine2 ?? (isSpanish ? "su Centro de Beneficios." : "your Benefits Hub."));
  const phone = contactPhone === undefined ? null : contactPhone.trim();
  const email = (contactEmail ?? "").trim();
  // Undefined phone keeps the template's default number; "" clears it. The
  // contact block can print either channel, both (email on its own line under
  // the phone), or nothing at all.
  const phoneText =
    phone === null
      ? "877-757-3263"
      : phone
        ? formatPhoneWithExtension(phone)
        : "";
  const contactPrefix = isSpanish ? "\u00bfPreguntas?" : "Questions?";
  const contactLines: { text: string; field: FlyerEditableField }[] =
    contactLine !== undefined
      ? contactLine
        ? [{ text: contactLine, field: "contactPhone" }]
        : []
      : phoneText && email
        ? [
            { text: `${contactPrefix} ${phoneText}`, field: "contactPhone" },
            { text: email, field: "contactEmail" },
          ]
        : phoneText || email
          ? [
              {
                text: `${contactPrefix} ${phoneText || email}`,
                field: phoneText ? "contactPhone" : "contactEmail",
              },
            ]
          : [];

  const formattedQrUrl = flyerQrUrl
    ? truncateText(
        flyerQrUrl.replace(/^https?:\/\//i, "").replace(/\/$/, ""),
        36,
      )
    : "";
  const displayUrl = showUrl ? formattedQrUrl : "";
  const hasLine2 = !!line2;
  // The rich layout is driven by the scan copy/rule, not the URL: compact
  // templates can hide/show the URL line without switching footer designs.
  const rich = hasLine2 || showRule;
  const hasUrl = rich && !!displayUrl;
  const compactUrlLine = showUrl
    ? (urlLine || "").trim() || formattedQrUrl
    : "";

  const footerH = totalHeight - footerY;
  const qrSize = Math.min(122, Math.max(80, footerH - 20));
  const qrX = 75;
  const qrY = footerY + (footerH - qrSize) / 2;

  // Measure the footer's copy stack (scan text, optional QR URL, optional rule,
  // contact block, optional pill) and vertically centre it in the band. The
  // stack changes height with the text and toggles, so a one-line scan message
  // never leaves a dead strip below it.
  const hasCompactUrl = !!compactUrlLine && !rich;
  const copyX = 232;
  const copyWidth = 612 - copyX - 24;
  const lineGap = (font: number) => Math.round(font * 1.06);
  const wrapCopy = (text: string, font: number) => {
    const perLine = Math.max(8, Math.floor(copyWidth / (font * 0.52)));
    return wrapSingleLine(text, perLine);
  };
  const fitCopy = (
    text: string,
    startFont: number,
    budget: number,
  ): { font: number; lines: string[]; gap: number } => {
    for (let font = startFont; font >= 16; font -= 2) {
      const lines = wrapCopy(text, font);
      const needed = (lines.length - 1) * lineGap(font);
      if (lines.length <= 2 && needed <= budget) {
        return { font, lines, gap: lineGap(font) };
      }
    }
    const font = 16;
    return { font, lines: wrapCopy(text, font).slice(0, 2), gap: lineGap(font) };
  };

  const paddingY = 8;
  const gapLine2 = 4;
  const gapScanUrl = rich ? 10 : 8;
  const gapUrlRule = 6;
  const gapToContact = rich ? 16 : 14;
  const gapToPill = 12;
  const urlBlockH = hasCompactUrl ? 15 : hasUrl ? 16 : 0;
  const ruleBlockH = showRule && hasUrl ? 3 : 0;
  const contactBlockH = contactLines.length
    ? 13 + (contactLines.length - 1) * 16
    : 0;
  const pillBlockH = pillLabel ? 30 : 0;

  // The help-line badge offers the language the flyer is NOT in, so a reader of
  // the other language still knows help is available. A coloured capsule with a
  // chat bubble reads as an offer of help rather than another footer line. Its
  // width is measured before the stack is laid out: with a contact block the
  // badge shares the contact row, and without one it gets a row of its own so
  // it can never sit on top of the scan text or QR URL.
  const helpLabel = isSpanish ? "Listen in English" : "Ayuda en español";
  const helpTextW = Math.round(helpLabel.length * 6.1);
  const helpPillW = helpTextW + 46;
  const helpPillH = 22;
  const helpPillRightX = 592 - helpPillW;
  const helpRowH = showHelpLine && contactBlockH === 0 ? helpPillH : 0;

  let fixedH = 0;
  if (urlBlockH) fixedH += gapScanUrl + urlBlockH;
  if (ruleBlockH) fixedH += gapUrlRule + ruleBlockH;
  if (contactBlockH) fixedH += gapToContact + contactBlockH;
  if (helpRowH) fixedH += gapToContact + helpRowH;
  if (pillBlockH) fixedH += gapToPill + pillBlockH;
  if (hasLine2) fixedH += gapLine2;

  const scanSpace = Math.max(0, footerH - paddingY * 2 - fixedH);
  const line1StartFont = rich ? 29 : 26;
  const line1Fit = fitCopy(
    line1,
    line1StartFont,
    Math.max(0, scanSpace - line1StartFont - (hasLine2 ? 29 : 0)),
  );
  const line1H = (line1Fit.lines.length - 1) * line1Fit.gap + line1Fit.font;
  const line2Fit = hasLine2
    ? fitCopy(line2, 29, Math.max(0, scanSpace - line1H - 29))
    : { font: 29, lines: [] as string[], gap: lineGap(29) };
  const line2H = hasLine2
    ? (line2Fit.lines.length - 1) * line2Fit.gap + line2Fit.font
    : 0;

  let stackCursor = 0;
  const line1BlockTop = stackCursor;
  stackCursor += line1H;
  let line2BlockTop = stackCursor;
  if (hasLine2) {
    stackCursor += gapLine2;
    line2BlockTop = stackCursor;
    stackCursor += line2H;
  }
  let urlBlockTop = stackCursor;
  if (urlBlockH) {
    stackCursor += gapScanUrl;
    urlBlockTop = stackCursor;
    stackCursor += urlBlockH;
  }
  let ruleBlockTop = stackCursor;
  if (ruleBlockH) {
    stackCursor += gapUrlRule;
    ruleBlockTop = stackCursor;
    stackCursor += ruleBlockH;
  }
  let contactBlockTop = stackCursor;
  if (contactBlockH) {
    stackCursor += gapToContact;
    contactBlockTop = stackCursor;
    stackCursor += contactBlockH;
  }
  let helpRowTop = stackCursor;
  if (helpRowH) {
    stackCursor += gapToContact;
    helpRowTop = stackCursor;
    stackCursor += helpRowH;
  }
  let pillBlockTop = stackCursor;
  if (pillBlockH) {
    stackCursor += gapToPill;
    pillBlockTop = stackCursor;
    stackCursor += pillBlockH;
  }
  const stackH = stackCursor;
  const stackTop = footerY + Math.max(paddingY, (footerH - stackH) / 2);

  const line1Y = stackTop + line1BlockTop + line1Fit.font * 0.8;
  const line2Y = stackTop + line2BlockTop + line2Fit.font * 0.8;
  const compactUrlRowY = stackTop + urlBlockTop + 15 * 0.8;
  const urlRowY = stackTop + urlBlockTop + 16 * 0.8;
  const ruleRowY = stackTop + ruleBlockTop;
  const contactRowY = contactBlockH
    ? stackTop + contactBlockTop + 13 * 0.8
    : stackTop + stackH;
  const pillRowY = stackTop + pillBlockTop;
  const pillW = pillLabel ? 42 + pillLabel.length * 7.6 + 14 : 0;

  // On a contact row the badge hugs the right edge; on its own row it lines up
  // with the copy block's left edge, clear of every line above it.
  const helpPillX = helpRowH ? copyX : helpPillRightX;
  const helpPillY = helpRowH ? stackTop + helpRowTop : contactRowY - 15;
  // Navy on gold in both footers: the light band's own fill is too pale to read.
  const helpInk = "#05091f";
  // A long email must never run into the help badge or past the band edge:
  // reserve a clear gap for the badge, step the size down, then ellipsize what
  // still does not fit. 0.58em per glyph is deliberately pessimistic — an
  // address like "Questions? name@gmail.com" measures wider than the old 0.52em
  // estimate, which is why the email used to graze the badge's edge.
  const contactWidth = showHelpLine ? helpPillRightX - copyX - 16 : 592 - copyX;
  const CONTACT_GLYPH_W = 0.58;
  const fitContactLine = (line: string, preferredFont: number) => {
    let font = preferredFont;
    while (font > 9 && line.length * font * CONTACT_GLYPH_W > contactWidth) font -= 1;
    const maxChars = Math.max(
      6,
      Math.floor(contactWidth / (font * CONTACT_GLYPH_W)),
    );
    return {
      text: line.length > maxChars ? truncateText(line, maxChars) : line,
      font,
    };
  };

  return (
    <>
      {/* Band background */}
      <rect x="0" y={footerY} width="612" height={footerH} fill={barFill} />

      {/* QR card — click-to-edit opens the QR code link field */}
      <g data-flyer-field="qrLink">
        <rect x={qrX} y={qrY} width={qrSize} height={qrSize} rx="6" fill="#ffffff" />
        {flyerQrDataUrl ? (
          <image
            href={flyerQrDataUrl}
            x={qrX + 12}
            y={qrY + 12}
            width={qrSize - 24}
            height={qrSize - 24}
            preserveAspectRatio="xMidYMid meet"
          />
        ) : flyerQrUrl ? (
          <image
            href={`https://api.qrserver.com/v1/create-qr-code/?size=${qrSize - 24}x${qrSize - 24}&data=${encodeURIComponent(flyerQrUrl)}`}
            x={qrX + 12}
            y={qrY + 12}
            width={qrSize - 24}
            height={qrSize - 24}
            preserveAspectRatio="xMidYMid meet"
          />
        ) : (
          <rect
            x={qrX + 24}
            y={qrY + 24}
            width={qrSize - 48}
            height={qrSize - 48}
            rx="2"
            fill="none"
            stroke="#cccccc"
            strokeWidth="1"
            strokeDasharray="4,4"
          />
        )}
      </g>

      {/* Copy block — wrapped so long copy (the Spanish defaults) stays inside */}
      <g data-flyer-field="scanText">
        {line1Fit.lines.map((text, i) => (
          <text
            key={`copy-1-${i}`}
            x={copyX}
            y={line1Y + i * line1Fit.gap}
            fontSize={line1Fit.font}
            fontWeight="600"
            fill={headingColor}
            fontFamily={headingFontFamily}
          >
            {text}
          </text>
        ))}
        {hasLine2 &&
          line2Fit.lines.map((text, i) => (
            <text
              key={`copy-2-${i}`}
              x={copyX}
              y={line2Y + i * line2Fit.gap}
              fontSize={line2Fit.font}
              fontWeight="600"
              fill={headingColor}
              fontFamily={headingFontFamily}
            >
              {text}
            </text>
          ))}
      </g>
      {hasCompactUrl && (
        <text x={copyX} y={compactUrlRowY} fontSize="15" fontWeight="500" fill={urlColor}>
          {compactUrlLine}
        </text>
      )}
      {hasUrl && (
        <text x={copyX} y={urlRowY} fontSize="16" fontWeight="500" fill={urlColor}>
          {displayUrl}
        </text>
      )}
      {showRule && hasUrl && (
        <rect x={copyX} y={ruleRowY} width="42" height="3" rx="1.5" fill={ruleColor} />
      )}
      {contactLines.map((line, i) => {
        const fitted = fitContactLine(line.text, i === 0 ? 13 : 12);
        return (
          <text
            key={`contact-${i}`}
            data-flyer-field={line.field}
            x={copyX}
            y={contactRowY + i * 16}
            fontSize={fitted.font}
            fill={mutedColor}
          >
            {fitted.text}
          </text>
        );
      })}
      {/* Help-line badge — right-aligned on the contact row so it costs no extra
          height in the compact footers. The band's copy block always starts at
          x=232, so it can never collide with the QR card. */}
      {showHelpLine && (
        <g>
          <rect
            x={helpPillX}
            y={helpPillY}
            width={helpPillW}
            height="22"
            rx="11"
            fill={accentColor}
          />
          {/* Chat bubble: a rounded body with a tail, matching the badge's height. */}
          <path
            d={`M${helpPillX + 12} ${helpPillY + 7} h9 a2 2 0 0 1 2 2 v4 a2 2 0 0 1 -2 2 h-5 l-3 2.4 v-2.4 h-1 a2 2 0 0 1 -2 -2 v-4 a2 2 0 0 1 2 -2 z`}
            fill={helpInk}
          />
          <text
            x={helpPillX + 34}
            y={helpPillY + 15.5}
            fontSize="11"
            fontWeight="700"
            letterSpacing="0.2"
            fill={helpInk}
          >
            {helpLabel}
          </text>
        </g>
      )}
      {pillLabel && (
        <g>
          <rect x={copyX} y={pillRowY} width={pillW} height="30" rx="15" fill={accentColor} />
          <rect
            x="248"
            y={pillRowY + 9}
            width="14"
            height="10"
            rx="3"
            fill="none"
            stroke="#ffffff"
            strokeWidth="1.4"
          />
          <path
            d={`M252 ${pillRowY + 19} L255 ${pillRowY + 23} L259 ${pillRowY + 19}`}
            fill="none"
            stroke="#ffffff"
            strokeWidth="1.4"
          />
          <text x="274" y={pillRowY + 20} fontSize="13" fontWeight="600" fill="#ffffff">
            {pillLabel}
          </text>
        </g>
      )}
    </>
  );
}

// ── Benefit chip glyphs for the meeting templates ────────────
type BenefitGlyphKind = "retirement" | "health" | "life";

/** Known benefit categories → chip glyph + localized labels. */
const BENEFIT_CHIP_META: Record<string, { kind: BenefitGlyphKind; en: string; es: string }> = {
  Retirement: { kind: "retirement", en: "Retirement", es: "Jubilaci\u00f3n" },
  "Group Health": { kind: "health", en: "Group Health", es: "Salud Grupal" },
  "Group Life": { kind: "life", en: "Group Life", es: "Vida Grupal" },
};

/**
 * Benefit chips for a meeting flyer, limited to the categories its selected
 * meetings are tied to: the deduplicated union of each session's category
 * (falling back to the flyer's category when no session carries one). Known
 * categories keep their localized label and glyph; a custom category is shown
 * as typed. No categories means no chips.
 */
function resolveBenefitChips(
  meetingSessions: FlyerMeetingSession[] | undefined,
  benefitsCategory: string | undefined,
  isEs: boolean,
): Array<{ kind: BenefitGlyphKind; label: string }> {
  const fromSessions = (meetingSessions ?? [])
    .map((session) => (session.category || "").trim())
    .filter((category) => category.length > 0);
  const names = Array.from(
    new Set(
      fromSessions.length > 0
        ? fromSessions
        : [(benefitsCategory || "").trim()].filter((category) => category.length > 0),
    ),
  ).slice(0, 4);
  return names.map((name) => {
    const meta = BENEFIT_CHIP_META[name];
    return {
      kind: meta?.kind ?? "health",
      label: meta ? (isEs ? meta.es : meta.en) : truncateText(name, 22),
    };
  });
}

/**
 * The localized benefit label for one meeting's category, or an empty string
 * when the meeting carries none. The meeting cards show this label per item
 * instead of a separate row of benefit chips.
 */
function resolveBenefitLabel(
  category: string | undefined,
  isEs: boolean,
): string {
  const name = (category || "").trim();
  if (name.length === 0) return "";
  const meta = BENEFIT_CHIP_META[name];
  return meta ? (isEs ? meta.es : meta.en) : truncateText(name, 22);
}

function BenefitGlyph({
  kind,
  cx,
  cy,
  color,
}: {
  kind: BenefitGlyphKind;
  cx: number;
  cy: number;
  color: string;
}) {
  if (kind === "health") {
    return (
      <path
        d={`M ${cx} ${cy + 6} C ${cx - 10} ${cy - 2}, ${cx - 6} ${cy - 10}, ${cx} ${cy - 5} C ${cx + 6} ${cy - 10}, ${cx + 10} ${cy - 2}, ${cx} ${cy + 6} Z`}
        fill="none"
        stroke={color}
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
    );
  }
  if (kind === "life") {
    return (
      <g fill="none" stroke={color} strokeWidth="1.3" strokeLinecap="round">
        <circle cx={cx - 6} cy={cy - 3} r="3" />
        <circle cx={cx + 6} cy={cy - 3} r="3" />
        <path d={`M ${cx - 12} ${cy + 7} C ${cx - 12} ${cy + 1}, ${cx} ${cy + 1}, ${cx} ${cy + 7}`} />
        <path d={`M ${cx} ${cy + 7} C ${cx} ${cy + 1}, ${cx + 12} ${cy + 1}, ${cx + 12} ${cy + 7}`} />
      </g>
    );
  }
  // Retirement — a coin with a dollar mark.
  return (
    <g>
      <circle cx={cx} cy={cy} r="8.5" fill="none" stroke={color} strokeWidth="1.3" />
      <text
        x={cx}
        y={cy + 3.5}
        textAnchor="middle"
        fontSize="9"
        fontWeight="700"
        fill={color}
      >
        $
      </text>
    </g>
  );
}

// ── Mini thumbnail SVGs for the template selector ─────────────

export function TemplateThumbnail({ id, bgColor }: { id: string; bgColor: string }) {
  const c = bgColor || "#23919c";
  const thumbYellow = "#f5c518";
  switch (id) {
    case "TopicalTemplate1":
      return (
        <svg viewBox="0 0 60 80" xmlns="http://www.w3.org/2000/svg" className="w-full h-full">
          <rect width="60" height="80" fill="#fdfdf9" />
          {/* Header logo band */}
          <rect x="5" y="4" width="13" height="7" rx="1" fill="#605d7a" opacity="0.55" />
          <rect x="19" y="6" width="0.6" height="4" fill="#605d7a" opacity="0.6" />
          <rect x="22" y="5.5" width="8" height="4" rx="0.5" fill="#605d7a" opacity="0.4" />
          <rect x="32" y="5.5" width="8" height="4" rx="0.5" fill="#605d7a" opacity="0.4" />
          <rect x="42" y="5.5" width="9" height="4" rx="0.5" fill="#605d7a" opacity="0.4" />
          {/* Headline + body */}
          <rect x="5" y="17" width="22" height="4" rx="0.5" fill="#08091a" opacity="0.85" />
          <rect x="5" y="23" width="18" height="4" rx="0.5" fill="#08091a" opacity="0.85" />
          <rect x="5" y="29" width="20" height="4" rx="0.5" fill="#ce8c2b" />
          <rect x="5" y="36" width="9" height="0.8" fill="#605d7a" />
          <rect x="5" y="40" width="24" height="1.6" rx="0.8" fill="#08091a" opacity="0.45" />
          <rect x="5" y="43" width="21" height="1.6" rx="0.8" fill="#08091a" opacity="0.45" />
          <rect x="5" y="46" width="17" height="1.6" rx="0.8" fill="#08091a" opacity="0.45" />
          {/* Hero image */}
          <rect x="34" y="14" width="26" height="38" fill="#c9b79c" />
          <circle cx="47" cy="27" r="6" fill="#8f7f6a" opacity="0.6" />
          {/* Dark footer with QR */}
          <rect y="52" width="60" height="20" fill="#05091f" />
          <rect x="6" y="56" width="12" height="12" rx="1" fill="white" />
          <rect x="8.5" y="58.5" width="7" height="7" fill="#05091f" opacity="0.85" />
          <rect x="22" y="57" width="20" height="3" rx="0.4" fill="#ffffff" opacity="0.9" />
          <rect x="22" y="62" width="16" height="3" rx="0.4" fill="#ffffff" opacity="0.9" />
          <rect x="22" y="67" width="13" height="1.2" rx="0.4" fill="#ce8c2b" />
          {/* Disclaimer strip */}
          <rect y="72" width="60" height="8" fill="#fdfdf9" />
          <rect x="5" y="74" width="40" height="1" rx="0.5" fill="#605d7a" opacity="0.5" />
          <rect x="5" y="76.5" width="34" height="1" rx="0.5" fill="#605d7a" opacity="0.5" />
        </svg>
      );
    case "TopicalTemplate2":
      return (
        <svg viewBox="0 0 60 80" xmlns="http://www.w3.org/2000/svg" className="w-full h-full">
          <rect width="60" height="80" fill="white" />
          <rect x="5" y="6" width="50" height="7" rx="1" fill="#e00" opacity="0.85" />
          <rect x="8" y="16" width="44" height="4" rx="1" fill="#111" opacity="0.7" />
          <rect x="12" y="22" width="36" height="3" rx="1" fill="#111" opacity="0.5" />
          <rect x="10" y="28" width="40" height="22" rx="2" fill="#eee" />
          <circle cx="30" cy="39" r="8" fill="#ddd" />
          <rect x="5" y="53" width="20" height="6" rx="1" fill="#ccc" />
          <rect x="5" y="62" width="50" height="2" rx="1" fill="#ddd" />
          <rect x="5" y="66" width="42" height="2" rx="1" fill="#ddd" />
          <rect y="72" width="60" height="8" fill="#111" />
          <rect x="40" y="73" width="8" height="6" rx="1" fill="white" opacity="0.3" />
          <rect x="5" y="75" width="20" height="2" rx="1" fill={thumbYellow} opacity="0.8" />
        </svg>
      );
    case "TopicalTemplate3":
      return (
        <svg viewBox="0 0 60 80" xmlns="http://www.w3.org/2000/svg" className="w-full h-full">
          <rect width="60" height="80" fill="white" />
          <rect width="60" height="38" fill="#bbb" />
          <circle cx="30" cy="19" r="10" fill="#999" />
          <rect y="38" width="60" height="42" fill="white" />
          <rect x="5" y="41" width="50" height="5" rx="1" fill="#111" opacity="0.8" />
          <rect x="8" y="48" width="44" height="3" rx="1" fill="#111" opacity="0.5" />
          <circle cx="8" cy="56" r="1.5" fill="#555" />
          <rect x="12" y="54.5" width="30" height="2" rx="1" fill="#ccc" />
          <circle cx="8" cy="61" r="1.5" fill="#555" />
          <rect x="12" y="59.5" width="26" height="2" rx="1" fill="#ccc" />
          <rect x="5" y="65" width="20" height="5" rx="1" fill="#ddd" />
          <rect x="35" y="65" width="20" height="5" rx="1" fill="#ddd" />
          <rect y="73" width="60" height="7" fill="#111" />
          <rect x="40" y="74" width="6" height="5" rx="1" fill="white" opacity="0.3" />
          <rect x="5" y="76" width="18" height="1.5" rx="0.75" fill={thumbYellow} opacity="0.8" />
        </svg>
      );
    case "TopicalTemplate5":
      return (
        <svg viewBox="0 0 60 80" xmlns="http://www.w3.org/2000/svg" className="w-full h-full">
          <rect width="60" height="80" fill="white" />
          {/* Logo band */}
          <rect x="5" y="3" width="13" height="7" rx="1" fill="#605d7a" opacity="0.55" />
          <rect x="19" y="5" width="0.6" height="4" fill="#605d7a" opacity="0.6" />
          <rect x="22" y="4.5" width="8" height="4" rx="0.5" fill="#605d7a" opacity="0.4" />
          <rect x="32" y="4.5" width="8" height="4" rx="0.5" fill="#605d7a" opacity="0.4" />
          <rect x="42" y="4.5" width="9" height="4" rx="0.5" fill="#605d7a" opacity="0.4" />
          {/* Hero photo with the serif headline */}
          <rect y="12" width="60" height="22" fill="#4a5568" />
          <rect x="5" y="21" width="30" height="3.5" rx="0.5" fill="white" opacity="0.95" />
          <rect x="5" y="27" width="20" height="3.5" rx="0.5" fill="#8cc3e6" />
          {/* Body copy */}
          <rect x="5" y="38" width="48" height="1.8" rx="0.9" fill="#32405b" opacity="0.6" />
          <rect x="5" y="41.5" width="42" height="1.8" rx="0.9" fill="#32405b" opacity="0.6" />
          {/* Benefit capsules */}
          {[5, 24, 43].map((x) => (
            <rect key={x} x={x} y="47" width="12" height="4.5" rx="2.25" fill="none" stroke="#006093" strokeWidth="0.6" />
          ))}
          {/* Dark footer with QR */}
          <rect y="56" width="60" height="16" fill="#32405b" />
          <rect x="6" y="58.5" width="11" height="11" rx="1" fill="white" />
          <rect x="8.2" y="60.7" width="6.6" height="6.6" fill="#32405b" opacity="0.85" />
          <rect x="20" y="59.5" width="18" height="2.6" rx="0.4" fill="white" opacity="0.9" />
          <rect x="20" y="63.5" width="14" height="2.6" rx="0.4" fill="white" opacity="0.9" />
          <rect x="20" y="67.5" width="12" height="2.2" rx="1.1" fill="#ce8c2b" />
          {/* Disclaimer strip */}
          <rect y="72" width="60" height="8" fill="white" />
          <rect x="5" y="74" width="40" height="1" rx="0.5" fill="#8f8f8f" opacity="0.5" />
          <rect x="5" y="76.5" width="34" height="1" rx="0.5" fill="#8f8f8f" opacity="0.5" />
        </svg>
      );
    case "TopicalTemplate4":
      return (
        <svg viewBox="0 0 60 80" xmlns="http://www.w3.org/2000/svg" className="w-full h-full">
          <rect width="60" height="80" fill="white" />
          <rect width="60" height="24" fill="#bbb" />
          <rect x="5" y="6" width="50" height="4" rx="1" fill="white" opacity="0.9" />
          <rect x="10" y="12" width="40" height="3" rx="1" fill="white" opacity="0.7" />
          <rect x="18" y="27" width="24" height="8" rx="2" fill="#ddd" />
          <rect x="5" y="38" width="50" height="4" rx="1" fill="#111" opacity="0.7" />
          <rect x="10" y="44" width="40" height="3" rx="1" fill="#555" opacity="0.5" />
          <rect x="5" y="50" width="50" height="2" rx="1" fill="#ccc" />
          <rect x="5" y="54" width="44" height="2" rx="1" fill="#ccc" />
          <rect x="5" y="58" width="48" height="2" rx="1" fill="#ccc" />
          <rect x="5" y="63" width="50" height="0.5" fill="#eee" />
          <rect x="5" y="66" width="20" height="6" rx="1" fill="#ddd" />
          <rect x="44" y="65" width="10" height="8" rx="1" fill="#ddd" />
          <rect y="75" width="60" height="5" fill="#111" />
        </svg>
      );
    case "MeetingTemplate2":
      return (
        <svg viewBox="0 0 60 80" xmlns="http://www.w3.org/2000/svg" className="w-full h-full">
          <rect width="60" height="80" fill="white" />
          {/* Header logo band */}
          <rect x="5" y="4" width="13" height="7" rx="1" fill="#605d7a" opacity="0.55" />
          <rect x="19" y="6" width="0.6" height="4" fill="#605d7a" opacity="0.6" />
          <rect x="22" y="5.5" width="8" height="4" rx="0.5" fill="#605d7a" opacity="0.4" />
          <rect x="32" y="5.5" width="8" height="4" rx="0.5" fill="#605d7a" opacity="0.4" />
          <rect x="42" y="5.5" width="9" height="4" rx="0.5" fill="#605d7a" opacity="0.4" />
          {/* Hero with headline */}
          <rect y="13" width="60" height="26" fill="#5b4632" />
          <rect x="5" y="24" width="24" height="3" rx="0.4" fill="white" opacity="0.95" />
          <rect x="5" y="29" width="28" height="3" rx="0.4" fill="#bb995a" />
          {/* Gold date badge */}
          <rect x="44" y="30" width="12" height="14" fill="#bb995a" />
          <rect x="47" y="33" width="6" height="1.4" fill="#0b1733" />
          <rect x="48.5" y="36" width="3" height="4" fill="#0b1733" />
          <rect x="46.5" y="41.5" width="7" height="1.2" fill="#0b1733" />
          {/* Content */}
          <rect x="5" y="46" width="22" height="1.5" rx="0.4" fill="#bb995a" />
          <rect x="5" y="50" width="30" height="3" rx="0.4" fill="#0b1733" />
          <rect x="5" y="55" width="20" height="1.6" rx="0.4" fill="#39404d" />
          <rect x="5" y="59" width="38" height="1.2" rx="0.4" fill="#8a8f99" />
          <rect x="5" y="62" width="32" height="1.2" rx="0.4" fill="#8a8f99" />
          {/* Benefit chips */}
          <rect x="5" y="66" width="13" height="5" rx="2.5" fill="none" stroke="#bb995a" strokeWidth="0.8" />
          <rect x="20" y="66" width="15" height="5" rx="2.5" fill="none" stroke="#bb995a" strokeWidth="0.8" />
          <rect x="37" y="66" width="13" height="5" rx="2.5" fill="none" stroke="#bb995a" strokeWidth="0.8" />
          {/* Navy footer with QR + copy */}
          <rect y="73" width="60" height="7" fill="#0b1733" />
          <rect x="5" y="74.5" width="5" height="4" rx="0.5" fill="white" />
          <rect x="13" y="75" width="18" height="1.4" rx="0.3" fill="white" opacity="0.9" />
          <rect x="13" y="77.5" width="14" height="1" rx="0.3" fill="#d9d7e0" opacity="0.8" />
        </svg>
      );
    case "MeetingTemplate3":
      return (
        <svg viewBox="0 0 60 80" xmlns="http://www.w3.org/2000/svg" className="w-full h-full">
          <rect width="60" height="80" fill="white" />
          {/* Header logo band */}
          <rect x="5" y="4" width="13" height="7" rx="1" fill="#605d7a" opacity="0.55" />
          <rect x="19" y="6" width="0.6" height="4" fill="#605d7a" opacity="0.6" />
          <rect x="22" y="5.5" width="8" height="4" rx="0.5" fill="#605d7a" opacity="0.4" />
          <rect x="32" y="5.5" width="8" height="4" rx="0.5" fill="#605d7a" opacity="0.4" />
          <rect x="42" y="5.5" width="9" height="4" rx="0.5" fill="#605d7a" opacity="0.4" />
          {/* Photo band */}
          <rect y="13" width="60" height="16" fill="#8d7a63" />
          {/* Serif headline */}
          <rect x="5" y="32" width="22" height="4" rx="0.4" fill="#08091a" />
          <rect x="28" y="32" width="20" height="4" rx="0.4" fill="#c88828" />
          <rect x="5" y="38" width="6" height="1" fill="#08091a" />
          {/* Date / location / body */}
          <rect x="5" y="42" width="34" height="2.6" rx="0.4" fill="#08091a" />
          <rect x="5" y="46.5" width="24" height="2" rx="0.4" fill="#39404d" />
          <rect x="5" y="50" width="40" height="1.4" rx="0.4" fill="#8a8f99" />
          <rect x="5" y="53" width="34" height="1.4" rx="0.4" fill="#8a8f99" />
          {/* Benefit chips */}
          <rect x="5" y="57" width="14" height="5" rx="0.8" fill="white" stroke="#c88828" strokeWidth="0.8" />
          <rect x="21" y="57" width="16" height="5" rx="0.8" fill="white" stroke="#c88828" strokeWidth="0.8" />
          {/* Navy footer with QR + copy */}
          <rect y="66" width="60" height="14" fill="#05091f" />
          <rect x="5" y="68" width="10" height="10" rx="1" fill="white" />
          <rect x="18" y="69.5" width="24" height="2.4" rx="0.3" fill="white" opacity="0.9" />
          <rect x="18" y="73.5" width="18" height="1.4" rx="0.3" fill="#d9d7e0" opacity="0.8" />
        </svg>
      );
    case "MeetingTemplate1":
      return (
        <svg viewBox="0 0 60 80" xmlns="http://www.w3.org/2000/svg" className="w-full h-full">
          <rect width="60" height="80" fill="white" />
          <rect width="60" height="28" fill="#222" />
          <rect x="5" y="6" width="50" height="5" rx="1" fill="white" opacity="0.9" />
          <rect x="8" y="13" width="44" height="4" rx="1" fill={thumbYellow} opacity="0.85" />
          <rect x="12" y="19" width="36" height="3" rx="1" fill="white" opacity="0.6" />
          <rect x="18" y="31" width="24" height="8" rx="2" fill="#ddd" />
          <rect x="8" y="42" width="44" height="3" rx="1" fill="#111" opacity="0.7" />
          <rect x="12" y="47" width="36" height="2.5" rx="1" fill="#111" opacity="0.5" />
          <rect x="5" y="53" width="6" height="6" rx="1" fill={c} opacity="0.3" />
          <rect x="13" y="54" width="30" height="2" rx="1" fill="#ccc" />
          <rect x="13" y="58" width="24" height="2" rx="1" fill="#ccc" />
          <circle cx="8" cy="65" r="2.5" fill={c} opacity="0.3" />
          <rect x="13" y="63.5" width="22" height="2" rx="1" fill="#ccc" />
          <rect y="72" width="60" height="8" fill="#111" />
          <rect x="40" y="73" width="6" height="5" rx="1" fill="white" opacity="0.3" />
          <rect x="5" y="75" width="18" height="1.5" rx="0.75" fill={thumbYellow} opacity="0.8" />
        </svg>
      );
    default:
      return null;
  }
}

// ── Router ────────────────────────────────────────────────────

export function FlyerPreview(props: FlyerPreviewProps) {
  const { className: _className, ...rest } = props;
  const svgCls = _className ?? "w-full h-auto max-w-[420px] rounded-xl shadow-sm border";
  const suffixed = { ...rest, sid: rest.idSuffix || "", svgCls };
  switch (rest.flyerTemplate) {
    case "TopicalTemplate1": return <TopicalTemplate1 {...suffixed} />;
    case "TopicalTemplate2": return <TopicalTemplate2 {...suffixed} />;
    case "TopicalTemplate3": return <TopicalTemplate3 {...suffixed} />;
    case "TopicalTemplate4": return <TopicalTemplate4 {...suffixed} />;
    case "TopicalTemplate5": return <TopicalTemplate5 {...suffixed} />;
    case "MeetingTemplate1": return <MeetingTemplate1 {...suffixed} />;
    case "MeetingTemplate2": return <MeetingTemplate2 {...suffixed} />;
    case "MeetingTemplate3": return <MeetingTemplate3 {...suffixed} />;
    default:                 return <TopicalTemplate1 {...suffixed} />;
  }
}

// ── Topical Templates ─────────────────────────────────────────
// ── Topical Template 1 — editorial serif + logo band ─────────
/**
 * Full-bleed editorial flyer: a header logo band (plan-sponsor logo on the
 * left, then an optional auto-divider and up to three user-supplied logos), a
 * large serif headline whose final line is gold, a tall hero photograph on the
 * right, and the navy QR footer (`QRFooter`).
 */
export function TopicalTemplate1(allProps: FlyerPreviewProps & { sid?: string; svgCls?: string }) {
  const {
    headline, body, bgColor, startDate, planName, planLogo,
    flyerImage, flyerImagePosition, flyerQrUrl, flyerQrDataUrl, flyerSubtitle,
    contactPhone, contactEmail, disclaimerText, flyerLanguage, additionalLogos,
    showHelpLine, showQrLink, scanText, accentColor, headlineColor, subtitleColor, bodyColor, benefitsCategory, sid = "", svgCls,
  } = allProps;
  const templateBenefitsCategory =
    benefitsCategory ?? FLYER_TEMPLATE_BENEFITS_CATEGORY.TopicalTemplate1;
  const { wrapText } = useFlyerHelpers(startDate);
  const { url: resolvedPlanLogo } = useBrandingImageUrl(planLogo);
  const additional = (additionalLogos ?? []).filter((logo) => !!logo).slice(0, 3);
  const limits = FLYER_TEMPLATE_CHAR_LIMITS.TopicalTemplate1;
  const limitedBody = limits?.body ? clampFlyerText(body, limits.body) : body;

  const NAVY = "#08091a";
  // A brand theme moves the headline's coloured line to the plan's colour.
  const GOLD = accentColor || "#ce8c2b";
  const CREAM = "#fdfdf9";
  const DIVIDER = "#605d7a";
  // Keep the disclosure inside the same 68px gutters used by the left column.
  // Measured with Poppins at 9.5px, ~98 characters is the widest wrap that
  // still leaves a right gutter comparable to the 68px left inset. The
  // template allows up to 425 characters, which wraps to about 5 lines.
  const disclaimerSource = disclaimerText || FLYER_DISCLAIMER_DEFAULT;
  const disclaimerLines = wrapSingleLine(
    limits?.disclaimer ? disclaimerSource.slice(0, limits.disclaimer) : disclaimerSource,
    98,
  ).slice(0, 6);

  // Headline: honour explicit line breaks, then wrap each into the serif
  // column — which ENDS at the hero photo, not at the page edge. A long
  // headline steps its point size down until every line clears that edge, so
  // text can never run underneath the photograph on the right.
  const limitedHeadline = limits?.headline
    ? clampFlyerText(headline || "", limits.headline)
    : headline || "";
  const HEADLINE_X = 68;
  // The hero's left edge (350) minus the gutter, less a breathing gap.
  const headlineFit = fitHeadlineLines(limitedHeadline, {
    maxWidth: 350 - HEADLINE_X - 20,
    maxFont: 54,
    minFont: 24,
    maxLines: 3,
  });
  const headlineLines = headlineFit.lines;
  const headlineFont = headlineFit.font;
  const headlineLineGap = headlineFit.gap;
  const markedAccent = hasAccentMarkup(limitedHeadline);
  // Color button (on by default): the closing line takes the accent — or the
  // whole headline when it is a single line. Explicit `{#accent}` selections
  // override that designed line; switched off, every line is navy.
  const accentLineIndex =
    headlineColor === false || markedAccent || headlineLines.length === 0
      ? -1
      : headlineLines.length - 1;
  const headlineAccent = headlineColor === false ? undefined : GOLD;
  const bodyLines = limitedBody ? wrapText(limitedBody, 27).slice(0, 6) : [];
  const subtitleText = flyerSubtitle
    ? clampFlyerText(flyerSubtitle, limits?.subtitle ?? 44)
    : "";
  const subtitleMarked = hasAccentMarkup(subtitleText);
  const subtitleColorOn = subtitleColor !== false;

  // Hero photo — right-hand column, from y=137 to the footer (515).
  const HERO_X = 350;
  const HERO_Y = 137;
  const HERO_W = 262;
  const HERO_H = 382;
  const footerY = 515;
  const heroImgW = HERO_W * 1.5;
  const heroImgH = HERO_H * 1.5;
  const posX = flyerImagePosition?.x ?? 50;
  const posY = flyerImagePosition?.y ?? 50;
  const heroImgX = HERO_X - (heroImgW - HERO_W) * (posX / 100);
  const heroImgY = HERO_Y - (heroImgH - HERO_H) * (posY / 100);

  return (
    <svg
      viewBox="0 0 612 792"
      xmlns="http://www.w3.org/2000/svg"
      className={svgCls ?? "w-full h-auto max-w-[420px] rounded-xl shadow-sm border"}
      style={{ fontFamily: "'Poppins', 'Helvetica Neue', Arial, sans-serif" }}
      data-benefits-category={templateBenefitsCategory}
    >
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Playfair+Display:wght@500;600;700&family=Poppins:wght@300;400;500;600&display=swap');`}</style>

      <defs>
        <clipPath id={`t4-photoClip${sid}`}>
          <rect x={HERO_X} y={HERO_Y} width={HERO_W} height={HERO_H} />
        </clipPath>
      </defs>

      {/* Cream page background */}
      <rect width="612" height="792" fill={CREAM} />

      {/* Hero photograph (custom flyer image, else the template default) */}
      <g clipPath={`url(#t4-photoClip${sid})`}>
        {flyerImage ? (
          <image
            data-flyer-field="headerImage"
            href={flyerImage}
            x={heroImgX}
            y={heroImgY}
            width={heroImgW}
            height={heroImgH}
            preserveAspectRatio="xMinYMin slice"
          />
        ) : (
          <image
            data-flyer-field="headerImage"
            href="/create-flyer-images/topical/template_05/hero.jpg"
            x={HERO_X}
            y={HERO_Y}
            width={HERO_W}
            height={HERO_H}
            preserveAspectRatio="xMidYMid slice"
          />
        )}
      </g>

      {/* Header logo band — always on white, whatever the theme. The plan
          sponsor's mark is the hero of the band; the advisor's extra logos sit
          smaller beside it so the brand never competes with them. */}
      <g data-flyer-field="headerLogos">
        {resolvedPlanLogo ? (
          <image
            href={resolvedPlanLogo}
            x="42"
            y="22"
            width="172"
            height="88"
            preserveAspectRatio="xMidYMid meet"
          />
        ) : (
          <text x="42" y="80" fill={NAVY} fontSize="22" fontWeight="700" fontFamily="'Playfair Display', Georgia, serif">
            {truncateText(planName, 18)}
          </text>
        )}

        {/* Divider + up to three additional logos (divider only when logos exist) */}
        {additional.length > 0 && (
          <>
            <line x1="230" y1="32" x2="230" y2="100" stroke={DIVIDER} strokeWidth="1.2" />
            {additional.map((logo, i) => {
              const slotW = 346 / additional.length;
              const cx = 242 + slotW * i + slotW / 2;
              const w = Math.min(80, slotW - 12);
              return (
                <AdditionalLogo
                  key={`logo-${i}`}
                  src={logo}
                  x={cx - w / 2}
                  y={44}
                  width={w}
                  height={44}
                />
              );
            })}
          </>
        )}
      </g>

      {/* Headline — sized to the text column, last line in the theme accent */}
      <g data-flyer-field="headline">
        {headlineLines.map((line, i) => (
          <text
            key={`hl-${i}`}
            x={HEADLINE_X}
            y={199 + i * headlineLineGap}
            fill={i === accentLineIndex ? GOLD : NAVY}
            fontSize={headlineFont}
            fontWeight="500"
            letterSpacing="-0.5"
            fontFamily="'Playfair Display', Georgia, 'Times New Roman', serif"
            data-headline-fit={headlineFont}
          >
            {renderFormattedText(line, headlineAccent)}
          </text>
        ))}
      </g>

      {/* Short rule under the headline */}
      <line x1="68" y1="332" x2="127" y2="332" stroke={DIVIDER} strokeWidth="1.5" />

      {/* Body copy */}
      <g data-flyer-field="body">
        {bodyLines.length > 0 ? (
          bodyLines.map((line, i) => (
            <text
              key={`b-${i}`}
              x="68"
              y={369 + i * 17.5}
              fill={NAVY}
              fontSize="16"
              fontWeight="400"
              fontFamily="'Poppins', 'Helvetica Neue', Arial, sans-serif"
            >
              {renderFormattedText(line, bodyColor === false ? undefined : GOLD)}
            </text>
          ))
        ) : (
          <text x="68" y="369" fill={NAVY} fontSize="16" fontWeight="400">
            Explore your benefits and helpful resources.
          </text>
        )}
      </g>

      {/* Category / benefit line — wears the flyer theme colour (the same
          accent as the headline's coloured line, or the template gold). */}
      {subtitleText && (
        <text
          data-flyer-field="subtitle"
          x="68"
          y="481"
          fill={subtitleColorOn && !subtitleMarked ? GOLD : NAVY}
          fontSize="16"
          fontWeight="500"
          fontFamily="'Poppins', 'Helvetica Neue', Arial, sans-serif"
        >
          {renderFormattedText(subtitleText, subtitleColorOn ? GOLD : undefined)}
        </text>
      )}

      {/* Navy QR footer */}
      <QRFooter
        footerY={footerY}
        totalHeight={682}
        flyerQrUrl={flyerQrUrl}
        flyerQrDataUrl={flyerQrDataUrl}
        bgColor={bgColor}
        flyerLanguage={flyerLanguage}
        contactPhone={contactPhone}
        contactEmail={contactEmail}
        showHelpLine={showHelpLine}
        showUrl={showQrLink !== false}
        scanText={scanText}
      />

      {/* Disclaimer on the cream band below the footer */}
      <g data-flyer-field="disclaimer">
        {disclaimerLines.map((line, i) => (
          <text key={`d-${i}`} x="68" y={700 + i * 11} fill={DIVIDER} fontSize="9.5" fontWeight="400">
            {line}
          </text>
        ))}
      </g>

      {/* Powered by PLANtelligence */}
      <text x="544" y="748" textAnchor="end" fill="#b9b8c4" fontSize="9" fontWeight="400" letterSpacing="0.5">
        powered by PLANtelligence®
      </text>
    </svg>
  );
}

// ── Topical Template 2 — bold headline + piggy bank hero ─────
export function TopicalTemplate2(allProps: FlyerPreviewProps & { sid?: string; svgCls?: string }) {
  const {
    headline, body, bgColor, startDate, planName, planLogo,
    flyerImage, flyerImagePosition, flyerImageWidth, flyerImageHeight, flyerQrUrl, flyerQrDataUrl, meetingTime, meetingLocation,
    flyerSubtitle, disclaimerText, flyerLanguage,
    contactPhone, contactEmail, showHelpLine, showQrLink, scanText,
    accentColor, headlineColor, subtitleColor, bodyColor,
    benefitsCategory, sid = "", svgCls,
  } = allProps;
  const COLOR_ACCENT =
    flyerHeadlineAccentColor("TopicalTemplate2", accentColor) ?? "#ED1C24";
  const templateBenefitsCategory =
    benefitsCategory ?? FLYER_TEMPLATE_BENEFITS_CATEGORY.TopicalTemplate2;
  const { wrapText } = useFlyerHelpers(startDate, meetingTime);
  const bodyLines = body ? wrapText(body, 76) : [];
  const parts = body ? parseBodySegments(body) : [];
  const userBullets = hasUserBullets(body);
  const { url: resolvedPlanLogo } = useBrandingImageUrl(planLogo);
  const piggyBankUrl = "/create-flyer-images/meeting/template_01/piggy_bank.png";
  // Custom flyer image focal point (percentages, centered by default) — replaces the piggy bank image.
  const piggyImgPosX = flyerImagePosition?.x ?? 50;
  const piggyImgPosY = flyerImagePosition?.y ?? 50;
  const piggyImgW = 371.25; // 247.5 * 1.5 — oversize so the image can be shifted within the clip
  const piggyImgH = 405;    // 270 * 1.5
  const piggyImgX = 270.75 - (piggyImgW - 247.5) * (piggyImgPosX / 100);
  const piggyImgY = 200 - (piggyImgH - 270) * (piggyImgPosY / 100);
  // Word-wrap subtitle (flyerSubtitle prop) instead of body lines
  const subtitleWrapped: string[] = flyerSubtitle
    ? wrapText(mapAccentMarkup(flyerSubtitle, (text) => text.toUpperCase()), 26)
    : [];
  const footerY = 640;

  return (
    <svg
      viewBox="0 0 612 848"
      xmlns="http://www.w3.org/2000/svg"
      className={svgCls ?? "w-full h-auto max-w-[420px] rounded-xl shadow-sm border"}
      style={{ fontFamily: "system-ui, -apple-system, sans-serif" }}
      data-benefits-category={templateBenefitsCategory}
    >
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Bebas+Neue&display=swap');
               @import url('https://fonts.googleapis.com/css2?family=Montserrat:wght@300;400;500;700;900&display=swap');`}</style>

      {/* Light gray background */}
      <rect width="612" height="820" fill="#f8f8f8" rx="8" />

      {/* Large bold headline — top center (Bebas Neue font) */}
      <text
        data-flyer-field="headline"
        x="306" y="120"
        textAnchor="middle"
        fill="#ED1C24"
        fontSize="130"
        fontWeight="100"
        letterSpacing="8"
        fontFamily="'Bebas Neue', sans-serif"
      >
        {renderFormattedText(
          truncateAccentMarkup(
            mapAccentMarkup(headline, (text) => text.toUpperCase()),
            10,
          ),
          headlineColor === false ? undefined : COLOR_ACCENT,
        )}
      </text>

      {/* Subtitle lines — word-wrapped (no truncation, Montserrat Light) */}
      <g data-flyer-field="subtitle">
        {subtitleWrapped.slice(0, 3).map((line, i) => (
          <text key={`sl-${i}`} x="306" y={156 + i * 26} textAnchor="middle" fill="#111" fontSize="24" >
            {renderFormattedText(line, subtitleColor === false ? undefined : COLOR_ACCENT)}
          </text>
        ))}
      </g>

      {/* Two images — horizontally aligned */}
      <defs>
        <clipPath id={`cl1-left${sid}`}><rect x="80" y="185" width="157" height="300" rx="4" /></clipPath>
        <clipPath id={`cl1-right${sid}`}><rect x="270.75" y="200" width="247.5" height="270" rx="4" /></clipPath>
      </defs>
      {/* Left: Company Logo (20% smaller) */}
      <g clipPath={`url(#cl1-left${sid})`}>
        {resolvedPlanLogo ? (
          <image href={resolvedPlanLogo} x="80" y="185" width="157" height="300" preserveAspectRatio="xMidYMid meet" />
        ) : (
          <rect x="80" y="185" width="157" height="300" rx="4" fill="#f0f0f0" />
        )}
      </g>
      {/* Right: Piggy Bank (40% bigger) — overridable via a custom flyer image */}
      <g clipPath={`url(#cl1-right${sid})`}>
        {flyerImage ? (
            <image
              data-flyer-field="headerImage"
              href={flyerImage}
              x={piggyImgX}
              y={piggyImgY}
              width={piggyImgW}
              height={piggyImgH}
              preserveAspectRatio="xMinYMin slice"
            />
        ) : (
          // 10px top/bottom margin on the default piggy bank image
          <image data-flyer-field="headerImage" href={piggyBankUrl} x="270.75" y="210" width="211.5" height="216" preserveAspectRatio="xMidYMid meet" />
        )}
      </g>

      {/* Navy QR footer — the shared QRFooter band (QR, contact, help line) */}
      <QRFooter
        footerY={footerY}
        totalHeight={792}
        flyerQrUrl={flyerQrUrl}
        flyerQrDataUrl={flyerQrDataUrl}
        bgColor={bgColor}
        flyerLanguage={flyerLanguage}
        scanLine1={
          flyerLanguage === "es"
            ? "Escanee este código QR para explorar sus opciones y programe una consulta."
            : "Scan this QR code to explore your options and schedule a consultation."
        }
        scanLine2=""
        showUrl={showQrLink !== false}
        showRule={false}
        urlLine={flyerQrUrl ? truncateText(flyerQrUrl, 36) : undefined}
        contactPhone={contactPhone}
        contactEmail={contactEmail}
        showHelpLine={showHelpLine}
        scanText={scanText}
      />

      {/* Disclaimer section below footer */}
      <FlyerDisclaimer text={disclaimerText} />

      {/* Powered by PLANtelligence */}
      <text x="306" y={834} textAnchor="middle" fill="#c1c1c1" fontSize="10" fontWeight="400" letterSpacing="1">
        powered by PLANtelligence®
      </text>

      {/* Body text below images — supports user-typed bullets (-, *, •) */}
      <g data-flyer-field="body">
        {userBullets ? (
          renderBodyParts(parts, {
            x: 80, startY: 510, lineHeight: 24, maxChars: 68,
            color: "#333", fontSize: 14, bulletColor: "#cc0000", maxLines: 6,
            textAnchor: "start",
            accentColor: bodyColor === false ? undefined : COLOR_ACCENT,
          })
        ) : bodyLines.length > 0 ? (
          bodyLines.slice(0, 6).map((line, i) => (
            <text key={i} x="306" y={510 + i * 24} textAnchor="middle" fill="#333" fontSize="14" fontWeight="400" fontFamily="'Montserrat', sans-serif" letterSpacing="-0.3">{renderFormattedText(line, bodyColor === false ? undefined : COLOR_ACCENT)}</text>
          ))
        ) : (
          <>
            <text x="306" y="510" textAnchor="middle" fill="#333" fontSize="15" fontWeight="600">
              Retirement Savings
            </text>
            <text x="306" y="534" textAnchor="middle" fill="#333" fontSize="15" fontWeight="600">
              From Your Former Employer
            </text>
          </>
        )}
      </g>
    </svg>
  );
}

// ── Topical Template 5 — full-bleed photo + benefit capsules ──
/**
 * The "Benefits Hub" topical design: the same white logo band as
 * TopicalTemplate1 (plan-sponsor mark plus up to three additional logos), a
 * full-bleed hero photograph whose serif headline takes the brand accent on its
 * closing words, a short benefits paragraph, three outlined benefit capsules,
 * and the navy QR footer (`QRFooter`) with its Spanish/English help line.
 */
export function TopicalTemplate5(allProps: FlyerPreviewProps & { sid?: string; svgCls?: string }) {
  const {
    headline, body, bgColor, startDate, planName, planLogo,
    flyerImage, flyerImagePosition, flyerQrUrl, flyerQrDataUrl,
    contactPhone, contactEmail, disclaimerText, flyerLanguage, additionalLogos,
    showHelpLine, showQrLink, scanText, accentColor, headlineColor, bodyColor, benefitsCategory, sid = "", svgCls,
  } = allProps;
  const templateBenefitsCategory =
    benefitsCategory ?? FLYER_TEMPLATE_BENEFITS_CATEGORY.TopicalTemplate5;
  const { wrapText } = useFlyerHelpers(startDate);
  const { url: resolvedPlanLogo } = useBrandingImageUrl(planLogo);
  const additional = (additionalLogos ?? []).filter((logo) => !!logo).slice(0, 3);
  const limits = FLYER_TEMPLATE_CHAR_LIMITS.TopicalTemplate5;
  const limitedBody = limits?.body ? clampFlyerText(body, limits.body) : body;

  const isEs = flyerLanguage === "es";
  const INK = "#0b1733";
  const BODY_INK = "#32405b";
  const WHITE = "#ffffff";
  const DIVIDER = "#605d7a";
  /** The design's sky blue for the headline's closing words. */
  const SKY = "#8cc3e6";

  const THEME_SURFACE = (bgColor || "").trim() || BODY_INK;
  /**
   * Hero scrim — a photograph is unpredictable, so the headline always sits on
   * the flyer's own colour deepened (the Light theme uses navy instead).
   */
  const HERO_SCRIM = isLightSurface(THEME_SURFACE)
    ? darkenSurface(INK, 0.84)
    : darkenSurface(THEME_SURFACE, 0.55);
  /**
   * Brand accents are picked for logos and buttons, not for 40px type over a
   * photo; tint the accent toward white until it clears 4.5:1 on the scrim.
   * Without a brand theme the design's sky blue already passes.
   */
  const ACCENT = accentColor ? readableAccent(accentColor, HERO_SCRIM) : SKY;
  const COLOR_ACCENT =
    flyerHeadlineAccentColor("TopicalTemplate5", accentColor) ?? SKY;
  /** The Color button's off state keeps the closing words white. */
  const HEADLINE_ACCENT = headlineColor === false ? WHITE : ACCENT;

  // Headline — honour explicit breaks, then wrap/shrink inside the gutters.
  const limitedHeadline = limits?.headline
    ? clampFlyerText(headline || "", limits.headline)
    : headline || "";
  const headlineFit = fitHeadlineLines(limitedHeadline, {
    maxWidth: 612 - 41 - 36,
    maxFont: 42,
    minFont: 20,
    maxLines: 3,
  });
  // The last two words carry the accent, the rest stays white on the photo.
  const markedAccent = hasAccentMarkup(limitedHeadline);
  const headlineSegments = splitHeadlineEmphasis(headlineFit.lines);
  const bodyLines = limitedBody ? wrapText(limitedBody, 64).slice(0, 3) : [];

  // Hero photograph — full-bleed band under the logo band, y=112..328.
  const HERO_Y = 112;
  const HERO_W = 612;
  const HERO_H = 216;
  const heroImgW = HERO_W * 1.5;
  const heroImgH = HERO_H * 1.5;
  const posX = flyerImagePosition?.x ?? 50;
  const posY = flyerImagePosition?.y ?? 50;
  const heroImgX = -(heroImgW - HERO_W) * (posX / 100);
  const heroImgY = HERO_Y - (heroImgH - HERO_H) * (posY / 100);

  // Headline hugs the photo's lower edge, above the scrim.
  const headlineFont = headlineFit.font;
  const headlineLineGap = headlineFit.gap;
  const headlineBottom = HERO_Y + HERO_H - 38;
  const headlineTop =
    headlineBottom - (headlineFit.lines.length - 1) * headlineLineGap;

  // Benefit capsules — the three standard categories, centred on the page.
  const chips = (["Retirement", "Group Health", "Group Life"] as const).map((name) => {
    const meta = BENEFIT_CHIP_META[name];
    return { name, kind: meta.kind, label: isEs ? meta.es : meta.en };
  });
  const chipW = 150;
  const chipGap = 10;
  const chipsX = (612 - (chips.length * chipW + (chips.length - 1) * chipGap)) / 2;
  const chipY = 402;
  const chipH = 32;
  /** Capsules outline in the brand accent when the flyer wears a theme. */
  const chipInk = accentColor || "#006093";

  // Disclaimer under the footer band.
  const disclaimerSource = disclaimerText || FLYER_DISCLAIMER_DEFAULT;
  const disclaimerLines = wrapSingleLine(
    limits?.disclaimer ? clampFlyerText(disclaimerSource, limits.disclaimer) : disclaimerSource,
    104,
  ).slice(0, 4);

  const footerY = 466;

  return (
    <svg
      viewBox="0 0 612 792"
      xmlns="http://www.w3.org/2000/svg"
      className={svgCls ?? "w-full h-auto max-w-[420px] rounded-xl shadow-sm border"}
      style={{ fontFamily: "'Poppins', 'Helvetica Neue', Arial, sans-serif" }}
      data-benefits-category={templateBenefitsCategory}
    >
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Playfair+Display:wght@500;600;700&family=Poppins:wght@300;400;500;600&display=swap');`}</style>

      <defs>
        <clipPath id={`t2-photoClip${sid}`}>
          <rect x="0" y={HERO_Y} width={HERO_W} height={HERO_H} />
        </clipPath>
        {/* Two scrims keep the headline legible over any photograph: a
            left-weighted band held dark enough for the white + accent type,
            plus a bottom-left shade that deepens the corner the headline
            starts from. Both ease off toward the right so the photograph still
            shows through. */}
        <linearGradient id={`t2-overlay${sid}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor={HERO_SCRIM} stopOpacity="0.92" />
          <stop offset="55%" stopColor={HERO_SCRIM} stopOpacity="0.78" />
          <stop offset="100%" stopColor={HERO_SCRIM} stopOpacity="0.5" />
        </linearGradient>
        <linearGradient id={`t2-shade${sid}`} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor={HERO_SCRIM} stopOpacity="0.55" />
          <stop offset="45%" stopColor={HERO_SCRIM} stopOpacity="0.28" />
          <stop offset="100%" stopColor={HERO_SCRIM} stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Page background */}
      <rect width="612" height="792" fill={WHITE} />

      {/* Hero photograph (custom flyer image, else the template default) */}
      <g clipPath={`url(#t2-photoClip${sid})`}>
        {flyerImage ? (
          <image
            data-flyer-field="headerImage"
            href={flyerImage}
            x={heroImgX}
            y={heroImgY}
            width={heroImgW}
            height={heroImgH}
            preserveAspectRatio="xMinYMin slice"
          />
        ) : (
          <image
            data-flyer-field="headerImage"
            href="/create-flyer-images/meeting/template_05/hero.jpg"
            x="0"
            y={HERO_Y}
            width={HERO_W}
            height={HERO_H}
            preserveAspectRatio="xMidYMid slice"
          />
        )}
        <rect data-flyer-field="headerImage" x="0" y={HERO_Y} width={HERO_W} height={HERO_H} fill={`url(#t2-overlay${sid})`} />
        <rect data-flyer-field="headerImage" x="0" y={HERO_Y} width={HERO_W} height={HERO_H} fill={`url(#t2-shade${sid})`} />
      </g>

      {/* Header logo band — the plan sponsor leads, then the advisor's logos. */}
      <g data-flyer-field="headerLogos">
        {resolvedPlanLogo ? (
          <image
            href={resolvedPlanLogo}
            x="42"
            y="22"
            width="172"
            height="88"
            preserveAspectRatio="xMidYMid meet"
          />
        ) : (
          <text x="42" y="80" fill={INK} fontSize="22" fontWeight="700" fontFamily="'Playfair Display', Georgia, serif">
            {truncateText(planName, 18)}
          </text>
        )}

        {/* Divider + up to three additional logos (divider only when logos exist) */}
        {additional.length > 0 && (
          <>
            <line x1="230" y1="32" x2="230" y2="100" stroke={DIVIDER} strokeWidth="1.2" />
            {additional.map((logo, i) => {
              const slotW = 346 / additional.length;
              const cx = 242 + slotW * i + slotW / 2;
              const w = Math.min(80, slotW - 12);
              return (
                <AdditionalLogo
                  key={`logo-${i}`}
                  src={logo}
                  x={cx - w / 2}
                  y={44}
                  width={w}
                  height={44}
                />
              );
            })}
          </>
        )}
      </g>

      {/* Serif headline over the photograph — the closing words take the accent. */}
      <g data-flyer-field="headline">
        {markedAccent
          ? headlineFit.lines.map((line, i) => (
              <text
                key={`hl-${i}`}
                x="41"
                y={headlineTop + i * headlineLineGap}
                fill={WHITE}
                fontSize={headlineFont}
                fontWeight="500"
                letterSpacing="-0.5"
                fontFamily="'Playfair Display', Georgia, 'Times New Roman', serif"
                data-headline-fit={headlineFont}
              >
                {renderFormattedText(line, headlineColor === false ? undefined : ACCENT)}
              </text>
            ))
          : headlineSegments.map((segment, i) => (
              <text
                key={`hl-${i}`}
                x="41"
                y={headlineTop + i * headlineLineGap}
                fontSize={headlineFont}
                fontWeight="500"
                letterSpacing="-0.5"
                fontFamily="'Playfair Display', Georgia, 'Times New Roman', serif"
                data-headline-fit={headlineFont}
              >
                {segment.lead && <tspan fill={WHITE}>{segment.lead}</tspan>}
                {segment.tail && (
                  <tspan fill={HEADLINE_ACCENT}>
                    {segment.lead ? ` ${segment.tail}` : segment.tail}
                  </tspan>
                )}
              </text>
            ))}
      </g>

      {/* Body copy on the white band under the photo */}
      <g data-flyer-field="body">
        {bodyLines.map((line, i) => (
          <text
            key={`b-${i}`}
            x="41"
            y={352 + i * 18.5}
            fill={BODY_INK}
            fontSize="15.5"
            fontWeight="500"
            fontFamily="'Poppins', 'Helvetica Neue', Arial, sans-serif"
          >
            {renderFormattedText(line, bodyColor === false ? undefined : COLOR_ACCENT)}
          </text>
        ))}
      </g>

      {/* Benefit capsules — outlined pills with their glyphs */}
      {chips.map((chip, i) => {
        const x = chipsX + i * (chipW + chipGap);
        return (
          <g key={chip.name}>
            <rect
              x={x}
              y={chipY}
              width={chipW}
              height={chipH}
              rx={chipH / 2}
              fill="none"
              stroke={chipInk}
              strokeWidth="1.4"
            />
            <BenefitGlyph kind={chip.kind} cx={x + 24} cy={chipY + chipH / 2} color={chipInk} />
            <text
              x={x + 44}
              y={chipY + chipH / 2 + 4}
              fill={BODY_INK}
              fontSize="11.5"
              fontWeight="600"
            >
              {chip.label}
            </text>
          </g>
        );
      })}

      {/* Navy QR footer with the help-line badge */}
      <QRFooter
        footerY={footerY}
        totalHeight={640}
        flyerQrUrl={flyerQrUrl}
        flyerQrDataUrl={flyerQrDataUrl}
        bgColor={bgColor}
        flyerLanguage={flyerLanguage}
        scanLine1={isEs ? "Escanee para explorar su Centro de Beneficios." : "Scan to explore your Benefits Hub."}
        scanLine2=""
        showUrl={showQrLink !== false}
        showRule={false}
        scanText={scanText}
        headingFontFamily="'Playfair Display', Georgia, serif"
        contactPhone={contactPhone}
        contactEmail={contactEmail}
        showHelpLine={showHelpLine}
      />

      {/* Disclaimer below the footer band */}
      <g data-flyer-field="disclaimer">
        {disclaimerLines.map((line, i) => (
          <text key={`d-${i}`} x="41" y={660 + i * 11} fill="#8f8f8f" fontSize="9" fontWeight="400">
            {line}
          </text>
        ))}
      </g>

      {/* Powered by PLANtelligence */}
      <text x="571" y="776" textAnchor="end" fill="#8f8f8f" fontSize="9" fontWeight="500" letterSpacing="0.4">
        Powered by PLANtelligence®
      </text>
    </svg>
  );
}

// ── Topical Template 3 — outlined hero + centered logo ───────
export function TopicalTemplate3(allProps: FlyerPreviewProps & { sid?: string; svgCls?: string }) {
  const {
    headline, body, bgColor, startDate, planName, planLogo,
    flyerImage, flyerImagePosition, flyerImageWidth, flyerImageHeight, flyerQrUrl, flyerQrDataUrl, meetingTime, flyerSubtitle,
    disclaimerText, flyerLanguage,
    contactPhone, contactEmail, showHelpLine, showQrLink, scanText,
    accentColor, headlineColor, subtitleColor, bodyColor,
    benefitsCategory, sid = "", svgCls,
  } = allProps;
  const COLOR_ACCENT =
    flyerHeadlineAccentColor("TopicalTemplate3", accentColor) ?? "#ce8c2b";
  const templateBenefitsCategory =
    benefitsCategory ?? FLYER_TEMPLATE_BENEFITS_CATEGORY.TopicalTemplate3;
  const { wrapText } = useFlyerHelpers(startDate, meetingTime);
  const bodyLines = body ? wrapText(body, 68) : [];
  const parts = body ? parseBodySegments(body) : [];
  const userBullets = hasUserBullets(body);
  const footerY = 640;
  const parentOutlineUrl = "/create-flyer-images/meeting/template_02/parent_outline.png";
  // Custom header image focal point (percentages, centered by default).
  const heroImgPosX = flyerImagePosition?.x ?? 50;
  const heroImgPosY = flyerImagePosition?.y ?? 50;
  const heroImgW = 918; // 612 * 1.5 — oversize so the image can be shifted within the clip
  const heroImgH = 600; // 400 * 1.5
  const heroImgX = -(heroImgW - 612) * (heroImgPosX / 100);
  const heroImgY = -(heroImgH - 400) * (heroImgPosY / 100);
  const subtitleWrapped: string[] = flyerSubtitle
    ? wrapText(flyerSubtitle, 66)
    : [];
  const defaultBodyText = `People often forget to:
* Add a beneficiary
* Update an existing one
* Review after major life events`;
  const defaultBodyParts = parseBodySegments(defaultBodyText);

  return (
    <svg
      viewBox="0 0 612 848"
      xmlns="http://www.w3.org/2000/svg"
      className={svgCls ?? "w-full h-auto max-w-[420px] rounded-xl shadow-sm border"}
      style={{ fontFamily: "system-ui, -apple-system, sans-serif" }}
      data-benefits-category={templateBenefitsCategory}
    >
      <defs>
        <clipPath id={`b2-photoClip${sid}`}><rect width="612" height="400" rx="8" /></clipPath>
      </defs>

      {/* White background */}
      <rect width="612" height="820" fill="white" rx="8" />

      {/* Hero image — parent_outline.png (overridable via a custom header image) */}
      <g clipPath={`url(#b2-photoClip${sid})`}>
          <image
            data-flyer-field="headerImage"
            href={flyerImage || parentOutlineUrl}
            x={heroImgX}
            y={heroImgY}
            width={heroImgW}
            height={heroImgH}
            preserveAspectRatio="xMinYMin slice"
          />
      </g>

      {/* Bold headline — below photo */}
      <text data-flyer-field="headline" x="306" y="468" textAnchor="middle" fill="#111" fontSize="30" fontWeight="900" letterSpacing="-0.5">
        {renderFormattedText(
          truncateAccentMarkup(headline, 32),
          headlineColor === false ? undefined : COLOR_ACCENT,
        )}
      </text>
      <g data-flyer-field="subtitle">
        {subtitleWrapped.slice(0, 3).map((line, i) => (
          <text key={`sl-${i}`} x="306" y={500 + i * 26} textAnchor="middle" fill="#444" fontSize="17" fontWeight="500">
            {renderFormattedText(line, subtitleColor === false ? undefined : COLOR_ACCENT)}
          </text>
        ))}
      </g>

      {/* Body — respects user-typed bullet markers (-, *, •) */}
      <g data-flyer-field="body">
        {userBullets ? (
          renderBodyParts(parts, {
            x: 80, startY: 530, lineHeight: 28, maxChars: 66,
            color: "#333", fontSize: 14, bulletColor: bgColor, maxLines: 6,
            accentColor: bodyColor === false ? undefined : COLOR_ACCENT,
          })
        ) : bodyLines.length > 0 ? (
          bodyLines.slice(0, 6).map((line, i) => (
            <text key={i} x="80" y={530 + i * 28 + 11} fill="#333" fontSize="14" fontWeight="400">{renderFormattedText(line, bodyColor === false ? undefined : COLOR_ACCENT)}</text>
          ))
        ) : (
          renderBodyParts(defaultBodyParts, {
            x: 80, startY: 530, lineHeight: 28, maxChars: 66,
            color: "#333", fontSize: 14, bulletColor: bgColor, maxLines: 6,
            accentColor: bodyColor === false ? undefined : COLOR_ACCENT,
          })
        )}
      </g>

      {/* Centered advisor logo */}
      <LogoRow planLogo={planLogo} planName={planName} y={395} bgColor={bgColor} />

      <QRFooter
        footerY={footerY}
        totalHeight={792}
        flyerQrUrl={flyerQrUrl}
        flyerQrDataUrl={flyerQrDataUrl}
        bgColor={bgColor}
        flyerLanguage={flyerLanguage}
        scanLine1={
          flyerLanguage === "es"
            ? "Escanee este código QR para explorar sus opciones y programe una consulta."
            : "Scan this QR code to explore your options and schedule a consultation."
        }
        scanLine2=""
        showUrl={showQrLink !== false}
        showRule={false}
        urlLine={flyerQrUrl ? truncateText(flyerQrUrl, 36) : undefined}
        contactPhone={contactPhone}
        contactEmail={contactEmail}
        showHelpLine={showHelpLine}
        scanText={scanText}
      />

      {/* Disclaimer section below footer */}
      <FlyerDisclaimer text={disclaimerText} />

      {/* Powered by PLANtelligence */}
      <text x="306" y={834} textAnchor="middle" fill="#c1c1c1" fontSize="10" fontWeight="400" letterSpacing="1">
        powered by PLANtelligence®
      </text>
    </svg>
  );
}

// ── Topical Template 4 — photo hero + compass ────────────────
export function TopicalTemplate4(allProps: FlyerPreviewProps & { sid?: string; svgCls?: string }) {
  const {
    headline, body, bgColor, startDate, planName, planLogo,
    flyerImage, flyerImagePosition, flyerImageWidth, flyerImageHeight, flyerQrUrl, flyerQrDataUrl, meetingTime, flyerSubtitle,
    disclaimerText, flyerLanguage,
    contactPhone, contactEmail, showHelpLine, showQrLink, scanText,
    accentColor, headlineColor, subtitleColor, bodyColor,
    benefitsCategory, sid = "", svgCls,
  } = allProps;
  const COLOR_ACCENT =
    flyerHeadlineAccentColor("TopicalTemplate4", accentColor) ?? "#ce8c2b";
  const templateBenefitsCategory =
    benefitsCategory ?? FLYER_TEMPLATE_BENEFITS_CATEGORY.TopicalTemplate4;
  const { wrapText } = useFlyerHelpers(startDate, meetingTime);
  const bodyLines = body ? wrapText(body, 82) : [];
  const parts = body ? parseBodySegments(body) : [];
  const userBullets = hasUserBullets(body);
  const footerY = 630;
  const holdingCompassUrl = "/create-flyer-images/meeting/template_03/holding_a_compass.png";
  // Custom header image focal point (percentages, centered by default).
  const heroImgPosX = flyerImagePosition?.x ?? 50;
  const heroImgPosY = flyerImagePosition?.y ?? 50;
  const heroImgW = 918; // 612 * 1.5 — oversize so the image can be shifted within the clip
  const heroImgH = 360; // 240 * 1.5
  const heroImgX = -(heroImgW - 612) * (heroImgPosX / 100);
  const heroImgY = -(heroImgH - 240) * (heroImgPosY / 100);
  const headlineWrapped: string[] = wrapText(headline, 22);
  const subtitleWrapped: string[] = flyerSubtitle
    ? wrapText(flyerSubtitle, 70)
    : [];

  return (
    <svg
      viewBox="0 0 612 848"
      xmlns="http://www.w3.org/2000/svg"
      className={svgCls ?? "w-full h-auto max-w-[420px] rounded-xl shadow-sm border"}
      style={{ fontFamily: "system-ui, -apple-system, sans-serif" }}
      data-benefits-category={templateBenefitsCategory}
    >
      <defs>
        <linearGradient id={`c3-overlay${sid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#000" stopOpacity="0.3" />
          <stop offset="100%" stopColor="#000" stopOpacity="0.65" />
        </linearGradient>
        <clipPath id={`c3-photoClip${sid}`}><rect width="612" height="240" rx="8" /></clipPath>
      </defs>

      {/* White background */}
      <rect width="612" height="820" fill="white" rx="8" />

      {/* Hero image — holding_a_compass.png with overlay and headline (overridable via a custom header image) */}
      <g clipPath={`url(#c3-photoClip${sid})`}>
          <image
            data-flyer-field="headerImage"
            href={flyerImage || holdingCompassUrl}
            x={heroImgX}
            y={heroImgY}
            width={heroImgW}
            height={heroImgH}
            preserveAspectRatio="xMinYMin slice"
          />
        <rect data-flyer-field="headerImage" width="612" height="240" fill={`url(#c3-overlay${sid})`} />
        <g data-flyer-field="headline">
          {headlineWrapped.slice(0, 4).map((line, i) => (
            <text key={`hl-${i}`} x="40" y={90 + i * 32} textAnchor="start" fill="white" fontSize="22" fontWeight="800" letterSpacing="-0.5">
              {renderFormattedText(line, headlineColor === false ? undefined : COLOR_ACCENT)}
            </text>
          ))}
        </g>
      </g>

      {/* Centered plan logo */}
      <CenteredLogo planLogo={planLogo} planName={planName} y={260} />

      {/* Subtitle — right below the logo */}
      <g data-flyer-field="subtitle">
        {subtitleWrapped.slice(0, 3).map((line, i) => (
          <text key={`sl-${i}`} x="306" y={350 + i * 24} textAnchor="middle" fill="#444" fontSize="17" fontWeight="600">
            {renderFormattedText(line, subtitleColor === false ? undefined : COLOR_ACCENT)}
          </text>
        ))}
      </g>

      {/* Body paragraphs — supports user-typed bullets (-, *, •) */}
      <g data-flyer-field="body">
        {userBullets ? (
          renderBodyParts(parts, {
            x: 48, startY: 400, lineHeight: 18, maxChars: 92,
            color: "#333", fontSize: 13, bulletColor: bgColor, maxLines: 16,
            accentColor: bodyColor === false ? undefined : COLOR_ACCENT,
          })
        ) : bodyLines.length > 0 ? (
          bodyLines.slice(0, 16).map((line, i) => (
            <text key={i} x="48" y={400 + i * 18} fill="#333" fontSize="13" fontWeight="400">{renderFormattedText(line, bodyColor === false ? undefined : COLOR_ACCENT)}</text>
          ))
        ) : (
          <>
            <text x="48" y="400" fill="#333" fontSize="13">Join us for this important event.</text>
            <text x="48" y="422" fill="#333" fontSize="13">Details will be shared with registered attendees.</text>
          </>
        )}
      </g>

      <QRFooter
        footerY={footerY}
        totalHeight={792}
        flyerQrUrl={flyerQrUrl}
        flyerQrDataUrl={flyerQrDataUrl}
        bgColor={bgColor}
        flyerLanguage={flyerLanguage}
        scanLine1={
          flyerLanguage === "es"
            ? "Escanee este código QR para explorar sus opciones y programe una consulta."
            : "Scan this QR code to explore your options and schedule a consultation."
        }
        scanLine2=""
        showUrl={showQrLink !== false}
        showRule={false}
        urlLine={flyerQrUrl ? truncateText(flyerQrUrl, 36) : undefined}
        contactPhone={contactPhone}
        contactEmail={contactEmail}
        showHelpLine={showHelpLine}
        scanText={scanText}
      />

      {/* Disclaimer section below footer */}
      <FlyerDisclaimer text={disclaimerText} />

      {/* Powered by PLANtelligence */}
      <text x="306" y={834} textAnchor="middle" fill="#c1c1c1" fontSize="10" fontWeight="400" letterSpacing="1">
        powered by PLANtelligence®
      </text>
    </svg>
  );
}

// ── Meeting Templates ─────────────────────────────────────────
export function MeetingTemplate1(allProps: FlyerPreviewProps & { sid?: string; svgCls?: string }) {
  const {
    headline, body, bgColor, startDate, planName, planLogo,
    flyerImage, flyerImagePosition, flyerImageWidth, flyerImageHeight, flyerQrUrl, flyerQrDataUrl, meetingTime, meetingLocation, flyerSubtitle,
    disclaimerText, flyerLanguage,
    contactPhone, contactEmail, showHelpLine, showQrLink, scanText,
    accentColor, headlineColor, subtitleColor, bodyColor,
    benefitsCategory, sid = "", svgCls,
  } = allProps;
  const COLOR_ACCENT =
    flyerHeadlineAccentColor("MeetingTemplate1", accentColor) ?? "#ce8c2b";
  const templateBenefitsCategory =
    benefitsCategory ?? FLYER_TEMPLATE_BENEFITS_CATEGORY.MeetingTemplate1;
  const { formattedDate, formattedTime, wrapText } = useFlyerHelpers(startDate, meetingTime);
  const bodyLines = body ? wrapText(body, 68) : [];
  const parts = body ? parseBodySegments(body) : [];
  const userBullets = hasUserBullets(body);
  const footerY = 640;
  const countingMoneyUrl = "/create-flyer-images/meeting/template_04/counting_money.jpg";
  // Custom header image focal point (percentages, centered by default).
  const heroImgPosX = flyerImagePosition?.x ?? 50;
  const heroImgPosY = flyerImagePosition?.y ?? 50;
  const heroImgW = 918; // 612 * 1.5 — oversize so the image can be shifted within the clip
  const heroImgH = 390; // 260 * 1.5
  const heroImgX = -(heroImgW - 612) * (heroImgPosX / 100);
  const heroImgY = -(heroImgH - 260) * (heroImgPosY / 100);
  const headlineWrapped: string[] = wrapText(headline, 30);
  const subtitleWrapped: string[] = flyerSubtitle
    ? wrapText(flyerSubtitle, 56)
    : headline ? wrapText(headline, 56) : [];

  return (
    <svg
      viewBox="0 0 612 848"
      xmlns="http://www.w3.org/2000/svg"
      className={svgCls ?? "w-full h-auto max-w-[420px] rounded-xl shadow-sm border"}
      style={{ fontFamily: "system-ui, -apple-system, sans-serif" }}
      data-benefits-category={templateBenefitsCategory}
    >
      <defs>
        <linearGradient id={`e4-overlay${sid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#000" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#000" stopOpacity="0.72" />
        </linearGradient>
        <clipPath id={`e4-photoClip${sid}`}><rect width="612" height="260" rx="8" /></clipPath>
      </defs>

      {/* White background */}
      <rect width="612" height="820" fill="white" rx="8" />

      {/* Hero image — counting_money.jpg with overlay and headline (overridable via a custom flyer image) */}
      <g clipPath={`url(#e4-photoClip${sid})`}>
        <image
          data-flyer-field="headerImage"
          href={flyerImage || countingMoneyUrl}
          x={heroImgX}
          y={heroImgY}
          width={heroImgW}
          height={heroImgH}
          preserveAspectRatio="xMinYMin slice"
        />
        <rect data-flyer-field="headerImage" width="612" height="260" fill={`url(#e4-overlay${sid})`} />
        <g data-flyer-field="headline">
          {headlineWrapped.slice(0, 4).map((line, i) => (
            <text key={`hl-${i}`} x="306" y={95 + i * 40} textAnchor="middle" fill="white" fontSize="32" fontWeight="800" letterSpacing="-0.5">
              {renderFormattedText(line, headlineColor === false ? undefined : COLOR_ACCENT)}
            </text>
          ))}
        </g>
      </g>

      {/* Centered plan logo below header — headline and subtitle appear below the image to avoid overlap/duplication */}
      <CenteredLogo planLogo={planLogo} planName={planName} y={276} />

      {/* Bold centered subheadline — word-wrapped */}
      <g data-flyer-field="subtitle">
        {subtitleWrapped.slice(0, 3).map((line, i) => (
          <text key={`sl-${i}`} x="306" y={360 + i * 24} textAnchor="middle" fill="#111" fontSize="20" fontWeight="600">
            {renderFormattedText(line, subtitleColor === false ? undefined : COLOR_ACCENT)}
          </text>
        ))}
      </g>

      {/* Location icon + text */}
      <g transform="translate(60, 425)">
        <circle cx="18" cy="18" r="18" fill="#111" opacity="0.1" />
        <text x="18" y="24" textAnchor="middle" fill="#111" fontSize="20">📍</text>
        <text x="50" y="14" fill="#111" fontSize="16" fontWeight="700">Where:</text>
        <text x="50" y="30" fill="#333" fontSize="16">{truncateText(meetingLocation || "Virtual via Zoom", 36)}</text>
      </g>

      {/* Calendar icon + meeting details */}
      <g transform="translate(60, 475)">
        {/* Calendar icon */}
        <rect width="36" height="36" rx="4" fill="#111" opacity="0.1" />
        <rect x="4" y="10" width="28" height="22" rx="2" fill="none" stroke="#111" strokeWidth="1.5" />
        <line x1="4" y1="16" x2="32" y2="16" stroke="#111" strokeWidth="1.5" />
        <line x1="13.3" y1="16" x2="13.3" y2="32" stroke="#111" strokeWidth="0.8" opacity="0.4" />
        <line x1="22.6" y1="16" x2="22.6" y2="32" stroke="#111" strokeWidth="0.8" opacity="0.4" />
        <line x1="4" y1="22" x2="32" y2="22" stroke="#111" strokeWidth="0.8" opacity="0.4" />
        <line x1="4" y1="27" x2="32" y2="27" stroke="#111" strokeWidth="0.8" opacity="0.4" />
        <rect x="10" y="4" width="4" height="8" rx="2" fill="#111" />
        <rect x="22" y="4" width="4" height="8" rx="2" fill="#111" />
        <text x="50" y="14" fill="#111" fontSize="16" fontWeight="700">Group Sessions:</text>
        <text x="50" y="30" fill="#333" fontSize="16">
          {formattedDate ? `${formattedDate}${formattedTime ? ` at ${formattedTime}` : ""}` : "Date & time TBD"}
        </text>
        <g data-flyer-field="body">
          {userBullets ? (
            renderBodyParts(parts, {
              x: 50, startY: 46, lineHeight: 18, maxChars: 66,
              color: "#333", fontSize: 16, bulletColor: bgColor, maxLines: 3,
              accentColor: bodyColor === false ? undefined : COLOR_ACCENT,
            })
          ) : (
            bodyLines.slice(0, 3).map((line, i) => (
              <text key={i} x="50" y={46 + i * 18} fill="#333" fontSize="16" fontWeight="400">{renderFormattedText(line, bodyColor === false ? undefined : COLOR_ACCENT)}</text>
            ))
          )}
        </g>
      </g>

      <QRFooter
        footerY={footerY}
        totalHeight={792}
        flyerQrUrl={flyerQrUrl}
        flyerQrDataUrl={flyerQrDataUrl}
        bgColor={bgColor}
        flyerLanguage={flyerLanguage}
        scanLine1={
          flyerLanguage === "es"
            ? "Escanee este código QR para explorar sus opciones y programe una consulta."
            : "Scan this QR code to explore your options and schedule a consultation."
        }
        scanLine2=""
        showUrl={showQrLink !== false}
        showRule={false}
        urlLine={flyerQrUrl ? truncateText(flyerQrUrl, 36) : undefined}
        contactPhone={contactPhone}
        contactEmail={contactEmail}
        showHelpLine={showHelpLine}
        scanText={scanText}
      />

      {/* Disclaimer section below footer */}
      <FlyerDisclaimer text={disclaimerText} />

      {/* Powered by PLANtelligence */}
      <text x="306" y={834} textAnchor="middle" fill="#c1c1c1" fontSize="10" fontWeight="400" letterSpacing="1">
        powered by PLANtelligence®
      </text>
    </svg>
  );
}


// ── Meeting Template 2 — logo band + hero photo + gold date badge ──
/**
 * Hero-led meeting flyer: the same header logo band as TopicalTemplate1, a
 * full-bleed photograph with a two-line serif headline, an overlapping gold
 * date badge, a gold eyebrow over the time/location block, benefit chips, and
 * the shared navy `QRFooter` band.
 *
 * The five reference artboards (1 / 4 sessions / group + 1-on-1 / reduced chip
 * sets) all share this frame; the component adapts to whatever meeting data is
 * supplied.
 */
export function MeetingTemplate2(allProps: FlyerPreviewProps & { sid?: string; svgCls?: string }) {
  const {
    headline, flyerSubtitle, body, bgColor, startDate, planName, planLogo,
    flyerImage, flyerImagePosition, flyerQrUrl, flyerQrDataUrl,
    meetingTime, meetingLocation, meetingType, meetingSessions,
    contactPhone, contactEmail, additionalLogos, disclaimerText, flyerLanguage,
    showHelpLine, showQrLink, scanText, accentColor, headlineColor, subtitleColor, bodyColor, benefitsCategory, sid = "", svgCls,
  } = allProps;
  const templateBenefitsCategory =
    benefitsCategory ?? FLYER_TEMPLATE_BENEFITS_CATEGORY.MeetingTemplate2;
  const { formattedTime, wrapText } = useFlyerHelpers(startDate, meetingTime);
  const { url: resolvedPlanLogo } = useBrandingImageUrl(planLogo);

  const isEs = flyerLanguage === "es";
  const NAVY = "#0b1733";
  const GOLD = "#bb995a";
  const WHITE = "#ffffff";
  // Headline and subtitle accents follow a brand theme; chips stay gold.
  const ACCENT = accentColor || GOLD;
  /**
   * The date badge and the session cards follow the flyer theme ITSELF — the
   * colour the advisor picked (Primary / Secondary / Light / Dark) — not just
   * the brand accent, so switching to Dark or Light moves them too.
   */
  const THEME_SURFACE = (bgColor || "").trim() || "#111111";
  const BADGE_FILL = THEME_SURFACE;
  const BADGE_INK = isLightSurface(BADGE_FILL) ? NAVY : "#ffffff";
  /**
   * Card accents are text on the white page, so a pale surface (Light) falls
   * back to the flyer's navy ink rather than disappearing.
   */
  const CARD_ACCENT = accentColor || (isLightSurface(THEME_SURFACE) ? NAVY : THEME_SURFACE);
  /**
   * Hero scrim — always dark, because the headline's first line is white and a
   * photograph is unpredictable. It is the flyer's own colour deepened (a light
   * theme would wash the type out, so that one uses the template's navy).
   */
  const HERO_SCRIM = isLightSurface(THEME_SURFACE)
    ? darkenSurface(NAVY, 0.9)
    : darkenSurface(THEME_SURFACE, 0.62);
  /**
   * A brand accent is picked for buttons and logos, not for 40px type over a
   * photo — a deep blue (#1a0ea4) is invisible there. Instead of fighting that
   * with the scrim, the accent is tinted toward white until it clears 4.5:1
   * against the scrim, so it stays recognisably the brand colour and reads.
   */
  const HERO_ACCENT = readableAccent(ACCENT, HERO_SCRIM);
  /** The Color button's off state keeps the closing headline words white. */
  const HEADLINE_ACCENT = headlineColor === false ? WHITE : HERO_ACCENT;

  // Header: plan sponsor on the left, then only the logos the advisor added —
  // the section starts blank, so the organization's own mark is never seeded in
  // as a lone "additional" logo.
  const extraLogos = (additionalLogos ?? [])
    .filter((logo): logo is string => !!logo)
    .slice(0, 3);

  // Hero — full-bleed band, y=127..380.
  const HERO_Y = 127;
  const HERO_W = 612;
  const HERO_H = 253;
  const heroImgW = HERO_W * 1.5;
  const heroImgH = HERO_H * 1.5;
  const posX = flyerImagePosition?.x ?? 50;
  const posY = flyerImagePosition?.y ?? 50;
  const heroImgX = -(heroImgW - HERO_W) * (posX / 100);
  const heroImgY = HERO_Y - (heroImgH - HERO_H) * (posY / 100);

  // Fallback only: the flyer prints the headline EXACTLY as typed, and this
  // label appears just when the advisor has cleared the input.
  const joinLabel = isEs ? "Acomp\u00e1\u00f1enos a" : "Join Us for";
  const rawEventName = (headline || "").trim() || joinLabel;
  const markedAccent = hasAccentMarkup(rawEventName);
  const eventName = markedAccent ? rawEventName : truncateText(rawEventName, 46);
  // The hero headline wraps instead of running under the date badge, across up
  // to three lines; its last two words carry the accent unless explicit accent
  // markers pick the colored words.
  const heroEventLines = wrapHeadlineText(eventName, 18).slice(0, 3);
  const heroSegments = splitHeadlineEmphasis(heroEventLines);
  const heroLineGap = 46;
  const heroLastBaseline = 366;
  const heroFirstBaseline =
    heroLastBaseline - (heroEventLines.length - 1) * heroLineGap;

  /** One date as the badge needs it: month, day number, long + short weekday. */
  const toDateParts = (value: string) => {
    const clean = (value || "").split("T")[0].split(" ")[0];
    const parts = clean.split("-").map(Number);
    if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
      const dt = new Date(parts[0], parts[1] - 1, parts[2]);
      if (!isNaN(dt.getTime()) && dt.getDate() === parts[2]) {
        const locale = isEs ? "es-ES" : "en-US";
        return {
          month: dt.toLocaleDateString(locale, { month: "short" }).toUpperCase().replace(".", ""),
          day: String(parts[2]),
          weekday: dt.toLocaleDateString(locale, { weekday: "long" }).toUpperCase(),
          weekdayShort: dt.toLocaleDateString(locale, { weekday: "short" }).toUpperCase().replace(".", ""),
        };
      }
    }
    return { month: "SAVE", day: "\u2013", weekday: "DATE", weekdayShort: "DATE" };
  };

  const dateBadge = toDateParts(startDate);

  // The line under the hero is the flyer subtitle (falling back to the
  // meeting type) so the copy does not repeat the headline.
  const eyebrowSource =
    (flyerSubtitle || "").trim() ||
    meetingType ||
    (isEs ? "Reuni\u00f3n de Beneficios" : "Open Enrollment Meeting");
  const eyebrow = truncateAccentMarkup(
    /\{#[0-9a-fA-F]{6}\}/.test(eyebrowSource)
      ? eyebrowSource
      : mapAccentMarkup(eyebrowSource, (text) => text.toUpperCase()),
    40,
  );
  const eyebrowMarked = hasAccentMarkup(eyebrow);
  const subtitleColorOn = subtitleColor !== false;

  // Two or more selected meetings are laid out as session cards; a single
  // meeting keeps the large time/location/details treatment.
  const sessions = (meetingSessions ?? []).filter((s) => !!s).slice(0, 4);
  const multiSessions = sessions.length > 1;
  const sessionTitle = isEs
    ? `${sessions.length} SESIONES \u2014 ELIJA UNA`
    : `${sessions.length} SESSIONS \u2014 PICK ONE`;
  const timeTitle = multiSessions
    ? sessionTitle
    : formattedTime || (isEs ? "Hora por confirmar" : "Time TBD");
  const locationText = truncateText(
    meetingLocation || (isEs ? "Ubicaci\u00f3n por confirmar" : "Location TBD"),
    46,
  );
  const bodyLines = !multiSessions && body ? wrapText(body, 62).slice(0, 3) : [];

  /**
   * Every selected meeting's date, deduplicated and in selection order. Two or
   * more distinct dates stack inside the gold badge, one row per date.
   */
  const sessionDateKeys = multiSessions
    ? sessions
        .map((s) => (s.date || "").split("T")[0].split(" ")[0])
        .filter((key) => key.length > 0)
    : [];
  const uniqueDateKeys =
    sessionDateKeys.length > 0 ? Array.from(new Set(sessionDateKeys)) : [startDate];
  const dateEntries = uniqueDateKeys.map(toDateParts);
  const stackedDates = dateEntries.length > 1;
  // With one date (or sessions without dates) the original large badge applies.
  const singleBadge = dateEntries[0] ?? dateBadge;
  // The badge is only 124px wide, so a long weekday ("WEDNESDAY") is set
  // smaller to keep clear space between the text and the badge edges.
  const singleWeekdayLength = singleBadge.weekday.length;
  const singleWeekdayFont =
    singleWeekdayLength >= 9 ? 13 : singleWeekdayLength === 8 ? 14 : singleWeekdayLength === 7 ? 15 : 17;
  const singleWeekdaySpacing = singleWeekdayLength >= 9 ? 0.5 : singleWeekdayLength === 8 ? 0.8 : 1.2;

  // Cards fall back to the flyer's category only when no session has one,
  // mirroring the chip resolver's fallback.
  const fallbackCategory = (meetingSessions ?? []).some(
    (session) => (session.category || "").trim().length > 0,
  )
    ? ""
    : benefitsCategory || "";

  // A single meeting keeps the details block, with its benefit label sitting
  // to the left of the location.
  const singleBenefit = resolveBenefitLabel(
    sessions[0]?.category || fallbackCategory,
    isEs,
  );

  // Benefit chips follow the selected meetings' categories (see the helper).
  const chipSource = resolveBenefitChips(meetingSessions, benefitsCategory, isEs);
  let chipCursor = 40;
  const chipItems = chipSource.map((chip) => {
    const width = 44 + chip.label.length * 8.2;
    const item = { ...chip, x: chipCursor, width };
    chipCursor += width + 12;
    return item;
  });

  const footerY = 595;
  // Same footer treatment as MeetingTemplate3: the QR destination is named in
  // the accent colour on its own line.
  const footerUrl = (flyerQrUrl || "")
    .replace(/^https?:\/\//i, "")
    .replace(/\/$/, "");
  const footerUrlLine = footerUrl ? truncateText(footerUrl, 36) : "";
  const disclaimerLines = wrapSingleLine(
    disclaimerText || FLYER_DISCLAIMER_DEFAULT,
    122,
  ).slice(0, 4);

  return (
    <svg
      viewBox="0 0 612 792"
      xmlns="http://www.w3.org/2000/svg"
      className={svgCls ?? "w-full h-auto max-w-[420px] rounded-xl shadow-sm border"}
      style={{ fontFamily: "'Poppins', 'Helvetica Neue', Arial, sans-serif" }}
      data-benefits-category={templateBenefitsCategory}
    >
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Playfair+Display:wght@500;600;700&family=Poppins:wght@300;400;500;600;700&display=swap');`}</style>

      <defs>
        <clipPath id={`m2-heroClip${sid}`}>
          <rect x="0" y={HERO_Y} width={HERO_W} height={HERO_H} />
        </clipPath>
        {/* Two scrims keep the headline legible over any photograph: a
            left-weighted band held dark enough for the white + accent type,
            plus a bottom-left shade that deepens the corner the headline
            starts from. Both ease off toward the right so the photograph still
            shows through. */}
        <linearGradient id={`m2-overlay${sid}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor={HERO_SCRIM} stopOpacity="0.9" />
          <stop offset="55%" stopColor={HERO_SCRIM} stopOpacity="0.66" />
          <stop offset="100%" stopColor={HERO_SCRIM} stopOpacity="0.38" />
        </linearGradient>
        <linearGradient id={`m2-shade${sid}`} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor={HERO_SCRIM} stopOpacity="0.55" />
          <stop offset="45%" stopColor={HERO_SCRIM} stopOpacity="0.28" />
          <stop offset="100%" stopColor={HERO_SCRIM} stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Page background */}
      <rect width="612" height="792" fill={WHITE} />

      {/* Hero photograph + overlay + serif headline */}
      <g clipPath={`url(#m2-heroClip${sid})`}>
        {flyerImage ? (
          <image
            data-flyer-field="headerImage"
            href={flyerImage}
            x={heroImgX}
            y={heroImgY}
            width={heroImgW}
            height={heroImgH}
            preserveAspectRatio="xMinYMin slice"
          />
        ) : (
          <image
            data-flyer-field="headerImage"
            href="/create-flyer-images/meeting/template_05/hero.jpg"
            x="0"
            y={HERO_Y}
            width={HERO_W}
            height={HERO_H}
            preserveAspectRatio="xMidYMid slice"
          />
        )}
        <rect data-flyer-field="headerImage" x="0" y={HERO_Y} width={HERO_W} height={HERO_H} fill={`url(#m2-overlay${sid})`} />
        <rect data-flyer-field="headerImage" x="0" y={HERO_Y} width={HERO_W} height={HERO_H} fill={`url(#m2-shade${sid})`} />
        {/* Printed exactly as typed — no "Join Us for" is added by the template.
            The last two words take the accent, the rest stays white. */}
        <g data-flyer-field="headline">
          {markedAccent
            ? heroEventLines.map((line, i) => (
                <text
                  key={`hero-line-${i}`}
                  x="45"
                  y={heroFirstBaseline + i * heroLineGap}
                  fill={WHITE}
                  fontSize="40"
                  fontWeight="600"
                  letterSpacing="-0.5"
                  fontFamily="'Playfair Display', Georgia, 'Times New Roman', serif"
                >
                  {renderFormattedText(line, headlineColor === false ? undefined : HERO_ACCENT)}
                </text>
              ))
            : heroSegments.map((segment, i) => (
                <text
                  key={`hero-line-${i}`}
                  x="45"
                  y={heroFirstBaseline + i * heroLineGap}
                  fontSize="40"
                  fontWeight="600"
                  letterSpacing="-0.5"
                  fontFamily="'Playfair Display', Georgia, 'Times New Roman', serif"
                >
                  {segment.lead && <tspan fill={WHITE}>{segment.lead}</tspan>}
                  {segment.tail && (
                    <tspan fill={HEADLINE_ACCENT}>
                      {segment.lead ? ` ${segment.tail}` : segment.tail}
                    </tspan>
                  )}
                </text>
              ))}
        </g>
      </g>

      {/* Header logo band — always on white, whatever the theme. The plan
          sponsor's mark is the hero of the band; the advisor's extra logos sit
          smaller beside it so the brand never competes with them. */}
      <g data-flyer-field="headerLogos">
        {resolvedPlanLogo ? (
          <image
            href={resolvedPlanLogo}
            x="42"
            y="22"
            width="172"
            height="88"
            preserveAspectRatio="xMidYMid meet"
          />
        ) : (
          <text x="42" y="80" fill={NAVY} fontSize="22" fontWeight="700" fontFamily="'Playfair Display', Georgia, serif">
            {truncateText(planName, 18)}
          </text>
        )}
        {extraLogos.length > 0 && (
          <>
            <line x1="230" y1="32" x2="230" y2="100" stroke="#605d7a" strokeWidth="1.2" />
            {extraLogos.map((logo, i) => {
              const slotW = 346 / extraLogos.length;
              const cx = 242 + slotW * i + slotW / 2;
              const w = Math.min(80, slotW - 12);
              return (
                <AdditionalLogo
                  key={`logo-${i}`}
                  src={logo}
                  x={cx - w / 2}
                  y={44}
                  width={w}
                  height={44}
                />
              );
            })}
          </>
        )}
      </g>

      {/* Date badge — wears the flyer theme, one stacked row per meeting date */}
      <g>
        <rect
          x="452"
          y="294"
          width="124"
          height="143"
          fill={BADGE_FILL}
          stroke={isLightSurface(BADGE_FILL) ? "#c9c9c9" : "none"}
          strokeWidth="1"
        />
        {stackedDates ? (
          <>
            {dateEntries.map((entry, i) => {
              const n = dateEntries.length;
              // Each date owns an equal slice of the badge and is centred in it.
              const sectionH = 143 / n;
              const sectionTop = 294 + sectionH * i;
              const centerY = sectionTop + sectionH / 2;
              // Smaller day numerals keep clear padding either side of the
              // number inside the badge's 124px width.
              const dayFont = n >= 4 ? 20 : n === 3 ? 24 : 28;
              const metaFont = n >= 3 ? 9 : 9.5;
              return (
                <g key={`date-row-${entry.month}-${entry.day}`}>
                  {i > 0 && (
                    <line
                      x1="464"
                      x2="568"
                      y1={sectionTop}
                      y2={sectionTop}
                      stroke="#ffffff"
                      strokeWidth="0.8"
                      opacity="0.5"
                    />
                  )}
                  <text x="466" y={centerY + 3.5} fill={BADGE_INK} fontSize={metaFont} fontWeight="800" letterSpacing="1">
                    {entry.month}
                  </text>
                  <text
                    x="514"
                    y={centerY + dayFont * 0.35}
                    textAnchor="middle"
                    fill={BADGE_INK}
                    fontSize={dayFont}
                    fontWeight="600"
                    fontFamily="'Playfair Display', Georgia, 'Times New Roman', serif"
                  >
                    {entry.day}
                  </text>
                  <text x="562" y={centerY + 3.5} textAnchor="end" fill={BADGE_INK} fontSize={metaFont} fontWeight="800" letterSpacing="1">
                    {entry.weekdayShort}
                  </text>
                </g>
              );
            })}
          </>
        ) : (
          <>
            <text x="514" y="321" textAnchor="middle" fill={BADGE_INK} fontSize="20" fontWeight="800" letterSpacing="2">
              {singleBadge.month}
            </text>
            <text
              x="514"
              y={singleBadge.day.length > 2 ? 392 : 398}
              textAnchor="middle"
              fill={BADGE_INK}
              fontSize={singleBadge.day.length > 2 ? 44 : 72}
              fontWeight="600"
              fontFamily="'Playfair Display', Georgia, 'Times New Roman', serif"
            >
              {singleBadge.day}
            </text>
            <text
              x="514"
              y="424"
              textAnchor="middle"
              fill={BADGE_INK}
              fontSize={singleWeekdayFont}
              fontWeight="800"
              letterSpacing={singleWeekdaySpacing}
            >
              {singleBadge.weekday}
            </text>
          </>
        )}
      </g>

      {/* Details block */}
      <text
        data-flyer-field="subtitle"
        x="40"
        y="406"
        fill={subtitleColorOn && !eyebrowMarked ? ACCENT : NAVY}
        fontSize="12.5"
        fontWeight="700"
        letterSpacing="2.2"
      >
        {renderFormattedText(eyebrow, subtitleColorOn ? ACCENT : undefined)}
      </text>
      <text x="40" y="433" fill={NAVY} fontSize="26" fontWeight="800" letterSpacing="-0.3">
        {timeTitle}
      </text>
      {/* Location row — the meeting's benefit category sits to its left,
          painted in the flyer theme rather than the template's gold. */}
      <text x="40" y="458" fill="#2a3140" fontSize="16.5" fontWeight="500">
        {singleBenefit && (
          <tspan fill={CARD_ACCENT} fontWeight="700" fontSize="12" letterSpacing="1">
            {singleBenefit.toUpperCase()}
          </tspan>
        )}
        {singleBenefit && (
          <tspan dx="7" fill="#9aa0aa">{"\u00b7"}</tspan>
        )}
        <tspan dx={singleBenefit ? 7 : 0}>{locationText}</tspan>
      </text>
      {bodyLines.length > 0 && (
        <g data-flyer-field="body">
          {bodyLines.map((line, i) => (
            <text key={`b-${i}`} x="40" y={488 + i * 18} fill="#1f2937" fontSize="14.5" fontWeight="400">
              {renderFormattedText(line, bodyColor === false ? undefined : ACCENT)}
            </text>
          ))}
        </g>
      )}

      {/* Session cards (multiple meetings) */}
      {multiSessions && (
        <g>
          {sessions.map((session, i) => {
            const gap = 10;
            const totalW = 532;
            const cardW = (totalW - (sessions.length - 1) * gap) / sessions.length;
            const cardX = 40 + i * (cardW + gap);
            const compact = sessions.length > 3;
            const label = session.label || `${isEs ? "SESI\u00d3N" : "SESSION"} ${i + 1}`;
            // The benefit label replaces the old standalone chip row.
            const benefit = resolveBenefitLabel(
              session.category || fallbackCategory,
              isEs,
            );
            /**
             * The venue, wrapped onto the card's own width instead of ellipsized at
             * 26 characters: an in-person session's address is the reason the room
             * is findable, and "24108 Manistee Lane, Fl…" names nothing. Two lines
             * is what the card has room for (it ends at y=554).
             */
            const locationFont = compact ? 8.5 : 10;
            const locationChars = Math.max(
              16,
              Math.floor(((cardW - 20) * 2) / locationFont),
            );
            const locationLines = wrapText(
              session.location || "",
              locationChars,
            ).slice(0, 2);
            // Lift both lines a touch when the venue needs the second one.
            const locationY =
              (benefit ? 542 : 530) - (locationLines.length > 1 ? 5 : 0);
            return (
              <g key={session.id ?? i}>
                <rect
                  x={cardX}
                  y="478"
                  width={cardW}
                  height="76"
                  rx="7"
                  fill="none"
                  stroke={CARD_ACCENT}
                  strokeWidth="1.2"
                />
                {/* The session label and its date carry the theme colour. */}
                <text x={cardX + 10} y="493" fill={CARD_ACCENT} fontSize="9" fontWeight="700" letterSpacing="1">
                  {truncateText(label.toUpperCase(), compact ? 14 : 20)}
                </text>
                <text x={cardX + 10} y="505" fill={CARD_ACCENT} fontSize={compact ? 7.5 : 8.5} fontWeight="700" letterSpacing="0.8">
                  {truncateText(
                    (() => {
                      const d = toDateParts(session.date || startDate);
                      return `${d.weekdayShort} \u00b7 ${d.month} ${d.day}`;
                    })(),
                    compact ? 16 : 20,
                  )}
                </text>
                <text x={cardX + 10} y="519" fill={NAVY} fontSize={compact ? 11 : 13} fontWeight="800">
                  {truncateText(session.time || (isEs ? "Hora por confirmar" : "Time TBD"), compact ? 16 : 20)}
                </text>
                {/* Benefit category — its own row, painted in the flyer theme. */}
                {benefit && (
                  <text
                    x={cardX + 10}
                    y="530"
                    fill={CARD_ACCENT}
                    fontSize={compact ? 6.5 : 8}
                    fontWeight="700"
                    letterSpacing={compact ? "0" : "0.4"}
                  >
                    {truncateText(benefit.toUpperCase(), compact ? 12 : 18)}
                  </text>
                )}
                {/* Location/platform — a line of its own below the category, so
                    the two never crowd each other on a narrow card. A long venue
                    takes a second line rather than being cut short. */}
                <text
                  x={cardX + 10}
                  y={locationY}
                  fill="#39404d"
                  fontSize={locationFont}
                >
                  {locationLines[0] ?? ""}
                </text>
                {locationLines[1] && (
                  <text
                    x={cardX + 10}
                    y={locationY + locationFont + 1}
                    fill="#39404d"
                    fontSize={locationFont}
                  >
                    {locationLines[1]}
                  </text>
                )}
              </g>
            );
          })}
        </g>
      )}

      {/* Benefit chips — hidden; each session card now carries its own label. */}
      {/*
      {chipItems.map((chip) => {
        const chipTop = multiSessions ? 546 : 534;
        const chipH = multiSessions ? 32 : 34;
        const chipMid = chipTop + chipH / 2;
        return (
          <g key={chip.label}>
            <rect
              x={chip.x}
              y={chipTop}
              width={chip.width}
              height={chipH}
              rx={chipH / 2}
              fill="none"
              stroke={GOLD}
              strokeWidth="1.2"
            />
            <BenefitGlyph kind={chip.kind} cx={chip.x + 18} cy={chipMid} color={GOLD} />
            <text
              x={chip.x + 34}
              y={chipMid}
              dominantBaseline="middle"
              fill={NAVY}
              fontSize="14"
              fontWeight="600"
            >
              {chip.label}
            </text>
          </g>
        );
      })}
      */}

      {/* Navy QR footer — identical treatment to MeetingTemplate3 */}
      <QRFooter
        footerY={footerY}
        totalHeight={712}
        flyerQrUrl={flyerQrUrl}
        flyerQrDataUrl={flyerQrDataUrl}
        bgColor={bgColor}
        flyerLanguage={flyerLanguage}
        scanLine1={isEs ? "Escanee para reservar su lugar." : "Scan to save your seat."}
        scanLine2=""
        contactPhone={contactPhone}
        contactEmail={contactEmail}
        urlLine={footerUrlLine}
        showUrl={showQrLink !== false}
        showRule={false}
        showHelpLine={showHelpLine}
        scanText={scanText}
      />

      {/* Disclaimer on the white band below the footer */}
      <g data-flyer-field="disclaimer">
        {disclaimerLines.map((line, i) => (
          <text key={`d-${i}`} x="40" y={737 + i * 10.5} fill="#605d7a" fontSize="8.5" fontWeight="400">
            {line}
          </text>
        ))}
      </g>

      {/* Powered by PLANtelligence */}
      <text x="572" y="782" textAnchor="end" fill="#b9b8c4" fontSize="9" fontWeight="400" letterSpacing="0.5">
        powered by PLANtelligence®
      </text>
    </svg>
  );
}

// ── Meeting Template 3 — logo band + photo + serif headline ──
/**
 * Photo-led meeting flyer built from the four-logo artboard: the shared logo
 * band across the top (plan sponsor left, up to three advisor/carrier logos to
 * its right), a full-bleed photograph, a serif "Join Us for <event>" line in
 * navy and gold, a short rule, the date/time, location and body block, the
 * selected meetings' benefit chips, and the navy `QRFooter` band.
 *
 * Two or more selected meetings replace the date/time block with a compact
 * session list (label, date · time, location); a single meeting keeps the
 * reference layout.
 */
export function MeetingTemplate3(allProps: FlyerPreviewProps & { sid?: string; svgCls?: string }) {
  const {
    headline, body, bgColor, startDate, planName, planLogo,
    flyerImage, flyerImagePosition, flyerQrUrl, flyerQrDataUrl,
    meetingTime, meetingLocation, meetingSessions,
    contactPhone, contactEmail, additionalLogos, disclaimerText, flyerLanguage,
    showHelpLine, showQrLink, scanText, accentColor, headlineColor, bodyColor, benefitsCategory, sid = "", svgCls,
  } = allProps;
  const templateBenefitsCategory =
    benefitsCategory ?? FLYER_TEMPLATE_BENEFITS_CATEGORY.MeetingTemplate3;
  const { formattedTime, wrapText } = useFlyerHelpers(startDate, meetingTime);
  const { url: resolvedPlanLogo } = useBrandingImageUrl(planLogo);

  const isEs = flyerLanguage === "es";
  const NAVY = "#08091a";
  const GOLD = "#c88828";
  const WHITE = "#ffffff";
  // Headline + subtitle accents follow a brand theme; badges and chips stay gold.
  const ACCENT = accentColor || GOLD;
  /** The Color button's off state keeps the closing headline words in flyer ink. */
  const HEADLINE_ACCENT = headlineColor === false ? NAVY : ACCENT;
  /**
   * The session list's labels follow the flyer theme the advisor picked, the
   * same way MeetingTemplate2's cards do — including on Light/Dark, where the
   * theme surface itself is the colour (navy when it would vanish on paper).
   */
  const THEME_SURFACE = (bgColor || "").trim() || "#111111";
  const CARD_ACCENT = accentColor || (isLightSurface(THEME_SURFACE) ? NAVY : THEME_SURFACE);

  // Header: plan sponsor on the left, then only the logos the advisor added —
  // the section starts blank, so the organization's own mark is never seeded in
  // as a lone "additional" logo.
  const extraLogos = (additionalLogos ?? [])
    .filter((logo): logo is string => !!logo)
    .slice(0, 3);

  // Hero — the artboard's photo window, y=116.56..272.90.
  const HERO_Y = 116.56;
  const HERO_W = 612;
  const HERO_H = 156.34;
  const heroImgW = HERO_W * 1.5;
  const heroImgH = HERO_H * 1.5;
  const posX = flyerImagePosition?.x ?? 50;
  const posY = flyerImagePosition?.y ?? 50;
  const heroImgX = -(heroImgW - HERO_W) * (posX / 100);
  const heroImgY = HERO_Y - (heroImgH - HERO_H) * (posY / 100);

  /** "Tuesday, Nov 17" in the flyer's language; empty when the date is unusable. */
  const toShortDate = (value: string) => {
    const clean = (value || "").split("T")[0].split(" ")[0];
    const [y, m, d] = clean.split("-").map(Number);
    if (![y, m, d].every((n) => Number.isFinite(n))) return "";
    const dt = new Date(y, m - 1, d);
    if (isNaN(dt.getTime()) || dt.getDate() !== d) return "";
    return dt.toLocaleDateString(isEs ? "es-ES" : "en-US", {
      weekday: "long",
      month: "short",
      day: "numeric",
    });
  };

  // Fallback only: the flyer prints the headline EXACTLY as typed, and this
  // label appears just when the advisor has cleared the input.
  const joinLabel = isEs ? "Acomp\u00e1\u00f1enos a" : "Join Us for";
  const headlineText =
    (headline || "").replace(/\s*\n\s*/g, " ").trim() || joinLabel;
  const markedAccent = hasAccentMarkup(headlineText);
  // Wrap and shrink instead of truncating: the serif line must stay inside the
  // page gutters whatever the headline's length.
  const headlineFit = fitHeadlineLines(headlineText, {
    maxWidth: 612 - 34 - 40,
    maxFont: 34,
    minFont: 18,
    maxLines: 2,
  });
  const headlineLines = headlineFit.lines;
  const HEADLINE_FONT = headlineFit.font;
  // The last two words carry the accent, the rest stays in flyer ink.
  const headlineSegments = splitHeadlineEmphasis(headlineLines);
  // More breathing room under the photo before the serif headline.
  const HEADLINE_Y = 324;
  const HEADLINE_LINE_GAP = Math.max(22, Math.round(HEADLINE_FONT * 1.06));
  const headlineBottom =
    HEADLINE_Y + Math.max(0, headlineLines.length - 1) * HEADLINE_LINE_GAP;
  const ruleY = headlineBottom + 16;
  const contentTop = ruleY + 24;

  const sessions = (meetingSessions ?? []).filter((s) => !!s).slice(0, 4);
  const multiSessions = sessions.length > 1;
  const sessionTitle = isEs
    ? `${sessions.length} SESIONES \u2014 ELIJA UNA`
    : `${sessions.length} SESSIONS \u2014 PICK ONE`;

  const dateTimeText =
    [toShortDate(startDate), formattedTime].filter(Boolean).join(" \u00b7 ") ||
    (isEs ? "Fecha y hora por confirmar" : "Date & time TBD");
  // The compact footer shows the QR destination on its second line: this band is
  // only 135px tall, so the taller URL/rule/contact stack would overflow it.
  const footerUrl = (flyerQrUrl || "")
    .replace(/^https?:\/\//i, "")
    .replace(/\/$/, "");
  const footerUrlLine = footerUrl ? truncateText(footerUrl, 36) : "";
  const locationText = truncateText(
    meetingLocation || (isEs ? "Ubicaci\u00f3n por confirmar" : "Location TBD"),
    58,
  );
  // Wrapped to leave a clear gutter on the right edge of the page.
  const bodyLines = !multiSessions && body ? wrapText(body, 64).slice(0, 2) : [];

  // Items fall back to the flyer's category only when no session has one.
  const fallbackCategory = (meetingSessions ?? []).some(
    (session) => (session.category || "").trim().length > 0,
  )
    ? ""
    : benefitsCategory || "";
  // The single-meeting layout keeps its details block, with one benefit label.
  const singleBenefit = resolveBenefitLabel(
    sessions[0]?.category || fallbackCategory,
    isEs,
  );

  // Benefit chips follow the selected meetings' categories (shared helper).
  const chipSource = resolveBenefitChips(meetingSessions, benefitsCategory, isEs);
  // Two-column, two-row grid of meeting items. Each item pads above its
  // "SESSION n" label and below its location, with a rule between columns.
  const sessionGridTop = contentTop + 18;
  const sessionColGap = 24;
  const sessionColWidth = (544 - sessionColGap) / 2;
  const sessionRowHeight = 46;
  const sessionRowGap = 14;
  const sessionItemPadTop = 7;
  const sessionDetailOffset = 13;
  const sessionLocationOffset = 25;
  const sessionRowCount = Math.max(1, Math.ceil(sessions.length / 2));
  const chipTop = multiSessions
    ? Math.min(
        sessionGridTop +
          sessionRowCount * sessionRowHeight +
          (sessionRowCount - 1) * sessionRowGap +
          18,
        526,
      )
    : contentTop + 51 + Math.max(0, bodyLines.length - 1) * 20 + 21;
  const chipH = 30;
  let chipCursor = 34;
  const chipItems = chipSource.map((chip) => {
    const label = truncateText(chip.label, 20);
    const width = 40 + label.length * 7.4;
    const item = { ...chip, label, x: chipCursor, width };
    chipCursor += width + 10;
    return item;
  });

  const footerY = 558;
  const disclaimerLines = wrapSingleLine(
    disclaimerText || FLYER_DISCLAIMER_DEFAULT,
    108,
  ).slice(0, 4);

  return (
    <svg
      viewBox="0 0 612 792"
      xmlns="http://www.w3.org/2000/svg"
      className={svgCls ?? "w-full h-auto max-w-[420px] rounded-xl shadow-sm border"}
      style={{ fontFamily: "'Poppins', 'Helvetica Neue', Arial, sans-serif" }}
      data-benefits-category={templateBenefitsCategory}
    >
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Playfair+Display:wght@500;600;700&family=Poppins:wght@300;400;500;600;700&display=swap');`}</style>

      <defs>
        <clipPath id={`m3-heroClip${sid}`}>
          <rect x="0" y={HERO_Y} width={HERO_W} height={HERO_H} />
        </clipPath>
      </defs>

      {/* Page background */}
      <rect width="612" height="792" fill={WHITE} />

      {/* Hero photograph — custom image overrides the artboard photo */}
      <g clipPath={`url(#m3-heroClip${sid})`}>
        <image
          data-flyer-field="headerImage"
          href={flyerImage || "/create-flyer-images/meeting/template_06/hero.jpg"}
          x={heroImgX}
          y={heroImgY}
          width={heroImgW}
          height={heroImgH}
          preserveAspectRatio="xMinYMin slice"
        />
      </g>

      {/* Header logo band — always on white, whatever the theme. The plan
          sponsor's mark is the hero of the band; the advisor's extra logos sit
          smaller beside it so the brand never competes with them. */}
      <g data-flyer-field="headerLogos">
        {resolvedPlanLogo ? (
          <image
            href={resolvedPlanLogo}
            x="42"
            y="22"
            width="172"
            height="88"
            preserveAspectRatio="xMidYMid meet"
          />
        ) : (
          <text x="42" y="80" fill={NAVY} fontSize="22" fontWeight="700" fontFamily="'Playfair Display', Georgia, serif">
            {truncateText(planName, 18)}
          </text>
        )}
        {extraLogos.length > 0 && (
          <>
            <line x1="230" y1="32" x2="230" y2="100" stroke="#605d7a" strokeWidth="1.2" />
            {extraLogos.map((logo, i) => {
              const slotW = 346 / extraLogos.length;
              const cx = 242 + slotW * i + slotW / 2;
              const w = Math.min(80, slotW - 12);
              return (
                <AdditionalLogo
                  key={`logo-${i}`}
                  src={logo}
                  x={cx - w / 2}
                  y={44}
                  width={w}
                  height={44}
                />
              );
            })}
          </>
        )}
      </g>

      {/* Serif headline — printed exactly as typed; the last two words carry the
          accent, the rest stays in flyer ink. */}
      <g data-flyer-field="headline">
        {markedAccent
          ? headlineLines.map((line, i) => (
              <text
                key={`hl-${i}`}
                x="34"
                y={HEADLINE_Y + i * HEADLINE_LINE_GAP}
                fill={NAVY}
                fontSize={HEADLINE_FONT}
                fontWeight="500"
                letterSpacing="-0.3"
                fontFamily="'Playfair Display', Georgia, 'Times New Roman', serif"
                data-headline-fit={i === 0 ? HEADLINE_FONT : undefined}
              >
                {renderFormattedText(line, headlineColor === false ? undefined : ACCENT)}
              </text>
            ))
          : headlineSegments.map((segment, i) => (
              <text
                key={`hl-${i}`}
                x="34"
                y={HEADLINE_Y + i * HEADLINE_LINE_GAP}
                fontSize={HEADLINE_FONT}
                fontWeight="500"
                letterSpacing="-0.3"
                fontFamily="'Playfair Display', Georgia, 'Times New Roman', serif"
                data-headline-fit={i === 0 ? HEADLINE_FONT : undefined}
              >
                {segment.lead && <tspan fill={NAVY}>{segment.lead}</tspan>}
                {segment.tail && (
                  <tspan fill={HEADLINE_ACCENT}>
                    {segment.lead ? ` ${segment.tail}` : segment.tail}
                  </tspan>
                )}
              </text>
            ))}
      </g>
      <line x1="34" y1={ruleY} x2="92" y2={ruleY} stroke={NAVY} strokeWidth="2" />

      {multiSessions ? (
        <g>
          <text x="34" y={contentTop} fill={NAVY} fontSize="21" fontWeight="800" letterSpacing="-0.2">
            {sessionTitle}
          </text>
          {sessions.map((session, i) => {
            const col = i % 2;
            const row = Math.floor(i / 2);
            const itemX = 34 + col * (sessionColWidth + sessionColGap);
            const rowTop =
              sessionGridTop + row * (sessionRowHeight + sessionRowGap);
            const labelY = rowTop + sessionItemPadTop;
            const label = session.label || `${isEs ? "SESI\u00d3N" : "SESSION"} ${i + 1}`;
            const benefit = resolveBenefitLabel(
              session.category || fallbackCategory,
              isEs,
            );
            const detail = [
              toShortDate(session.date || startDate),
              session.time || (isEs ? "Hora por confirmar" : "Time TBD"),
            ]
              .filter(Boolean)
              .join(" \u00b7 ");
            /**
             * The venue wraps instead of being ellipsized: an in-person session's
             * address is why the room is findable, and a card has room for a second
             * line inside its own row. The benefit label shares the first line, so
             * it shortens the run of text that fits there.
             */
            const locationChars = benefit
              ? Math.floor((sessionColWidth - 70) / 5)
              : Math.floor(sessionColWidth / 5);
            const locationLines = wrapText(
              session.location || "",
              Math.max(16, locationChars),
            ).slice(0, 2);
            return (
              <g key={session.id ?? i}>
                {col === 1 && (
                  <line
                    x1={34 + sessionColWidth + sessionColGap / 2}
                    y1={rowTop + 2}
                    x2={34 + sessionColWidth + sessionColGap / 2}
                    y2={rowTop + sessionRowHeight - 10}
                    stroke="#ddd8cc"
                    strokeWidth="1"
                  />
                )}
                <text x={itemX} y={labelY} fill={CARD_ACCENT} fontSize="9" fontWeight="700" letterSpacing="1.1">
                  {truncateText(label.toUpperCase(), 20)}
                </text>
                <text x={itemX} y={labelY + sessionDetailOffset} fill={NAVY} fontSize="12.5" fontWeight="800">
                  {truncateText(detail, 36)}
                </text>
                {/* Location row — the item's benefit category sits to its left; a
                    long venue carries on to a second line under it. */}
                <text x={itemX} y={labelY + sessionLocationOffset} fill="#39404d" fontSize="10">
                  {benefit && (
                    <tspan fill={NAVY} fontWeight="700" fontSize="8.5" letterSpacing="0.4">
                      {truncateText(benefit.toUpperCase(), 12)}
                    </tspan>
                  )}
                  {benefit && (
                    <tspan dx="5" fill="#9aa0aa">{"\u00b7"}</tspan>
                  )}
                  <tspan dx={benefit ? 5 : 0}>{locationLines[0] ?? ""}</tspan>
                </text>
                {locationLines[1] && (
                  <text
                    x={itemX}
                    y={labelY + sessionLocationOffset + 11}
                    fill="#39404d"
                    fontSize="10"
                  >
                    {locationLines[1]}
                  </text>
                )}
              </g>
            );
          })}
        </g>
      ) : (
        <g>
          <text x="34" y={contentTop} fill={NAVY} fontSize="21" fontWeight="700" letterSpacing="-0.2">
            {dateTimeText}
          </text>
          <text x="34" y={contentTop + 24} fill="#1f2937" fontSize="17.5" fontWeight="500">
            {singleBenefit && (
              <tspan fill={GOLD} fontWeight="700" fontSize="13" letterSpacing="1">
                {singleBenefit.toUpperCase()}
              </tspan>
            )}
            {singleBenefit && (
              <tspan dx="7" fill="#9aa0aa">{"\u00b7"}</tspan>
            )}
            <tspan dx={singleBenefit ? 7 : 0}>{locationText}</tspan>
          </text>
          <g data-flyer-field="body">
            {bodyLines.map((line, i) => (
              <text key={`b-${i}`} x="34" y={contentTop + 51 + i * 20} fill="#1f2937" fontSize="16" fontWeight="400">
                {renderFormattedText(line, bodyColor === false ? undefined : ACCENT)}
              </text>
            ))}
          </g>
        </g>
      )}

      {/* Benefit chips — hidden; each meeting item carries its own label. */}
      {/*
      {chipItems.map((chip) => (
        <g key={chip.label}>
          <rect
            x={chip.x}
            y={chipTop}
            width={chip.width}
            height={chipH}
            rx="3"
            fill={WHITE}
            stroke={GOLD}
            strokeWidth="1.2"
          />
          <BenefitGlyph kind={chip.kind} cx={chip.x + 17} cy={chipTop + chipH / 2} color={GOLD} />
          <text
            x={chip.x + 31}
            y={chipTop + chipH / 2}
            dominantBaseline="middle"
            fill={NAVY}
            fontSize="13.5"
            fontWeight="600"
          >
            {chip.label}
          </text>
        </g>
      ))}
      */}

      {/* Navy QR footer */}
      <QRFooter
        footerY={footerY}
        totalHeight={693}
        flyerQrUrl={flyerQrUrl}
        flyerQrDataUrl={flyerQrDataUrl}
        bgColor={bgColor}
        flyerLanguage={flyerLanguage}
        scanLine1={isEs ? "Escanee para reservar su lugar." : "Scan to save your seat."}
        scanLine2=""
        contactPhone={contactPhone}
        contactEmail={contactEmail}
        urlLine={footerUrlLine}
        showUrl={showQrLink !== false}
        showRule={false}
        showHelpLine={showHelpLine}
        scanText={scanText}
      />

      {/* Disclaimer on the white band below the footer */}
      <g data-flyer-field="disclaimer">
        {disclaimerLines.map((line, i) => (
          <text key={`d-${i}`} x="34" y={716 + i * 10.5} fill="#605d7a" fontSize="8.5" fontWeight="400">
            {line}
          </text>
        ))}
      </g>

      {/* Powered by PLANtelligence */}
      <text x="578" y="782" textAnchor="end" fill="#b9b8c4" fontSize="9" fontWeight="400" letterSpacing="0.5">
        powered by PLANtelligence®
      </text>
    </svg>
  );
}

// ── Shared sub-components ─────────────────────────────────────

function CenteredLogo({
  planLogo, planName, y, small,
}: {
  planLogo?: string;
  planName: string;
  y: number;
  small?: boolean;
}) {
  const { url: resolvedPlanLogo } = useBrandingImageUrl(planLogo);
  const h = small ? 40 : 70;
  const w = small ? 120 : 200;
  if (resolvedPlanLogo) {
    return (
      <image
        href={resolvedPlanLogo}
        x={(612 - w) / 2}
        y={y}
        width={w}
        height={h}
        preserveAspectRatio="xMidYMid contain"
      />
    );
  }
  return (
    <text x="306" y={y + h / 2 + 6} textAnchor="middle" fill="#888" fontSize={small ? 13 : 16} fontWeight="600">
      {truncateText(planName, 28)}
    </text>
  );
}

function LogoRow({
  planLogo, planName, y, bgColor,
}: {
  planLogo?: string;
  planName: string;
  y: number;
  bgColor: string;
}) {
  const { url: resolvedPlanLogo } = useBrandingImageUrl(planLogo);
  return (
    <g transform={`translate(0, ${y})`}>
      {/* Centered advisor logo */}
      {resolvedPlanLogo ? (
        <image href={resolvedPlanLogo} x="226" y="0" width="160" height="50" preserveAspectRatio="xMidYMid contain" />
      ) : (
        <text x="306" y="30" textAnchor="middle" fill="#555" fontSize="14" fontWeight="700">{truncateText(planName, 28)}</text>
      )}
    </g>
  );
}
