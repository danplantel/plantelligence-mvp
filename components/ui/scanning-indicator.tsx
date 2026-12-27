"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * The sweeping line shared by the "analysing" moments in the wizard and the image
 * editor.
 *
 * One gesture for both: Brand Colors sweeps a line down the company logo while the
 * palette is being extracted, and Remove Background sweeps the same line down the
 * artwork while the matte is being built. Keeping the line in one component is what
 * stops the two drifting into two different ideas of "working on it".
 *
 * Positioning belongs to the caller: the line is absolutely positioned across its
 * container, so the container has to be `relative` and `overflow-hidden`. It loops for
 * as long as it is mounted — the wait it stands for has no progress to report — and
 * reduced motion turns the sweep off, leaving the frame and the caption as the status.
 */
export function ScanLine({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-testid="scan-line"
      className={cn(
        "pointer-events-none absolute inset-x-0 h-[2px] bg-gradient-to-r from-transparent via-accent-blue to-transparent animate-logo-scan motion-reduce:animate-none",
        className,
      )}
    />
  );
}

export interface ScanCardProps {
  /** The image being scanned — any loadable URL. */
  src?: string | null;
  alt?: string;
  /** What the wait is doing, in the wizard's voice ("Reading your logo…"). */
  label: React.ReactNode;
  /** Rendered in the frame instead of the image when there is no `src`. */
  placeholder?: React.ReactNode;
  /** Tighter padding and type, for the editor's narrow info panel. */
  compact?: boolean;
  className?: string;
}

/**
 * One step of an "analysing" sequence: the image being looked at, the scan line
 * sweeping it, and a line of copy saying what is happening.
 *
 * Deliberately the same anatomy as the Brand Colors "Reading your logo…" box — frame,
 * sweep, caption — so a wait in the image editor reads as the same kind of wait as a
 * wait in the wizard.
 */
export function ScanCard({
  src,
  alt = "",
  label,
  placeholder,
  compact = false,
  className,
}: ScanCardProps) {
  return (
    <div
      data-testid="scan-card"
      className={cn(
        "mx-auto w-fit rounded-lg border border-blue-200 bg-blue-50 dark:border-blue-800 dark:bg-blue-900/20",
        compact ? "p-3" : "p-4",
        className,
      )}
    >
      <div
        className={cn(
          "relative mx-auto flex items-center justify-center overflow-hidden rounded-md border border-blue-200 bg-white dark:border-blue-800 dark:bg-gray-900",
          compact ? "h-14 w-14" : "h-16 w-16",
        )}
      >
        {src ? (
          <img src={src} alt={alt} className="max-h-[80%] max-w-[80%] object-contain" />
        ) : (
          placeholder
        )}
        <ScanLine />
      </div>
      <p
        className={cn(
          "mt-2 text-center font-medium text-blue-700 dark:text-blue-400",
          compact ? "text-[10px] sm:text-xs" : "text-sm",
        )}
      >
        {label}
      </p>
    </div>
  );
}
