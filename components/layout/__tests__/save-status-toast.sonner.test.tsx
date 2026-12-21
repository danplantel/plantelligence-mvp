import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Toaster, toast } from "sonner";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SaveStatusToast } from "../save-status-toast";

/**
 * `SaveStatusToast` against the REAL Sonner store and `<Toaster />`.
 *
 * The engine MERGES options into a toast that is already on screen under the
 * same id, so these tests pin the two things a unit test of the toast options
 * cannot: which handler a rendered button actually calls, and that a button
 * belonging to a resolved hold disappears from the toast that replaced it.
 */

/** Let Sonner's deferred (setTimeout + flushSync) updates settle. */
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

describe("SaveStatusToast with the real Sonner engine", () => {
  afterEach(async () => {
    toast.dismiss();
    await settle();
  });

  it("runs the latest handler after the hold reason changes", async () => {
    const branding = vi.fn();
    const preview = vi.fn();

    const view = render(
      <>
        <Toaster />
        <SaveStatusToast
          status="paused"
          label="Add your Glance Card image and body text to save"
          action={{ label: "Open Branding", onClick: branding }}
        />
      </>,
    );

    expect(
      await screen.findByRole("button", { name: "Open Branding" }),
    ).toBeInTheDocument();

    // The hold reason moves from the Glance Card to the Portal Header Login URL.
    view.rerender(
      <>
        <Toaster />
        <SaveStatusToast
          status="paused"
          label="Add the Portal Header Login URL to save"
          action={{ label: "Open Preview", onClick: preview }}
        />
      </>,
    );

    const button = await screen.findByRole("button", { name: "Open Preview" });
    act(() => {
      fireEvent.click(button);
    });

    expect(branding).not.toHaveBeenCalled();
    expect(preview).toHaveBeenCalledTimes(1);
  });

  it("removes the button once the hold resolves", async () => {
    const preview = vi.fn();

    const view = render(
      <>
        <Toaster />
        <SaveStatusToast
          status="paused"
          label="Add the Portal Header Login URL to save"
          action={{ label: "Open Preview", onClick: preview }}
        />
      </>,
    );

    expect(
      await screen.findByRole("button", { name: "Open Preview" }),
    ).toBeInTheDocument();

    // The advisor fixed it; the in-place toast becomes the save progress. The
    // merged toast must NOT keep a button wired to a hold that no longer exists.
    view.rerender(
      <>
        <Toaster />
        <SaveStatusToast status="saving" label="Saving…" />
      </>,
    );

    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Open Preview" }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByText("Saving…")).toBeInTheDocument();

    // And once it lands, the confirmation carries no button either.
    view.rerender(
      <>
        <Toaster />
        <SaveStatusToast status="saved" label="All changes saved" />
      </>,
    );

    await settle();
    expect(screen.queryByRole("button", { name: "Open Preview" })).toBeNull();
  });
});
