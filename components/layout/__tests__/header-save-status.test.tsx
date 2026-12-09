import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  HeaderSaveStatus,
  SAVED_CONFIRMATION_MS,
} from "../header-save-status";

describe("HeaderSaveStatus", () => {
  beforeEach(() => {
    const portal = document.createElement("div");
    portal.id = "header-save-status-portal";
    document.body.appendChild(portal);
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    document.getElementById("header-save-status-portal")?.remove();
  });

  it("stays quiet when a page opens already saved", () => {
    render(<HeaderSaveStatus status="saved" label="All changes saved" />);

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(document.getElementById("header-save-status-portal")).toBeEmptyDOMElement();
  });

  it("confirms a save, then clears itself after ten seconds", () => {
    const { rerender } = render(
      <HeaderSaveStatus status="saving" label="Saving…" />,
    );

    expect(screen.getByRole("status")).toHaveTextContent("Saving…");

    rerender(<HeaderSaveStatus status="saved" label="All changes saved" />);

    const badge = screen.getByRole("status");
    expect(badge).toHaveTextContent("All changes saved");
    expect(
      document.getElementById("header-save-status-portal"),
    ).toContainElement(badge);

    act(() => {
      vi.advanceTimersByTime(SAVED_CONFIRMATION_MS);
    });

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("does not restart the window while the status simply stays saved", () => {
    const { rerender } = render(
      <HeaderSaveStatus status="pending" label="Unsaved changes" />,
    );
    rerender(<HeaderSaveStatus status="saved" label="All changes saved" />);

    act(() => {
      vi.advanceTimersByTime(SAVED_CONFIRMATION_MS - 1000);
    });
    rerender(<HeaderSaveStatus status="saved" label="All changes saved" />);
    expect(screen.getByRole("status")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("keeps a failure on screen instead of timing it out", () => {
    render(
      <HeaderSaveStatus
        status="error"
        label="Couldn’t save — your changes are kept"
      />,
    );

    act(() => {
      vi.advanceTimersByTime(SAVED_CONFIRMATION_MS * 2);
    });

    expect(screen.getByRole("status")).toHaveTextContent("Couldn’t save");
  });

  it("carries the generic-label tooltip through", () => {
    render(
      <HeaderSaveStatus
        status="paused"
        label="Not saved yet"
        title="Add a company name to save a draft"
      />,
    );

    expect(screen.getByRole("status")).toHaveAttribute(
      "title",
      "Add a company name to save a draft",
    );
  });

  it("re-arms the confirmation when a new local write lands", () => {
    const { rerender } = render(
      <HeaderSaveStatus
        status="saved"
        label="Draft saved on this device"
        confirmationKey={{ write: 1 }}
      />,
    );

    // Opening an already-saved page is not a write.
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    rerender(
      <HeaderSaveStatus
        status="saved"
        label="Draft saved on this device"
        confirmationKey={{ write: 2 }}
      />,
    );

    expect(screen.getByRole("status")).toHaveTextContent(
      "Draft saved on this device",
    );
  });

  it("renders nothing when the dashboard header is absent", () => {
    document.getElementById("header-save-status-portal")?.remove();

    const { container } = render(
      <HeaderSaveStatus status="saving" label="Saving…" />,
    );

    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});
