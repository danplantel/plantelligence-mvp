"use client";

import { useSyncExternalStore } from "react";

/**
 * The Create Benefit wizard's shared "was my edit kept?" signal.
 *
 * The steps write to the server on their own debounced rhythm (Step 1 and
 * Step 2 draft the Benefit row with `?updateOnly=1`, Step 5 writes the plan's
 * disclaimers and footer colour). Those writes live inside the step components,
 * so the page cannot infer their state from the store. They report through this
 * tiny external store instead, and the page renders it as an autosave toast
 * (`SaveStatusToast`) so the Create Benefit flow matches the other editors
 * without occupying space in the dashboard header.
 */
export type BenefitsSaveState = "idle" | "saving" | "saved" | "error";

export interface BenefitsSaveSnapshot {
  status: BenefitsSaveState;
  /** The server/client message when `status` is `"error"`. */
  error: string | null;
}

const IDLE: BenefitsSaveSnapshot = { status: "idle", error: null };

let snapshot: BenefitsSaveSnapshot = IDLE;
const listeners = new Set<() => void>();

function emit(next: BenefitsSaveSnapshot): void {
  snapshot = next;
  listeners.forEach((listener) => listener());
}

/** A step's write is in flight. */
export function beginBenefitsSave(): void {
  emit({ status: "saving", error: null });
}

/** The write landed; the server now holds what the step sent. */
export function finishBenefitsSave(): void {
  emit({ status: "saved", error: null });
}

/** The write failed; keep the reason for the pill's tooltip. */
export function failBenefitsSave(message: string): void {
  emit({ status: "error", error: message || null });
}

/** Return to the resting state (a fresh entry has nothing to report yet). */
export function resetBenefitsSave(): void {
  emit(IDLE);
}

/** Subscribe to changes — the hook's entry point, also usable outside React. */
export function subscribeToBenefitsSave(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The current state, without subscribing. */
export function getBenefitsSaveSnapshot(): BenefitsSaveSnapshot {
  return snapshot;
}

export function useBenefitsSaveStatus(): BenefitsSaveSnapshot {
  return useSyncExternalStore(
    subscribeToBenefitsSave,
    getBenefitsSaveSnapshot,
    getBenefitsSaveSnapshot,
  );
}
