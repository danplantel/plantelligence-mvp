import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { TeamStatusBadge } from "@/components/pages/settings/team-members-section";

/**
 * People & Access → the Team cards' status badge: Active wears an accent-blue
 * tick, Invited a yellow clock.
 */
describe("TeamStatusBadge", () => {
  it("shows Active with a tick in accent-blue", () => {
    render(<TeamStatusBadge status="active" />);

    expect(screen.getByText("Active")).toBeInTheDocument();
    expect(screen.getByTestId("team-status-badge").className).toContain(
      "text-accent-blue",
    );
    // An SVG's `className` is an SVGAnimatedString, so read the attribute.
    expect(
      screen.getByTestId("team-status-icon").getAttribute("class"),
    ).toContain("text-accent-blue");
  });

  it("shows Invited with a clock in yellow", () => {
    render(<TeamStatusBadge status="invited" />);

    expect(screen.getByText("Invited")).toBeInTheDocument();
    expect(screen.getByTestId("team-status-badge").className).toContain(
      "text-yellow-600",
    );
    expect(
      screen.getByTestId("team-status-icon").getAttribute("class"),
    ).toContain("text-yellow-500");
  });

  it("keeps a Contact on the plain badge — no status icon", () => {
    render(<TeamStatusBadge status="contact" />);

    expect(screen.getByText("Contact")).toBeInTheDocument();
    expect(screen.queryByTestId("team-status-icon")).not.toBeInTheDocument();
  });
});
