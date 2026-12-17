import { describe, expect, it } from "vitest";

import {
  BENEFITS_GENERIC_SAVE_ERROR,
  BENEFITS_SAVE_BODY_LIMIT_BYTES,
  BENEFITS_UPLOAD_TOO_LARGE_ERROR,
  BenefitsActionError,
  benefitsActionErrorFromResponse,
  benefitsPayloadByteLength,
  benefitsTooLargeError,
  describeBenefitsActionError,
  describeBenefitsPublishError,
  describeBenefitsSaveError,
  isBenefitsPayloadTooLarge,
} from "../benefits-errors";

describe("describeBenefitsSaveError", () => {
  it("explains a 413 with a next step and reassurance", () => {
    const copy = describeBenefitsSaveError({ status: 413 });
    expect(copy).toEqual(BENEFITS_UPLOAD_TOO_LARGE_ERROR);
    expect(copy.description).toContain("largest image");
    expect(copy.description).toContain("Your changes are still here");
  });

  it("maps network failures", () => {
    expect(describeBenefitsSaveError({ networkError: new Error("down") }).title).toBe(
      "Couldn’t reach the server",
    );
    expect(describeBenefitsSaveError({ error: "Failed to fetch" }).title).toBe(
      "Couldn’t reach the server",
    );
  });

  it.each([
    [401, "Your session has expired"],
    [403, "You don’t have access to save this benefit"],
    [404, "This benefit could not be found"],
    [429, "Too many save attempts"],
    [408, "The save timed out"],
    [504, "The save timed out"],
    [500, "The server couldn’t save your benefit"],
    [503, "The server couldn’t save your benefit"],
  ])("maps HTTP %i", (status, title) => {
    expect(describeBenefitsSaveError({ status }).title).toBe(title);
  });

  it("maps a missing plan and missing required details", () => {
    expect(
      describeBenefitsSaveError({ error: "Plan ID missing. Cannot save." }).title,
    ).toBe("This benefit isn’t linked to a plan");
    expect(describeBenefitsSaveError({ error: "Required field missing" }).title).toBe(
      "Some required details are missing",
    );
  });

  it("falls back to generic copy with a next step", () => {
    expect(describeBenefitsSaveError({ error: "nope" })).toEqual(
      BENEFITS_GENERIC_SAVE_ERROR,
    );
  });
});

describe("BenefitsActionError helpers", () => {
  it("preserves structured copy", () => {
    const error = new BenefitsActionError({
      title: "Uploads are too large to save",
      description: "Replace the largest image.",
    });
    expect(describeBenefitsActionError(error)).toEqual({
      title: "Uploads are too large to save",
      description: "Replace the largest image.",
    });
  });

  it("builds structured copy from a response status", () => {
    const error = benefitsActionErrorFromResponse({ status: 413 });
    expect(error).toBeInstanceOf(BenefitsActionError);
    expect(error.title).toBe("Uploads are too large to save");
    expect(error.status).toBe(413);
  });

  it("maps thrown messages to actionable copy", () => {
    expect(describeBenefitsActionError(new Error("network")).title).toBe(
      "Couldn’t reach the server",
    );
    expect(describeBenefitsActionError(new Error("HTTP 413")).title).toBe(
      "Uploads are too large to save",
    );
    expect(
      describeBenefitsActionError(new Error("Plan ID missing")).title,
    ).toBe("This benefit isn’t linked to a plan");
    expect(describeBenefitsActionError(new Error("nope")).title).toBe(
      BENEFITS_GENERIC_SAVE_ERROR.title,
    );
  });

  it("keeps an action-specific fallback for unknown errors", () => {
    const fallback = {
      title: "Couldn’t delete the contact",
      description: "The contact is still on this plan.",
    };
    expect(describeBenefitsActionError(new Error("nope"), fallback)).toEqual(
      fallback,
    );
  });
});

describe("describeBenefitsPublishError", () => {
  it("preserves structured copy", () => {
    expect(
      describeBenefitsPublishError(
        new BenefitsActionError({
          title: "Uploads are too large to save",
          description: "Remove the largest image.",
        }),
      ),
    ).toEqual({
      title: "Uploads are too large to save",
      description: "Remove the largest image.",
    });
  });

  it("points at Confirm and Publish for network and generic failures", () => {
    expect(describeBenefitsPublishError(new Error("network"))).toMatchObject({
      title: "Couldn’t reach the server",
      description: expect.stringContaining("Confirm and Publish"),
    });
    expect(describeBenefitsPublishError(new Error("nope"))).toMatchObject({
      title: "Your benefit couldn’t be published",
      description: expect.stringContaining("Confirm and Publish"),
    });
  });

  it("maps a missing plan", () => {
    expect(
      describeBenefitsPublishError(new Error("Plan ID missing")).title,
    ).toBe("This benefit isn’t linked to a plan");
  });
});

describe("payload size guard", () => {
  it("measures byte length and flags payloads over the limit", () => {
    expect(benefitsPayloadByteLength("abc")).toBe(3);
    expect(isBenefitsPayloadTooLarge("a".repeat(BENEFITS_SAVE_BODY_LIMIT_BYTES))).toBe(
      false,
    );
    expect(
      isBenefitsPayloadTooLarge("a".repeat(BENEFITS_SAVE_BODY_LIMIT_BYTES + 1)),
    ).toBe(true);
  });

  it("returns a 413 BenefitsActionError from benefitsTooLargeError", () => {
    const error = benefitsTooLargeError();
    expect(error).toBeInstanceOf(BenefitsActionError);
    expect(error.status).toBe(413);
    expect(error.title).toBe(BENEFITS_UPLOAD_TOO_LARGE_ERROR.title);
  });
});
