import {
  BENEFITS_WIZARD_STORAGE_KEY,
  useBenefitsWizardStore,
} from "@/lib/benefits-wizard-store";
import { isCustomHubCategory } from "@/lib/benefit-custom-name";

/**
 * Helpers for the Create Benefits "Cancel" flow.
 *
 * Cancelling discards the benefit the advisor was creating. It must never touch a
 * benefit that already existed, because this wizard is also opened for categories
 * that are already configured — Step 1 pre-fills those rows and the advisor may be
 * part-way through changing one.
 *
 * The signal used to tell the two apart is the wizard's own read-once snapshot of
 * the plan's Benefit rows (`step1.categoryBenefitByApi`). It is filled from
 * `GET /api/clients/{id}/benefits`, which applies no `isEnabled` filter, and the
 * only other writer of that map patches EXISTING entries. So:
 *
 *   - the map has not loaded yet → we cannot tell; treat as "not ours"
 *   - the category is present    → it pre-existed; not ours
 *   - the category is absent     → this session created it; ours to delete
 *
 * Which creation can actually be ours: the Step 1 and Step 2 auto-saves pass
 * `?updateOnly=1` and therefore never insert a row. A row appears mid-wizard only
 * through an explicit save (Step 3's "Save FAQs", the editor save, or the
 * publish/hide toggle), which is exactly the case this guard exists for.
 */

/** Same normalization the wizard and the Benefit API use for category keys. */
export function normalizeBenefitCategoryKey(
  cat: string | null | undefined,
): string {
  return (cat || "").toLowerCase().trim().replace(/\s+/g, " ");
}

/**
 * Wizard label → the category the API stores under
 * ("Custom" is persisted as "Company / Plan Sponsor").
 */
export function toApiBenefitCategory(cat: string): string {
  return cat === "Custom" ? "Company / Plan Sponsor" : cat;
}

/**
 * One category's identity as a comparison key.
 *
 * Custom has several spellings in play ("Custom", "Company / Plan Sponsor",
 * "Company/Plan Sponsor"), so all of them collapse to the same key: a draft, a URL
 * segment and a route param have to compare equal for the same benefit.
 */
export function benefitCategoryKey(
  category: string | null | undefined,
): string {
  return normalizeBenefitCategoryKey(
    toApiBenefitCategory((category || "").trim()),
  ).replace(/\s*\/\s*/g, "/");
}

/** Are these two strings the same benefit category (under any of its spellings)? */
export function isSameBenefitCategory(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const key = benefitCategoryKey(a);
  return !!key && key === benefitCategoryKey(b);
}

/**
 * Does this `step1` draft belong to the benefit `planId` + `category` point at?
 *
 * The wizard store is a MODULE SINGLETON, so a draft outlives client-side navigation.
 * Anything that opens or seeds a benefit has to ask this first: a draft for another
 * category (or another plan) still holds that benefit's Intro Headline, copy and images,
 * and continuing it would write them onto the benefit being opened — which is how a
 * Custom benefit's name kept showing up as the Intro Headline of Retirement, Health and
 * Life.
 */
export function draftTargetsBenefit(
  step1:
    | { planId?: string | null; benefitCategory?: string | null }
    | null
    | undefined,
  planId: string | null | undefined,
  category: string | null | undefined,
): boolean {
  if (!step1) return false;
  if (String(step1.planId ?? "").trim() !== String(planId ?? "").trim()) {
    return false;
  }
  return isSameBenefitCategory(step1.benefitCategory, category);
}

/**
 * Every `step1` field that belongs to ONE benefit (as opposed to the plan, or the draft's
 * own bookkeeping), reset to the values a never-touched benefit has.
 *
 * `benefitTitle` deliberately holds a placeholder Step 1 itself generates — the category
 * label, or nothing at all for the Custom hub (where the field is the benefit's NAME, not
 * a headline). Step 1's pre-fill recognises those as "not the advisor's" and adopts this
 * category's own `Benefit.title` from its rows, so seeding here can never invent a title.
 */
export function blankBenefitScopedStep1Fields(
  category: string | null | undefined,
): Record<string, unknown> {
  const apiCategory = toApiBenefitCategory((category || "").trim());
  return {
    benefitTitle: isCustomHubCategory(apiCategory) ? "" : apiCategory,
    shortDescription: "",
    companyLogo: null,
    brandImages: {
      header: null,
      thumbnail: null,
      secondaryBanner: null,
      favicon: null,
    },
    landingCardImage: null,
    landingCardBody: "",
    planVideo: undefined,
    planVideoFileName: undefined,
    planVideoRemoved: false,
    providerContact: null,
    journeyHeader: undefined,
    journeySubtitle: undefined,
    journeyBodyText: undefined,
    helpCards: undefined,
    helpCardColumns: undefined,
    insurancePlanId: "",
    insuranceLoginUrl: "",
    insuranceBackgroundImage: "",
    insuranceContainerBlockOpacity: 0.8,
    signatureMode: "user" as const,
    customClosing: "",
    customSignatureName: "",
    customSignatureCompany: "",
    customClosingBold: true,
    customClosingItalic: false,
    customSignatureNameBold: false,
    customSignatureNameItalic: false,
    customSignatureCompanyBold: false,
    customSignatureCompanyItalic: true,
    heroBackgroundOpacity: 1.0,
    heroContainerBlockOpacity: 0.67,
    heroContainerInverted: false,
    heroBackgroundInverted: false,
    heroUseGradient: false,
    // Managed by the contact pre-fill, which re-derives it for the category.
    contactId: "",
  };
}

/**
 * Did THIS wizard session create the Benefit row for the current category?
 *
 * Returns false whenever the answer is uncertain, so a Cancel can never delete a
 * pre-existing benefit.
 */
export function sessionCreatedBenefitRow(
  step1Data:
    | {
        benefitCategory?: string | null;
        categoryBenefitByApi?: Record<string, unknown> | null;
      }
    | null
    | undefined,
  category?: string | null,
): boolean {
  const rows = step1Data?.categoryBenefitByApi;
  // Snapshot not loaded → "unknown" means "not ours" (never delete).
  if (!rows) return false;

  const rawCategory = (category ?? step1Data?.benefitCategory ?? "").trim();
  if (!rawCategory) return false;

  const target = normalizeBenefitCategoryKey(
    toApiBenefitCategory(rawCategory),
  );
  return rows[target] == null;
}

/**
 * Hard-delete the category's Benefit row and drop it from the legacy
 * `employeePortalPreview` mirror.
 *
 * Only call this after {@link sessionCreatedBenefitRow} has returned true. The
 * server's default DELETE is a soft-disable (`isEnabled: false`) that the Portal
 * Visibility toggle relies on, so the hard delete is opt-in via `?purge=1`.
 */
export async function purgeDraftBenefit(
  planId: string,
  category: string,
): Promise<void> {
  const res = await fetch(
    `/api/clients/${planId}/benefits/${encodeURIComponent(
      toApiBenefitCategory(category),
    )}?purge=1`,
    { method: "DELETE" },
  );
  if (!res.ok) {
    throw new Error(`Failed to discard benefit (${res.status})`);
  }
}

/**
 * Forget everything the wizard draft remembers about one plan + benefit category.
 *
 * The wizard store is a MODULE SINGLETON: unlike the page components around it, it
 * survives a client-side route change (`router.push`). Deleting a Benefit removes the row
 * and the legacy mirror entry on the server, but the DRAFT the advisor was just editing
 * stayed in memory — so re-entering the create flow for that category resumed the deleted
 * benefit. Two things went wrong there:
 *
 *   1. Step 1's existing-category guard still found the row in its read-once
 *      `categoryBenefitByApi` snapshot, so it raised "… benefits already exist".
 *   2. Step 1's pre-fill returns early for a category it has already loaded
 *      (`benefitFieldsLoadedCategories`), so the old title / description / logo / header
 *      were never re-derived from the (now row-less) snapshot.
 *
 * This makes the category look untouched again:
 *
 *   - `categoryBenefitByApi` loses the key, so the guard sees no row. The map is KEPT as
 *     an object — `undefined` means "the Benefit-row snapshot has not loaded yet", which
 *     would suspend the Step 1 / Step 3 pre-fill instead of letting it re-derive.
 *   - the per-category "already loaded / edited here" flags are dropped, so Step 1's
 *     pre-fill runs its no-row branch (the one that clears stale content) and Step 3
 *     re-resolves this category's contacts and FAQs from the snapshot.
 *   - when the draft IS for this plan + category, the benefit-scoped fields are blanked
 *     too. That closes the window between mounting Step 1 and its pre-fill landing (which
 *     has to wait for the Benefit-rows and profile requests) in which the deleted benefit
 *     would otherwise still render.
 *   - Step 3 loses this category's FAQs / support contacts plus the plan+category stamp
 *     that would otherwise stop it re-resolving them.
 *
 * A draft for another category — or another plan — is left alone.
 */
export function forgetDraftBenefit(planId: string, category: string): void {
  const label = (category || "").trim();
  if (!planId || !label) return;

  const apiCategory = toApiBenefitCategory(label);
  /** Same category under any of its spellings (label, API name, "Custom"). */
  const isThisCategory = (raw: string | null | undefined): boolean =>
    isSameBenefitCategory(raw, apiCategory);

  const store = useBenefitsWizardStore.getState();

  // ── Step 1 ──────────────────────────────────────────────────────────────────
  const step1 = store.stepData.step1;
  if (step1) {
    const rows = step1.categoryBenefitByApi;
    // Only rebuild when the snapshot actually loaded; keeping `undefined` as
    // `undefined` preserves "not loaded yet" for a plan whose rows never arrived.
    const nextRows: Record<string, any | null> | undefined = rows
      ? Object.fromEntries(
          Object.entries(rows).filter(([k]) => !isThisCategory(k)),
        )
      : undefined;

    const isSameBenefit =
      step1.planId === planId && isThisCategory(step1.benefitCategory);

    store.saveStepData(1, {
      ...step1,
      // The deleted benefit was THIS draft's target, so the draft must no longer claim
      // it. `readPersistedBenefitsDraft()` identifies a draft by `planId` +
      // `benefitCategory` alone; clearing only the content left it still pointing at the
      // deleted benefit, which made /benefits label the now-untouched row "Draft" (and
      // offered "Continue" instead of "Add"). Clearing the identity makes the draft read
      // as absent, which is exactly what a deleted benefit is.
      ...(isSameBenefit ? { planId: "", benefitCategory: "" } : {}),
      categoryBenefitByApi: nextRows,
      benefitFieldsLoadedCategories: (
        step1.benefitFieldsLoadedCategories ?? []
      ).filter((c) => !isThisCategory(c)),
      benefitLogoEditedCategories: (
        step1.benefitLogoEditedCategories ?? []
      ).filter((c) => !isThisCategory(c)),
      // Every benefit-scoped field, back to the values a never-touched benefit has —
      // the same defaults Step 1 applies when a category is entered for the first time
      // (see handleCategoryChange), so nothing here is a state the create flow could not
      // reach on its own.
      ...(isSameBenefit ? blankBenefitScopedStep1Fields(apiCategory) : {}),
    });
  }

  // ── Step 3: this category's FAQs + support contacts, and its stamp ──────────
  const step3 = store.stepData.step3;
  if (step3) {
    const stampedHere =
      step3.supportContactsPlanId === planId &&
      isThisCategory(step3.supportContactsCategory);

    store.saveStepData(3, {
      ...step3,
      faqs: [],
      faqsByCategory: Object.fromEntries(
        Object.entries(step3.faqsByCategory ?? {}).filter(
          ([k]) => !isThisCategory(k),
        ),
      ),
      supportContacts: [],
      supportContactsLoadedCategories: (
        step3.supportContactsLoadedCategories ?? []
      ).filter((c) => !isThisCategory(c)),
      ...(stampedHere
        ? { supportContactsPlanId: undefined, supportContactsCategory: undefined }
        : {}),
    });
  }

  // The persist middleware only writes while THIS module's store is hydrated. The Edit
  // Benefit page never hydrates it, so the in-memory clears above can leave the stored
  // draft untouched there — and `readPersistedBenefitsDraft()`, which /benefits uses to
  // label an untouched category "Draft", reads localStorage directly. If that stored
  // draft targets the deleted plan + category, remove it: a deleted benefit must not
  // leave behind a draft that still claims it.
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(BENEFITS_WIZARD_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as {
      state?: {
        stepData?: {
          step1?: { planId?: string; benefitCategory?: string };
        };
      };
    };
    const storedStep1 = parsed?.state?.stepData?.step1;
    const storedPlanId = String(storedStep1?.planId ?? "").trim();
    if (storedPlanId === planId && isThisCategory(storedStep1?.benefitCategory)) {
      window.localStorage.removeItem(BENEFITS_WIZARD_STORAGE_KEY);
    }
  } catch {
    // Storage unavailable (private mode) or the payload is unreadable. The in-memory
    // clear above still applies for this session.
  }
}
