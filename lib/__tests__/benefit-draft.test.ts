import { beforeEach, describe, expect, it } from "vitest";

import {
  benefitCategoryKey,
  blankBenefitScopedStep1Fields,
  draftTargetsBenefit,
  isSameBenefitCategory,
  normalizeBenefitCategoryKey,
  toApiBenefitCategory,
} from "@/lib/benefit-draft";
import {
  BENEFITS_WIZARD_STORAGE_KEY,
  readPersistedBenefitsDraft,
} from "@/lib/benefits-wizard-store";

describe("normalizeBenefitCategoryKey", () => {
  it("lowercases, trims and collapses whitespace", () => {
    expect(normalizeBenefitCategoryKey("  Company   /  Plan Sponsor ")).toBe(
      "company / plan sponsor",
    );
    expect(normalizeBenefitCategoryKey(null)).toBe("");
    expect(normalizeBenefitCategoryKey(undefined)).toBe("");
  });
});

describe("toApiBenefitCategory", () => {
  it("maps the wizard's Custom alias to the stored hub label", () => {
    expect(toApiBenefitCategory("Custom")).toBe("Company / Plan Sponsor");
  });

  it("leaves every other category untouched", () => {
    expect(toApiBenefitCategory("Retirement")).toBe("Retirement");
    expect(toApiBenefitCategory("Group Health")).toBe("Group Health");
    expect(toApiBenefitCategory("")).toBe("");
  });
});

describe("benefitCategoryKey / isSameBenefitCategory", () => {
  it("collapses every spelling of the Custom hub to one key", () => {
    expect(benefitCategoryKey("Custom")).toBe("company/plan sponsor");
    expect(benefitCategoryKey("Company / Plan Sponsor")).toBe(
      "company/plan sponsor",
    );
    expect(benefitCategoryKey("Company/Plan Sponsor")).toBe(
      "company/plan sponsor",
    );
  });

  it("treats the Custom spellings as the same benefit and nothing else", () => {
    expect(isSameBenefitCategory("Custom", "Company / Plan Sponsor")).toBe(true);
    expect(isSameBenefitCategory("Retirement", "Retirement")).toBe(true);
    expect(isSameBenefitCategory("Retirement", "Group Health")).toBe(false);
    expect(isSameBenefitCategory("", "")).toBe(false);
  });
});

describe("draftTargetsBenefit", () => {
  it("matches the draft's plan and category", () => {
    expect(
      draftTargetsBenefit(
        { planId: "plan-1", benefitCategory: "Retirement" },
        "plan-1",
        "Retirement",
      ),
    ).toBe(true);
  });

  it("rejects a draft for another category on the same plan", () => {
    expect(
      draftTargetsBenefit(
        { planId: "plan-1", benefitCategory: "Company / Plan Sponsor" },
        "plan-1",
        "Retirement",
      ),
    ).toBe(false);
  });

  it("rejects a draft for another plan", () => {
    expect(
      draftTargetsBenefit(
        { planId: "plan-2", benefitCategory: "Retirement" },
        "plan-1",
        "Retirement",
      ),
    ).toBe(false);
  });

  it("accepts the Custom hub under any of its spellings", () => {
    expect(
      draftTargetsBenefit(
        { planId: "plan-1", benefitCategory: "Custom" },
        "plan-1",
        "Company / Plan Sponsor",
      ),
    ).toBe(true);
  });

  it("rejects a missing draft", () => {
    expect(draftTargetsBenefit(null, "plan-1", "Retirement")).toBe(false);
  });
});

describe("blankBenefitScopedStep1Fields", () => {
  it("seeds the category label as a placeholder headline for a standard benefit", () => {
    const blank = blankBenefitScopedStep1Fields("Retirement") as any;

    expect(blank.benefitTitle).toBe("Retirement");
    expect(blank.shortDescription).toBe("");
    expect(blank.companyLogo).toBeNull();
    expect(blank.contactId).toBe("");
  });

  it("leaves the Custom benefit's name empty rather than seeding a label", () => {
    expect((blankBenefitScopedStep1Fields("Company / Plan Sponsor") as any).benefitTitle).toBe("");
    expect((blankBenefitScopedStep1Fields("Custom") as any).benefitTitle).toBe("");
  });

  it("clears every benefit-scoped field", () => {
    const blank = blankBenefitScopedStep1Fields("Group Health") as any;

    expect(blank).toMatchObject({
      landingCardImage: null,
      landingCardBody: "",
      brandImages: {
        header: null,
        thumbnail: null,
        secondaryBanner: null,
        favicon: null,
      },
      insurancePlanId: "",
      insuranceLoginUrl: "",
      journeyHeader: undefined,
      journeySubtitle: undefined,
      journeyBodyText: undefined,
      helpCards: undefined,
      signatureMode: "user",
      providerContact: null,
    });
  });
});

describe("readPersistedBenefitsDraft", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  function persistDraft(payload: unknown) {
    window.localStorage.setItem(
      BENEFITS_WIZARD_STORAGE_KEY,
      typeof payload === "string" ? payload : JSON.stringify(payload),
    );
  }

  it("returns the plan and category from a persisted wizard draft", () => {
    persistDraft({
      state: {
        stepData: {
          step1: { planId: " plan-1 ", benefitCategory: " Retirement " },
        },
      },
    });

    expect(readPersistedBenefitsDraft()).toEqual({
      planId: "plan-1",
      benefitCategory: "Retirement",
    });
  });

  it("returns null when there is no stored draft", () => {
    expect(readPersistedBenefitsDraft()).toBeNull();
  });

  it("returns null when the plan or category is missing", () => {
    persistDraft({ state: { stepData: { step1: { planId: "plan-1" } } } });
    expect(readPersistedBenefitsDraft()).toBeNull();

    persistDraft({
      state: { stepData: { step1: { benefitCategory: "Retirement" } } },
    });
    expect(readPersistedBenefitsDraft()).toBeNull();
  });

  it("returns null for unreadable JSON instead of inventing a draft", () => {
    persistDraft("{not json");
    expect(readPersistedBenefitsDraft()).toBeNull();
  });
});
