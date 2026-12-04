import { describe, expect, it } from "vitest";

import { describePortalSaveStatus } from "../portal-save-status";

describe("describePortalSaveStatus", () => {
  it("rests at All changes saved when nothing is in flight", () => {
    expect(
      describePortalSaveStatus({ saveState: "idle", isDirty: false }),
    ).toEqual({ status: "saved", label: "All changes saved" });
  });

  it("says Saving while the panel's write is in flight", () => {
    expect(
      describePortalSaveStatus({ saveState: "saving", isDirty: true }),
    ).toEqual({ status: "saving", label: "Saving…" });
  });

  it("also reports the hub-visibility switch's own write", () => {
    expect(
      describePortalSaveStatus({
        saveState: "idle",
        isDirty: false,
        publishing: true,
      }),
    ).toEqual({ status: "saving", label: "Saving…" });
  });

  it("waits on a dirty draft before the debounce fires", () => {
    expect(
      describePortalSaveStatus({ saveState: "idle", isDirty: true }),
    ).toEqual({ status: "pending", label: "Saving automatically…" });
  });

  it("keeps a failure on screen with the server's reason", () => {
    expect(
      describePortalSaveStatus({
        saveState: "error",
        isDirty: true,
        saveError: "Could not save this page.",
      }),
    ).toEqual({
      status: "error",
      label: "Couldn’t save — your changes are kept",
      title: "Could not save this page.",
    });
  });

  it("shows a failure after the draft has been cleared, too", () => {
    expect(
      describePortalSaveStatus({
        saveState: "error",
        isDirty: false,
        saveError: null,
      }),
    ).toMatchObject({ status: "error", title: undefined });
  });
});
