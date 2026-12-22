/**
 * One error toast per missing REQUIRED Benefit field.
 *
 * Step 2 of the Create Benefit wizard (the same Editing Panel Edit Benefit's
 * Preview tab and the Portal Edit Panel mount) used to report every empty
 * required field in ONE sentence — "Add a Provider Logo, Header Background,
 * Intro Headline, Intro Message, and the Register/Login Button URL." The advisor
 * then had to hunt the panel for whichever of those was still empty.
 *
 * Each missing field now gets its OWN toast: it names the one field, says where
 * in the Editing Panel it lives, and carries a button that opens the panel on
 * it. Every surface that gates a save on these fields reads its copy from here,
 * so the wording cannot drift between Create Benefit, Edit Benefit and the
 * Portal Edit Panel.
 */

export interface BenefitRequiredFieldNotice {
  /** The `data-field` id the editors and the scroll-to maps key off. */
  field: string;
  /** The toast title: the one thing that is missing. */
  title: string;
  /** The toast body: where in the Editing Panel to add it. */
  description: string;
  /** The Editing Panel section the `openBenefitsEditor` jump asks for. */
  sectionId: string;
}

/**
 * Every gated required field of a Benefit, keyed by the validation field id the
 * Step 2 / wizard validation pushes into its `missingFields` list.
 */
export const BENEFIT_REQUIRED_FIELD_NOTICES: Record<
  string,
  BenefitRequiredFieldNotice
> = {
  headerCtaLoginUrl: {
    field: "headerCtaLoginUrl",
    title: "Portal Header Login URL is required",
    description:
      "Open the Preview tab's Editing Panel and add the Login URL in Section 1 (Portal Header Button) — or choose None for the header button.",
    sectionId: "headerCta",
  },
  headerCtaScheduleUrl: {
    field: "headerCtaScheduleUrl",
    title: "Booking link is required",
    description:
      "Open the Preview tab's Editing Panel and add the Schedule a Call button's Booking link in Section 1 (Portal Header Button) — or choose another header button.",
    sectionId: "headerCta",
  },
  headerCtaScheduleLabel: {
    field: "headerCtaScheduleLabel",
    title: "Button label is required",
    description:
      "Open the Preview tab's Editing Panel and add the Schedule a Call button's Button label in Section 1 (Portal Header Button) — or choose another header button.",
    sectionId: "headerCta",
  },
  companyLogo: {
    field: "companyLogo",
    title: "Provider Logo is required",
    description:
      "Open the Preview tab's Editing Panel and upload a Provider Logo in Section 3 (Branding).",
    sectionId: "branding",
  },
  "brandImages.header": {
    field: "brandImages.header",
    title: "Header Background is required",
    description:
      "Open the Preview tab's Editing Panel and upload a Header Background in Section 3 (Branding).",
    sectionId: "branding",
  },
  benefitTitle: {
    field: "benefitTitle",
    title: "Intro Headline is required",
    description:
      "Open the Preview tab's Editing Panel and write the Intro Headline in Section 4 (Benefit Messaging).",
    sectionId: "messaging",
  },
  shortDescription: {
    field: "shortDescription",
    title: "Intro Message is required",
    description:
      "Open the Preview tab's Editing Panel and write the Intro Message in Section 4 (Benefit Messaging).",
    sectionId: "messaging",
  },
  insuranceLoginUrl: {
    field: "insuranceLoginUrl",
    title: "Register/Login Button URL is required",
    description:
      "Open the Preview tab's Editing Panel and add the Register or Log In URL on the Account Access card in Section 6 (How Can We Help You Today?).",
    sectionId: "helpCards",
  },
};

/** The notice for a validation field, or undefined when it has no copy yet. */
export function benefitRequiredFieldNotice(
  field: string,
): BenefitRequiredFieldNotice | undefined {
  return BENEFIT_REQUIRED_FIELD_NOTICES[field];
}

/** The Editing Panel section a required field lives in (for `openBenefitsEditor`). */
export function benefitFieldEditorSection(field: string): string | undefined {
  return benefitRequiredFieldNotice(field)?.sectionId;
}

/**
 * The notices for a `missingFields` list, in the order the validation produced
 * them, skipping ids this module has no copy for.
 */
export function benefitRequiredFieldNotices(
  fields: string[],
): BenefitRequiredFieldNotice[] {
  return fields
    .map((field) => benefitRequiredFieldNotice(field))
    .filter((notice): notice is BenefitRequiredFieldNotice => Boolean(notice));
}
