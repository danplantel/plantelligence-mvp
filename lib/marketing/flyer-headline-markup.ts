/**
 * Theme-following accent markup for flyer headlines.
 *
 * `{#accent}…{/}` marks the text that should print in the flyer theme's accent
 * colour. Templates resolve the marker against the same accent they already use
 * for their designed headline treatment, so a marked range follows Primary /
 * Secondary / Custom and falls back to the template's preset on Light/Dark.
 * The marker characters are formatting only — they never count toward the
 * headline's visible-character limit and never show in the editor.
 */

export const HEADLINE_ACCENT_OPEN = "{#accent}";
export const HEADLINE_ACCENT_CLOSE = "{/}";

export interface AccentChar {
  char: string;
  accent: boolean;
}

/** True when the headline carries at least one theme-accent marker. */
export function hasAccentMarkup(text: string): boolean {
  return text.includes(HEADLINE_ACCENT_OPEN);
}

/** Split accent-marked copy into visible characters with their accent flag. */
export function parseAccentMarkup(raw: string): AccentChar[] {
  const chars: AccentChar[] = [];
  let accent = false;
  for (let i = 0; i < raw.length; ) {
    const rest = raw.slice(i);
    if (rest.startsWith(HEADLINE_ACCENT_OPEN)) {
      accent = true;
      i += HEADLINE_ACCENT_OPEN.length;
      continue;
    }
    if (accent && rest.startsWith(HEADLINE_ACCENT_CLOSE)) {
      accent = false;
      i += HEADLINE_ACCENT_CLOSE.length;
      continue;
    }
    chars.push({ char: raw[i], accent });
    i += 1;
  }
  return chars;
}

/** Visible text with accent markers stripped. */
export function stripAccentMarkup(raw: string): string {
  return parseAccentMarkup(raw)
    .map((item) => item.char)
    .join("");
}

/** Rebuild marked copy from visible characters and their accent flags. */
export function buildAccentMarkup(chars: AccentChar[]): string {
  let out = "";
  let accent = false;
  for (const item of chars) {
    if (item.accent && !accent) {
      out += HEADLINE_ACCENT_OPEN;
      accent = true;
    } else if (!item.accent && accent) {
      out += HEADLINE_ACCENT_CLOSE;
      accent = false;
    }
    out += item.char;
  }
  if (accent) out += HEADLINE_ACCENT_CLOSE;
  return out;
}

/** Transform the visible text while preserving which runs are accent-marked. */
export function mapAccentMarkup(
  raw: string,
  transform: (text: string) => string,
): string {
  const chars = parseAccentMarkup(raw);
  const groups: { text: string; accent: boolean }[] = [];
  for (const item of chars) {
    const last = groups[groups.length - 1];
    if (last && last.accent === item.accent) last.text += item.char;
    else groups.push({ text: item.char, accent: item.accent });
  }
  const rebuilt = groups.flatMap((group) =>
    transform(group.text)
      .split("")
      .map((char) => ({ char, accent: group.accent })),
  );
  return buildAccentMarkup(rebuilt);
}

/** Truncate markup-aware copy by its visible length, adding `...` if cut. */
export function truncateAccentMarkup(raw: string, maxLen: number): string {
  const chars = parseAccentMarkup(raw);
  if (chars.length <= maxLen) return raw;
  const kept = chars.slice(0, Math.max(0, maxLen - 3));
  return buildAccentMarkup([
    ...kept,
    ..."...".split("").map((char) => ({ char, accent: false })),
  ]);
}

/**
 * Toggle the accent flag on the visible range [start, end). If every selected
 * character is already accent-marked the range is uncolored; otherwise the
 * whole selection becomes accent-colored.
 */
export function toggleAccentMarkupRange(
  raw: string,
  start: number,
  end: number,
): { value: string; added: boolean; changed: boolean } {
  const chars = parseAccentMarkup(raw);
  const from = Math.max(0, Math.min(start, chars.length));
  const to = Math.max(from, Math.min(end, chars.length));
  if (from === to) return { value: raw, added: false, changed: false };
  const selected = chars.slice(from, to);
  const added = !selected.every((item) => item.accent);
  for (let i = from; i < to; i += 1) chars[i].accent = added;
  return { value: buildAccentMarkup(chars), added, changed: true };
}
