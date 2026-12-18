import { mergeUserBenefitWithHubDefaults } from "@/lib/hub-benefit-defaults";
import { contactCompanyLogoForCategory } from "@/lib/benefit-contacts";
import { resolvePersistedDocumentCategory } from "@/lib/document-category";
import { mergeDisclaimersPayload } from "@/lib/disclaimer-constants";
import {
  fetchClientOnce,
  invalidateClientCache,
  invalidateBenefitRowsCache,
} from "@/lib/fetch-client";
import { uploadDataUrlToR2 } from "@/lib/upload-to-r2";
import {
  normalizeContactImagesToR2,
  type BrandingSlot,
} from "@/lib/branding-r2";
import {
  BenefitsActionError,
  benefitsActionErrorFromResponse,
  benefitsTooLargeError,
  describeBenefitsSaveError,
  isBenefitsPayloadTooLarge,
} from "@/lib/benefits-errors";
import {
  sanitizeBenefitsPayloadForSave,
  uploadBenefitDataUrl,
} from "@/lib/benefits-payload";
import type { BenefitsWizardState } from "@/lib/benefits-wizard-store";
import type { BenefitsCategory } from "@/types/new-client-wizard";

/** Default benefit entries used when the plan has no benefits list yet (so finish-setup doesn't wipe other categories). */
export const DEFAULT_BENEFIT_CATEGORIES: {
  id: string;
  title: string;
  category: BenefitsCategory;
  href: string;
  buttonText: string;
}[] = [
  {
    id: "retirement",
    title: "Retirement Plan Benefits",
    category: "Retirement",
    href: "/retirement",
    buttonText: "RETIREMENT BENEFITS>",
  },
  {
    id: "health",
    title: "Health Insurance",
    category: "Group Health",
    href: "/health-insurance",
    buttonText: "HEALTH BENEFITS>",
  },
  {
    id: "life",
    title: "Life Insurance",
    category: "Group Life",
    href: "/life-insurance",
    buttonText: "LIFE INSURANCE BENEFITS>",
  },
  {
    id: "wellness",
    title: "Wellness Programs",
    category: "Company / Plan Sponsor",
    href: "/wellness-programs",
    buttonText: "WELLNESS BENEFITS>",
  },
];

export function normalizeCategory(cat: string | null | undefined): string {
  return (cat || "").toLowerCase().trim().replace(/\s+/g, " ");
}

/** True when the row is stored in R2 (object key or placeholder file). */
function isR2DocumentRow(doc: {
  storageKey?: string;
  file?: string;
  fileUrl?: string;
}): boolean {
  const sk = (doc.storageKey && String(doc.storageKey).trim()) || "";
  if (sk) {
    return sk.startsWith("org/") || (sk.includes("/") && sk.length > 8);
  }
  const f =
    (doc.file && String(doc.file)) ||
    (doc.fileUrl && String(doc.fileUrl)) ||
    "";
  return f.trim() === "r2:stored";
}

export interface SaveBenefitResult {
  success: boolean;
  /** The actionable description shown as the toast body. */
  error?: string;
  /** The actionable toast title when the failure has known copy. */
  title?: string;
  status?: number;
}

/**
 * Persist a benefit (and its related contacts/documents/disclaimers) for the
 * plan/category described by the wizard `stepData`.
 *
 * Extracted from the original `submitBenefits()` in the Create Benefit wizard so
 * the wizard and the inline "Edit Benefit" page share one merge implementation.
 * Callers own UI concerns (toasts, step navigation, loading state).
 */
export async function saveBenefit(
  stepData: BenefitsWizardState["stepData"],
): Promise<SaveBenefitResult> {
  const step1Data = stepData.step1;
  const step3Data = stepData.step3;
  const step4Data = stepData.step4;
  const step5Data = stepData.step5;
  const planId = step1Data?.planId;

  // Fallback: read plan video from dedicated per-category localStorage (zustand store may lose it during nav)
  const cat = step1Data?.benefitCategory || "Retirement";
  const lsKey1 =
    typeof window !== "undefined"
      ? localStorage.getItem("benefits-plan-video-key-" + cat)
      : null;
  // Also check old "Custom" key (renamed to "Company / Plan Sponsor")
  const lsKey2 =
    cat === "Company / Plan Sponsor" && typeof window !== "undefined"
      ? localStorage.getItem("benefits-plan-video-key-Custom")
      : null;
  const planVideo = step1Data?.planVideo || lsKey1 || lsKey2 || undefined;
  const lsFn1 =
    typeof window !== "undefined"
      ? localStorage.getItem("benefits-plan-video-filename-" + cat)
      : null;
  const lsFn2 =
    cat === "Company / Plan Sponsor" && typeof window !== "undefined"
      ? localStorage.getItem("benefits-plan-video-filename-Custom")
      : null;
  const planVideoFileName =
    step1Data?.planVideoFileName || lsFn1 || lsFn2 || undefined;

  if (!planId) {
    return {
      success: false,
      title: "This benefit isn’t linked to a plan",
      error:
        "Return to Step 1, select the plan this benefit belongs to, then try saving again.",
    };
  }

  try {
    // 1. Load the current client data to merge. Shared single-flight cache — Steps 1-5
    // have almost always just read this same row, so this no longer costs a request.
    const client = await fetchClientOnce(planId);
    if (!client) {
      throw new BenefitsActionError({
        title: "Couldn’t load this plan",
        description:
          "We couldn’t read the plan this benefit belongs to. Check your connection, then try saving again. Your changes are still here.",
      });
    }

    // Benefit logo fallback: the Key Contact the advisor built for this category carries
    // the partner's company logo (Create Client → Key Contacts). When Branding never
    // resolved one — a draft that skipped it, a publish from a later step — that logo is
    // still the right default, and it must beat the static hub default. A logo the advisor
    // uploaded or explicitly cleared for this category stays untouched.
    const logoEditedForCategory = (
      step1Data?.benefitLogoEditedCategories ?? []
    ).includes(step1Data?.benefitCategory || "");
    const categoryContactLogo =
      !step1Data?.companyLogo?.url && !logoEditedForCategory
        ? contactCompanyLogoForCategory(
            Array.isArray(client.keyContacts)
              ? client.keyContacts
              : client.keyContacts?.contacts || [],
            step1Data?.benefitCategory,
            { primaryContactId: step1Data?.contactId },
          )
        : "";
    const partnerLogoUrl = step1Data?.companyLogo?.url || categoryContactLogo;

    // Upload any freshly cropped images to R2 BEFORE building the save body.
    // Both the client PUT and the Benefit PUT carry these values, and inline
    // base64 copies are what pushed the request past the serverless body limit.
    const uploadImage = async (
      value: string | null | undefined,
      slot: BrandingSlot,
      fileName: string,
    ): Promise<string | undefined> => {
      const uploaded = await uploadBenefitDataUrl({
        value,
        clientId: planId,
        fileName,
        slot,
      });
      return typeof uploaded === "string" && uploaded.length > 0
        ? uploaded
        : undefined;
    };
    const savedPartnerLogoUrl = await uploadImage(
      partnerLogoUrl,
      "logo",
      step1Data?.companyLogo?.fileName || "benefit-logo.png",
    );
    const savedHeaderImageUrl = await uploadImage(
      step1Data?.brandImages?.header?.url,
      "background",
      step1Data?.brandImages?.header?.fileName || "benefit-background.png",
    );
    const savedLandingCardImageUrl = await uploadImage(
      step1Data?.landingCardImage?.url,
      "background",
      "benefit-landing-card.png",
    );
    const savedInsuranceBackgroundImage = await uploadImage(
      step1Data?.insuranceBackgroundImage,
      "background",
      "insurance-background.png",
    );
    const savedPlanVideoThumbnail = await uploadImage(
      step1Data?.planVideoThumbnail,
      "background",
      "plan-video-thumbnail.png",
    );
    const savedPlanVideoFallbackImage = await uploadImage(
      step1Data?.planVideoFallbackImage,
      "background",
      "plan-video-fallback.png",
    );

    // 2. Edited category row: merge with hub defaults so image / copy / CTA match other cards
    // (saving only partial data was leaving the portal with empty description, image, and button text).
    const newBenefit = mergeUserBenefitWithHubDefaults(
      {
        id: step1Data?.benefitCategory.toLowerCase().replace(/\s+/g, "-"),
        title: step1Data?.benefitTitle,
        shortDescription: step1Data?.shortDescription,
        image: savedHeaderImageUrl,
        partnerLogo: savedPartnerLogoUrl,
        landingCardImage: savedLandingCardImageUrl,
        landingCardBody: step1Data?.landingCardBody,
        contactId: step1Data?.contactId,
        category: step1Data?.benefitCategory,
        planVideo,
        planVideoFileName,
        heroBackgroundOpacity: step1Data?.heroBackgroundOpacity,
        heroContainerBlockOpacity: step1Data?.heroContainerBlockOpacity,
        heroContainerInverted: step1Data?.heroContainerInverted,
        heroBackgroundInverted: step1Data?.heroBackgroundInverted,
        heroUseGradient: step1Data?.heroUseGradient,
        journeyHeader: step1Data?.journeyHeader,
        journeySubtitle: step1Data?.journeySubtitle,
        journeyBodyText: step1Data?.journeyBodyText,
        helpCards: step1Data?.helpCards,
        helpCardColumns: step1Data?.helpCardColumns,
      },
      step1Data?.benefitCategory,
      { saveMode: true },
    ) as any;
    // Use the benefitVisibility toggle from Step 1 (default true = published)
    newBenefit.isEnabled =
      (step1Data?.benefitVisibility ?? {})[step1Data?.benefitCategory || ""] ??
      true;

    // Support contacts for this category, with the Step 1 Key Contact always seeded
    // in and marked as THE primary. Step 3 is where the advisor toggles contacts
    // on/off, but when they never did, the category page would render nothing while
    // My Benefits Team already showed that person — so the primary is persisted as
    // a member here, and the same list is written to both the Benefit row and the
    // legacy preview mirror so the two read paths cannot disagree.
    //
    // Exactly one entry carries `isPrimary`. This used to only *add* the primary
    // when it was missing, so changing the Key Contact left the previous person
    // flagged too, and the portal kept featuring them. The benefit's pick is what
    // every hub resolves from (see `benefitPrimaryContactId`), so it has to be
    // exclusive.
    const categorySupportContacts = (() => {
      // Read through a local: TypeScript will not carry the optional-chain
      // narrowing into the array spread.
      const rawStep3Contacts = step3Data?.supportContacts;
      const list = Array.isArray(rawStep3Contacts) ? [...rawStep3Contacts] : [];
      const primaryId = (step1Data?.contactId || "").trim();
      if (!primaryId) return list;
      const withSinglePrimary = list.map((entry: any) => ({
        ...entry,
        isPrimary: String(entry?.contactId || "") === primaryId,
      }));
      if (withSinglePrimary.some((entry: any) => entry.isPrimary)) {
        return withSinglePrimary;
      }
      return [
        {
          contactId: primaryId,
          title: "",
          description: "",
          enabled: true,
          isPrimary: true,
        },
        ...withSinglePrimary,
      ];
    })();

    // Include Step 3 FAQs and support contacts for this benefit category
    if (step3Data?.faqs) {
      newBenefit.faqs = step3Data.faqs;
    }
    if (categorySupportContacts.length > 0) {
      newBenefit.supportContacts = categorySupportContacts;
    }

    // Include Plan Video from Step 2 for this benefit category
    if (planVideo) {
      newBenefit.planVideo = planVideo;
      newBenefit.planVideoFileName = step1Data.planVideoFileName;
    }

    // 3. Always preserve all 4 categories: merge existing + default placeholders, then set the one we edited
    const currentBenefits =
      client.employeePortalPreview?.benefits ??
      client.employeePortalPreview?.previewData?.benefits ??
      [];
    const editingCategory = (step1Data?.benefitCategory || "").trim();
    const editingNorm = normalizeCategory(editingCategory);

    const updatedBenefits = DEFAULT_BENEFIT_CATEGORIES.map((d) => {
      const norm = normalizeCategory(d.category);
      if (norm === editingNorm) return newBenefit;
      const existing = (currentBenefits as any[]).find(
        (b: any) => normalizeCategory(b.category) === norm,
      );
      if (existing) {
        return mergeUserBenefitWithHubDefaults(existing, d.category, {
          saveMode: true,
        }) as any;
      }
      return mergeUserBenefitWithHubDefaults(
        {
          id: d.id,
          title: d.title,
          category: d.category,
          href: d.href,
          buttonText: d.buttonText,
          isEnabled: true,
        },
        d.category,
        { saveMode: true },
      ) as any;
    });

    // 4. Update keyContacts if we have new local ones or EDITED existing ones (like headshots)
    const existingContacts = Array.isArray(client.keyContacts)
      ? client.keyContacts
      : client.keyContacts?.contacts || [];
    const wizardPlanContacts = step1Data?.selectedPlan?.keyContacts;
    const localContacts = Array.isArray(wizardPlanContacts)
      ? wizardPlanContacts
      : wizardPlanContacts?.contacts || [];

    // Merge: Prefer local (wizard) data for existing IDs, then add truly new ones
    const updatedContactsList = existingContacts.map((ec: any) => {
      const localUpdate = localContacts.find(
        (lc: any) => lc.id === ec.id || (lc.email === ec.email && ec.email),
      );
      return localUpdate ? { ...ec, ...localUpdate } : ec;
    });

    const newContactsToAdd = localContacts.filter(
      (lc: any) =>
        !existingContacts.some(
          (ec: any) => ec.id === lc.id || (lc.email === ec.email && ec.email),
        ),
    );

    const finalContactsList = await normalizeContactImagesToR2(
      [...updatedContactsList, ...newContactsToAdd],
      planId,
    );

    // 5. Update documents for this category
    const currentDocuments = client.documents || [];
    // Other categories: compare hub labels (DB may store "retirement" R2 slug vs "Retirement" in wizard)
    const editingHub = resolvePersistedDocumentCategory(
      "Document",
      step1Data?.benefitCategory,
    );
    const otherCategoryDocuments = currentDocuments.filter((d: any) => {
      const docHub = resolvePersistedDocumentCategory(d.type, d.category);
      return docHub !== editingHub;
    });

    // Current-category documents: wizard Step 4 is the source of truth, BUT if the store rehydrated
    // empty (navigated away, refresh) while the DB still has R2 rows from auto-persist, merge in API
    // rows for this category so we never send an empty list and delete everything.
    //
    // IMPORTANT: step4List may contain documents from ALL categories. Filter to only the current
    // editingHub to avoid duplicating other-category documents when concatenated with
    // retirementPlanDocuments below.
    const step4List = (step4Data?.documents || []) as any[];
    const step4ForCurrentCategory = step4List.filter(
      (d) =>
        resolvePersistedDocumentCategory(
          d.type || "Document",
          d.category,
          d.storageKey,
        ) === editingHub,
    );
    const fromApiThisHub = (currentDocuments as any[]).filter((d) => {
      // Accept both "Document" and the legacy "other" type so documents
      // uploaded from the Documents page before the type-normalization fix
      // are not silently dropped from this category on completion.
      const t = String(d.type ?? "Document").toLowerCase();
      if (t === "spd" || t === "sbc") return false;
      return (
        resolvePersistedDocumentCategory(d.type, d.category) === editingHub
      );
    });
    // Deduplicate by both ID AND storageKey: step4 may have temp-ID docs whose
    // storageKey matches real-ID docs from the API (e.g., auto-persisted R2 uploads).
    // Without storageKey matching, both the temp-ID and real-ID versions would be
    // included, doubling the documents on every completion.
    const step4IdSet = new Set(
      step4ForCurrentCategory.map((d) => String(d.id ?? "")),
    );
    const step4KeySet = new Set(
      step4ForCurrentCategory
        .map((d) => (d.storageKey ? String(d.storageKey).trim() : ""))
        .filter(Boolean),
    );
    const onlyOnServer = fromApiThisHub.filter((d) => {
      if (step4IdSet.has(String(d.id))) return false;
      const apiKey = (d.storageKey && String(d.storageKey).trim()) || "";
      if (apiKey && step4KeySet.has(apiKey)) return false;
      return true;
    });
    const mergedForCurrentCategory = [
      ...step4ForCurrentCategory,
      ...onlyOnServer,
    ];

    const newDocuments = mergedForCurrentCategory.map((doc: any) => {
      // `GET /api/clients` documents use `title`/`fileUrl`; wizard Step 4 uses `name`/`file`
      const fromClientApi = doc.name == null && doc.title != null;
      if (fromClientApi) {
        const isR2 = isR2DocumentRow(doc);
        const sk = (doc.storageKey && String(doc.storageKey).trim()) || "";
        let fileData: string = (doc.fileUrl as string) || doc.file;
        if (isR2) {
          fileData = "r2:stored";
        } else if (
          fileData &&
          !String(fileData).startsWith("data:") &&
          !String(fileData).startsWith("/api/") &&
          !String(fileData).startsWith("http")
        ) {
          fileData = `data:application/pdf;base64,${fileData}`;
        }
        return {
          id: doc.id,
          name: doc.title,
          fileName: doc.fileName,
          file: fileData,
          ...(isR2 && sk ? { storageKey: sk } : {}),
          type: "Document",
          category: step1Data?.benefitCategory,
          language: doc.language || "EN",
          shortDescription: doc.shortDescription || "",
          expirationDate: doc.expirationDate || undefined,
        };
      }

      const isR2 = isR2DocumentRow(doc);
      let fileData: string | undefined = doc.file;
      if (
        !isR2 &&
        fileData &&
        !fileData.startsWith("data:") &&
        !fileData.startsWith("/api/")
      ) {
        fileData = `data:application/pdf;base64,${fileData}`;
      }
      if (isR2) {
        fileData = "r2:stored";
      }
      const sk = (doc.storageKey && String(doc.storageKey).trim()) || "";
      return {
        id: doc.id,
        name: doc.name || doc.originalFileName,
        fileName: doc.originalFileName || doc.name,
        file: fileData,
        ...(isR2 && sk ? { storageKey: sk } : {}),
        type: "Document",
        category: step1Data?.benefitCategory,
        language: doc.language || "EN",
        shortDescription: doc.shortDescription || "",
        expirationDate: doc.expirationDate || undefined,
      };
    });

    // 6. Final save
    // Map other categories' `Document` rows. MUST pass storageKey for R2 or PUT will skip r2:stored after delete.
    const retirementPlanDocuments = otherCategoryDocuments
      .filter((d: any) => d.type === "Document")
      .map((d: any) => {
        const isR2 = isR2DocumentRow(d);
        const sk = (d.storageKey && String(d.storageKey).trim()) || "";
        return {
          id: d.id,
          name: d.title,
          fileName: d.fileName,
          file: isR2 ? "r2:stored" : d.fileUrl,
          ...(isR2 && sk ? { storageKey: sk } : {}),
          type: "Document",
          category: d.category,
          language: d.language,
          shortDescription: d.shortDescription,
          // Carry the Review Date (and category hints) through the plan-level
          // PUT, which replaces Document rows — without this the review date is
          // dropped for every document outside the hub being saved.
          ...(d.expirationDate ? { expirationDate: d.expirationDate } : {}),
          ...(d.categorySuggested
            ? { categorySuggested: d.categorySuggested }
            : {}),
          ...(d.categoryConfidence != null
            ? { categoryConfidence: d.categoryConfidence }
            : {}),
        };
      });

    // Derive categoryPortalVisibility from benefitVisibility toggles
    const visibilityForComplete = step1Data?.benefitVisibility ?? {};
    const categoryPortalVisibilityForComplete: Record<string, boolean> = {
      Retirement: visibilityForComplete["Retirement"] !== false,
      "Group Health": visibilityForComplete["Group Health"] !== false,
      "Group Life": visibilityForComplete["Group Life"] !== false,
      Other: visibilityForComplete["Custom"] !== false,
    };

    // Include Step 5 disclaimers in the payload. Step 5 stores per-category
    // disclaimers via `byCategory` (one per category). The flat `disclaimers`
    // array is no longer written to avoid duplicating the same disclaimers.
    const step5ByCategory =
      step5Data?.byCategory &&
      typeof step5Data.byCategory === "object" &&
      Object.keys(step5Data.byCategory).length > 0
        ? step5Data.byCategory
        : undefined;

    // Welcome-banner portrait (a PLAN-level field).
    //
    // The Key Contact Image card keeps a fresh crop as a DATA URL so the Portal
    // Preview paints it immediately — this is the one place it becomes storage.
    // Uploading here (and only here) means a cancelled edit never writes the
    // image, and the base64 never lands in the Client row.
    //
    // `undefined` stays `undefined` so the key is omitted from the payload: a page
    // that never loaded the portrait must not clear the saved one. An explicit ""
    // (the card's Remove) is kept and clears it server-side.
    const draftHeroPortrait =
      typeof step1Data?.heroPortraitImage === "string"
        ? step1Data.heroPortraitImage.trim()
        : undefined;
    let heroPortraitImage: string | undefined = draftHeroPortrait;
    if (draftHeroPortrait && draftHeroPortrait.startsWith("data:")) {
      heroPortraitImage =
        (await uploadDataUrlToR2({
          dataUrl: draftHeroPortrait,
          fileName: "key-contact-image.png",
          clientId: planId,
          subPath: "key-contact-image",
        })) ?? undefined;
      if (!heroPortraitImage) {
        throw new BenefitsActionError({
          title: "Couldn’t upload the key contact image",
          description:
            "Check your internet connection, then try saving again. Your changes are still here.",
        });
      }
    }

    const updatePayload = {
      keyContacts: finalContactsList,
      // See `heroPortraitImage` above: only sent when the draft actually carried one.
      ...(heroPortraitImage !== undefined ? { heroPortraitImage } : {}),
      // Portal typography theme (Step 2 selection — see lib/typography-themes.ts).
      typographyTheme: step1Data?.typographyTheme,
      employeePortalPreview: {
        ...client.employeePortalPreview,
        benefits: updatedBenefits,
        // Persist insurance section fields inside employeePortalPreview (JSON field)
        insurancePlanId: step1Data?.insurancePlanId || "",
        insuranceLoginUrl: step1Data?.insuranceLoginUrl || "",
        insuranceBackgroundImage: savedInsuranceBackgroundImage || "",
        insuranceContainerBlockOpacity:
          step1Data?.insuranceContainerBlockOpacity ?? 0.8,
        // Provider / recordkeeper for this category (rendered beside the
        // account-access block). Mirrored into the legacy preview too so both
        // read paths agree during the dual-write transition.
        providerContact: step1Data?.providerContact ?? null,
        // Explicitly persist help cards and hero overlay settings
        helpCards: step1Data?.helpCards,
        heroBackgroundOpacity: step1Data?.heroBackgroundOpacity ?? 1.0,
        heroContainerBlockOpacity: step1Data?.heroContainerBlockOpacity ?? 0.67,
        heroContainerInverted: step1Data?.heroContainerInverted ?? false,
        heroBackgroundInverted: step1Data?.heroBackgroundInverted ?? false,
        heroUseGradient: step1Data?.heroUseGradient ?? false,
      },
      categoryPortalVisibility: categoryPortalVisibilityForComplete,
      // Merge over the stored envelope rather than replacing it: `footerBackground`
      // (and any other slice written from another editor) must survive a publish, or
      // the portal footer reverts to the primary colour on every page.
      ...(step5ByCategory
        ? {
            disclaimers: mergeDisclaimersPayload((client as any).disclaimers, {
              byCategory: step5ByCategory,
            }),
          }
        : {}),
    };

    // Only include documentsData if documents actually changed in the wizard.
    // Sending documentsData always triggers a DELETE + RECREATE of all Document-type
    // docs on the server. If the user is just editing a benefit without touching
    // documents, skip documentsData to avoid any risk of duplication.
    const finalRetirementDocs = [...retirementPlanDocuments, ...newDocuments];

    // Only a genuinely NEW document forces this payload.
    //
    // `documentsData` makes the server DELETE every Document-type row for the client
    // and recreate it from this list, so sending it when nothing was added churns every
    // document id and rewrites the whole set for no reason.
    //
    // `onlyOnServer.length > 0` used to force it, which fired on any plan where the DB
    // simply held more rows than the store had rehydrated — and it protected nothing,
    // because OMITTING `documentsData` leaves the documents completely untouched.
    const hasWizardAddedDocs = step4ForCurrentCategory.some((d) => {
      // Temp IDs (doc-, temp-, plan-doc-, optional-doc-) indicate wizard-added docs
      const sid = String(d.id ?? "");
      return (
        sid.startsWith("temp-") ||
        sid.startsWith("doc-") ||
        sid.startsWith("plan-doc-") ||
        sid.startsWith("optional-doc-")
      );
    });

    // Never send an empty desired set — the take-it-or-leave-it replace would clear
    // the plan's documents. Step 4 removes a document through its own DELETE
    // immediately, so an empty list here never means "delete everything".
    const hasNewOrChangedDocs =
      hasWizardAddedDocs && finalRetirementDocs.length > 0;

    if (hasNewOrChangedDocs) {
      (updatePayload as any).documentsData = {
        retirementPlanDocuments: finalRetirementDocs,
        // Preserve other types
        otherDocuments: currentDocuments.filter(
          (d: any) =>
            d.type !== "Document" && d.type !== "SPD" && d.type !== "SBC",
        ),
        spdFile: currentDocuments.find((d: any) => d.type === "SPD")
          ? {
              fileName: currentDocuments.find((d: any) => d.type === "SPD")
                ?.fileName,
              file: currentDocuments.find((d: any) => d.type === "SPD")
                ?.fileUrl,
            }
          : null,
        sbcFile: currentDocuments.find((d: any) => d.type === "SBC")
          ? {
              fileName: currentDocuments.find((d: any) => d.type === "SBC")
                ?.fileName,
              file: currentDocuments.find((d: any) => d.type === "SBC")
                ?.fileUrl,
            }
          : null,
      };
    }

    const updateBody = JSON.stringify(
      sanitizeBenefitsPayloadForSave(updatePayload),
    );
    if (isBenefitsPayloadTooLarge(updateBody)) {
      throw benefitsTooLargeError();
    }
    const updateResponse = await fetch(`/api/clients/${planId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: updateBody,
    });
    if (!updateResponse.ok) {
      const detail = await updateResponse
        .json()
        .then((value: any) => value?.error)
        .catch(() => null);
      throw benefitsActionErrorFromResponse({
        status: updateResponse.status,
        error: typeof detail === "string" ? detail : undefined,
      });
    }
    const updateResult = await updateResponse.json().catch(() => null);
    if (!updateResult?.success) {
      throw benefitsActionErrorFromResponse({
        status: updateResponse.status,
        error:
          typeof updateResult?.error === "string"
            ? updateResult.error
            : undefined,
      });
    }
    // The row just changed — drop the cached copy so any reader that follows (the
    // benefits PUT's dual-write below, or a step that mounts right after) sees it.
    invalidateClientCache(planId);

    // Persist the edited benefit (including "How Can We Help You Today?" help
    // cards) to the Benefit row so the live Benefits Hub pages show it. The
    // client PUT above only writes employeePortalPreview; the live Hub pages
    // read the Benefit row first. Non-blocking — completion already succeeded.
    const benefitCategory =
      step1Data?.benefitCategory === "Custom"
        ? "Company / Plan Sponsor"
        : step1Data?.benefitCategory;
    if (benefitCategory) {
      const benefitPayload = sanitizeBenefitsPayloadForSave({
        title: step1Data?.benefitTitle || benefitCategory,
        shortDescription: step1Data?.shortDescription || null,
        partnerLogo: savedPartnerLogoUrl || null,
        backgroundImage: savedHeaderImageUrl || null,
        landingCardImage: savedLandingCardImageUrl || null,
        landingCardBody: step1Data?.landingCardBody || null,
        planVideo: step1Data?.planVideo || null,
        planVideoFileName: step1Data?.planVideoFileName || null,
        planVideoLabel: step1Data?.planVideoLabel || null,
        planVideoThumbnail: savedPlanVideoThumbnail || null,
        // Image shown instead of a video (editor's "Default Image" card). Null
        // clears it back to the category's stock image.
        planVideoFallbackImage: savedPlanVideoFallbackImage || null,
        // "Show on page" — `undefined` leaves the stored value alone, so a save
        // from a step that never touched the toggle cannot flip it off.
        planVideoVisible: step1Data?.planVideoVisible,
        // Section 8's key contact card style. Same patch semantics: a save that
        // never opened the section leaves the stored style alone.
        keyContactCardStyle: step1Data?.keyContactCardStyle,
        journeyHeader: step1Data?.journeyHeader || null,
        journeySubtitle: step1Data?.journeySubtitle || null,
        journeyBodyText: step1Data?.journeyBodyText || null,
        insurancePlanId: step1Data?.insurancePlanId || "",
        insuranceLoginUrl: step1Data?.insuranceLoginUrl || "",
        insuranceBackgroundImage: savedInsuranceBackgroundImage || "",
        insuranceContainerBlockOpacity:
          step1Data?.insuranceContainerBlockOpacity ?? null,
        helpCards: step1Data?.helpCards || null,
        // 3 or 4 cards per row. Null means "the shipped default (3)", so a
        // draft that never chose a value writes nothing meaningful.
        helpCardColumns: step1Data?.helpCardColumns ?? null,
        // Persist Step 3 FAQs + support contacts to the Benefit row (the
        // source read by the wizard's Step 1 pre-population and by the live
        // hub pages) — they were previously only written to the legacy
        // employeePortalPreview JSON, so a fresh session couldn't restore
        // them and Step 3 required re-selecting the support contact.
        faqs: step3Data?.faqs ?? null,
        // Seeded above so the Benefit row and the legacy mirror agree.
        supportContacts:
          categorySupportContacts.length > 0 ? categorySupportContacts : null,
        providerContact: step1Data?.providerContact ?? null,
      });
      const benefitBody = JSON.stringify(benefitPayload);
      if (isBenefitsPayloadTooLarge(benefitBody)) {
        throw benefitsTooLargeError();
      }
      const benefitResponse = await fetch(
        `/api/clients/${planId}/benefits/${encodeURIComponent(
          benefitCategory,
        )}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: benefitBody,
        },
      );
      // The response MUST be checked.
      //
      // This write is what creates the Benefit row, and that row is what the Benefits list
      // reads a category's status from. Swallowing the failure left the row absent while the
      // caller reported success — so the advisor saw "created successfully" next to a card
      // still marked "Not Created". While this route was broken by the Postgres migration
      // that is precisely what happened, and it took a report of "the 500 and the wrong
      // status" to surface, because the two symptoms looked like separate bugs.
      if (!benefitResponse.ok) {
        const detail = await benefitResponse
          .json()
          .then((body: any) => body?.error)
          .catch(() => null);
        throw benefitsActionErrorFromResponse({
          status: benefitResponse.status,
          error: typeof detail === "string" ? detail : undefined,
        });
      }
      // The benefits PUT writes the Benefit row and dual-writes
      // `employeePortalPreview.benefits`, so both cached reads are stale after it runs.
      invalidateClientCache(planId);
      invalidateBenefitRowsCache(planId);
    }

    // Notify any open portal views that benefits have changed (triggers re-fetch in ClientPortalProvider)
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("benefits-updated", { detail: { clientId: planId } }),
      );
    }

    return { success: true };
  } catch (error: any) {
    if (error instanceof BenefitsActionError) {
      return {
        success: false,
        title: error.title,
        error: error.description,
        status: error.status,
      };
    }
    const copy = describeBenefitsSaveError({ error: error?.message });
    return {
      success: false,
      title: copy.title,
      error: copy.description,
    };
  }
}
