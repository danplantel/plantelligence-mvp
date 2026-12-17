import { describe, expect, it } from "vitest";

import {
  WIZARD_GENERIC_SAVE_ERROR,
  WIZARD_SAVE_BODY_LIMIT_BYTES,
  WIZARD_UPLOAD_TOO_LARGE_ERROR,
  WizardActionError,
  describeWizardActionError,
  describeWizardPublishError,
  describeWizardSaveError,
  isWizardPayloadTooLarge,
  wizardPayloadByteLength,
} from "@/lib/new-client-wizard-errors";

describe("new-client wizard error copy", () => {
  it("turns a 413 into an actionable upload-size message", () => {
    const copy = describeWizardSaveError({ status: 413 });
    expect(copy).toEqual(WIZARD_UPLOAD_TOO_LARGE_ERROR);
    expect(copy.title).toMatch(/upload.*too large/i);
    expect(copy.description).toMatch(/hero banner image/i);
    expect(copy.description).toMatch(/your changes are still here/i);
  });

  it("maps network, auth, permission, not-found, rate-limit and server failures", () => {
    expect(describeWizardSaveError({ networkError: new Error("offline") }).title)
      .toBe("Couldn’t reach the server");
    expect(describeWizardSaveError({ status: 401 }).title).toBe(
      "Your session has expired",
    );
    expect(describeWizardSaveError({ status: 403 }).title).toBe(
      "You don’t have access to save this plan",
    );
    expect(describeWizardSaveError({ status: 404 }).title).toBe(
      "This draft could not be found",
    );
    expect(describeWizardSaveError({ status: 429 }).title).toBe(
      "Too many save attempts",
    );
    expect(describeWizardSaveError({ status: 504 }).title).toBe(
      "The save timed out",
    );
    expect(describeWizardSaveError({ status: 500 }).title).toBe(
      "The server couldn’t save your draft",
    );
  });

  it("never echoes raw API text in its fallback copy", () => {
    const copy = describeWizardSaveError({
      status: 200,
      error: "quota exceeded",
      details: "P2034 deadlock",
    });
    expect(copy).toEqual(WIZARD_GENERIC_SAVE_ERROR);
    expect(copy.description).not.toMatch(/quota|P2034/i);
  });

  it("maps a thrown action error and keeps its friendly title", () => {
    const actionError = new WizardActionError({
      title: "Uploads are too large to save",
      description: "Use a smaller image.",
    });
    expect(describeWizardActionError(actionError)).toEqual({
      title: "Uploads are too large to save",
      description: "Use a smaller image.",
    });
    expect(describeWizardActionError(new Error("Failed to fetch"))).toEqual(
      expect.objectContaining({ title: "Couldn’t reach the server" }),
    );
  });

  it("gives publish failures their own complete-setup guidance", () => {
    expect(
      describeWizardPublishError(new Error("missing documents")).title,
    ).toBe("Some required steps aren’t complete");
    expect(
      describeWizardPublishError(new Error("missing documents")).description,
    ).toMatch(/Complete Setup again/i);
    expect(describeWizardPublishError(new Error("boom")).title).toBe(
      "Your plan couldn’t be published",
    );
  });

  it("detects payloads that would trip the platform body limit", () => {
    const atLimit = "a".repeat(WIZARD_SAVE_BODY_LIMIT_BYTES);
    expect(wizardPayloadByteLength(atLimit)).toBe(WIZARD_SAVE_BODY_LIMIT_BYTES);
    expect(isWizardPayloadTooLarge(atLimit)).toBe(false);
    expect(isWizardPayloadTooLarge(`${atLimit}a`)).toBe(true);
  });
});
