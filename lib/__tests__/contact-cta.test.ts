import { describe, expect, it } from "vitest";

import {
  initialCtaOptions,
  normalizeContactCtaOptions,
  toStoredCtaTypes,
} from "@/lib/contact-cta";

/**
 * What a contact editor starts with.
 *
 * Ticking "Add a call to action button" used to reveal "Schedule Appt." already
 * selected, because the editors defaulted the selection to `["schedule"]`. The
 * picker must instead start empty and let the advisor choose.
 */
describe("initialCtaOptions", () => {
  it("starts with nothing for a new contact", () => {
    expect(initialCtaOptions({})).toEqual([]);
    expect(initialCtaOptions(undefined)).toEqual([]);
    expect(initialCtaOptions({ enableContactButton: true })).toEqual([]);
  });

  it("restores a saved selection in the advisor's order", () => {
    expect(initialCtaOptions({ ctaTypes: ["email", "schedule"] })).toEqual([
      "email",
      "schedule",
    ]);
  });

  it("reads the legacy single value", () => {
    expect(initialCtaOptions({ ctaType: "call" })).toEqual(["call"]);
  });

  it("prefers the array over the legacy value when both are present", () => {
    expect(initialCtaOptions({ ctaTypes: [], ctaType: "schedule" })).toEqual([]);
  });

  it("drops unknown actions and keeps at most two", () => {
    expect(
      initialCtaOptions({ ctaTypes: ["email", "sms", "call", "contact"] }),
    ).toEqual(["email", "call"]);
  });
});

describe("contact CTA normalisation", () => {
  it("maps editor choices to the stored values", () => {
    expect(toStoredCtaTypes(["schedule", "contact"])).toEqual([
      "calendar",
      "url",
    ]);
  });

  it("accepts a single legacy value", () => {
    expect(normalizeContactCtaOptions("email")).toEqual(["email"]);
  });
});
