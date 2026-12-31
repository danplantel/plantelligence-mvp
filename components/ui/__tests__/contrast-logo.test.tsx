import React from "react";

import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The contrast logo tile used around the Key Contacts editor.
 *
 * Pixel analysis is mocked (it has its own unit tests in
 * `lib/__tests__/logo-contrast.test.ts`), so these assertions are about what the
 * tile draws for each tone: the plate that keeps a white wordmark visible on a
 * white card or light-grey header, its mirror in dark mode, and nothing at all
 * when the artwork is ambiguous or already carries its own background.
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

import { ContrastLogo } from "@/components/ui/contrast-logo";

function tile() {
  return screen.getByTestId("contrast-logo");
}

describe("ContrastLogo", () => {
  beforeEach(() => {
    mocks.analyseLogoArtwork.mockReset();
    mocks.analyseLogoArtwork.mockResolvedValue("unknown");
  });

  it("puts a dark plate behind light artwork so a white logo shows on a light surface", async () => {
    mocks.analyseLogoArtwork.mockResolvedValue("light");

    render(
      <ContrastLogo
        src="https://cdn.test/contact-logo.png"
        alt="Acme Benefits"
        className="h-full w-full p-1"
      />,
    );

    await waitFor(() => expect(tile()).toHaveAttribute("data-logo-tone", "light"));
    expect(tile().className).toContain("bg-slate-900");
    // The plate disappears once the surface behind it is already dark.
    expect(tile().className).toContain("dark:bg-transparent");
    // The tile keeps whatever size/radius/padding the caller asked for.
    expect(tile().className).toContain("h-full");
    expect(tile().className).toContain("w-full");
    expect(tile().className).toContain("p-1");
    expect(screen.getByAltText("Acme Benefits")).toHaveAttribute(
      "src",
      "https://cdn.test/contact-logo.png",
    );
  });

  it("mirrors the plate for dark artwork in dark mode", async () => {
    mocks.analyseLogoArtwork.mockResolvedValue("dark");

    render(<ContrastLogo src="https://cdn.test/dark.png" alt="Dark Co" />);

    await waitFor(() => expect(tile()).toHaveAttribute("data-logo-tone", "dark"));
    expect(tile().className).toContain("dark:bg-white");
    expect(tile().className).not.toContain("bg-slate-900");
  });

  it("leaves a logo that carries its own background alone", async () => {
    mocks.analyseLogoArtwork.mockResolvedValue("opaque");

    render(<ContrastLogo src="https://cdn.test/opaque.png" alt="Opaque Co" />);

    await waitFor(() =>
      expect(tile()).toHaveAttribute("data-logo-tone", "opaque"),
    );
    expect(tile().className).toContain("bg-transparent");
    expect(tile().className).not.toContain("bg-slate-900");
    expect(tile().className).not.toContain("dark:bg-white");
  });

  it("draws no plate before the pixels are known", () => {
    mocks.analyseLogoArtwork.mockReturnValue(new Promise(() => {}));

    render(<ContrastLogo src="https://cdn.test/slow.png" alt="Slow Co" />);

    expect(tile()).toHaveAttribute("data-logo-tone", "unknown");
    expect(tile().className).toContain("bg-transparent");
    expect(tile().className).not.toContain("bg-slate-900");
  });

  it("renders nothing without a logo", () => {
    render(<ContrastLogo src={null} alt="No Logo Co" />);

    expect(screen.queryByTestId("contrast-logo")).not.toBeInTheDocument();
    expect(mocks.analyseLogoArtwork).not.toHaveBeenCalled();
  });
});
