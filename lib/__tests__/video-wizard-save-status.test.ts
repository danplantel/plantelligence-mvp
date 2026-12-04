import { describe, expect, it } from "vitest";

import {
  describeVideoWizardSaveStatus,
  VIDEO_DRAFT_STORAGE_TITLE,
} from "../video-wizard-save-status";

describe("describeVideoWizardSaveStatus", () => {
  it("rests at All changes saved before the advisor starts", () => {
    expect(
      describeVideoWizardSaveStatus({
        isCompleting: false,
        hasDraftContent: false,
      }),
    ).toEqual({ status: "saved", label: "All changes saved" });
  });

  it("names the local draft instead of claiming the plan has the video", () => {
    expect(
      describeVideoWizardSaveStatus({
        isCompleting: false,
        hasDraftContent: true,
      }),
    ).toEqual({
      status: "saved",
      label: "Draft saved on this device",
      title: VIDEO_DRAFT_STORAGE_TITLE,
    });
  });

  it("says Saving while the wizard finishes", () => {
    expect(
      describeVideoWizardSaveStatus({
        isCompleting: true,
        hasDraftContent: true,
      }),
    ).toMatchObject({ status: "saving", label: "Saving…" });
  });

  it("keeps Saving on screen even with no draft content left", () => {
    expect(
      describeVideoWizardSaveStatus({
        isCompleting: true,
        hasDraftContent: false,
      }),
    ).toMatchObject({ status: "saving" });
  });
});
