import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  uploadBrandingToR2: vi.fn(),
}));

vi.mock("@/lib/branding-r2", () => ({
  uploadBrandingToR2: mocks.uploadBrandingToR2,
}));

import {
  sanitizeBenefitsPayloadForSave,
  stripHeavyImageFields,
  uploadBenefitBrandImage,
  uploadBenefitDataUrl,
} from "../benefits-payload";

const DATA_URL = `data:image/png;base64,${"A".repeat(2000)}`;

const cropData = {
  x: 1,
  y: 2,
  width: 10,
  height: 10,
  originalWidth: 100,
  originalHeight: 100,
  cropped: true,
  originalImage: DATA_URL,
};

const brandImage = {
  url: DATA_URL,
  previewUrl: DATA_URL,
  originalUrl: DATA_URL,
  fileName: "hero.png",
  fileSize: 1234,
  width: 100,
  height: 100,
  recommendedSize: "1920×1080",
  status: "ok" as const,
  warnings: [],
  cropData,
};

beforeEach(() => {
  mocks.uploadBrandingToR2.mockReset();
});

describe("sanitizeBenefitsPayloadForSave", () => {
  it("strips duplicate full-resolution copies from brand images", () => {
    const output: any = sanitizeBenefitsPayloadForSave({
      brandImages: { header: brandImage },
    });

    expect(output.brandImages.header.url).toBe(DATA_URL);
    expect(output.brandImages.header.previewUrl).toBeUndefined();
    expect(output.brandImages.header.originalUrl).toBeUndefined();
    expect(output.brandImages.header.cropData.originalImage).toBeUndefined();
    expect(output.brandImages.header.cropData.x).toBe(1);
  });

  it("keeps non-data preview and original URLs", () => {
    const output: any = sanitizeBenefitsPayloadForSave({
      brandImages: {
        header: {
          ...brandImage,
          url: "org/hero.png",
          previewUrl: "https://cdn.test/preview.png",
          originalUrl: "org/original.png",
        },
      },
    });

    expect(output.brandImages.header.previewUrl).toBe(
      "https://cdn.test/preview.png",
    );
    expect(output.brandImages.header.originalUrl).toBe("org/original.png");
  });

  it("drops oversized generic strings", () => {
    const output: any = sanitizeBenefitsPayloadForSave({
      description: "a".repeat(100_001),
    });
    expect(output.description).toBe("");
  });

  it("omits data-url image fields for patch-style draft saves", () => {
    const output: any = sanitizeBenefitsPayloadForSave(
      {
        partnerLogo: DATA_URL,
        backgroundImage: "org/hero.png",
        brandImages: { header: { ...brandImage, fileName: "hero.png" } },
      },
      { dropInlineDataUrlFields: true },
    );

    expect(output.partnerLogo).toBeUndefined();
    expect(output.backgroundImage).toBe("org/hero.png");
    expect(output.brandImages.header).toBeUndefined();
  });
});

describe("uploadBenefitDataUrl", () => {
  it("returns existing keys and empty values unchanged", async () => {
    expect(
      await uploadBenefitDataUrl({
        value: "org/hero.png",
        clientId: "plan-1",
        fileName: "hero.png",
        slot: "background",
      }),
    ).toBe("org/hero.png");
    expect(
      await uploadBenefitDataUrl({
        value: "",
        clientId: "plan-1",
        fileName: "hero.png",
        slot: "background",
      }),
    ).toBe("");
    expect(
      await uploadBenefitDataUrl({
        value: null,
        clientId: "plan-1",
        fileName: "hero.png",
        slot: "background",
      }),
    ).toBeNull();
    expect(mocks.uploadBrandingToR2).not.toHaveBeenCalled();
  });

  it("uploads a data URL and returns the R2 key", async () => {
    mocks.uploadBrandingToR2.mockResolvedValue("org/key.png");

    expect(
      await uploadBenefitDataUrl({
        value: DATA_URL,
        clientId: "plan-1",
        fileName: "hero.png",
        slot: "background",
      }),
    ).toBe("org/key.png");
    expect(mocks.uploadBrandingToR2).toHaveBeenCalledWith({
      dataUrlOrFile: DATA_URL,
      fileName: "hero.png",
      clientId: "plan-1",
      slot: "background",
    });
  });

  it("keeps the inline value when there is no client id or the upload fails", async () => {
    expect(
      await uploadBenefitDataUrl({
        value: DATA_URL,
        clientId: null,
        fileName: "hero.png",
        slot: "background",
      }),
    ).toBe(DATA_URL);
    expect(mocks.uploadBrandingToR2).not.toHaveBeenCalled();

    mocks.uploadBrandingToR2.mockResolvedValue(null);
    expect(
      await uploadBenefitDataUrl({
        value: DATA_URL,
        clientId: "plan-1",
        fileName: "hero.png",
        slot: "background",
      }),
    ).toBe(DATA_URL);
  });
});

describe("uploadBenefitBrandImage / stripHeavyImageFields", () => {
  it("uploads the slot, replaces the url, and strips heavy copies", async () => {
    mocks.uploadBrandingToR2.mockResolvedValue("org/hero.png");

    const result: any = await uploadBenefitBrandImage(brandImage, {
      clientId: "plan-1",
      slot: "background",
    });

    expect(result.url).toBe("org/hero.png");
    expect(result.previewUrl).toBeUndefined();
    expect(result.originalUrl).toBeUndefined();
    expect(result.cropData.originalImage).toBeUndefined();
    expect(result.cropData.width).toBe(10);
    expect(result.fileName).toBe("hero.png");
  });

  it("returns null/undefined unchanged", async () => {
    expect(
      await uploadBenefitBrandImage(null, {
        clientId: "plan-1",
        slot: "background",
      }),
    ).toBeNull();
    expect(
      await uploadBenefitBrandImage(undefined, {
        clientId: "plan-1",
        slot: "background",
      }),
    ).toBeUndefined();
    expect(mocks.uploadBrandingToR2).not.toHaveBeenCalled();
  });

  it("keeps non-data URLs in stripHeavyImageFields", () => {
    const result: any = stripHeavyImageFields({
      ...brandImage,
      previewUrl: "https://cdn.test/preview.png",
      originalUrl: "org/original.png",
    });

    expect(result.previewUrl).toBe("https://cdn.test/preview.png");
    expect(result.originalUrl).toBe("org/original.png");
    expect(result.cropData.originalImage).toBeUndefined();
  });
});
