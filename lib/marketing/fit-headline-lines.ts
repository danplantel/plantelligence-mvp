/**
 * Headline wrapping/sizing shared by the flyer templates and the Headline
 * field's live colour cue, so the editor colours exactly the line the flyer
 * will print in the accent colour.
 */

import {
  buildAccentMarkup,
  hasAccentMarkup,
  parseAccentMarkup,
} from "@/lib/marketing/flyer-headline-markup";

/** Wrap a single line of text to fit within maxChars. */
export function wrapSingleLine(text: string, maxChars: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if ((current + " " + word).trim().length > maxChars) {
      lines.push(current.trim());
      current = word;
    } else {
      current += " " + word;
    }
  }
  if (current.trim()) lines.push(current.trim());
  return lines.length ? lines : [text];
}

interface FlaggedWord {
  text: string;
  flags: boolean[];
}

/** Wrap visible characters carrying accent flags, keeping markers balanced per line. */
function wrapFlaggedWords(
  visible: string,
  flags: boolean[],
  maxChars: number,
): { raw: string; visible: string }[] {
  const words: FlaggedWord[] = [];
  let text = "";
  let wordFlags: boolean[] = [];
  for (let i = 0; i < visible.length; i += 1) {
    const ch = visible[i];
    const accent = flags[i] ?? false;
    if (ch === " ") {
      if (text) words.push({ text, flags: wordFlags });
      text = "";
      wordFlags = [];
    } else {
      text += ch;
      wordFlags.push(accent);
    }
  }
  if (text) words.push({ text, flags: wordFlags });
  if (words.length === 0) return [];

  const lines: FlaggedWord[][] = [];
  let current: FlaggedWord[] = [];
  for (const word of words) {
    const candidate = [...current, word].map((item) => item.text).join(" ");
    if (current.length > 0 && candidate.length > maxChars) {
      lines.push(current);
      current = [word];
    } else {
      current.push(word);
    }
  }
  if (current.length) lines.push(current);

  return lines.map((lineWords) => {
    const visibleLine = lineWords.map((word) => word.text).join(" ");
    const lineFlags: boolean[] = [];
    lineWords.forEach((word, index) => {
      if (index > 0) lineFlags.push(false);
      lineFlags.push(...word.flags);
    });
    const raw = buildAccentMarkup(
      visibleLine
        .split("")
        .map((char, index) => ({ char, accent: lineFlags[index] ?? false })),
    );
    return { raw, visible: visibleLine };
  });
}

/**
 * Wrap one headline line while ignoring `{#accent}…{/}` markers; each returned
 * line carries a balanced pair of markers when any of its text is accented.
 */
export function wrapHeadlineText(rawLine: string, maxChars: number): string[] {
  if (!hasAccentMarkup(rawLine)) return wrapSingleLine(rawLine, maxChars);
  const parsed = parseAccentMarkup(rawLine);
  const visible = parsed.map((item) => item.char).join("");
  return wrapFlaggedWords(
    visible,
    parsed.map((item) => item.accent),
    maxChars,
  ).map((line) => line.raw);
}

/**
 * Wrap a headline and size it so it fits `maxWidth`.
 *
 * Headlines are the one piece of flyer copy that cannot be clipped or truncated
 * without losing meaning, so a long one steps its point size down until every
 * line clears the column (or hits `minFont`, where the lines are clipped). The
 * line gap follows the chosen size. Shared by TopicalTemplate1 (text column
 * beside the hero) and MeetingTemplate3 (full-width serif headline).
 */
export function fitHeadlineLines(
  text: string,
  options: {
    maxWidth: number;
    maxFont: number;
    minFont: number;
    maxLines: number;
  },
): { font: number; lines: string[]; gap: number } {
  // Playfair Display's average advance is ~0.55em at these sizes.
  const CHAR_W = 0.55;
  const hasMarkup = hasAccentMarkup(text || "");
  // Parse markup across the whole headline first so an accent span that crosses
  // an explicit line break keeps its state on the following line.
  const sourceLines: { visible: string; flags: boolean[] }[] = [];
  if (hasMarkup) {
    let current: { char: string; accent: boolean }[] = [];
    const flushLine = () => {
      let start = 0;
      let end = current.length;
      while (start < end && current[start].char.trim() === "") start += 1;
      while (end > start && current[end - 1].char.trim() === "") end -= 1;
      const kept = current.slice(start, end);
      if (kept.length > 0) {
        sourceLines.push({
          visible: kept.map((item) => item.char).join(""),
          flags: kept.map((item) => item.accent),
        });
      }
      current = [];
    };
    for (const item of parseAccentMarkup(text || "")) {
      if (item.char === "\n") flushLine();
      else current.push(item);
    }
    flushLine();
  }
  const wrapAt = (font: number) => {
    const perLine = Math.max(6, Math.floor(options.maxWidth / (font * CHAR_W)));
    let lines: string[];
    if (hasMarkup) {
      lines = [];
      for (const sourceLine of sourceLines) {
        for (const line of wrapFlaggedWords(
          sourceLine.visible,
          sourceLine.flags,
          perLine,
        )) {
          if (line.visible) lines.push(line.raw);
        }
      }
    } else {
      lines = (text || "")
        .split("\n")
        .flatMap((line) => wrapSingleLine(line.trim(), perLine))
        .filter((line) => line.length > 0);
    }
    const widest = lines.reduce(
      (max, line) =>
        Math.max(
          max,
          stripMarkupLength(line) * font * CHAR_W,
        ),
      0,
    );
    return { lines, perLine, widest };
  };

  for (let font = options.maxFont; font >= options.minFont; font -= 2) {
    const { lines, widest } = wrapAt(font);
    if (lines.length <= options.maxLines && widest <= options.maxWidth) {
      return { font, lines, gap: Math.round(font * 0.96) };
    }
  }

  // Even the smallest size needs more lines than the block allows: keep the
  // lines and clip each one so nothing can overflow the column.
  const { lines, perLine } = wrapAt(options.minFont);
  return {
    font: options.minFont,
    lines: lines
      .slice(0, options.maxLines)
      .map((line) => {
        if (!hasAccentMarkup(line)) return line.slice(0, perLine).trimEnd();
        const parsed = parseAccentMarkup(line);
        const visibleChars = parsed.slice(0, perLine);
        const visibleText = visibleChars
          .map((item) => item.char)
          .join("")
          .trimEnd();
        return buildAccentMarkup(
          visibleText.split("").map((char, index) => ({
            char,
            accent: visibleChars[index]?.accent ?? false,
          })),
        );
      }),
    gap: Math.round(options.minFont * 0.96),
  };
}

/** Visible character count of a line that may contain accent markers. */
function stripMarkupLength(line: string): number {
  return parseAccentMarkup(line).length;
}
