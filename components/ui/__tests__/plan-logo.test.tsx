import React from "react";

import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The plan logo tile in the Plans tables.
 *
 * Pixel analysis is mocked — it has its own unit tests in
 * `lib/__tests__/logo-contrast.test.ts` — so these assertions are about what the
 * tile draws for each tone: the plate that keeps white artwork visible on the
 * white light-mode dashboard, its mirror in dark mode, and nothing at all when
 * the artwork is ambiguous.
 */

const mocks = vi.hoisted(() => ({
  analyseLogoArtwork: vi.fn(),
}));

vi.mock("@/lib/logo-contrast", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/logo-contrast")>();
  return { ...actual, analyseLogoArtwork: mocks.analyseLogoArtwork };
});

vi.mock("@/components/ui/branding-image", () => ({
  BrandingImage: ({ src, alt }: { src: string; alt: string }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} />
  ),
}));

import { PlanLogo } from "@/components/ui/plan-logo";

function tile() {
  return screen.getByTestId("plan-logo");
}

describe("PlanLogo", () => {
  beforeEach(() => {
    mocks.analyseLogoArtwork.mockReset();
    mocks.analyseLogoArtwork.mockResolvedValue("unknown");
  });

  it("puts a dark plate behind light artwork so light mode can see it", async () => {
    mocks.analyseLogoArtwork.mockResolvedValue("light");

    render(<PlanLogo src="https://cdn.test/melles.png" alt="Melles Cleaning" />);

    await waitFor(() => expect(tile()).toHaveAttribute("data-logo-tone", "light"));
    expect(tile().className).toContain("bg-slate-900");
    // The plate disappears once the surface behind it is already dark.
    expect(tile().className).toContain("dark:bg-transparent");
    expect(tile().className).toContain("h-10");
    expect(tile().className).toContain("w-10");
    expect(screen.getByAltText("Melles Cleaning")).toHaveAttribute(
      "src",
      "https://cdn.test/melles.png",
    );
  });

  it("mirrors the plate for dark artwork in dark mode", async () => {
    mocks.analyseLogoArtwork.mockResolvedValue("dark");

    render(<PlanLogo src="https://cdn.test/acme.png" alt="Acme Corp" />);

    await waitFor(() => expect(tile()).toHaveAttribute("data-logo-tone", "dark"));
    expect(tile().className).toContain("dark:bg-white");
    expect(tile().className).not.toContain("bg-slate-900");
  });

  it("leaves a logo that carries its own background alone", async () => {
    mocks.analyseLogoArtwork.mockResolvedValue("opaque");

    render(<PlanLogo src="https://cdn.test/shimano.png" alt="Shimano" />);

    await waitFor(() =>
      expect(tile()).toHaveAttribute("data-logo-tone", "opaque"),
    );
    expect(tile().className).toContain("bg-transparent");
    expect(tile().className).not.toContain("bg-slate-900");
    expect(tile().className).not.toContain("dark:bg-white");
  });

  it("draws no plate before the pixels are known", () => {
    mocks.analyseLogoArtwork.mockReturnValue(new Promise(() => {}));

    render(<PlanLogo src="https://cdn.test/slow.png" alt="Slow Co" />);

    expect(tile()).toHaveAttribute("data-logo-tone", "unknown");
    expect(tile().className).toContain("bg-transparent");
    expect(tile().className).not.toContain("bg-slate-900");
  });

  it("renders nothing without a logo", () => {
    render(<PlanLogo src={null} alt="No Logo Co" />);

    expect(screen.queryByTestId("plan-logo")).not.toBeInTheDocument();
    expect(mocks.analyseLogoArtwork).not.toHaveBeenCalled();
  });

  it("re-reads the tone when the plan's logo changes", async () => {
    mocks.analyseLogoArtwork.mockResolvedValueOnce("light");
    const { rerender } = render(
      <PlanLogo src="https://cdn.test/one.png" alt="Melles Cleaning" />,
    );

    await waitFor(() => expect(tile()).toHaveAttribute("data-logo-tone", "light"));

    mocks.analyseLogoArtwork.mockResolvedValueOnce("opaque");
    rerender(<PlanLogo src="https://cdn.test/two.png" alt="Melles Cleaning" />);

    await waitFor(() =>
      expect(tile()).toHaveAttribute("data-logo-tone", "opaque"),
    );
    expect(mocks.analyseLogoArtwork).toHaveBeenLastCalledWith(
      "https://cdn.test/two.png",
    );
  });
});
