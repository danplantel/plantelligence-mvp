import { describe, expect, it } from "vitest";

import { WIZARD_SAVE_BODY_LIMIT_BYTES } from "@/lib/new-client-wizard-errors";
import { sanitizeWizardStepDataForSave } from "@/lib/new-client-wizard-payload";

const mb = (count: number) => "A".repeat(Math.round(count * 1024 * 1024));
const dataUrl = (bytes: string) => `data:image/jpeg;base64,${bytes}`;

describe("sanitizeWizardStepDataForSave", () => {
  it("drops preview/original duplicate copies while keeping the R2 image key and crop metadata", () => {
    const big = dataUrl(mb(1));
    const sanitized = sanitizeWizardStepDataForSave({
      companyBasics: {
        companyName: "Acme",
        brandImages: {
          header: {
            url: "org/plan-1/branding/background/hero.jpg",
            previewUrl: big,
            originalUrl: big,
            fileName: "hero.jpg",
            cropData: { x: 0, y: 0, width: 100, height: 100, originalImage: big },
          },
        },
      },
    });

    const header = (sanitized as any).companyBasics.brandImages.header;
    expect(header.url).toBe("org/plan-1/branding/background/hero.jpg");
    expect(header.previewUrl).toBeUndefined();
    expect(header.originalUrl).toBeUndefined();
    expect(header.cropData).toEqual({ x: 0, y: 0, width: 100, height: 100 });
  });

  it("fits a 949 KB image duplicated across url/preview/original/crop under the body limit", () => {
    // 949 KB JPEG -> ~1.27 MB base64; four copies ≈ 5.1 MB (the 413 case).
    const copy = dataUrl(mb(1.27));
    const sanitized = sanitizeWizardStepDataForSave({
      companyBasics: {
        companyName: "Ayres Hotel",
        brandImages: {
          header: {
            url: "org/plan-1/branding/background/hero.jpg",
            previewUrl: copy,
            originalUrl: copy,
            cropData: { originalImage: copy },
            fileName: "Ayres-Hotel-Featured-Image.jpg",
          },
        },
      },
    });
    const body = JSON.stringify({
      stepData: sanitized,
      currentStep: 1,
    }).length;
    expect(body).toBeLessThan(WIZARD_SAVE_BODY_LIMIT_BYTES);
    expect((sanitized as any).companyBasics.brandImages.header.url).toContain(
      "org/plan-1/branding/background/hero.jpg",
    );
  });

  it("still strips remaining huge data URLs if the payload exceeds the platform limit", () => {
    const sanitized = sanitizeWizardStepDataForSave({
      companyBasics: {
        companyName: "Acme",
        companyLogo: { url: dataUrl(mb(4.2)), fileName: "logo.png" },
      },
    });
    const body = JSON.stringify({ stepData: sanitized, currentStep: 1 }).length;
    expect(body).toBeLessThan(WIZARD_SAVE_BODY_LIMIT_BYTES);
    expect((sanitized as any).companyBasics.companyLogo.url).toBe("");
    expect((sanitized as any).companyBasics.companyName).toBe("Acme");
  });

  it("keeps small inline data URLs and ordinary text untouched", () => {
    const small = "data:image/png;base64,AAAA";
    const sanitized = sanitizeWizardStepDataForSave({
      companyBasics: {
        companyName: "Acme",
        companyLogo: { url: small },
        heroTitle: "Welcome",
      },
    });
    expect((sanitized as any).companyBasics.companyLogo.url).toBe(small);
    expect((sanitized as any).companyBasics.heroTitle).toBe("Welcome");
  });
});
