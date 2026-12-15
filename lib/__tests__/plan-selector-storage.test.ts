import { beforeEach, describe, expect, it } from "vitest";

import {
  clearAllPlanSelections,
  getLastPlanId,
  getRecentPlanIds,
  getSelectedPlanId,
  LAST_SELECTED_PLAN_STORAGE_KEY,
  lastPlanStorageKey,
  persistPlanSelection,
  PLAN_RECENTS_STORAGE_KEY,
  resolveStickyPlanId,
  setLastPlanId,
  touchRecentPlan,
} from "@/lib/plan-selector-storage";

describe("plan-selector-storage", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("shares the latest selection across every module while keeping module history", () => {
    persistPlanSelection("benefits", "plan-benefits");
    persistPlanSelection("documents", "plan-documents");

    expect(getSelectedPlanId()).toBe("plan-documents");
    expect(getLastPlanId("benefits")).toBe("plan-documents");
    expect(getLastPlanId("documents")).toBe("plan-documents");
    expect(window.localStorage.getItem(lastPlanStorageKey("benefits"))).toBe(
      "plan-benefits",
    );
    expect(window.localStorage.getItem(lastPlanStorageKey("documents"))).toBe(
      "plan-documents",
    );
  });

  it("falls back to a module's own key when no shared selection exists", () => {
    setLastPlanId("documents", "plan-documents");

    expect(getSelectedPlanId()).toBeNull();
    expect(getLastPlanId("documents")).toBe("plan-documents");
    expect(getLastPlanId("benefits")).toBeNull();
  });

  it("moves a plan to the front of the global MRU and de-duplicates it", () => {
    touchRecentPlan("plan-1");
    touchRecentPlan("plan-2");
    touchRecentPlan("plan-1");

    expect(getRecentPlanIds()).toEqual(["plan-1", "plan-2"]);
  });

  it("caps the MRU at five ids", () => {
    for (const id of ["a", "b", "c", "d", "e", "f"]) {
      touchRecentPlan(id);
    }

    expect(getRecentPlanIds()).toEqual(["f", "e", "d", "c", "b"]);
  });

  it("ignores corrupt recents JSON and non-string entries", () => {
    window.localStorage.setItem(PLAN_RECENTS_STORAGE_KEY, "{not json");
    expect(getRecentPlanIds()).toEqual([]);

    window.localStorage.setItem(
      PLAN_RECENTS_STORAGE_KEY,
      JSON.stringify(["plan-1", null, 7, "", "plan-2"]),
    );
    expect(getRecentPlanIds()).toEqual(["plan-1", "plan-2"]);
  });

  it("never writes an empty plan id", () => {
    setLastPlanId("benefits", "");
    touchRecentPlan("");

    expect(getLastPlanId("benefits")).toBeNull();
    expect(getSelectedPlanId()).toBeNull();
    expect(getRecentPlanIds()).toEqual([]);
  });

  it("resolves a sticky plan from URL, then the shared selection, then module memory, then the first plan", () => {
    setLastPlanId("benefits", "plan-module");
    const plans = [
      { id: "plan-1" },
      { id: "plan-2" },
      { id: "plan-module" },
      { id: "plan-shared" },
    ];

    expect(resolveStickyPlanId(plans, "benefits", "plan-2")).toBe("plan-2");
    expect(resolveStickyPlanId(plans, "benefits", "missing")).toBe(
      "plan-module",
    );

    persistPlanSelection("documents", "plan-shared");
    expect(resolveStickyPlanId(plans, "benefits", null)).toBe("plan-shared");

    window.localStorage.setItem(LAST_SELECTED_PLAN_STORAGE_KEY, "missing");
    expect(resolveStickyPlanId(plans, "benefits", null)).toBe("plan-module");

    window.localStorage.removeItem(lastPlanStorageKey("benefits"));
    expect(
      resolveStickyPlanId([{ id: "plan-1" }, { id: "plan-2" }], "benefits", null),
    ).toBe("plan-1");
    expect(resolveStickyPlanId([], "benefits", "plan-1")).toBeNull();
  });

  it("clears the shared and per-module selections but keeps recents", () => {
    persistPlanSelection("benefits", "plan-1");
    persistPlanSelection("marketing", "plan-2");

    clearAllPlanSelections();

    expect(getSelectedPlanId()).toBeNull();
    expect(getLastPlanId("benefits")).toBeNull();
    expect(getLastPlanId("marketing")).toBeNull();
    expect(getRecentPlanIds()).toEqual(["plan-2", "plan-1"]);
  });
});
