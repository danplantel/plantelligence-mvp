import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ScanCard, ScanLine } from "../scanning-indicator";

describe("ScanLine", () => {
  it("runs the shared sweep, and stands still under reduced motion", () => {
    render(<ScanLine />);

    const line = screen.getByTestId("scan-line");
    expect(line.className).toContain("animate-logo-scan");
    expect(line.className).toContain("motion-reduce:animate-none");
    // Decorative: the caption beside it is what a screen reader announces.
    expect(line).toHaveAttribute("aria-hidden", "true");
  });
});

describe("ScanCard", () => {
  it("shows the artwork being scanned, the sweep over it and the caption", () => {
    render(
      <ScanCard
        src="data:image/png;base64,logo"
        alt="Logo being scanned"
        label="Scanning your logo…"
      />,
    );

    const image = screen.getByRole("img", { name: "Logo being scanned" });
    expect(image).toHaveAttribute("src", "data:image/png;base64,logo");
    expect(screen.getByTestId("scan-line")).toBeInTheDocument();
    expect(screen.getByText("Scanning your logo…")).toBeInTheDocument();
  });

  it("keeps the thumbnail out of the accessibility tree by default", () => {
    render(<ScanCard src="data:image/png;base64,logo" label="Scanning your logo…" />);

    // The caption is what says what is happening, so the thumbnail is decorative.
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("keeps the frame filled with a placeholder when there is no image", () => {
    render(
      <ScanCard
        label="Scanning your logo…"
        placeholder={<span data-testid="glyph" />}
      />,
    );

    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByTestId("glyph")).toBeInTheDocument();
    expect(screen.getByTestId("scan-line")).toBeInTheDocument();
  });
});
