import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  beginBenefitsSave,
  failBenefitsSave,
  finishBenefitsSave,
  getBenefitsSaveSnapshot,
  resetBenefitsSave,
  subscribeToBenefitsSave,
} from "../benefits-save-status";

describe("benefits save status", () => {
  beforeEach(() => {
    resetBenefitsSave();
  });

  it("rests at idle", () => {
    expect(getBenefitsSaveSnapshot()).toEqual({ status: "idle", error: null });
  });

  it("moves through saving to saved", () => {
    beginBenefitsSave();
    expect(getBenefitsSaveSnapshot()).toEqual({
      status: "saving",
      error: null,
    });

    finishBenefitsSave();
    expect(getBenefitsSaveSnapshot()).toEqual({ status: "saved", error: null });
  });

  it("keeps the failure reason until the next attempt", () => {
    beginBenefitsSave();
    failBenefitsSave("Could not save this benefit.");

    expect(getBenefitsSaveSnapshot()).toEqual({
      status: "error",
      error: "Could not save this benefit.",
    });

    beginBenefitsSave();
    expect(getBenefitsSaveSnapshot()).toEqual({
      status: "saving",
      error: null,
    });
  });

  it("notifies subscribers on every change and stops after unsubscribe", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToBenefitsSave(listener);

    beginBenefitsSave();
    finishBenefitsSave();
    unsubscribe();
    resetBenefitsSave();

    expect(listener).toHaveBeenCalledTimes(2);
    expect(getBenefitsSaveSnapshot()).toEqual({ status: "idle", error: null });
  });
});
