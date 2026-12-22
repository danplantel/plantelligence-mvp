import { describe, expect, it } from "vitest";

import {
  benefitsDraftSignature,
  serializeBenefitsSnapshot,
} from "@/lib/benefits-wizard-dirty";

/**
 * The Edit Benefit autosave compares `benefitsDraftSignature` of the wizard
 * draft. The steps share that draft and re-fill it from the server as they load
 * (plan snapshot, Benefit rows, loaded-category markers), so the projection has
 * to ignore that bookkeeping while still moving for a real edit.
 */
describe("benefitsDraftSignature", () => {
  const base = () =>
    ({
      step1: {
        planId: "plan-1",
        benefitCategory: "Retirement",
        benefitTitle: "Retirement Plan Benefits",
        selectedPlan: { id: "plan-1", companyName: "Acme Corp" },
        categoryBenefitByApi: { retirement: { id: "benefit-1" } },
        benefitFieldsLoadedCategories: ["Retirement"],
        benefitLogoEditedCategories: ["Retirement"],
        orgLogoSnapshot: "https://cdn.test/org.png",
      },
      step3: {
        faqs: [],
        supportContacts: [],
        supportContactsLoadedCategories: ["Retirement"],
        supportContactsPlanId: "plan-1",
        supportContactsCategory: "Retirement",
      },
    }) as any;

  it("ignores the bookkeeping the load-time pre-fill writes", () => {
    const before = benefitsDraftSignature(base());
    const after = benefitsDraftSignature({
      step1: {
        ...base().step1,
        // A re-fetched plan, a refreshed row snapshot, and the markers reset /
        // rewritten by the pre-fill — none of it is an advisor edit.
        selectedPlan: { id: "plan-1", companyName: "Acme Corp", refreshed: true },
        categoryBenefitByApi: { retirement: { id: "benefit-1", token: "x" } },
        benefitFieldsLoadedCategories: [],
        benefitLogoEditedCategories: [],
        orgLogoSnapshot: "",
      },
      step3: {
        ...base().step3,
        supportContactsLoadedCategories: [],
      },
    });

    expect(after).toBe(before);
  });

  it("moves when an advisor edit changes what would be written", () => {
    const before = benefitsDraftSignature(base());
    const after = benefitsDraftSignature({
      ...base(),
      step1: { ...base().step1, benefitTitle: "New title" },
    });

    expect(after).not.toBe(before);
  });

  it("reduces a large inline data URL instead of serialising it whole", () => {
    const image = "data:image/png;base64," + "A".repeat(100_000);

    const signature = benefitsDraftSignature({
      step1: { ...base().step1, companyLogo: { url: image } },
    });

    expect(signature).toContain("data:100022:");
    expect(signature.length).toBeLessThan(2_000);
  });

  it("keeps serializeBenefitsSnapshot's dirty check aligned", () => {
    const before = serializeBenefitsSnapshot({
      currentStep: 1,
      stepData: { step1: base().step1 },
    });
    const after = serializeBenefitsSnapshot({
      currentStep: 1,
      stepData: {
        step1: { ...base().step1, selectedPlan: { id: "plan-1", other: 1 } },
      },
    });

    expect(after).toBe(before);
  });
});
