import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SaveStatusBadge, type SaveStatus } from "../save-status-badge";

function renderBadge(status: SaveStatus, label: string = status) {
  return render(<SaveStatusBadge status={status} label={label} />);
}

describe("SaveStatusBadge", () => {
  it("announces the label as a status and shows the full text as a tooltip", () => {
    renderBadge("saved", "All changes saved");

    const badge = screen.getByRole("status");
    expect(badge).toHaveTextContent("All changes saved");
    expect(badge).toHaveAttribute("title", "All changes saved");
    expect(badge).toHaveAttribute("aria-live", "polite");
  });

  it("turns green once the server holds the draft", () => {
    renderBadge("saved");

    expect(screen.getByRole("status").className).toContain("emerald");
  });

  it("uses the accent colour while a write is in flight and spins its icon", () => {
    const { container } = renderBadge("saving", "Saving…");

    const badge = screen.getByRole("status");
    expect(badge.className).toContain("#23919c");
    expect(container.querySelector("svg.animate-spin")).not.toBeNull();
  });

  it("pulses a dot, not a spinner, while the draft is merely dirty", () => {
    const { container } = renderBadge("pending", "Saving automatically…");

    const badge = screen.getByRole("status");
    expect(badge.className).toContain("amber");
    expect(container.querySelector("span.animate-pulse")).not.toBeNull();
    expect(container.querySelector("svg.animate-spin")).toBeNull();
  });

  it("turns red when the last write failed", () => {
    renderBadge("error", "Couldn’t save — your changes are kept");

    expect(screen.getByRole("status").className).toContain("red");
  });

  it("uses amber when the autosave is deliberately paused and says why", () => {
    renderBadge("paused", "Complete the required fields to save");

    const badge = screen.getByRole("status");
    expect(badge.className).toContain("amber");
    expect(badge).toHaveTextContent("Complete the required fields to save");
  });

  it("keeps a generic visible label while a longer title explains it", () => {
    render(
      <SaveStatusBadge
        status="paused"
        label="Not saved yet"
        title="Add a company name to save a draft"
      />,
    );

    const badge = screen.getByRole("status");
    expect(badge).toHaveTextContent("Not saved yet");
    expect(badge).toHaveAttribute(
      "title",
      "Add a company name to save a draft",
    );
  });

  it("appends a caller className so a surface can adjust the width", () => {
    render(
      <SaveStatusBadge status="saved" label="Saved" className="w-[200px]" />,
    );

    expect(screen.getByRole("status").className).toContain("w-[200px]");
  });
});
