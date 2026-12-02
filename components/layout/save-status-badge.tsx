"use client";

import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * How an editor is doing with the current draft.
 *
 * - `saved`   the server holds exactly what is on screen
 * - `saving`  a write is in flight
 * - `pending` the draft is dirty and the automatic write has not landed yet
 * - `error`   the last automatic write failed; the draft is kept on screen
 * - `paused`  the autosave is deliberately holding off (a required field, an
 *             unconfirmed upload…), and the label says why
 */
export type SaveStatus = "saved" | "saving" | "pending" | "error" | "paused";

/**
 * One palette per state, so the colour alone answers "was my edit kept?"
 * before the label is even read: green = done, blue = working, amber = waiting,
 * red = failed. All four carry dark-mode variants because the header renders
 * over both themes.
 */
const STATUS_STYLES: Record<SaveStatus, string> = {
  saved:
    "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300",
  // `accent-blue` is a plain `var()` colour with no `<alpha-value>`, so its
  // opacity modifiers are dropped — the literal hex is the same value from
  // `globals.css` and gives the tint its 10–30% alpha.
  saving:
    "border-[#23919c]/30 bg-[#23919c]/10 text-[#1d7a83] dark:text-[#7ce1ea]",
  pending:
    "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300",
  error:
    "border-red-200 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300",
  paused:
    "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300",
};

function StatusIcon({ status }: { status: SaveStatus }) {
  switch (status) {
    case "saved":
      return <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />;
    case "saving":
      return (
        <Loader2
          className="h-3 w-3 shrink-0 animate-spin"
          aria-hidden="true"
        />
      );
    case "pending":
      // A quiet pulse rather than a spinner: nothing is in flight yet, so it
      // should read as "about to write", not "writing".
      return (
        <span
          className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-current"
          aria-hidden="true"
        />
      );
    case "error":
    case "paused":
      return <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }
}

interface SaveStatusBadgeProps {
  status: SaveStatus;
  /** The sentence the badge shows, e.g. "All changes saved". */
  label: string;
  /**
   * Longer detail for the tooltip when the visible label is deliberately
   * generic (e.g. "Not saved yet" over a specific missing-field reason).
   * Defaults to the label.
   */
  title?: string;
  className?: string;
}

/**
 * The editor's autosave state as a tinted pill.
 *
 * Rendered in the dashboard header's action cluster via
 * `#header-save-status-portal` (see `header.tsx`), so an advisor always knows
 * whether their edit was kept no matter how far they have scrolled. The pill
 * truncates in the tighter viewing sizes and exposes the full sentence as a
 * tooltip; `role="status"` announces each state change to assistive tech.
 */
export function SaveStatusBadge({
  status,
  label,
  title,
  className,
}: SaveStatusBadgeProps) {
  return (
    <span
      role="status"
      aria-live="polite"
      title={title ?? label}
      className={cn(
        "inline-flex min-w-0 max-w-[11rem] items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium transition-colors xl:max-w-[17rem]",
        STATUS_STYLES[status],
        className,
      )}
    >
      <StatusIcon status={status} />
      <span className="truncate">{label}</span>
    </span>
  );
}
