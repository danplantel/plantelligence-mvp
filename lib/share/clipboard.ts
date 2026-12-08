"use client";

/**
 * Copy rich content (HTML + plain text) so pasting into Outlook, Gmail or Apple
 * Mail keeps the branded layout.
 *
 * The async Clipboard API is tried first. Browsers that expose `navigator.clipboard`
 * but refuse the rich write (Safari versions without `ClipboardItem`, embedded
 * webviews, a frame without permission) fall back to selecting a hidden
 * contenteditable node and running the legacy `execCommand("copy")`, which puts
 * both the HTML and its text on the clipboard. A final text-only fallback keeps
 * "Copy" honest on the most locked-down clients.
 *
 * Returns `true` only when something actually reached the clipboard: the dialog
 * says "Copied" only then, because a silent failure is worse than no affordance.
 */
export interface RichClipboardContent {
  html: string;
  text: string;
}

/**
 * Text-only copy, for values that are not HTML (a subject line, a portal link).
 * Synchronous legacy path — used both as the final fallback above and directly by
 * the dialog's smaller copy affordances.
 */
export function copyPlainTextToClipboard(value: string): boolean {
  return copyPlainText((value || "").trim());
}

/**
 * Async text-only copy for the plain-text email format.
 *
 * Writes `text/plain` and NOTHING else. Pasting into Outlook then produces a
 * text-only message — no HTML part at all — which is the shape Gmail treats as
 * ordinary personal mail.
 */
export async function copyTextToClipboard(value: string): Promise<boolean> {
  const text = value || "";
  if (!text.trim()) return false;

  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Permission denied / not allowed in this frame — fall through.
  }

  return copyPlainTextToClipboard(text);
}

function copyPlainText(text: string): boolean {
  if (!text) return false;
  try {
    if (typeof document === "undefined") return false;
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    // Off-screen rather than hidden: a display:none node cannot be selected.
    area.style.position = "fixed";
    area.style.top = "-1000px";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand("copy");
    document.body.removeChild(area);
    return copied;
  } catch {
    return false;
  }
}

/**
 * Clipboard HTML should be a body fragment: a full `<!DOCTYPE html><html>…`
 * document is legal but some mail clients paste it awkwardly. The preview iframe
 * still gets the complete document; only the clipboard payload is unwrapped.
 */
export function toClipboardHtml(html: string): string {
  if (!/<body[\s>]/i.test(html)) return html;
  try {
    if (typeof DOMParser === "undefined") return html;
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const inner = parsed.body?.innerHTML;
    return inner && inner.trim() ? inner : html;
  } catch {
    return html;
  }
}

export async function copyRichTextToClipboard(
  content: RichClipboardContent,
): Promise<boolean> {
  const html = toClipboardHtml(content.html || "");
  const text = content.text || "";
  if (!html && !text) return false;

  try {
    if (
      typeof navigator !== "undefined" &&
      navigator.clipboard?.write &&
      typeof ClipboardItem !== "undefined"
    ) {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([text], { type: "text/plain" }),
        }),
      ]);
      return true;
    }
  } catch {
    // Not allowed / not supported — fall through to the legacy path.
  }

  try {
    if (typeof document === "undefined") return copyPlainText(text);
    const container = document.createElement("div");
    container.setAttribute("contenteditable", "true");
    container.innerHTML = html;
    container.style.position = "fixed";
    container.style.top = "-1000px";
    container.style.opacity = "0";
    container.style.pointerEvents = "none";
    document.body.appendChild(container);

    const range = document.createRange();
    range.selectNodeContents(container);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);

    const copied = document.execCommand("copy");
    selection?.removeAllRanges();
    document.body.removeChild(container);
    if (copied) return true;
  } catch {
    // Fall through to plain text.
  }

  return copyPlainText(text);
}

/**
 * Synchronous rich copy for click handlers that immediately navigate.
 *
 * The async Clipboard API can reject once focus moves to the newly opened tab,
 * which left the clipboard empty and made Ctrl+V do nothing. This DOM-selection
 * copy completes inside the click, before navigation, so the formatted email is
 * reliably on the clipboard when the draft appears.
 */
export function copyRichTextSynchronously(
  content: RichClipboardContent,
): boolean {
  const html = toClipboardHtml(content.html || "");
  const text = content.text || "";
  if (!html && !text) return false;

  try {
    if (typeof document === "undefined") return false;
    const container = document.createElement("div");
    container.setAttribute("contenteditable", "true");
    container.innerHTML = html;
    container.style.position = "fixed";
    container.style.top = "-1000px";
    container.style.opacity = "0";
    container.style.pointerEvents = "none";
    document.body.appendChild(container);

    const range = document.createRange();
    range.selectNodeContents(container);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);

    const copied = document.execCommand("copy");
    selection?.removeAllRanges();
    document.body.removeChild(container);
    if (copied) return true;
  } catch {
    // Fall through to plain text.
  }

  return copyPlainText((text || "").trim());
}
