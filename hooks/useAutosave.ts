"use client";

import { useCallback, useEffect, useRef } from "react";

/**
 * How long the form waits after the last keystroke before it writes.
 *
 * Long enough that typing a sentence is ONE request rather than twenty, short
 * enough that someone who pauses to read the preview sees "Saved" before they
 * move on. The portal panels and the Edit Plan form share the rhythm so the two
 * surfaces never feel like different products.
 */
export const AUTOSAVE_DELAY = 700;

export interface UseAutosaveOptions {
  /** The draft differs from what the server last returned. */
  isDirty: boolean;
  /**
   * Moves on every edit — a counter, a serialised draft, any value whose
   * identity or content changes when the draft does.
   *
   * The debounce restarts whenever this changes, so a steady stream of keystrokes
   * writes once the advisor pauses instead of on every character. `isDirty`
   * alone cannot do that: it is already `true` for the second keystroke, so it
   * never changes again and the timer would never restart.
   */
  version: unknown;
  /**
   * Persist the draft, resolving `true` when the server accepted it.
   *
   * A `false` (or a rejection) LATCHES the hook: the same draft is never retried
   * on its own, because a failing endpoint would otherwise be hammered once per
   * debounce forever. Whatever reports the failure keeps it on screen, and the
   * next edit — a new `version` — clears the latch and tries again.
   */
  save: () => Promise<boolean>;
  /** Override the quiet period (suites shrink it). */
  delayMs?: number;
}

/** What the surface may do to the automatic loop from the outside. */
export interface UseAutosaveResult {
  /**
   * Write the draft now, ignoring the quiet period.
   *
   * The manual escape hatch, and deliberately narrow: the automatic loop never
   * retries a draft it failed to write (see `save`), so without this the only
   * way out of the `error` state is to edit again. It clears the latch and
   * joins the single-write queue, so it can never race a write in flight.
   * Resolves `true` when the server took the draft.
   *
   * Surfaces must expose it ONLY for the states the automatic write cannot
   * resolve by itself (a refused write, a blocked-on-a-decision write) —
   * a permanent "Save" next to an autosaving form is two models for one truth.
   */
  saveNow: () => Promise<boolean>;
}

/**
 * Write a draft by itself, a beat after the last edit.
 *
 * Both the portal's inline panels and the dashboard's Edit Plan form already
 * preview their draft and already know how to persist it; this hook is the
 * missing "when". It replaces the Save button, so the rules it enforces matter:
 *
 *  - one write per quiet period, not per keystroke;
 *  - one write at a time — a save that is still in flight makes the next one
 *    wait, and run straight after, so two requests can never race each other;
 *  - a failure stops the loop until the advisor edits again (see `save`), or
 *    asks for it explicitly through `saveNow`;
 *  - leaving the surface does not lose the last edit: unmount flushes a pending
 *    draft instead of waiting for a timer that no longer exists.
 *
 * The hook never writes the SAME draft twice in a row, because `save` is
 * expected to move the caller's baseline to what it sent — that is what makes
 * `isDirty` false again and this loop quiet.
 */
export function useAutosave({
  isDirty,
  version,
  save,
  delayMs = AUTOSAVE_DELAY,
}: UseAutosaveOptions): UseAutosaveResult {
  // The latest values for the timer callback, which must not close over a stale
  // render (a keystroke and the timer firing can land in the same tick).
  const dirtyRef = useRef(isDirty);
  dirtyRef.current = isDirty;
  const saveRef = useRef(save);
  saveRef.current = save;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /**
   * The write loop currently running, if any. Holding the promise (rather than
   * a bare boolean) is what lets a queued or manual save await the same outcome
   * instead of guessing at it.
   */
  const runRef = useRef<Promise<boolean> | null>(null);
  /** An edit — or a manual save — arrived while that write was in flight. */
  const queuedRef = useRef(false);
  /** The last write failed; do not retry the same draft. */
  const latchedRef = useRef(false);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const flush = useCallback((): Promise<boolean> => {
    // Serialise: the in-flight write finishes first, and this request folds
    // into its next pass rather than starting a second request.
    const running = runRef.current;
    if (running) {
      queuedRef.current = true;
      return running;
    }

    const run = (async (): Promise<boolean> => {
      let accepted = true;
      try {
        for (;;) {
          // Nothing to write — either the caller already saved it, or the
          // surface reset while this waited.
          if (!dirtyRef.current) break;

          queuedRef.current = false;
          try {
            accepted = await saveRef.current();
          } catch {
            // The caller reports its own failure; swallowing it here only keeps
            // the timer loop alive.
            accepted = false;
          }

          if (!accepted) {
            latchedRef.current = true;
            break;
          }

          // The advisor typed (or asked for another write) while this one was
          // in flight: that draft is still dirty, so write it too.
          if (!queuedRef.current) break;
        }
        return accepted;
      } finally {
        runRef.current = null;
      }
    })();

    runRef.current = run;
    return run;
  }, []);

  // (Re)start the quiet period on every edit.
  useEffect(() => {
    clearTimer();
    if (!isDirty) return;

    // A fresh edit is a fresh attempt: the previous failure no longer applies.
    latchedRef.current = false;
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void flush();
    }, delayMs);

    return clearTimer;
  }, [version, isDirty, delayMs, flush, clearTimer]);

  // Leaving with a pending draft writes it rather than dropping it.
  useEffect(
    () => () => {
      clearTimer();
      if (dirtyRef.current && !latchedRef.current) void flush();
    },
    [flush, clearTimer],
  );

  const saveNow = useCallback(async (): Promise<boolean> => {
    // The click replaces the pending timer, not joins it.
    clearTimer();
    // A manual save is a fresh attempt, so the latch — which exists to stop the
    // automatic loop hammering a failing endpoint — does not apply to it.
    latchedRef.current = false;
    return flush();
  }, [clearTimer, flush]);

  return { saveNow };
}
