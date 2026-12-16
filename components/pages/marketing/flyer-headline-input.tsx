"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import {
  flyerHeadlineAccentColor,
  headlineColorSegments,
  headlineDisplayText,
} from "@/lib/marketing/flyer-headline-color";
import type { FlyerColorTextField } from "@/lib/marketing/flyer-color-fields";
import { flyerColorInputTheme } from "@/lib/marketing/flyer-input-theme";
import {
  buildAccentMarkup,
  hasAccentMarkup,
  parseAccentMarkup,
} from "@/lib/marketing/flyer-headline-markup";
import { flyerTextLength } from "./flyer-templates";

export interface FlyerHeadlineInputProps {
  id?: string;
  value: string;
  onChange: (next: string) => void;
  /** Template id — decides which part of the field gets the accent. */
  flyerTemplate: string;
  /** Field being edited (headline/subtitle/body) for its designed default. */
  field?: FlyerColorTextField;
  /** Resolved brand accent; undefined on Light/Dark so the preset stays. */
  accentColor?: string;
  /** Flyer theme colour — drives the dynamic input background / font colour. */
  themeColor?: string;
  /** Color button state. */
  colorEnabled: boolean;
  /** Visible-character cap (formatting markers are not counted). */
  maxLength?: number | null;
  placeholder?: string;
  className?: string;
}

export interface FlyerHeadlineInputHandle {
  /**
   * Toggle the accent on the highlighted text. Returns "added" / "removed"
   * when a non-empty selection was handled, "cleared" when no colored text
   * remains (so the whole-headline Color switch can turn off), or null when the
   * caret is collapsed (so the Color button can fall back to its toggle).
   */
  toggleAccentOnSelection: () => "added" | "removed" | "cleared" | null;
}

/**
 * The Headline field with a live Color cue.
 *
 * It is a single-line contentEditable field rather than a plain input so the
 * text that will print in colour can be shown in the actual Flyer Theme colour
 * while the rest keeps the normal ink. Text selection, the caret and typing
 * stay native; on input the DOM is serialized back to plain text (preserving
 * any `{#accent}` markers) and re-painted with the caret restored.
 */
export const FlyerHeadlineInput = React.forwardRef<
  FlyerHeadlineInputHandle,
  FlyerHeadlineInputProps
>(function FlyerHeadlineInput(
  {
    id,
    value,
    onChange,
    flyerTemplate,
    field = "headline",
    accentColor,
    themeColor,
    colorEnabled,
    maxLength,
    placeholder,
    className,
  },
  ref,
) {
  const fieldRef = React.useRef<HTMLDivElement>(null);
  /** Last value/colour signature mirrored into the DOM, to avoid resetting the caret. */
  const paintedRef = React.useRef<{ value: string; signature: string } | null>(
    null,
  );

  const accentPreview = flyerHeadlineAccentColor(flyerTemplate, accentColor);
  const accent = colorEnabled ? accentPreview : undefined;
  const inputTheme = flyerColorInputTheme(themeColor, accentPreview);
  const signature = `${accent ?? ""}:${flyerTemplate}:${field}:${themeColor ?? ""}`;

  const paint = (el: HTMLElement, source: string): void => {
    const sourceHasMarkup = hasAccentMarkup(source);
    const runs =
      accent || sourceHasMarkup
        ? headlineColorSegments(source, flyerTemplate, field)
        : [{ text: headlineDisplayText(source), accent: false }];
    el.replaceChildren();
    for (const run of runs) {
      if (!run.text) continue;
      const span = document.createElement("span");
      span.textContent = run.text;
      span.setAttribute(
        "data-headline-color",
        run.accent && accent ? "accent" : "plain",
      );
      // Keep explicit markers recoverable even while Color is switched off.
      span.setAttribute("data-headline-accent", run.accent ? "true" : "false");
      if (run.accent && accent) span.style.color = accent;
      el.appendChild(span);
    }
  };

  /** Selection text offsets inside the field, so a repaint keeps them. */
  const selectionOffsets = (el: HTMLElement): [number, number] | null => {
    const sel = typeof window !== "undefined" ? window.getSelection() : null;
    if (!sel || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    if (!el.contains(range.startContainer) || !el.contains(range.endContainer)) {
      return null;
    }
    const measure = (container: Node, offset: number) => {
      const pre = document.createRange();
      pre.selectNodeContents(el);
      pre.setEnd(container, offset);
      return pre.toString().length;
    };
    return [
      measure(range.startContainer, range.startOffset),
      measure(range.endContainer, range.endOffset),
    ];
  };

  const restoreOffsets = (el: HTMLElement, start: number, end: number): void => {
    const sel = typeof window !== "undefined" ? window.getSelection() : null;
    if (!sel) return;
    const locate = (offset: number): { node: Node; offset: number } => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let remaining = offset;
      let last: Node | null = null;
      let node = walker.nextNode();
      while (node) {
        const len = node.textContent?.length ?? 0;
        if (remaining <= len) return { node, offset: remaining };
        remaining -= len;
        last = node;
        node = walker.nextNode();
      }
      if (last) return { node: last, offset: last.textContent?.length ?? 0 };
      return { node: el, offset: 0 };
    };
    const from = locate(start);
    const to = locate(end);
    const range = document.createRange();
    range.setStart(from.node, from.offset);
    range.setEnd(to.node, to.offset);
    sel.removeAllRanges();
    sel.addRange(range);
  };

  /** Read the editable DOM back into stored headline copy. */
  const serializeEditor = (el: HTMLElement, preserveMarkup: boolean): string => {
    if (!preserveMarkup) {
      return (el.textContent ?? "").replace(/\u00a0/g, " ");
    }
    const chars: { char: string; accent: boolean }[] = [];
    const walk = (node: Node, accentContext: boolean): void => {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = (node.textContent ?? "").replace(/\u00a0/g, " ");
        for (const char of text) chars.push({ char, accent: accentContext });
        return;
      }
      if (node.nodeType === Node.ELEMENT_NODE) {
        const element = node as HTMLElement;
        const isAccent =
          accentContext ||
          element.getAttribute("data-headline-accent") === "true";
        element.childNodes.forEach((child) => walk(child, isAccent));
      }
    };
    el.childNodes.forEach((child) => walk(child, false));
    return buildAccentMarkup(chars);
  };

  /** Accent flags for every visible character of the current headline. */
  const currentAccentFlags = (raw: string): boolean[] => {
    const chars = parseAccentMarkup(raw);
    if (hasAccentMarkup(raw)) return chars.map((item) => item.accent);
    if (!colorEnabled) return chars.map(() => false);
    const autoSegments = headlineColorSegments(raw, flyerTemplate, field);
    const flags: boolean[] = [];
    for (const segment of autoSegments) {
      for (let i = 0; i < segment.text.length; i += 1) {
        flags.push(segment.accent);
      }
    }
    while (flags.length < chars.length) flags.push(false);
    return flags.slice(0, chars.length);
  };

  React.useImperativeHandle(ref, () => ({
    toggleAccentOnSelection: () => {
      const el = fieldRef.current;
      if (!el) return null;
      const offsets = selectionOffsets(el);
      if (!offsets || offsets[0] === offsets[1]) return null;
      const chars = parseAccentMarkup(value);
      const from = Math.max(0, Math.min(offsets[0], chars.length));
      const to = Math.max(from, Math.min(offsets[1], chars.length));
      if (from === to) return null;
      const flags = currentAccentFlags(value);
      const allAccent = flags.slice(from, to).every(Boolean);
      const added = !allAccent;
      const nextFlags = flags.map((flag, index) =>
        index >= from && index < to ? added : flag,
      );
      const nextValue = buildAccentMarkup(
        chars.map((item, index) => ({
          char: item.char,
          accent: nextFlags[index] ?? false,
        })),
      );
      onChange(nextValue);
      if (added) return "added";
      return nextFlags.some(Boolean) ? "removed" : "cleared";
    },
  }));

  // Mirror external changes (template/language swaps, Color/theme toggles) into
  // the DOM; our own edits already painted it, so they skip here.
  React.useEffect(() => {
    const el = fieldRef.current;
    if (!el) return;
    const last = paintedRef.current;
    if (last && last.value === value && last.signature === signature) return;
    const focused =
      typeof document !== "undefined" && document.activeElement === el;
    const caret = focused ? selectionOffsets(el) : null;
    paint(el, value);
    paintedRef.current = { value, signature };
    if (focused && caret) restoreOffsets(el, caret[0], caret[1]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, signature]);

  const handleInput = () => {
    const el = fieldRef.current;
    if (!el) return;
    const next = serializeEditor(el, hasAccentMarkup(value));
    if (maxLength != null && flyerTextLength(next) > maxLength) {
      // Refuse the edit and restore the last accepted text with the caret.
      const caret = selectionOffsets(el);
      paint(el, paintedRef.current?.value ?? value);
      if (caret) {
        const len = el.textContent?.length ?? 0;
        restoreOffsets(el, Math.min(caret[0], len), Math.min(caret[1], len));
      }
      return;
    }
    const caret = selectionOffsets(el);
    // Repaint immediately so the colour cue follows the typed words.
    paint(el, next);
    paintedRef.current = { value: next, signature };
    onChange(next);
    if (caret) {
      const len = el.textContent?.length ?? 0;
      restoreOffsets(el, Math.min(caret[0], len), Math.min(caret[1], len));
    }
  };

  return (
    <div className="relative">
      <div
        id={id}
        ref={fieldRef}
        role="textbox"
        aria-label="Headline"
        aria-multiline="false"
        tabIndex={0}
        contentEditable
        suppressContentEditableWarning
        onInput={handleInput}
        onKeyDown={(event) => {
          // Keep the field single-line like the input it replaces.
          if (event.key === "Enter") event.preventDefault();
        }}
        style={{
          backgroundColor: inputTheme.backgroundColor,
          color: inputTheme.color,
          borderColor: inputTheme.borderColor,
          caretColor: inputTheme.color,
        }}
        className={cn(
          "min-h-9 w-full whitespace-pre rounded-lg border px-3 py-[7px] text-sm leading-5 shadow-sm outline-none transition-colors focus:ring-1 focus:ring-accent-blue/20 dark:focus:ring-accent-blue/30",
          className,
        )}
      />
      {!value && placeholder && (
        <span
          className="pointer-events-none absolute left-3 top-[7px] text-sm leading-5"
          style={{ color: inputTheme.placeholderColor }}
        >
          {placeholder}
        </span>
      )}
    </div>
  );
});

FlyerHeadlineInput.displayName = "FlyerHeadlineInput";
