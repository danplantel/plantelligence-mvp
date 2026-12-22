import { describe, expect, it } from "vitest";

import {
  BENEFIT_REQUIRED_FIELD_NOTICES,
  benefitFieldEditorSection,
  benefitRequiredFieldNotice,
  benefitRequiredFieldNotices,
} from "../benefits-required-fields";

/**
 * The required-field copy the Create Benefit wizard, Edit Benefit and the Portal
 * Edit Panel share: ONE toast per missing field (rather than one sentence listing
 * them all), each naming its own field and the Editing Panel section it lives in.
 */
describe("benefitRequiredFieldNotices", () => {
  it("gives every Step 2 required field its own toast copy", () => {
    const notices = benefitRequiredFieldNotices([
      "companyLogo",
      "brandImages.header",
      "benefitTitle",
      "shortDescription",
      "insuranceLoginUrl",
    ]);

    expect(notices.map((notice) => notice.title)).toEqual([
      "Provider Logo is required",
      "Header Background is required",
      "Intro Headline is required",
      "Intro Message is required",
      "Register/Login Button URL is required",
    ]);
    // Each toast names where in the Editing Panel the field lives.
    notices.forEach((notice) => {
      expect(notice.description).toContain("Editing Panel");
      expect(notice.description).toContain("Section");
    });
  });

  it("splits the Portal Header button's fields the same way", () => {
    expect(
      benefitRequiredFieldNotices([
        "headerCtaLoginUrl",
        "headerCtaScheduleUrl",
        "headerCtaScheduleLabel",
      ]).map((notice) => notice.title),
    ).toEqual([
      "Portal Header Login URL is required",
      "Booking link is required",
      "Button label is required",
    ]);
    expect(
      benefitRequiredFieldNotices(["headerCtaScheduleUrl"])[0].sectionId,
    ).toBe("headerCta");
  });

  it("keeps the order the validation produced", () => {
    expect(
      benefitRequiredFieldNotices(["insuranceLoginUrl", "companyLogo"]).map(
        (notice) => notice.field,
      ),
    ).toEqual(["insuranceLoginUrl", "companyLogo"]);
  });

  it("skips ids that have no copy here", () => {
    expect(
      benefitRequiredFieldNotices(["planId", "companyLogo"]).map(
        (notice) => notice.field,
      ),
    ).toEqual(["companyLogo"]);
    expect(benefitRequiredFieldNotice("planId")).toBeUndefined();
  });

  it("points every notice at the Editing Panel section that owns the field", () => {
    Object.values(BENEFIT_REQUIRED_FIELD_NOTICES).forEach((notice) => {
      expect(notice.field).toBeTruthy();
      expect(notice.sectionId).toBeTruthy();
      expect(benefitFieldEditorSection(notice.field)).toBe(notice.sectionId);
    });
    expect(benefitFieldEditorSection("companyLogo")).toBe("branding");
    expect(benefitFieldEditorSection("brandImages.header")).toBe("branding");
    expect(benefitFieldEditorSection("benefitTitle")).toBe("messaging");
    expect(benefitFieldEditorSection("shortDescription")).toBe("messaging");
    expect(benefitFieldEditorSection("insuranceLoginUrl")).toBe("helpCards");
  });
});
