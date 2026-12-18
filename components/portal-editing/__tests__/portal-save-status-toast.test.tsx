import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  SAVED_TOAST_DURATION_MS,
  SAVE_STATUS_TOAST_ID,
} from "@/components/layout/save-status-toast";
import { PortalSaveStatusToast } from "@/components/portal-editing/portal-save-status-toast";

/**
 * The Portal Edit Panels' autosave status, reported as the same in-place
 * Sonner toast the Create/Edit Plan and Benefit flows use.
 *
 * The panel header chip and the footer status sentence are gone; one toast
 * moves through Saving automatically… → Saving… → All changes saved, and a
 * failure stays on screen with the server's reason until resolved.
 */

const mocks = vi.hoisted(() => ({
  editing: null as
    | {
        saveState: "idle" | "saving" | "saved" | "error";
        isDirty: boolean;
        saveError: string | null;
      }
    | null,
  loading: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  dismiss: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: {
    loading: mocks.loading,
    success: mocks.success,
    error: mocks.error,
    warning: mocks.warning,
    dismiss: mocks.dismiss,
  },
}));

vi.mock("@/components/portal-editing/portal-editing-provider", () => ({
  useOptionalPortalEditing: () => mocks.editing,
}));

function editing(
  saveState: "idle" | "saving" | "saved" | "error",
  isDirty = false,
  saveError: string | null = null,
) {
  mocks.editing = { saveState, isDirty, saveError };
}

describe("PortalSaveStatusToast", () => {
  beforeEach(() => {
    mocks.editing = null;
    mocks.loading.mockReset();
    mocks.success.mockReset();
    mocks.error.mockReset();
    mocks.warning.mockReset();
    mocks.dismiss.mockReset();
  });

  it("stays quiet when a panel opens already saved", () => {
    editing("idle");

    render(<PortalSaveStatusToast />);

    expect(mocks.success).not.toHaveBeenCalled();
    expect(mocks.loading).not.toHaveBeenCalled();
    expect(mocks.error).not.toHaveBeenCalled();
    expect(mocks.warning).not.toHaveBeenCalled();
  });

  it("renders nothing outside a portal editing provider", () => {
    const { container } = render(<PortalSaveStatusToast />);

    expect(container).toBeEmptyDOMElement();
  });

  it("waits on a dirty draft in the same persistent toast", () => {
    editing("idle");
    const view = render(<PortalSaveStatusToast />);

    editing("idle", true);
    view.rerender(<PortalSaveStatusToast />);

    expect(mocks.loading).toHaveBeenCalledWith("Saving automatically…", {
      id: SAVE_STATUS_TOAST_ID,
      duration: Infinity,
    });
  });

  it("reports the write in flight, then confirms it once", () => {
    editing("idle");
    const view = render(<PortalSaveStatusToast />);

    editing("saving", true);
    view.rerender(<PortalSaveStatusToast />);

    expect(mocks.loading).toHaveBeenCalledWith("Saving…", {
      id: SAVE_STATUS_TOAST_ID,
      duration: Infinity,
    });

    editing("saved");
    view.rerender(<PortalSaveStatusToast />);

    expect(mocks.success).toHaveBeenCalledWith("All changes saved", {
      id: SAVE_STATUS_TOAST_ID,
      duration: SAVED_TOAST_DURATION_MS,
    });
  });

  it("keeps a failure on screen with the server's reason", () => {
    editing("idle");
    const view = render(<PortalSaveStatusToast />);

    editing("error", true, "Could not save this page.");
    view.rerender(<PortalSaveStatusToast />);

    expect(mocks.error).toHaveBeenCalledWith(
      "Couldn’t save — your changes are kept",
      {
        id: SAVE_STATUS_TOAST_ID,
        description: "Could not save this page.",
        duration: Infinity,
      },
    );
  });

  it("dismisses its toast when the panel host unmounts", () => {
    editing("saving", true);
    const view = render(<PortalSaveStatusToast />);

    view.unmount();

    expect(mocks.dismiss).toHaveBeenCalledWith(SAVE_STATUS_TOAST_ID);
  });
});
