import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  SAVED_TOAST_DURATION_MS,
  SAVE_STATUS_TOAST_ID,
  SaveStatusToast,
} from "../save-status-toast";

const mocks = vi.hoisted(() => ({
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

describe("SaveStatusToast", () => {
  beforeEach(() => {
    mocks.loading.mockReset();
    mocks.success.mockReset();
    mocks.error.mockReset();
    mocks.warning.mockReset();
    mocks.dismiss.mockReset();
  });

  it("stays quiet when a page opens already saved", () => {
    render(<SaveStatusToast status="saved" label="All changes saved" />);

    expect(mocks.success).not.toHaveBeenCalled();
    expect(mocks.loading).not.toHaveBeenCalled();
    expect(mocks.error).not.toHaveBeenCalled();
    expect(mocks.warning).not.toHaveBeenCalled();
  });

  it("shows saving progress and replaces it with a short saved confirmation", () => {
    const { rerender } = render(
      <SaveStatusToast status="saving" label="Saving…" />,
    );

    expect(mocks.loading).toHaveBeenCalledWith("Saving…", {
      id: SAVE_STATUS_TOAST_ID,
      duration: Infinity,
    });

    rerender(<SaveStatusToast status="saved" label="All changes saved" />);

    expect(mocks.success).toHaveBeenCalledWith("All changes saved", {
      id: SAVE_STATUS_TOAST_ID,
      duration: SAVED_TOAST_DURATION_MS,
    });
  });

  it("does not re-announce saved while the state simply stays saved", () => {
    const { rerender } = render(
      <SaveStatusToast status="pending" label="Unsaved changes" />,
    );
    rerender(<SaveStatusToast status="saved" label="All changes saved" />);

    expect(mocks.success).toHaveBeenCalledTimes(1);

    rerender(<SaveStatusToast status="saved" label="All changes saved" />);
    rerender(<SaveStatusToast status="saved" label="All changes saved" />);

    expect(mocks.success).toHaveBeenCalledTimes(1);
  });

  it("keeps errors and paused states visible with their longer reason", () => {
    const { rerender } = render(
      <SaveStatusToast
        status="error"
        label="Couldn’t save — your changes are kept"
      />,
    );

    expect(mocks.error).toHaveBeenCalledWith(
      "Couldn’t save — your changes are kept",
      { id: SAVE_STATUS_TOAST_ID, duration: Infinity },
    );

    rerender(
      <SaveStatusToast
        status="paused"
        label="Not saved yet"
        title="Add a company name to save a draft"
      />,
    );

    expect(mocks.warning).toHaveBeenCalledWith("Not saved yet", {
      id: SAVE_STATUS_TOAST_ID,
      description: "Add a company name to save a draft",
      duration: Infinity,
    });
  });

  it("omits the description when the title matches the label", () => {
    render(
      <SaveStatusToast
        status="paused"
        label="Complete the required fields to save"
        title="Complete the required fields to save"
      />,
    );

    expect(mocks.warning).toHaveBeenCalledWith(
      "Complete the required fields to save",
      { id: SAVE_STATUS_TOAST_ID, duration: Infinity },
    );
  });

  it("re-arms the confirmation when a new local write lands", () => {
    const { rerender } = render(
      <SaveStatusToast
        status="saved"
        label="Draft saved on this device"
        confirmationKey={{ write: 1 }}
      />,
    );

    expect(mocks.success).not.toHaveBeenCalled();

    rerender(
      <SaveStatusToast
        status="saved"
        label="Draft saved on this device"
        confirmationKey={{ write: 2 }}
      />,
    );

    expect(mocks.success).toHaveBeenCalledWith("Draft saved on this device", {
      id: SAVE_STATUS_TOAST_ID,
      duration: SAVED_TOAST_DURATION_MS,
    });
  });

  it("dismisses its toast when the page unmounts", () => {
    const view = render(
      <SaveStatusToast status="saving" label="Saving…" />,
    );

    view.unmount();

    expect(mocks.dismiss).toHaveBeenCalledWith(SAVE_STATUS_TOAST_ID);
  });
});
