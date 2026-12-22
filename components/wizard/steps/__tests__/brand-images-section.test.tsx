import React from "react";

import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { BrandImagesData } from "@/types/new-client-wizard";

import { BrandImagesSection } from "@/components/wizard/new-client-steps/sections/brand-images-section";

vi.mock("@/hooks/useBrandingImageUrl", () => ({
  useBrandingImageUrl: () => ({ url: null }),
}));

vi.mock("@/components/ui/modalGallery", () => ({
  ModalGallery: () => null,
}));

const mocks = vi.hoisted(() => ({
  modalProps: null as any,
  slots: [] as any[],
}));

vi.mock("@/components/ui/simple-image-editor-modal", () => ({
  SimpleImageEditorModal: (props: any) => {
    mocks.modalProps = props;
    return null;
  },
}));

vi.mock("@/components/ui/brand-image-upload", () => ({
  BrandImageUpload: ({
    slot,
    currentImage,
    onFileSelect,
  }: {
    slot: any;
    currentImage?: { url?: string };
    onFileSelect?: (data: any) => void;
  }) => {
    mocks.slots.push(slot);
    return (
      <div
        data-testid={`upload-${slot.key}`}
        data-has-image={String(!!currentImage)}
      >
        {slot.title}
        <button
          type="button"
          data-testid={`pick-${slot.key}`}
          onClick={() =>
            onFileSelect?.({
              url: "data:image/png;base64,AAAA",
              fileName: "hero.png",
              fileSize: 1,
              width: 1600,
              height: 600,
            })
          }
        >
          pick
        </button>
      </div>
    );
  },
}));

const emptyImages: BrandImagesData = {
  header: null,
  thumbnail: null,
  secondaryBanner: null,
  favicon: null,
};

describe("BrandImagesSection", () => {
  beforeEach(() => {
    mocks.modalProps = null;
    mocks.slots = [];
  });

  it("renders every slot when no visibleSlots filter is supplied", () => {
    render(
      <BrandImagesSection
        brandImages={emptyImages}
        onBrandImagesChange={vi.fn()}
      />,
    );

    expect(screen.getByTestId("upload-header")).toBeInTheDocument();
    expect(screen.getByTestId("upload-thumbnail")).toBeInTheDocument();
    expect(screen.getByTestId("upload-secondaryBanner")).toBeInTheDocument();
    expect(screen.getByText("Hero Banner Image")).toBeInTheDocument();
    expect(screen.getByText("Featured Image")).toBeInTheDocument();
    expect(screen.getByText("Page Image Header")).toBeInTheDocument();
  });

  it("offers the Employee Resources header as its own slot", () => {
    render(
      <BrandImagesSection
        brandImages={emptyImages}
        onBrandImagesChange={vi.fn()}
      />,
    );

    // The Employee Resources hub has no welcome banner to inherit from, so it gets
    // a slot of its own — with the same upload / Choose Default Image controls.
    expect(screen.getByTestId("upload-employeeResourcesHero")).toBeInTheDocument();
    expect(screen.getByText("Employee Resources Header")).toBeInTheDocument();
  });

  it("renders only the requested slots", () => {
    render(
      <BrandImagesSection
        brandImages={emptyImages}
        onBrandImagesChange={vi.fn()}
        visibleSlots={["header"]}
      />,
    );

    expect(screen.getByTestId("upload-header")).toBeInTheDocument();
    expect(screen.queryByTestId("upload-thumbnail")).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("upload-secondaryBanner"),
    ).not.toBeInTheDocument();
  });

  it("tells the upload slot whether an image is already present", () => {
    render(
      <BrandImagesSection
        brandImages={{
          ...emptyImages,
          header: {
            url: "r2/header.jpg",
            fileName: "header.jpg",
          } as never,
        }}
        onBrandImagesChange={vi.fn()}
        visibleSlots={["header"]}
      />,
    );

    expect(screen.getByTestId("upload-header")).toHaveAttribute(
      "data-has-image",
      "true",
    );
  });

  it("opens the Employee Resources Header cropper on the 1600×600 band instead of a square", () => {
    render(
      <BrandImagesSection
        brandImages={emptyImages}
        onBrandImagesChange={vi.fn()}
        visibleSlots={["employeeResourcesHero"]}
      />,
    );

    const slot = mocks.slots.find((s) => s.key === "employeeResourcesHero");
    expect(slot.previewAspectRatio).toBeCloseTo(1600 / 600);
    expect(slot.previewLabel).toBe("Header preview (8:3)");

    fireEvent.click(screen.getByTestId("pick-employeeResourcesHero"));

    expect(mocks.modalProps).not.toBeNull();
    expect(mocks.modalProps.modalTitle).toBe("Employee Resources Header");
    expect(mocks.modalProps.saveButtonText).toBe(
      "Save Employee Resources Header",
    );
    // 8:3 crop guide in the landscape pasteboard — no longer the square default.
    expect(mocks.modalProps.guidelineWidth).toBe(600);
    expect(mocks.modalProps.guidelineHeight).toBe(225);
    expect(mocks.modalProps.canvasWidth).toBe(640);
    expect(mocks.modalProps.canvasHeight).toBe(600);
    // Exporting 600 × 225 at 1600 / 600 yields the recommended 1600 × 600.
    expect(mocks.modalProps.exportScale).toBeCloseTo(1600 / 600);
    expect(
      Math.round(mocks.modalProps.guidelineWidth * mocks.modalProps.exportScale),
    ).toBe(1600);
    expect(
      Math.round(mocks.modalProps.guidelineHeight * mocks.modalProps.exportScale),
    ).toBe(600);
  });
});
