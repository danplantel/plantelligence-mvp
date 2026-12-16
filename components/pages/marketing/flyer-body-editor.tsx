"use client";

import { useEffect, useRef, useState } from "react";
import { Bold, Italic, List, Palette } from "lucide-react";
import { cn } from "@/lib/utils";
import { hasAccentMarkup } from "@/lib/marketing/flyer-headline-markup";
import { flyerColorInputTheme } from "@/lib/marketing/flyer-input-theme";
import { flyerTextLength } from "./flyer-templates";

/** Escape the characters HTML treats as markup. */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&")
    .replace(/</g, "<")
    .replace(/>/g, ">")
    .replace(/"/g, "\u0022");
}

/**
 * Canonical `r,g,b` key used to compare CSS colours written as `#hex`,
 * `rgb(…)` or `rgba(…)`. Returns "" for values that are not a concrete colour
 * (`inherit`, empty strings).
 */
function colorKey(value: string): string {
  const raw = (value || "").trim().toLowerCase();
  if (!raw) return "";
  const hex = raw.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
  if (hex) {
    const digits =
      hex[1].length === 3
        ? hex[1]
            .split("")
            .map((c) => c + c)
            .join("")
        : hex[1];
    const n = parseInt(digits, 16);
    return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
  }
  const rgb = raw.match(/^rgba?\(\s*([0-9.]+)[\s,]+([0-9.]+)[\s,]+([0-9.]+)/);
  if (rgb) {
    return `${Math.round(Number(rgb[1]))},${Math.round(Number(rgb[2]))},${Math.round(Number(rgb[3]))}`;
  }
  return "";
}

/** Convert an inline CSS colour to a 6-digit hex, or null when unreadable. */
function cssColorToHex(value: string): string | null {
  const key = colorKey(value);
  if (!/^\d+,\d+,\d+$/.test(key)) return null;
  return key
    .split(",")
    .map((n) =>
      Math.min(255, Math.max(0, Number(n)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("");
}

/** Render the inline markers (`**bold**`, `_italic_`, colors) as HTML. */
function inlineToHtml(line: string, accentColor?: string): string {
  const escaped = escapeHtml(line);
  const accentStyle = accentColor ? ` style="color:${accentColor}"` : "";
  return escaped
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/_([^_]+)_/g, "<em>$1</em>")
    .replace(/\{#([0-9a-fA-F]{6})\}([^{]*)\{\/\}/g, '<span style="color:#$1">$2</span>')
    .replace(
      /\{#accent\}([^{]*)\{\/\}/g,
      `<span data-accent-text="true"${accentStyle}>$1</span>`,
    );
}

/**
 * Convert the marker text the flyer renders from into the rich HTML the editor
 * shows: `**bold**` becomes `<strong>`, `_italic_` becomes `<em>`, and `- `
 * lines become a `<ul><li>…</li></ul>` list.
 */
export function flyerBodyToHtml(markers: string, accentColor?: string): string {
  const text = (markers || "").replace(/\r\n/g, "\n");
  if (!text) return "";
  const lines = text.split("\n");
  const blocks: string[] = [];
  let listItems: string[] = [];
  const flushList = () => {
    if (listItems.length === 0) return;
    blocks.push(`<ul>${listItems.map((item) => `<li>${item}</li>`).join("")}</ul>`);
    listItems = [];
  };
  for (const line of lines) {
    const bullet = line.match(/^\s*-\s+(.*)$/);
    if (bullet) {
      listItems.push(inlineToHtml(bullet[1], accentColor));
      continue;
    }
    flushList();
    const html = inlineToHtml(line, accentColor);
    blocks.push(`<div>${html || "<br>"}</div>`);
  }
  flushList();
  return blocks.join("");
}

/** Toggle the marker around inline children, dropping empty wrappers. */
function wrapMarker(inner: string, marker: string): string {
  return inner ? `${marker}${inner}${marker}` : "";
}

/** Serialize the inline children of a node back to marker text. */
function inlineFromNode(node: Node, defaultColorKey = ""): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();
  if (tag === "br") return "\n";
  let inner = "";
  for (const child of Array.from(el.childNodes)) {
    inner += inlineFromNode(child, defaultColorKey);
  }
  if (tag === "strong" || tag === "b") return wrapMarker(inner, "**");
  if (tag === "em" || tag === "i") return wrapMarker(inner, "_");
  if (tag === "ul" || tag === "ol") return listLines(el, defaultColorKey).join("\n");
  if (tag === "li") return inner;
  // A block nested inside a line (browsers wrap Enter-created lines in a div)
  // is a line break, so bullet items split into one bullet per line.
  if (tag === "div" || tag === "p") return inner ? `\n${inner}` : "\n";
  if (tag === "span") {
    if (el.getAttribute("data-accent-text") === "true") {
      return inner ? `{#accent}${inner}{/}` : "";
    }
    const color = el.style.color || "";
    const hex = cssColorToHex(color);
    // A span wearing the editor's own inherited text colour is not an explicit
    // colour marker. Chrome copies that computed colour onto spans when it
    // removes a list (white in dark mode) — without this check, un-bulleting
    // would write `{#fafafa}` around the text and the flyer would print it
    // white on its white page.
    if (hex && colorKey(color) !== defaultColorKey) {
      return `{#${hex}}${inner}{/}`;
    }
  }
  return inner;
}

/**
 * Turn a `<ul>`/`<ol>` into `- ` marker lines. Every line inside an item gets
 * its own bullet — so pressing Enter inside a bulleted line keeps the next
 * line bulleted instead of folding it into the first item.
 */
function listLines(list: Element, defaultColorKey = ""): string[] {
  const lines: string[] = [];
  for (const li of Array.from(list.children)) {
    const segments = inlineFromNode(li, defaultColorKey)
      .split("\n")
      .map((segment) => segment.trim())
      .filter((segment) => segment.length > 0);
    for (const segment of segments) lines.push(`- ${segment}`);
  }
  return lines;
}

/**
 * Convert the editor's HTML back to the marker text the flyer prints. This is
 * the inverse of {@link flyerBodyToHtml}: blocks become newline-separated
 * lines, lists become `- ` lines, and inline wrappers become their markers.
 */
export function htmlToFlyerBody(
  html: string,
  defaultColor?: string | null,
): string {
  if (!html) return "";
  const defaultColorKey = colorKey(defaultColor ?? "");
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const lines: string[] = [];
  /** Inline content (text, <b>, <i>, <span>…) collected into the current line. */
  let current = "";
  const flush = () => {
    lines.push(current.trim() === "" ? "" : current);
    current = "";
  };
  for (const child of Array.from(doc.body.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      current += child.textContent ?? "";
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as HTMLElement;
    const tag = el.tagName.toLowerCase();
    if (tag === "ul" || tag === "ol") {
      if (current !== "") flush();
      lines.push(...listLines(el, defaultColorKey));
      continue;
    }
    if (tag === "div" || tag === "p") {
      if (current !== "") flush();
      // A line holding only <br> is an intentional blank line.
      const onlyBreak =
        el.childNodes.length === 1 && el.firstChild?.nodeName.toLowerCase() === "br";
      const content = onlyBreak
        ? ""
        : inlineFromNode(el, defaultColorKey).replace(/^\n+/, "").replace(/\n+$/, "");
      lines.push(content.trim() === "" ? "" : content);
      continue;
    }
    if (tag === "br") {
      flush();
      continue;
    }
    // Inline element at the top level belongs to the current line.
    current += inlineFromNode(el, defaultColorKey);
  }
  if (current !== "") flush();
  // Drop the trailing blank lines browsers leave behind after a newline.
  while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines.join("\n");
}

/**
 * Chrome's list toggle "preserves" the editor's own text styling by wrapping
 * the un-listed text in `<span style="font-size: …; color: rgb(…)">` (and
 * styling the surviving `<strong>`s the same way). That colour is the editor's
 * inherited text colour — white in dark mode — so if it reaches the serializer
 * it becomes an explicit `{#fafafa}` marker and the flyer prints white body
 * text on its white page. Strip the browser-copied styles so only real
 * formatting survives in the DOM.
 */
function stripInheritedEditorStyles(el: HTMLElement): void {
  if (typeof window === "undefined") return;
  const baseColor = colorKey(getComputedStyle(el).color);
  for (const node of Array.from(el.querySelectorAll<HTMLElement>("[style]"))) {
    if (node.getAttribute("data-accent-text") === "true") continue;
    node.style.removeProperty("font-size");
    node.style.removeProperty("font-family");
    if (node.style.color) {
      const key = colorKey(node.style.color);
      if (!key || key === baseColor) node.style.removeProperty("color");
    }
    if (!node.getAttribute("style") || node.style.length === 0) {
      node.removeAttribute("style");
    }
  }
}

export interface FlyerBodyEditorProps {
  id?: string;
  value: string;
  onChange: (next: string) => void;
  /** Visible-character cap (formatting markers are not counted). */
  maxLength?: number;
  placeholder?: string;
  className?: string;
  /** Flyer Theme accent for `{#accent}` text (and the Color toolbar button). */
  accentColor?: string;
  /** Flyer theme colour — drives the dynamic editor background / font colour. */
  themeColor?: string;
  /** Color button state; false prints `{#accent}` runs in plain ink. */
  colorEnabled?: boolean;
  /** Whether the Color toolbar button is offered for this template. */
  showColor?: boolean;
  onColorEnabledChange?: (next: boolean) => void;
}

/**
 * WYSIWYG editor for the flyer body. The advisor sees real bold, italic and
 * bullet lists, while the value stays in the marker text the flyer templates
 * render (`**bold**`, `_italic_`, `- ` bullets) so saved flyers and the PDF
 * pipeline need no changes.
 */
export function FlyerBodyEditor({
  id,
  value,
  onChange,
  maxLength,
  placeholder,
  className,
  accentColor,
  themeColor,
  colorEnabled,
  showColor,
  onColorEnabledChange,
}: FlyerBodyEditorProps) {
  const inputTheme = flyerColorInputTheme(themeColor, accentColor);
  const ref = useRef<HTMLDivElement>(null);
  /** The last marker value mirrored into (or read out of) the DOM. */
  const lastValueRef = useRef<string | null>(null);
  /** Last accent styling signature painted into the DOM. */
  const accentSigRef = useRef("");
  const accentSig = `${accentColor ?? ""}:${colorEnabled === false ? "off" : "on"}`;
  const [state, setState] = useState({ bold: false, italic: false, bullet: false });

  /**
   * Text-content offsets of the current selection inside the editor. Browsers
   * can collapse the caret to the start of the content after a formatting
   * command (Chrome does this for `insertUnorderedList`), so we measure the
   * selection before the command and put it back afterward.
   */
  const selectionTextRange = (el: HTMLElement): [number, number] | null => {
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

  /** Put the selection back at text offsets inside the editor. */
  const restoreTextRange = (el: HTMLElement, start: number, end: number): void => {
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
      if (last) {
        return { node: last, offset: last.textContent?.length ?? 0 };
      }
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

  // Mirror external changes (template switches, language swaps) into the DOM.
  // If the DOM already matches (e.g. after our own edit), leave it — and if the
  // content really must be replaced while focused, keep the caret where it was
  // instead of letting the browser reset it to the start of the first line.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const accentPaint = colorEnabled === false ? undefined : accentColor;
    if (accentSigRef.current !== accentSig) {
      // Theme / Color changes repaint the accent run even when the text is
      // unchanged; keep the selection when the editor is focused.
      accentSigRef.current = accentSig;
      const saved =
        typeof document !== "undefined" && document.activeElement === el
          ? selectionTextRange(el)
          : null;
      el.innerHTML = flyerBodyToHtml(value, accentPaint);
      lastValueRef.current = value;
      if (saved) restoreTextRange(el, saved[0], saved[1]);
      return;
    }
    if (lastValueRef.current === value) return;
    if (
      htmlToFlyerBody(
        el.innerHTML,
        typeof window !== "undefined" ? getComputedStyle(el).color : null,
      ) === value
    ) {
      lastValueRef.current = value;
      return;
    }
    // While the advisor is typing, the DOM is the source of truth — replacing
    // the content on a re-render would reset the caret to the first bullet.
    // External changes (template/language switches) happen after the editor
    // has lost focus, so they still apply below.
    if (typeof document !== "undefined" && document.activeElement === el) {
      return;
    }
    const saved =
      typeof document !== "undefined" && document.activeElement === el
        ? selectionTextRange(el)
        : null;
    el.innerHTML = flyerBodyToHtml(value, accentPaint);
    lastValueRef.current = value;
    if (saved) restoreTextRange(el, saved[0], saved[1]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, accentSig]);

  const refreshToolbarState = () => {
    if (typeof document.queryCommandState !== "function") return;
    try {
      setState({
        bold: document.queryCommandState("bold"),
        italic: document.queryCommandState("italic"),
        bullet: document.queryCommandState("insertUnorderedList"),
      });
    } catch {
      // Some engines refuse the query outside an editable selection.
    }
  };

  const emit = () => {
    const el = ref.current;
    if (!el) return;
    const next = htmlToFlyerBody(
      el.innerHTML,
      typeof window !== "undefined" ? getComputedStyle(el).color : null,
    );
    if (maxLength != null && flyerTextLength(next) > maxLength) {
      // Refuse the edit: restore the last accepted content and put the caret
      // back where the advisor was typing — replacing innerHTML alone drops it
      // to the start of the first line.
      const caret = selectionTextRange(el);
      el.innerHTML = flyerBodyToHtml(lastValueRef.current ?? "");
      if (caret) restoreTextRange(el, caret[0], caret[0]);
      return;
    }
    lastValueRef.current = next;
    onChange(next);
    refreshToolbarState();
  };

  /** Is the current selection anchored inside the editor? */
  const selectionInEditor = (el: HTMLElement): boolean => {
    const sel = typeof window !== "undefined" ? window.getSelection() : null;
    if (!sel || sel.rangeCount === 0) return false;
    const node = sel.getRangeAt(0).startContainer;
    const target =
      node.nodeType === Node.TEXT_NODE ? node.parentNode : node;
    return !!target && el.contains(target);
  };

  /** The bullet item holding the current selection (null when not in a list). */
  const selectionBullet = (): { li: HTMLLIElement; range: Range } | null => {
    const el = ref.current;
    const sel = typeof window !== "undefined" ? window.getSelection() : null;
    if (!el || !sel || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    // Browsers anchor the caret on text nodes, elements, or the list itself —
    // try the range, then both selection endpoints, then the list child.
    for (const node of [range.startContainer, sel.anchorNode, sel.focusNode]) {
      if (!node) continue;
      const holder =
        node.nodeType === Node.ELEMENT_NODE
          ? (node as HTMLElement)
          : node.parentElement;
      const li = holder?.closest("li");
      if (li && el.contains(li)) return { li, range };
    }
    const start = range.startContainer;
    if (start.nodeType === Node.ELEMENT_NODE) {
      const container = start as HTMLElement;
      if (container.tagName === "UL" || container.tagName === "OL") {
        const index = Math.max(
          0,
          Math.min(range.startOffset, container.children.length - 1),
        );
        const li = container.children[index] as HTMLLIElement | undefined;
        if (li && li.tagName === "LI") return { li, range };
      }
    }
    return null;
  };

  /**
   * Enter inside a bullet item ALWAYS starts a new bullet at the caret —
   * splitting the item and placing the caret in the new bullet. It never
   * toggles the list off (which is what used to bounce the caret back to the
   * first bullet). A non-collapsed selection splits at its END, so
   * "select all → bullet → Enter" keeps the text in the first bullet and
   * creates an empty second bullet. The Bullet point toolbar button is a
   * separate toggle: it bulletizes plain text and, clicked again, un-bullets.
   */
  const splitBulletAtCaret = (): boolean => {
    const el = ref.current;
    const sel = typeof window !== "undefined" ? window.getSelection() : null;
    if (!el || !sel) return false;
    const found = selectionBullet();
    if (!found) return false;
    const { li, range } = found;

    const liveItems = Array.from(el.querySelectorAll("li"));
    const liIndex = liveItems.indexOf(li);
    if (liIndex < 0) return false;

    // Split at the END of the selection (or the caret for a plain caret),
    // measured as a character offset inside the bullet item.
    const splitAt = range.cloneRange();
    splitAt.collapse(false);
    let offsetInLi = (li.textContent ?? "").length;
    if (li.contains(splitAt.startContainer)) {
      const pre = document.createRange();
      pre.selectNodeContents(li);
      pre.setEnd(splitAt.startContainer, splitAt.startOffset);
      offsetInLi = pre.toString().length;
    }

    // Do the surgery on a CLONE, then swap the whole editor content and re-place
    // the caret. Browser range extraction can leave the live selection in a
    // strange state when the split crosses text/element boundaries (Chrome then
    // dropped the caret to the top of the content) — doing it off-document keeps
    // the live DOM and selection untouched until the replacement is ready.
    const clone = el.cloneNode(true) as HTMLElement;
    const cloneLi = clone.querySelectorAll("li")[liIndex] as HTMLLIElement | undefined;
    if (!cloneLi) return false;

    // Locate the split offset inside the clone's bullet item.
    let splitNode: Node = cloneLi;
    let splitOffset = cloneLi.childNodes.length;
    {
      const walker = document.createTreeWalker(cloneLi, NodeFilter.SHOW_TEXT);
      let remaining = offsetInLi;
      let lastText: Node | null = null;
      let textNode = walker.nextNode();
      while (textNode) {
        const len = textNode.textContent?.length ?? 0;
        if (remaining <= len) {
          splitNode = textNode;
          splitOffset = remaining;
          break;
        }
        remaining -= len;
        lastText = textNode;
        textNode = walker.nextNode();
      }
      if (textNode === null && lastText) {
        splitNode = lastText;
        splitOffset = lastText.textContent?.length ?? 0;
      }
    }

    const tailRange = document.createRange();
    tailRange.setStart(splitNode, splitOffset);
    tailRange.setEnd(cloneLi, cloneLi.childNodes.length);
    const tail = tailRange.extractContents();
    const newLi = document.createElement("li");
    if ((tail.textContent ?? "") === "" && !tail.querySelector("br")) {
      newLi.appendChild(document.createElement("br"));
    } else {
      newLi.appendChild(tail);
    }
    cloneLi.after(newLi);
    if ((cloneLi.textContent ?? "").trim() === "" && !cloneLi.querySelector("br")) {
      cloneLi.appendChild(document.createElement("br"));
    }

    // Swap the content, then park the caret at the start of the new bullet.
    el.innerHTML = clone.innerHTML;
    const liveNewLi = el.querySelectorAll("li")[liIndex + 1] as HTMLLIElement | undefined;
    const liveSelection = window.getSelection();
    if (liveNewLi && liveSelection) {
      const caret = document.createRange();
      caret.setStart(liveNewLi, 0);
      caret.collapse(true);
      liveSelection.removeAllRanges();
      liveSelection.addRange(caret);
    }
    return true;
  };

  const run = (command: "bold" | "italic" | "insertUnorderedList") => {
    const el = ref.current;
    if (!el) return;
    if (!selectionInEditor(el)) {
      // Refocusing a contenteditable can drop the caret at the very start of
      // the content (the first bullet) — park it at the end instead.
      el.focus();
      const range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
    if (typeof document.execCommand === "function") {
      const saved = selectionTextRange(el);
      document.execCommand(command, false);
      // Un-bulleting makes Chrome wrap the text in spans styled with the
      // editor's own computed colour/font-size — strip those so they never
      // read as colour markers (white text in dark mode).
      stripInheritedEditorStyles(el);
      // The list command collapses the caret to the first item; bold/italic can
      // lose the selection. Restore what the advisor had selected.
      if (saved) restoreTextRange(el, saved[0], saved[1]);
      emit();
    }
  };

  const toggleAccent = () => {
    const el = ref.current;
    if (!el) return;
    const selection = typeof window !== "undefined" ? window.getSelection() : null;
    if (!selection || selection.rangeCount === 0) {
      onColorEnabledChange?.(colorEnabled === false);
      return;
    }
    const range = selection.getRangeAt(0);
    if (
      !el.contains(range.commonAncestorContainer) ||
      range.collapsed
    ) {
      el.focus();
      onColorEnabledChange?.(colorEnabled === false);
      return;
    }

    const selectedOffsets = selectionTextRange(el);
    if (!selectedOffsets || selectedOffsets[0] === selectedOffsets[1]) {
      onColorEnabledChange?.(colorEnabled === false);
      return;
    }
    const [selStart, selEnd] = selectedOffsets;
    const selectedTextNodes: Text[] = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let offset = 0;
    let node = walker.nextNode();
    while (node) {
      const textNode = node as Text;
      const length = textNode.textContent?.length ?? 0;
      const nodeStart = offset;
      const nodeEnd = offset + length;
      offset = nodeEnd;
      const overlapStart = Math.max(selStart, nodeStart);
      const overlapEnd = Math.min(selEnd, nodeEnd);
      if (overlapEnd > overlapStart) {
        const selectedSlice = (textNode.textContent ?? "").slice(
          overlapStart - nodeStart,
          overlapEnd - nodeStart,
        );
        if (selectedSlice.trim().length > 0) selectedTextNodes.push(textNode);
      }
      node = walker.nextNode();
    }
    if (selectedTextNodes.length === 0) return;

    const isAccentNode = (textNode: Text) =>
      textNode.parentElement?.closest('[data-accent-text="true"]') ?? null;
    const allAccent = selectedTextNodes.every((textNode) =>
      Boolean(isAccentNode(textNode)),
    );

    if (allAccent) {
      const spans = new Set<HTMLElement>();
      selectedTextNodes.forEach((textNode) => {
        const span = isAccentNode(textNode) as HTMLElement | null;
        if (span) spans.add(span);
      });
      spans.forEach((span) => {
        const parent = span.parentNode;
        if (!parent) return;
        while (span.firstChild) parent.insertBefore(span.firstChild, span);
        parent.removeChild(span);
      });
      emit();
      const next = htmlToFlyerBody(
        el.innerHTML,
        typeof window !== "undefined" ? getComputedStyle(el).color : null,
      );
      if (!hasAccentMarkup(next)) onColorEnabledChange?.(false);
      return;
    }

    const accentSpan = document.createElement("span");
    accentSpan.setAttribute("data-accent-text", "true");
    if (colorEnabled !== false && accentColor) {
      accentSpan.style.color = accentColor;
    }
    try {
      const fragment = range.extractContents();
      accentSpan.appendChild(fragment);
      range.insertNode(accentSpan);
    } catch {
      return;
    }
    const nextRange = document.createRange();
    nextRange.selectNodeContents(accentSpan);
    selection.removeAllRanges();
    selection.addRange(nextRange);
    onColorEnabledChange?.(true);
    emit();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Enter" || e.shiftKey) return;
    // Only intercept when the caret really sits in a bullet; anything else
    // keeps the browser's normal newline behaviour.
    if (!selectionBullet()) return;
    // Prevent the browser's own Enter BEFORE touching the DOM, so it can never
    // run on a half-mutated list and throw the caret back to the first bullet.
    e.preventDefault();
    if (splitBulletAtCaret()) emit();
  };

  const tools = [
    { command: "insertUnorderedList" as const, label: "Bullet point", Icon: List, active: state.bullet },
    { command: "italic" as const, label: "Italic", Icon: Italic, active: state.italic },
    { command: "bold" as const, label: "Bold", Icon: Bold, active: state.bold },
  ];

  return (
    <div className="space-y-1.5">
      <div className="relative">
        <div
          id={id}
          ref={ref}
          role="textbox"
          aria-multiline="true"
          aria-label="Body text"
          contentEditable
          suppressContentEditableWarning
          tabIndex={-1}
          onInput={emit}
          onKeyDown={handleKeyDown}
          onKeyUp={refreshToolbarState}
          onMouseUp={refreshToolbarState}
          style={{
            backgroundColor: inputTheme.backgroundColor,
            color: inputTheme.color,
            borderColor: inputTheme.borderColor,
            caretColor: inputTheme.color,
          }}
          className={cn(
            "min-h-[104px] w-full rounded-md border px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring [&_ul]:list-disc [&_ul]:pl-5 [&_li]:my-0.5",
            className,
          )}
        />
        {!value && placeholder && (
          <span
            className="pointer-events-none absolute left-3 top-2 text-sm"
            style={{ color: inputTheme.placeholderColor }}
          >
            {placeholder}
          </span>
        )}
      </div>
      {/* Toolbar — applies real formatting inside the editor (Discord/Slack-style).
          `onMouseDown` prevents the editor selection from collapsing on click. */}
      <div className="flex flex-wrap items-center gap-1">
        {tools.map(({ command, label, Icon, active }) => (
          <button
            key={command}
            type="button"
            aria-label={label}
            aria-pressed={active}
            title={label}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => run(command)}
            className={cn(
              "flex h-7 w-7 items-center justify-center rounded-md border transition-colors",
              active
                ? "border-[var(--accent-blue)] bg-[var(--accent-blue)]/10 text-[var(--accent-blue)]"
                : "border-gray-200 text-gray-600 hover:border-[var(--accent-blue)] hover:text-[var(--accent-blue)] dark:border-gray-700 dark:text-gray-300",
            )}
          >
            <Icon className="h-3.5 w-3.5" />
          </button>
        ))}
        {showColor && (
          <button
            type="button"
            aria-label="Color body text"
            aria-pressed={colorEnabled !== false}
            title="Color body text with the flyer theme"
            onMouseDown={(e) => e.preventDefault()}
            onClick={toggleAccent}
            className={cn(
              "relative flex h-7 w-7 items-center justify-center rounded-md border transition-colors",
              colorEnabled !== false
                ? "border-[var(--accent-blue)] bg-[var(--accent-blue)]/10 text-[var(--accent-blue)]"
                : "border-gray-200 text-gray-600 hover:border-[var(--accent-blue)] hover:text-[var(--accent-blue)] dark:border-gray-700 dark:text-gray-300",
            )}
          >
            <Palette className="h-3.5 w-3.5" />
            {accentColor && colorEnabled !== false && (
              <span
                aria-hidden="true"
                data-testid="body-accent-swatch"
                className="absolute bottom-0.5 right-0.5 h-1.5 w-1.5 rounded-full border border-white dark:border-gray-800"
                style={{ backgroundColor: accentColor }}
              />
            )}
          </button>
        )}
        <span className="ml-1 text-[11px] text-muted-foreground">
          Select text, then format it — click again to remove the formatting.
        </span>
      </div>
    </div>
  );
}
