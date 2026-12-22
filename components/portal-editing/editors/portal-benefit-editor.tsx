"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { BenefitsEditorPanel } from "@/components/wizard/benefits-steps/benefits-editor-panel";
import { PortalFooterDialog } from "@/components/portal-editing/portal-footer-dialog";
import { PortalBenefitDocumentsSection } from "@/components/portal-editing/editors/portal-benefit-documents-section";
import { PortalLiveBadge } from "@/components/portal-editing/portal-live-badge";
import { PortalEditorActionBar } from "@/components/portal-editing/portal-editor-action-bar";
import { PortalEditorShell } from "@/components/portal-editing/portal-editor-shell";
import { usePortalDirtyReport } from "@/components/portal-editing/portal-draft-badge";
import { usePortalAutosave } from "@/components/portal-editing/use-portal-autosave";
import { PortalBenefitVisibilityToggle } from "@/components/portal-editing/portal-benefit-visibility-toggle";
import { sameDraft } from "@/lib/portal-draft-compare";
import { usePortalEditing } from "@/components/portal-editing/portal-editing-provider";
import { usePortalPublishAccess } from "@/components/portal-editing/portal-visibility-switch";
import type {
  BenefitDisclosureCategory,
  PortalDisclaimersEnvelope,
} from "@/lib/portal-disclosures";
import { useClientPortal } from "@/contexts/client-portal-context";
import {
  normalizePortalHeaderCta,
  portalHeaderCtaMissingFields,
} from "@/lib/portal-header-cta";
import { benefitRequiredFieldNotices } from "@/lib/benefits-required-fields";
import { ACCOUNT_ACCESS_CARD_ID } from "@/lib/help-card-defaults";
import {
  HAVE_QUESTIONS_SECTION_ID,
  HOW_CAN_WE_HELP_SECTION_ID,
  QUICK_ANSWERS_SECTION_ID,
} from "@/lib/portal-section-anchors";
import {
  useBenefitsWizardStore,
  type BenefitsStep1Data,
  type BenefitsStep3Data,
} from "@/lib/benefits-wizard-store";
import { saveBenefit } from "@/lib/save-benefit";
import { getCategoryPortalVisibility } from "@/lib/portal-category-visibility";
import { normalizeKeyContactCardStyle } from "@/lib/key-contact-card-style";
import {
  normalizeTypographyThemeId,
  type TypographyThemeId,
} from "@/lib/typography-themes";
import type {
  BrandImageData,
  CompanyLogoData,
} from "@/types/new-client-wizard";

const fetcher = (url: string) => fetch(url).then((response) => response.json());

/** A deep copy for a draft baseline — plain wizard data, never functions. */
function cloneDraft<T>(value: T): T {
  return JSON.parse(JSON.stringify(value ?? null)) as T;
}

/** The stored API category for a hub route. A custom hub is the Plan Sponsor row. */
export function portalBenefitApiCategory(category: string | null): string {
  return category === "Other" ? "Company / Plan Sponsor" : category || "";
}

/**
 * Which `disclaimers.byCategory` key this hub's footer reads.
 *
 * The same four keys the benefit editor writes and the portal layout reads first
 * on a hub page; the Custom benefit is stored under "Other".
 */
const BENEFIT_DISCLOSURE_CATEGORY: Record<string, BenefitDisclosureCategory> = {
  Retirement: "Retirement",
  "Group Health": "Group Health",
  "Group Life": "Group Life",
  "Company / Plan Sponsor": "Other",
};

function logoDataFromUrl(
  url: string | null | undefined,
): CompanyLogoData | null {
  if (!url) return null;
  return {
    url,
    fileName: "image.png",
    fileSize: 0,
    width: 0,
    height: 0,
    hasTransparency: false,
    warnings: [],
  };
}

function brandImageFromUrl(
  url: string | null | undefined,
): BrandImageData | null {
  if (!url) return null;
  return {
    url,
    fileName: "background.png",
    fileSize: 0,
    width: 0,
    height: 0,
    recommendedSize: "1920 px—1080 px",
    status: "ok",
    warnings: [],
  };
}

/**
 * Map a Benefit row + the live plan onto the same Step 1 state Create/Edit
 * Benefits builds, so `BenefitsEditorPanel` renders its exact sections.
 *
 * Mirrors `handleCategoryChange` in `benefits-steps/step-1.tsx` for every field
 * the editor panel reads. `selectedPlan.keyContacts` is deliberately omitted:
 * `saveBenefit()` merges those into the plan's full contact list, and the portal
 * payload only carries the contacts visible to participants.
 */
function step1FromBenefit(input: {
  benefit: Record<string, any> | null;
  clientData: Record<string, any> | null;
  planId: string;
  apiCategory: string;
}): BenefitsStep1Data {
  const { benefit, clientData, planId, apiCategory } = input;
  const plan = clientData ?? {};
  const visibility = getCategoryPortalVisibility(plan.categoryPortalVisibility);

  const logoUrl =
    typeof benefit?.partnerLogo === "string" ? benefit.partnerLogo : "";
  const headerUrl =
    benefit?.backgroundImage || benefit?.image || plan.backgroundImg || "";
  const portrait =
    typeof plan.heroPortraitImage === "string"
      ? plan.heroPortraitImage.trim()
      : "";

  return {
    planId,
    benefitCategory: apiCategory,
    typographyTheme: normalizeTypographyThemeId(
      plan.typographyTheme,
    ) as TypographyThemeId,
    contactId: String(benefit?.contactId ?? ""),
    benefitTitle: String(benefit?.title ?? ""),
    shortDescription: String(benefit?.shortDescription ?? ""),
    companyLogo: logoDataFromUrl(logoUrl),
    landingCardImage: logoDataFromUrl(
      typeof benefit?.landingCardImage === "string"
        ? benefit.landingCardImage
        : "",
    ),
    landingCardBody: String(benefit?.landingCardBody ?? ""),
    brandImages: {
      header: brandImageFromUrl(headerUrl),
      thumbnail: null,
      secondaryBanner: null,
      favicon: null,
    },
    selectedPlan: { ...plan, keyContacts: undefined },
    benefitVisibility: {
      Retirement: visibility.Retirement !== false,
      "Group Health": visibility["Group Health"] !== false,
      "Group Life": visibility["Group Life"] !== false,
      Custom: visibility.Other !== false,
    },
    helpCards: benefit?.helpCards || undefined,
    // `null` (no choice stored yet) is carried as absent, which the editor reads
    // as the default of 3.
    ...(benefit?.helpCardColumns != null
      ? { helpCardColumns: Number(benefit.helpCardColumns) }
      : {}),
    insurancePlanId: String(benefit?.insurancePlanId ?? ""),
    insuranceLoginUrl: String(benefit?.insuranceLoginUrl ?? ""),
    insuranceBackgroundImage: String(benefit?.insuranceBackgroundImage ?? ""),
    insuranceContainerBlockOpacity:
      benefit?.insuranceContainerBlockOpacity ?? 0.8,
    providerContact: benefit?.providerContact ?? null,
    // Only carry the portrait when one exists: `saveBenefit` treats an explicit
    // empty string as "clear the saved portrait".
    ...(portrait ? { heroPortraitImage: portrait } : {}),
    heroBackgroundOpacity:
      benefit?.heroBackgroundOpacity ?? plan.heroBackgroundOpacity,
    heroContainerBlockOpacity:
      benefit?.heroContainerBlockOpacity ?? plan.heroContainerBlockOpacity,
    heroContainerInverted:
      benefit?.heroContainerInverted ?? plan.heroContainerInverted,
    heroBackgroundInverted:
      benefit?.heroBackgroundInverted ?? plan.heroBackgroundInverted,
    heroUseGradient: benefit?.heroUseGradient ?? plan.heroUseGradient,
    planVideo: benefit?.planVideo || undefined,
    planVideoFileName: benefit?.planVideoFileName || undefined,
    planVideoLabel: benefit?.planVideoLabel || undefined,
    planVideoThumbnail: benefit?.planVideoThumbnail || undefined,
    planVideoFallbackImage: benefit?.planVideoFallbackImage || undefined,
    planVideoVisible: benefit?.planVideoVisible,
    keyContactCardStyle: normalizeKeyContactCardStyle(
      benefit?.keyContactCardStyle,
    ),
    journeyHeader: String(benefit?.journeyHeader ?? ""),
    journeySubtitle: String(benefit?.journeySubtitle ?? ""),
    journeyBodyText: String(benefit?.journeyBodyText ?? ""),
    signatureMode: benefit?.signatureMode || "user",
    customClosing: benefit?.customClosing || "",
    customSignatureName: benefit?.customSignatureName || "",
    customSignatureCompany: benefit?.customSignatureCompany || "",
    customClosingBold: benefit?.customClosingBold ?? true,
    customClosingItalic: benefit?.customClosingItalic ?? false,
    customSignatureNameBold: benefit?.customSignatureNameBold ?? false,
    customSignatureNameItalic: benefit?.customSignatureNameItalic ?? false,
    customSignatureCompanyBold: benefit?.customSignatureCompanyBold ?? true,
    customSignatureCompanyItalic:
      benefit?.customSignatureCompanyItalic ?? false,
  };
}

function step3FromBenefit(
  benefit: Record<string, any> | null,
  apiCategory: string,
): BenefitsStep3Data {
  const rawFaqs = benefit?.faqs;
  const rawSupportContacts = benefit?.supportContacts;
  const faqs: BenefitsStep3Data["faqs"] = Array.isArray(rawFaqs) ? rawFaqs : [];
  const supportContacts: BenefitsStep3Data["supportContacts"] = Array.isArray(
    rawSupportContacts,
  )
    ? rawSupportContacts
    : [];
  return {
    faqs,
    supportContacts,
    faqsByCategory: apiCategory ? { [apiCategory]: faqs } : {},
  };
}

/**
 * The Benefit-row fields a Step 1/3 draft changes, in the shape the hub reads.
 *
 * The live hub renders from the Benefit API object SWR has cached, so a draft
 * only becomes visible beside the panel if it is written into that cache entry.
 * Every field this maps is one the panel owns; anything else on the row is left
 * untouched. The real write still happens in `saveBenefit()` on Save.
 */
function benefitPatchFromStepData(
  step1: BenefitsStep1Data,
  step3: BenefitsStep3Data,
): Record<string, any> {
  return {
    title: step1.benefitTitle,
    shortDescription: step1.shortDescription,
    partnerLogo: step1.companyLogo?.url ?? "",
    landingCardImage: step1.landingCardImage?.url ?? "",
    landingCardBody: step1.landingCardBody,
    backgroundImage: step1.brandImages?.header?.url ?? "",
    contactId: step1.contactId,
    insurancePlanId: step1.insurancePlanId,
    insuranceLoginUrl: step1.insuranceLoginUrl,
    insuranceBackgroundImage: step1.insuranceBackgroundImage,
    insuranceContainerBlockOpacity: step1.insuranceContainerBlockOpacity,
    providerContact: step1.providerContact,
    helpCards: step1.helpCards,
    helpCardColumns: step1.helpCardColumns,
    heroBackgroundOpacity: step1.heroBackgroundOpacity,
    heroContainerBlockOpacity: step1.heroContainerBlockOpacity,
    heroContainerInverted: step1.heroContainerInverted,
    heroBackgroundInverted: step1.heroBackgroundInverted,
    heroUseGradient: step1.heroUseGradient,
    planVideo: step1.planVideo ?? "",
    planVideoFileName: step1.planVideoFileName ?? "",
    planVideoLabel: step1.planVideoLabel ?? "",
    planVideoThumbnail: step1.planVideoThumbnail ?? "",
    planVideoFallbackImage: step1.planVideoFallbackImage ?? "",
    planVideoVisible: step1.planVideoVisible,
    keyContactCardStyle: step1.keyContactCardStyle,
    journeyHeader: step1.journeyHeader,
    journeySubtitle: step1.journeySubtitle,
    journeyBodyText: step1.journeyBodyText,
    signatureMode: step1.signatureMode,
    customClosing: step1.customClosing,
    customSignatureName: step1.customSignatureName,
    customSignatureCompany: step1.customSignatureCompany,
    customClosingBold: step1.customClosingBold,
    customClosingItalic: step1.customClosingItalic,
    customSignatureNameBold: step1.customSignatureNameBold,
    customSignatureNameItalic: step1.customSignatureNameItalic,
    customSignatureCompanyBold: step1.customSignatureCompanyBold,
    customSignatureCompanyItalic: step1.customSignatureCompanyItalic,
    faqs: step3.faqs,
    supportContacts: step3.supportContacts,
  };
}

/** Fields edited on the Account Access card inside "How Can We Help You Today?". */
const ACCOUNT_ACCESS_FIELDS = new Set([
  "insurancePlanId",
  "insuranceLoginUrl",
  "providerContact",
]);

/**
 * Where an editor field lives on the LIVE hub page beside this panel.
 *
 * The wizard and Edit Benefit previews scroll a staged copy of the hub; in the
 * portal studio the page beside the panel IS the hub, so each field has to
 * resolve to the real section. Mirrors `BenefitPortalPreview`'s field → marker
 * map, using the markers the hub sections already carry.
 */
function portalFieldScrollSelector(field: string): string | null {
  switch (field) {
    // Welcome banner — its copy (Section 4) and the branding printed on it (Section 3).
    case "messaging":
    case "benefitTitle":
    case "shortDescription":
    case "signatureMode":
    case "customClosing":
    case "customSignatureName":
    case "customSignatureCompany":
    case "companyLogo":
    case "brandImagesHeader":
    case "keyContactImage":
    case "heroPortraitImage":
      return "#portal-welcome-banner";
    // Journey / video section — the shared section renders these markers.
    case "planVideo":
    case "planVideoFileName":
    case "planVideoThumbnail":
    case "planVideoLabel":
    case "planVideoFallbackImage":
      return '[data-preview-field="planVideo"]';
    case "journeyHeader":
      return '[data-preview-field="journeyHeader"]';
    case "journeySubtitle":
      return '[data-preview-field="journeySubtitle"]';
    case "journeyBodyText":
      return '[data-preview-field="journeyBodyText"]';
    // "How Can We Help You Today?" — the section or the card inside it.
    case "helpCards":
      return `#${HOW_CAN_WE_HELP_SECTION_ID}`;
    case "insurancePlanId":
    case "insuranceLoginUrl":
    case "providerContact":
      return `[data-help-card="${ACCOUNT_ACCESS_CARD_ID}"]`;
    // Quick Answers.
    case "quickAnswers":
      return `#${QUICK_ANSWERS_SECTION_ID}`;
    // "Have Questions?" — the closing band the key contact card style is drawn on.
    case "haveQuestions":
    case "keyContactCardStyle":
      return `#${HAVE_QUESTIONS_SECTION_ID}`;
    default:
      return null;
  }
}

/**
 * Portal benefit hub editor.
 *
 * Hydrates the Create/Edit Benefits wizard store from this hub's live Benefit
 * row and renders the exact same [`BenefitsEditorPanel`](components/wizard/benefits-steps/benefits-editor-panel.tsx)
 * used by Create Benefits Step 2 and Edit Benefit's Preview tab — same sections,
 * same inputs, same behaviour.
 *
 * The store is a DRAFT: each change is mapped onto the cached Benefit object (and
 * the plan-level slices the hub reads) so the page beside the panel repaints at
 * once, but nothing is written until Save. Cancel refetches the saved row and
 * re-seeds the panel from it.
 */
export function PortalBenefitEditor() {
  const {
    target,
    planId,
    canEditFunction,
    isOpen,
    closePanel,
    beginSave,
    finishSave,
    failSave,
    resetSave,
    patchClientData,
    refetchPortal,
    focusRequest,
  } = usePortalEditing();
  const { clientData } = useClientPortal();
  const { mutate } = useSWRConfig();
  /**
   * Whether the panel leads with "Visibility". The switch itself refuses the same
   * viewers, but the SECTION must be omitted for them too: an empty Section 1 above
   * everything else reads as a broken panel.
   */
  const { mayPublish } = usePortalPublishAccess();

  const canEditBenefit = canEditFunction("create_benefits");
  const category = target?.category ?? null;
  const apiCategory = portalBenefitApiCategory(category);
  const benefitKey =
    planId && apiCategory
      ? `/api/clients/${planId}/benefits/${encodeURIComponent(
          apiCategory,
        )}?forPortal=1&withTopics=1`
      : null;

  const { data, error } = useSWR(benefitKey, fetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 60_000,
  });

  const [hydrated, setHydrated] = useState(false);
  const hydratedKeyRef = useRef<string | null>(null);
  /**
   * The Steps/hub data as they were LOADED — the comparison for "is this a
   * change?". A one-way "touched a field" flag stayed on after a revert, so the
   * header badge (and Save) never came back to clean on their own.
   */
  const baselineStepsRef = useRef<{
    step1: BenefitsStep1Data | null;
    step3: BenefitsStep3Data | null;
  } | null>(null);
  const baselineDisclaimersRef = useRef<unknown>(undefined);
  const skipFirstChangeRef = useRef(true);
  const savingRef = useRef(false);
  /**
   * Moves on every edit so the autosave debounce restarts on each keystroke —
   * `isDirty` is already true for the second one and would not.
   */
  const [draftVersion, setDraftVersion] = useState(0);
  // The draft effect needs the newest plan without re-subscribing on every patch.
  const clientDataRef = useRef(clientData);
  clientDataRef.current = clientData;

  /**
   * The footer disclosure is a PLAN field, not a Benefit row: the hub page reads
   * `byCategory[thisCategory]` off `clientData`, and `saveBenefit()` deliberately
   * drops Step 5 so a portal save can never rewrite another benefit's documents or
   * disclaimers. So it is patched for the live footer and written to the plan in
   * the same Save, tracked by this flag.
   */
  const disclaimersDirtyRef = useRef(false);
  const disclosureCategory =
    BENEFIT_DISCLOSURE_CATEGORY[apiCategory] ?? "Other";
  const disclosureLabel =
    String(
      (data?.benefit as { title?: string } | undefined)?.title || "",
    ).trim() ||
    (category === "Other" ? "Custom Benefit" : category || apiCategory);

  const handleDisclaimersChange = useCallback(
    (next: PortalDisclaimersEnvelope) => {
      // The ref is what the write reads to know the plan needs the PUT; the badge
      // is derived from `clientData.disclaimers` vs its baseline below.
      disclaimersDirtyRef.current = true;
      // Live preview: the layout resolves this hub's footer from this value.
      patchClientData({ disclaimers: next });
      setDraftVersion((value) => value + 1);
    },
    [patchClientData],
  );

  /** Re-seed both steps from a Benefit row + plan, without marking a draft. */
  const hydrateFrom = useCallback(
    (benefit: Record<string, any> | null, plan: Record<string, any> | null) => {
      setHydrated(false);
      const store = useBenefitsWizardStore.getState();
      const step1 = step1FromBenefit({
        benefit,
        clientData: plan,
        planId,
        apiCategory,
      });
      const step3 = step3FromBenefit(benefit, apiCategory);
      store.saveStepData(1, step1);
      store.saveStepData(3, step3);
      // What the panel now shows becomes the baseline the badge compares to.
      baselineStepsRef.current = {
        step1: cloneDraft(step1),
        step3: cloneDraft(step3),
      };
      baselineDisclaimersRef.current = plan?.disclaimers;
      skipFirstChangeRef.current = true;
      setHydrated(true);
    },
    [planId, apiCategory],
  );

  // The editor panel reads the wizard store directly, so hydration is what makes
  // its sections show this hub's saved values.
  useEffect(() => {
    if (!benefitKey || !clientData) return;
    if (data === undefined && !error) return;
    if (hydratedKeyRef.current === benefitKey) return;

    hydratedKeyRef.current = benefitKey;
    hydrateFrom(
      (data?.benefit ?? null) as Record<string, any> | null,
      clientData as Record<string, any>,
    );
  }, [benefitKey, clientData, data, error, hydrateFrom]);

  const stepData = useBenefitsWizardStore((state) => state.stepData);

  /**
   * The badge follows the DRAFT: edit a field and set it back, and this is false
   * again. `hydrated` gates it so the loading pass is never reported as a change.
   */
  const baselineSteps = baselineStepsRef.current;
  const isDirty =
    hydrated &&
    (baselineSteps == null ||
      !sameDraft(stepData.step1 ?? null, baselineSteps.step1) ||
      !sameDraft(stepData.step3 ?? null, baselineSteps.step3) ||
      !sameDraft(clientData?.disclaimers, baselineDisclaimersRef.current));
  usePortalDirtyReport(isDirty);

  /**
   * Any store change after hydration is a user edit. Repaint the hub from the
   * draft (SWR cache + the plan-level slices the page reads) and light up the
   * action bar; nothing is written until Save.
   */
  useEffect(() => {
    if (!hydrated) return;
    if (skipFirstChangeRef.current) {
      skipFirstChangeRef.current = false;
      return;
    }

    const step1 = stepData.step1 as BenefitsStep1Data | undefined;
    if (!benefitKey || !step1) return;
    // A real edit: restart the autosave's quiet period.
    setDraftVersion((value) => value + 1);

    const patch = benefitPatchFromStepData(
      step1,
      (stepData.step3 ?? {}) as BenefitsStep3Data,
    );
    void mutate(
      benefitKey,
      (current: any) =>
        current?.benefit
          ? { ...current, benefit: { ...current.benefit, ...patch } }
          : current,
      { revalidate: false },
    );

    // Some of this panel edits the PLAN, not the Benefit row: the typography
    // theme, the key-contact portrait and Section 1's header button. The hub
    // chrome reads all three straight off `clientData`, so they are patched
    // there as well — otherwise those sections would only change on reload.
    const planPatch: Record<string, unknown> = {};
    if (step1.typographyTheme !== undefined) {
      planPatch.typographyTheme = step1.typographyTheme;
    }
    // `""` is meaningful here — `saveBenefit` treats it as "clear the saved
    // portrait" — so patch whenever the key exists, not only when it is truthy.
    if (typeof step1.heroPortraitImage === "string") {
      planPatch.heroPortraitImage = step1.heroPortraitImage;
    }
    const headerCta = (step1 as any).headerCta;
    if (headerCta !== undefined) {
      const currentPlan = (clientDataRef.current ?? {}) as Record<string, any>;
      // `patchClientData` merges at the top level, so the blob is merged here to
      // keep the rest of `employeePortalPreview` intact.
      planPatch.employeePortalPreview = {
        ...((currentPlan.employeePortalPreview as Record<string, unknown>) ??
          {}),
        headerCta,
      };
    }
    if (Object.keys(planPatch).length) patchClientData(planPatch);
  }, [stepData, hydrated, benefitKey, mutate, patchClientData]);

  // ── Scroll the live hub page to the region being edited ──
  // The panel dispatches `benefitsPreviewScrollTo` when a control is focused or
  // changed. In Create/Edit Benefit that scrolls the preview beside the panel;
  // here the page beside it IS the live hub, so scroll the page itself to the
  // section the field belongs to.
  useEffect(() => {
    if (!isOpen) return;
    const handleScroll = (event: Event) => {
      const field = (event as CustomEvent<{ field?: string }>).detail?.field;
      if (!field) return;
      const selector = portalFieldScrollSelector(field);
      if (!selector) return;
      requestAnimationFrame(() => {
        // The Account Access card can be hidden from the layout; the section
        // that holds it is still the right place to land.
        const target =
          document.querySelector<HTMLElement>(selector) ??
          (ACCOUNT_ACCESS_FIELDS.has(field)
            ? document.querySelector<HTMLElement>(
                `#${HOW_CAN_WE_HELP_SECTION_ID}`,
              )
            : null);
        target?.scrollIntoView?.({ behavior: "smooth", block: "start" });
      });
    };
    window.addEventListener("benefitsPreviewScrollTo", handleScroll);
    return () =>
      window.removeEventListener("benefitsPreviewScrollTo", handleScroll);
  }, [isOpen]);

  /**
   * Write the drafted Steps 1/3 through the shared benefit save path.
   *
   * Called by the autosave a beat after the last edit and reports whether the
   * server accepted the write, so a failure stops the loop instead of retrying
   * the same draft forever.
   */
  const save = useCallback(async (): Promise<boolean> => {
    if (!planId) return false;
    // A write is already on its way; this draft rides the next pass.
    if (savingRef.current) return true;
    const snapshot = useBenefitsWizardStore.getState().stepData;
    if (!snapshot.step1?.planId) return true;

    // Section 1's Portal Header button: while Login is selected its Login URL is
    // required, and while Schedule a Call is selected the booking link and button
    // label are. Report it through the shared save status rather than persisting
    // an incomplete header.
    const headerCta = normalizePortalHeaderCta(
      snapshot.step1.headerCta ??
        (snapshot.step1 as any)?.selectedPlan?.employeePortalPreview?.headerCta,
    );
    const missingHeaderCtaFields = portalHeaderCtaMissingFields(headerCta);
    if (missingHeaderCtaFields.length > 0) {
      // ONE error toast per missing field, as in Create/Edit Benefit: the shared
      // save-status toast reports the first, and every other missing field gets
      // its own toast with a button that scrolls the panel to that input.
      const notices = benefitRequiredFieldNotices(missingHeaderCtaFields);
      if (notices.length === 0) {
        failSave(
          "Add the Portal Header Button's required fields in Section 1 to save.",
        );
      } else {
        failSave(notices[0].title);
        notices.slice(1).forEach((notice) =>
          toast.error(notice.title, {
            id: `benefit-field-${notice.field}`,
            description: notice.description,
            duration: 6000,
            action: {
              label: "Show field",
              onClick: () => {
                document
                  .querySelector(`[data-field="${notice.field}"]`)
                  ?.scrollIntoView({ behavior: "smooth", block: "center" });
              },
            },
          }),
        );
      }
      return false;
    }

    // The portal only owns Steps 1 and 3. Drop any Steps 4/5 left by an
    // unrelated dashboard draft so this save can never rewrite another
    // benefit's documents or disclaimers.
    const portalStepData = {
      ...snapshot,
      step4: undefined,
      step5: undefined,
    };

    savingRef.current = true;
    beginSave();
    try {
      const result = await saveBenefit(portalStepData);
      if (!result.success) {
        throw new Error(result.error || "Could not save this benefit.");
      }

      // The disclosure rides the plan, not the Benefit row (see
      // `disclaimersDirtyRef`): written here so one pass commits both.
      const sentDisclaimers = clientDataRef.current?.disclaimers;
      if (disclaimersDirtyRef.current) {
        const response = await fetch(`/api/clients/${planId}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ disclaimers: sentDisclaimers }),
        });
        if (!response.ok) {
          const body = await response.json().catch(() => null);
          throw new Error(
            body?.error ||
              "This benefit was saved, but its footer disclosure was not.",
          );
        }
      }

      // Only what was SENT becomes the baseline: an edit that landed while the
      // request was in flight is still a draft, and the autosave writes it on its
      // next pass instead of having it swallowed here.
      baselineStepsRef.current = {
        step1: cloneDraft(
          (portalStepData.step1 ?? null) as BenefitsStep1Data | null,
        ),
        step3: cloneDraft(
          (portalStepData.step3 ?? null) as BenefitsStep3Data | null,
        ),
      };
      baselineDisclaimersRef.current = sentDisclaimers;
      disclaimersDirtyRef.current = !sameDraft(
        clientDataRef.current?.disclaimers,
        sentDisclaimers,
      );
      finishSave();
      // The saved row is the source of truth now — drop the optimistic cache.
      if (benefitKey) await mutate(benefitKey);
      return true;
    } catch (saveFailure) {
      // Keep the draft and its live preview so the advisor can retry.
      failSave(
        saveFailure instanceof Error
          ? saveFailure.message
          : "Could not save this benefit.",
      );
      return false;
    } finally {
      savingRef.current = false;
    }
  }, [planId, benefitKey, mutate, beginSave, finishSave, failSave]);

  // No Save button: the panel writes itself a beat after the last edit.
  usePortalAutosave({ isDirty, version: draftVersion, save });

  /**
   * Throw the draft away: refetch the saved Benefit row and the plan, then
   * re-seed both wizard steps. The hub repaints from the refetched sources.
   */
  const cancel = useCallback(async () => {
    if (savingRef.current) return;
    disclaimersDirtyRef.current = false;
    resetSave();

    const fresh = await refetchPortal();
    const refreshed = benefitKey ? await mutate(benefitKey) : undefined;
    const benefit = ((refreshed as any)?.benefit ??
      data?.benefit ??
      null) as Record<string, any> | null;
    const plan = (fresh ?? clientDataRef.current ?? null) as Record<
      string,
      any
    > | null;
    hydrateFrom(benefit, plan);
  }, [benefitKey, mutate, refetchPortal, resetSave, data, hydrateFrom]);

  if (!canEditBenefit) {
    return (
      <PortalEditorShell eyebrow="Benefit Editor" title="Editing Panel">
        <p className="p-6 text-sm text-muted-foreground">
          You don&rsquo;t have permission to edit this benefit&rsquo;s page
          details.
        </p>
      </PortalEditorShell>
    );
  }

  if (!hydrated) {
    return (
      <PortalEditorShell eyebrow="Benefit Editor" title="Editing Panel">
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading benefit…
        </div>
      </PortalEditorShell>
    );
  }

  return (
    <BenefitsEditorPanel
      isOpen={isOpen}
      isAnimating={isOpen}
      onClose={closePanel}
      // Section 1 — can participants reach this hub? Same visibility switch the
      // Benefits table shows, so arranging the page and publishing it live in one
      // panel. Omitted (and the numbering closes up) for a viewer who may not publish.
      visibilitySection={
        mayPublish ? (
          <PortalBenefitVisibilityToggle category={apiCategory} />
        ) : undefined
      }
      // The portal's red Live tag, next to the plan/category badge. The write's
      // status is the panel's shared autosave toast.
      headerBadgePrefix={<PortalLiveBadge />}
      planCompanyName={String(clientData?.companyName || "")}
      companyWebsite={clientData?.companyWebsite || ""}
      // A hub page's blue button (and the layout's "Edit footer") asks for a
      // section; the panel scrolls its own body to that anchor.
      focusRequest={focusRequest}
      // A light grey tool surface, matching the portal's other editor panels.
      surfaceClassName="bg-gray-100 dark:bg-gray-900"
      // The way out, docked to the panel's own footer. The write's status is the
      // panel's shared autosave toast.
      footer={<PortalEditorActionBar />}
      // Quick Answers writes placements through its own endpoint. The page beside
      // this panel renders its questions from the BENEFIT payload, so the board is
      // patched in here the moment a topic moves — the row leaves the section in the
      // same frame instead of after this benefit GET came back (seconds).
      onTopicsBoardChange={(board) => {
        if (!benefitKey) return;
        void mutate(
          benefitKey,
          (current: { topics?: Record<string, unknown> } | undefined) =>
            current
              ? {
                  ...current,
                  topics: {
                    ...(current.topics ?? {}),
                    featured: board.featured,
                    groups: board.groups,
                    hiddenCount: board.hidden.length,
                  },
                }
              : current,
          { revalidate: false },
        );
      }}
      // Reconciliation only: the cache above is already correct, so a slow refetch
      // can no longer hold the page back.
      onTopicsSaved={() => {
        if (benefitKey) void mutate(benefitKey);
      }}
      // Section 8: the plan's own files — the ones this hub lists under
      // "Documents & Forms". They are `Document` rows, not benefit draft fields,
      // so the editor writes the library directly and the page re-reads it; there
      // is nothing here for the panel's Save to carry.
      benefitDocumentsSection={
        planId ? (
          <PortalBenefitDocumentsSection
            planId={planId}
            benefitCategory={apiCategory}
            brandColor={String(clientData?.brandColor || "#1F3A60")}
            secondaryColor={String(clientData?.secondaryColor || "#6B7280")}
          />
        ) : undefined
      }
      // Section 10: this hub's own footer disclosure, as the same full-width
      // dialog the other portal panels use — scoped to THIS benefit's
      // `byCategory` row. There is no `onSave`: the panel's own Save bar writes
      // the benefit and the disclosure together, exactly as before.
      extraSections={[
        {
          title: "Disclosure",
          content: (
            <PortalFooterDialog
              value={
                (clientData as { disclaimers?: unknown } | null)?.disclaimers
              }
              fallbackText={String(
                (clientData as { advisorDisclaimer?: string } | null)
                  ?.advisorDisclaimer || "",
              )}
              organizationName={
                String(
                  (
                    clientData as {
                      branding?: { organizationName?: string };
                    } | null
                  )?.branding?.organizationName || "",
                ) || String(clientData?.companyName || "")
              }
              companyName={String(clientData?.companyName || "")}
              brandColor={String(clientData?.brandColor || "#1F3A60")}
              secondaryColor={String(clientData?.secondaryColor || "#6B7280")}
              scope={{
                kind: "benefit",
                category: disclosureCategory,
                label: disclosureLabel,
              }}
              onChange={handleDisclaimersChange}
              onCancel={() => void cancel()}
            />
          ),
        },
      ]}
    />
  );
}
