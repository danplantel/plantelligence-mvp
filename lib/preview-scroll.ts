/**
 * Scroll the page beside an Editing Panel to the region a control edits.
 *
 * Shared by every Editing Panel — Create/Edit Benefit, Create/Edit Client and all
 * of the portal panels — so "focus a control → the preview follows" behaves the
 * same everywhere. The page and the panel share one document (the wizard and
 * dashboard previews draw a scaled copy of the page, and the portal's own
 * editing view IS the page), so `scrollIntoView` walks whichever scroll ancestor
 * owns the target: the preview's scroll box, the dashboard replica, or the
 * window on a live portal page.
 */

/** True when the focus is inside a dialog (an image cropper, the footer editor). */
export function isFocusInsideDialog(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  return Boolean(element?.closest?.('[role="dialog"]'));
}

/**
 * Bring `selector` (or `fallbackSelector` when the first is missing — e.g. a
 * hidden card) into view. No-op during SSR or when the page beside the panel
 * does not carry the marker.
 *
 * Runs on the next animation frame so a React re-render triggered by the
 * focused control has already painted before the scroll measures the target.
 */
export function scrollPreviewTo(
  selector: string,
  fallbackSelector?: string,
): void {
  if (typeof document === "undefined") return;
  requestAnimationFrame(() => {
    const target =
      document.querySelector<HTMLElement>(selector) ??
      (fallbackSelector
        ? document.querySelector<HTMLElement>(fallbackSelector)
        : null);
    target?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  });
}

/**
 * `onFocusCapture` for a panel section: focus inside a dialog is not a request
 * to scroll the page behind it.
 */
export function scrollPreviewOnFocus(
  selector: string,
  fallbackSelector?: string,
) {
  return (event: { target: EventTarget | null }): void => {
    if (isFocusInsideDialog(event.target)) return;
    scrollPreviewTo(selector, fallbackSelector);
  };
}
