"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
  SaveStatusBadge,
  type SaveStatus,
} from "@/components/layout/save-status-badge";

/**
 * How long a completed save stays in the header.
 *
 * The pill is a confirmation, not a permanent fixture: on arrival a page has
 * saved nothing, so it must say nothing; once a write succeeds the advisor gets
 * about ten seconds to notice it, and then the header goes quiet again.
 */
export const SAVED_CONFIRMATION_MS = 10_000;

/**
 * The header's save-status mounting point.
 *
 * `Header` renders `<div id="header-save-status-portal" />` at the left edge of
 * its action cluster. Pages portal their status into it so the state of a draft
 * lives in the chrome rather than in a page-local footer. Returns null until the
 * node exists (the first client render), which also keeps a page rendered
 * outside the dashboard — tests, an embedded surface — from claiming a target.
 */
export function useHeaderSaveStatusTarget(): HTMLElement | null {
  const [target, setTarget] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setTarget(document.getElementById("header-save-status-portal"));
  }, []);

  return target;
}

interface HeaderSaveStatusProps {
  status: SaveStatus;
  label: string;
  title?: string;
  /**
   * Re-arm the short-lived "saved" confirmation for a write that does not move
   * `status` through `saving` (the Video wizard persists each edit straight to
   * localStorage while reporting `saved`). Pass something that changes identity
   * per write, e.g. the step data object.
   */
  confirmationKey?: unknown;
}

/**
 * The shared autosave/draft pill, rendered in the dashboard header.
 *
 * Header-based editing surfaces (Documents, Video, Employee Resources) use the
 * same badge and the same node, so a page only decides WHICH state it is
 * reporting (see `describePortalSaveStatus` for the portal panels, and the
 * per-page mappings for the wizards). Create/Edit Client and Benefit report the
 * same states through `SaveStatusToast` instead so the header action cluster
 * keeps its spacing.
 *
 * `saved` is treated as a confirmation: it appears only when the page has just
 * transitioned into that state (or a `confirmationKey` moved), and hides itself
 * after {@link SAVED_CONFIRMATION_MS}. A page that opens already "saved" — the
 * usual case, because an untouched page has nothing to save — shows no pill at
 * all. In-flight and failure states stay on screen until they resolve.
 */
export function HeaderSaveStatus({
  status,
  label,
  title,
  confirmationKey,
}: HeaderSaveStatusProps) {
  const target = useHeaderSaveStatusTarget();
  const previousStatusRef = useRef<SaveStatus>(status);
  const previousKeyRef = useRef<unknown>(confirmationKey);
  const [savedConfirmed, setSavedConfirmed] = useState(false);

  useEffect(() => {
    const previousStatus = previousStatusRef.current;
    const previousKey = previousKeyRef.current;
    previousStatusRef.current = status;
    previousKeyRef.current = confirmationKey;

    if (status !== "saved") {
      setSavedConfirmed(false);
      return;
    }

    // Arriving on a page that is already "saved", or re-rendering without a new
    // write, is not a confirmation. Only a real transition (or a new
    // `confirmationKey`) earns the ten seconds.
    const justSaved = previousStatus !== "saved";
    const wroteAgain = previousKey !== confirmationKey;
    if (!justSaved && !wroteAgain) return;

    setSavedConfirmed(true);
    const timer = window.setTimeout(
      () => setSavedConfirmed(false),
      SAVED_CONFIRMATION_MS,
    );
    return () => window.clearTimeout(timer);
  }, [status, confirmationKey]);

  if (!target) return null;
  if (status === "saved" && !savedConfirmed) return null;

  return createPortal(
    <SaveStatusBadge status={status} label={label} title={title} />,
    target,
  );
}
