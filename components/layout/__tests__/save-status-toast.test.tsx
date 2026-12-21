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

  it("puts the call-to-action button on a warning and runs the latest handler", () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = render(
      <SaveStatusToast
        status="paused"
        label="Add the Portal Header Login URL to save"
        action={{ label: "Open Preview", onClick: first }}
      />,
    );

    const options = mocks.warning.mock.calls.at(-1)?.[1];
    expect(options.action.label).toBe("Open Preview");

    // The effect only re-runs on a status/label change, so the button must call
    // the latest handler rather than the one captured with the toast.
    rerender(
      <SaveStatusToast
        status="paused"
        label="Add the Portal Header Login URL to save"
        action={{ label: "Open Preview", onClick: second }}
      />,
    );
    options.action.onClick();

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("puts the call-to-action button on an error toast too", () => {
    render(
      <SaveStatusToast
        status="error"
        label="Login URL is required"
        action={{ label: "Open Preview", onClick: vi.fn() }}
      />,
    );

    expect(mocks.error).toHaveBeenCalledWith(
      "Login URL is required",
      expect.objectContaining({
        id: SAVE_STATUS_TOAST_ID,
        action: expect.objectContaining({ label: "Open Preview" }),
      }),
    );
  });

  it("leaves the action off progress and saved toasts", () => {
    const { rerender } = render(
      <SaveStatusToast
        status="saving"
        label="Saving…"
        action={{ label: "Open Preview", onClick: vi.fn() }}
      />,
    );

    expect(mocks.loading).toHaveBeenCalledWith("Saving…", {
      id: SAVE_STATUS_TOAST_ID,
      duration: Infinity,
    });

    rerender(
      <SaveStatusToast
        status="saved"
        label="All changes saved"
        action={{ label: "Open Preview", onClick: vi.fn() }}
      />,
    );

    expect(mocks.success).toHaveBeenCalledWith("All changes saved", {
      id: SAVE_STATUS_TOAST_ID,
      duration: SAVED_TOAST_DURATION_MS,
    });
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

  it("clears the previous warning's button and description when the toast moves on", () => {
    const { rerender } = render(
      <SaveStatusToast
        status="paused"
        label="Add the Portal Header Login URL to save"
        title="Open the Preview tab's Editing Panel and add the Login URL."
        action={{ label: "Open Preview", onClick: vi.fn() }}
      />,
    );

    const pausedOptions = mocks.warning.mock.calls.at(-1)?.[1];
    expect(pausedOptions.action).toEqual(
      expect.objectContaining({ label: "Open Preview" }),
    );

    // The hold resolved. Sonner MERGES options into the toast still on screen
    // under the same id, so every key has to be written out — otherwise the
    // "Saving…" / "Saved" toast kept the button wired to a hold that is gone.
    rerender(
      <SaveStatusToast
        status="saving"
        label="Saving…"
        action={{ label: "Open Preview", onClick: vi.fn() }}
      />,
    );

    const savingOptions = mocks.loading.mock.calls.at(-1)?.[1];
    expect(savingOptions).toEqual(
      expect.objectContaining({
        id: SAVE_STATUS_TOAST_ID,
        duration: Infinity,
        description: undefined,
        action: undefined,
        className: undefined,
        style: undefined,
        classNames: undefined,
      }),
    );
    // The keys must be PRESENT with an undefined value — omitting them is what
    // lets Sonner keep the old one.
    expect(Object.keys(savingOptions)).toEqual(
      expect.arrayContaining([
        "description",
        "action",
        "className",
        "style",
        "classNames",
      ]),
    );
  });

  it("keeps an actionable warning on one line with a themed pill button", () => {
    render(
      <SaveStatusToast
        status="paused"
        label="Add the Portal Header Login URL to save"
        action={{ label: "Open Preview", onClick: vi.fn() }}
      />,
    );

    const options = mocks.warning.mock.calls.at(-1)?.[1];
    // The title must not wrap, and the toast grows leftward from the toaster's
    // right edge so the wider card stays on screen.
    expect(options.className).toContain(
      "[&_[data-title]]:whitespace-nowrap",
    );
    expect(options.style).toEqual(
      expect.objectContaining({
        width: "max-content",
        left: "auto",
        right: 0,
      }),
    );
    // A quiet amber pill rather than the global primary block.
    expect(options.classNames.actionButton).toContain("!rounded-full");
    expect(options.classNames.actionButton).toContain("!text-orange-700");
    expect(options.classNames.actionButton).not.toContain("bg-primary");
  });

  it("paints an error toast's button in the error accent", () => {
    render(
      <SaveStatusToast
        status="error"
        label="Login URL is required"
        action={{ label: "Open Preview", onClick: vi.fn() }}
      />,
    );

    const options = mocks.error.mock.calls.at(-1)?.[1];
    expect(options.classNames.actionButton).toContain("!rounded-full");
    expect(options.classNames.actionButton).toContain("!text-red-700");
  });

  it("leaves the one-line treatment off a warning with no button", () => {
    render(
      <SaveStatusToast
        status="paused"
        label="Add a company name to save a draft"
      />,
    );

    const options = mocks.warning.mock.calls.at(-1)?.[1];
    expect(options.className).toBeUndefined();
    expect(options.style).toBeUndefined();
    expect(options.classNames).toBeUndefined();
  });

  it("dismisses its toast when the page unmounts", () => {
    const view = render(
      <SaveStatusToast status="saving" label="Saving…" />,
    );

    view.unmount();

    expect(mocks.dismiss).toHaveBeenCalledWith(SAVE_STATUS_TOAST_ID);
  });
});
