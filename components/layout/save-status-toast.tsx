"use client";

import { useEffect, useRef } from "react";
import { toast } from "sonner";

import type { SaveStatus } from "@/components/layout/save-status-badge";

/** The single Sonner toast id every autosave state updates in place. */
export const SAVE_STATUS_TOAST_ID = "autosave-status";

/** How long the completed-save confirmation stays on screen. */
export const SAVED_TOAST_DURATION_MS = 4_000;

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
}: SaveStatusToastProps) {
  const previousStatusRef = useRef<SaveStatus>(status);
  const previousKeyRef = useRef<unknown>(confirmationKey);

  useEffect(() => {
    const previousStatus = previousStatusRef.current;
    const previousKey = previousKeyRef.current;
    previousStatusRef.current = status;
    previousKeyRef.current = confirmationKey;

    const description = title && title !== label ? title : undefined;
    const options = {
      id: SAVE_STATUS_TOAST_ID,
      ...(description ? { description } : {}),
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
  }, [status, label, title, confirmationKey]);

  // Leaving the page must not leave a "Saving…" toast behind.
  useEffect(
    () => () => {
      toast.dismiss(SAVE_STATUS_TOAST_ID);
    },
    [],
  );

  return null;
}
