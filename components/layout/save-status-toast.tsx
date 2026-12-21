"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { toast, type ExternalToast } from "sonner";

import type { SaveStatus } from "@/components/layout/save-status-badge";

/** The single Sonner toast id every autosave state updates in place. */
export const SAVE_STATUS_TOAST_ID = "autosave-status";

/** How long the completed-save confirmation stays on screen. */
export const SAVED_TOAST_DURATION_MS = 4_000;

/** An optional call-to-action button rendered on a warning/error toast. */
export interface SaveToastAction {
  /** The button's own wording, e.g. "Open Preview". */
  label: string;
  onClick: () => void;
}

/**
 * Shape of the call-to-action pill.
 *
 * Sonner styles `[data-button]` itself (a solid block in the toast's text colour,
 * fixed 24px tall / 4px radius) and injects that stylesheet at runtime, where it
 * outranks plain utilities — so the pill uses `!` and the same `group-[.toast]`
 * scope the Toaster's own classes use. The accent is set per state below, so a
 * warning reads as ONE amber band and an error as ONE red band instead of a
 * black chip pasted on a tinted card.
 */
const ACTION_PILL_BASE =
  "group-[.toast]:!h-7 group-[.toast]:!shrink-0 group-[.toast]:!rounded-full " +
  "group-[.toast]:!px-3 group-[.toast]:!text-[13px] group-[.toast]:!font-semibold " +
  "group-[.toast]:!shadow-none group-[.toast]:!ring-1 group-[.toast]:!ring-inset " +
  "group-[.toast]:!transition-colors";

const WARNING_ACTION_BUTTON_CLASS =
  `${ACTION_PILL_BASE} group-[.toast]:!bg-orange-500/10 group-[.toast]:!text-orange-700 ` +
  "group-[.toast]:!ring-orange-500/30 group-[.toast]:hover:!bg-orange-500/20 " +
  "dark:group-[.toast]:!bg-orange-400/15 dark:group-[.toast]:!text-orange-200 " +
  "dark:group-[.toast]:!ring-orange-300/30 dark:group-[.toast]:hover:!bg-orange-400/25";

const ERROR_ACTION_BUTTON_CLASS =
  `${ACTION_PILL_BASE} group-[.toast]:!bg-red-500/10 group-[.toast]:!text-red-700 ` +
  "group-[.toast]:!ring-red-500/30 group-[.toast]:hover:!bg-red-500/20 " +
  "dark:group-[.toast]:!bg-red-400/15 dark:group-[.toast]:!text-red-200 " +
  "dark:group-[.toast]:!ring-red-300/30 dark:group-[.toast]:hover:!bg-red-400/25";

/**
 * Keep an actionable warning/error title on ONE line.
 *
 * Sonner's toast is a fixed `--width` card, so the longer hold reasons ("Add the
 * Portal Header Login URL to save") wrapped onto two lines and pushed the button
 * beside a two-line block. The toast instead sizes to its content and stays
 * pinned to the toaster's right edge (`left: auto; right: 0`), so it grows
 * LEFTWARD and never off the right side of the screen. `maxWidth` keeps it
 * inside a narrow window, where the title is allowed to wrap again.
 */
const ONE_LINE_TOAST_CLASS =
  "[&_[data-title]]:whitespace-nowrap max-sm:[&_[data-title]]:whitespace-normal";

const ONE_LINE_TOAST_STYLE: CSSProperties = {
  width: "max-content",
  minWidth: "var(--width)",
  maxWidth: "min(calc(100vw - 3rem), 36rem)",
  left: "auto",
  right: 0,
};

interface SaveStatusToastProps {
  status: SaveStatus;
  /** The sentence shown as the toast title, e.g. "All changes saved". */
  label: string;
  /** Optional longer detail shown as the toast description. */
  title?: string;
  /**
   * Re-arm the short-lived "saved" confirmation for a write that does not move
   * `status` through `saving`. Pass something that changes identity per write.
   */
  confirmationKey?: unknown;
  /**
   * A button on the warning/error toast that takes the advisor to whatever is
   * blocking the save (the Preview tab's Editing Panel, the Branding tab, …).
   * Ignored while the toast is only reporting progress.
   */
  action?: SaveToastAction | null;
}

/**
 * Report an editor's autosave state as Sonner toasts.
 *
 * This is the toast counterpart of `HeaderSaveStatus` for the Create/Edit
 * Client, Create/Edit Benefit and Documents flows. Keeping the status out of
 * the header preserves the header's action-cluster spacing; the toasts still
 * give the advisor the same "was my edit kept?" signal.
 *
 * `saved` is treated as a confirmation: it appears only when the page has just
 * transitioned into that state (or a `confirmationKey` moved) so opening an
 * already-saved page stays quiet. In-flight, paused, and failure states update
 * the same toast in place until they resolve.
 */
export function SaveStatusToast({
  status,
  label,
  title,
  confirmationKey,
  action,
}: SaveStatusToastProps) {
  const previousStatusRef = useRef<SaveStatus>(status);
  const previousKeyRef = useRef<unknown>(confirmationKey);
  // The toast keeps its own options object between status changes, so the click
  // handler reads the LATEST callback through a ref instead of a stale one.
  const actionRef = useRef<SaveToastAction | null | undefined>(action);
  actionRef.current = action;

  useEffect(() => {
    const previousStatus = previousStatusRef.current;
    const previousKey = previousKeyRef.current;
    previousStatusRef.current = status;
    previousKeyRef.current = confirmationKey;

    const description = title && title !== label ? title : undefined;
    // The button rides the warning/error states only — a "Saving…" or "Saved"
    // toast has nothing to navigate to.
    const showsAction =
      Boolean(action) && (status === "paused" || status === "error");

    // EVERY key is written out, even when unused. Sonner MERGES options into a
    // toast that is already on screen under the same id, so an omitted key keeps
    // the previous state's value: a warning that resolved used to keep its
    // "Open Preview" button (and its description) on the "Saving…"/"Saved" toast
    // that replaced it — a button wired to a hold that no longer exists.
    const options: ExternalToast = {
      id: SAVE_STATUS_TOAST_ID,
      description,
      action:
        showsAction && action
          ? {
              label: action.label,
              onClick: () => actionRef.current?.onClick(),
            }
          : undefined,
      // The one-line treatment and the pill belong to the actionable toasts; a
      // plain progress/confirmation toast keeps Sonner's default card.
      className: showsAction ? ONE_LINE_TOAST_CLASS : undefined,
      style: showsAction ? ONE_LINE_TOAST_STYLE : undefined,
      classNames: showsAction
        ? {
            actionButton:
              status === "error"
                ? ERROR_ACTION_BUTTON_CLASS
                : WARNING_ACTION_BUTTON_CLASS,
          }
        : undefined,
    };

    if (status === "saved") {
      const justSaved = previousStatus !== "saved";
      const wroteAgain = previousKey !== confirmationKey;
      if (!justSaved && !wroteAgain) return;
      toast.success(label, {
        ...options,
        duration: SAVED_TOAST_DURATION_MS,
      });
      return;
    }

    if (status === "saving" || status === "pending") {
      toast.loading(label, { ...options, duration: Infinity });
      return;
    }

    if (status === "error") {
      toast.error(label, { ...options, duration: Infinity });
      return;
    }

    toast.warning(label, { ...options, duration: Infinity });
    // `action.label` is a dependency so the button's wording follows a changed
    // hold reason even when the toast title happens to stay the same.
  }, [status, label, title, confirmationKey, action?.label]);

  // Leaving the page must not leave a "Saving…" toast behind.
  useEffect(
    () => () => {
      toast.dismiss(SAVE_STATUS_TOAST_ID);
    },
    [],
  );

  return null;
}
