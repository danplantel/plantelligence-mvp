import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

/**
 * The card's busy overlay.
 *
 * The crop editor hands the finished image over as a DATA URL and the host uploads
 * it to R2 behind that preview. The overlay used to be suppressed for exactly that
 * state (`!previewIsInline`), so the upload had no spinner at all — Edit Benefit's
 * Benefit Logo only started spinning seconds later, when the stored key loaded.
 */

vi.mock("@/hooks/useProfileLibraryAvailability", () => ({
  useProfileLibraryAvailability: () => false,
}));

vi.mock("@/hooks/useBrandingImageUrl", () => ({
  useBrandingImageUrl: () => ({ url: null }),
}));

import { BrandImageUpload } from "../brand-image-upload";

const SLOT = {
  title: "Benefit Logo",
  description: "Identifies the benefit provider.",
  recommendedSize: "900×900 px",
  accept: ".png,.jpg,.jpeg",
  required: true,
};

const INLINE_IMAGE = {
  url: "data:image/png;base64,AAAA",
  previewUrl: "data:image/png;base64,AAAA",
  fileName: "logo.png",
  fileSize: 12,
  width: 100,
  height: 100,
  recommendedSize: "900x900",
  status: "ok" as const,
  warnings: [],
};

describe("BrandImageUpload — upload spinner", () => {
  it("covers the preview while uploading, even when the preview is inline", () => {
    render(
      <BrandImageUpload
        slotKey="companyLogo"
        slot={SLOT}
        currentImage={INLINE_IMAGE}
        onImageChange={vi.fn()}
        onImageRemove={vi.fn()}
        isUploading
      />,
    );

    expect(
      screen.getByRole("status", { name: "Uploading image" }),
    ).toBeInTheDocument();
  });

  it("shows no busy overlay when nothing is uploading", () => {
    render(
      <BrandImageUpload
        slotKey="companyLogo"
        slot={SLOT}
        currentImage={INLINE_IMAGE}
        onImageChange={vi.fn()}
        onImageRemove={vi.fn()}
      />,
    );

    expect(
      screen.queryByRole("status", { name: "Uploading image" }),
    ).toBeNull();
  });
});
