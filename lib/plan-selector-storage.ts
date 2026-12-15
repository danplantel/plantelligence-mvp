/**
 * Dashboard-wide selected plan + per-module sticky history + global MRU recents
 * (Dev Notes — Plan Selector UX).
 *
 * Storage keys:
 * - `lastSelectedPlanId` — the plan currently chosen on ANY dashboard page. Every
 *   picker's choice writes it and every page reads it first, so selecting
 *   Client A on Edit Plan / Documents / Marketing / Meetings / Benefits keeps
 *   Client A selected when the advisor navigates to another page.
 * - `lastPlanId_<module>` — the last selection made on that specific surface.
 *   Kept as a fallback for older stored selections and per-module history.
 * - `planRecents` — JSON array of up to 5 plan ids, most-recent-first (shared across modules)
 */

export type PlanSelectorModule =
  | "documents"
  | "communications"
  | "marketing"
  | "video"
  | "benefits"
  /** Edit Client's plan switcher — a plan search that only navigates. */
  | "plans";

/** Show search inside plan dropdown when plan count >= this */
export const PLAN_SELECTOR_SEARCH_THRESHOLD = 25;

/** Require typing to reveal non-recent plans when count >= this */
export const PLAN_SELECTOR_MANDATORY_SEARCH_THRESHOLD = 100;

export const PLAN_RECENTS_STORAGE_KEY = "planRecents";

/** The single dashboard-wide last-selected plan (follows the advisor between pages). */
export const LAST_SELECTED_PLAN_STORAGE_KEY = "lastSelectedPlanId";

export function lastPlanStorageKey(module: PlanSelectorModule): string {
  return `lastPlanId_${module}`;
}

function readStorage(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    const value = localStorage.getItem(key);
    return value && value.trim() ? value.trim() : null;
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  if (typeof window === "undefined" || !value) return;
  try {
    localStorage.setItem(key, value);
  } catch {
    /* quota */
  }
}

function safeParseRecents(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    if (!Array.isArray(v)) return [];
    return v.filter((x): x is string => typeof x === "string" && x.length > 0);
  } catch {
    return [];
  }
}

export function getRecentPlanIds(): string[] {
  if (typeof window === "undefined") return [];
  return safeParseRecents(localStorage.getItem(PLAN_RECENTS_STORAGE_KEY));
}

const MAX_RECENTS = 5;

/** Move planId to front; dedupe; trim to 5 */
export function touchRecentPlan(planId: string): void {
  if (typeof window === "undefined" || !planId) return;
  const prev = getRecentPlanIds();
  const next = [planId, ...prev.filter((id) => id !== planId)].slice(
    0,
    MAX_RECENTS,
  );
  try {
    localStorage.setItem(PLAN_RECENTS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* quota */
  }
}

/** The plan selected on any dashboard page, or null when nothing is selected. */
export function getSelectedPlanId(): string | null {
  return readStorage(LAST_SELECTED_PLAN_STORAGE_KEY);
}

/** Record the dashboard-wide selected plan without touching the module history. */
export function setSelectedPlanId(planId: string): void {
  writeStorage(LAST_SELECTED_PLAN_STORAGE_KEY, planId);
}

/** This module's own last pick (fallback when no shared selection is stored). */
function getModulePlanId(module: PlanSelectorModule): string | null {
  return readStorage(lastPlanStorageKey(module));
}

/**
 * The plan this surface should restore: the shared selection first, then the
 * module's own legacy key.
 */
export function getLastPlanId(module: PlanSelectorModule): string | null {
  return getSelectedPlanId() ?? getModulePlanId(module);
}

/** Store a module's own selection (kept for legacy fallback/tests). */
export function setLastPlanId(
  module: PlanSelectorModule,
  planId: string,
): void {
  writeStorage(lastPlanStorageKey(module), planId);
}

/**
 * Persist the plan chosen on any page: updates the module history, the single
 * dashboard-wide selection every other page reads, and the global recents.
 */
export function persistPlanSelection(
  module: PlanSelectorModule,
  planId: string,
): void {
  setLastPlanId(module, planId);
  setSelectedPlanId(planId);
  touchRecentPlan(planId);
}

export function resolveStickyPlanId(
  plans: readonly { id: string }[],
  module: PlanSelectorModule,
  urlPlanId: string | null | undefined,
): string | null {
  if (plans.length === 0) return null;
  const valid = new Set(plans.map((p) => p.id));
  const fromUrl = urlPlanId?.trim();
  if (fromUrl && valid.has(fromUrl)) return fromUrl;
  // A plan chosen on ANY dashboard page wins over this module's older memory,
  // so the selection follows the advisor from one page to the next. The
  // per-module key remains the fallback for prior stored selections, then the
  // first available plan.
  const shared = getSelectedPlanId();
  if (shared && valid.has(shared)) return shared;
  const moduleLast = getModulePlanId(module);
  if (moduleLast && valid.has(moduleLast)) return moduleLast;
  return plans[0]?.id ?? null;
}

/** Remove per-module sticky plan selections from localStorage (keeps planRecents
 *  so recent-plan chips / labels remain visible). Call on logout so no plan is
 *  auto-selected when the user signs back in. */
export function clearAllPlanSelections(): void {
  if (typeof window === "undefined") return;
  const modules: PlanSelectorModule[] = [
    "documents",
    "communications",
    "marketing",
    "video",
    "benefits",
    "plans",
  ];
  for (const mod of modules) {
    try {
      localStorage.removeItem(lastPlanStorageKey(mod));
    } catch {
      /* ignore */
    }
  }
  try {
    localStorage.removeItem(LAST_SELECTED_PLAN_STORAGE_KEY);
  } catch {
    /* ignore */
  }
  // Note: planRecents is intentionally kept so the UI can show recently-used
  // plan chips/labels even after logout. Only the selection keys are cleared to
  // prevent auto-selection on next login.
}
