"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { mutate as mutateSwr } from "swr";
import {
  ArrowLeft,
  ExternalLink,
  Loader2,
  Pencil,
  Save,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import {
  HEADER_TAB_TRIGGER_CLASS,
  HEADER_TABS_LIST_CLASS,
} from "@/lib/header-tabs";
import { useBenefitsWizardStore } from "@/lib/benefits-wizard-store";
import { benefitsDraftSignature } from "@/lib/benefits-wizard-dirty";
import { saveBenefit } from "@/lib/save-benefit";
import {
  BenefitsActionError,
  BENEFITS_DELETE_ERROR,
  describeBenefitsActionError,
  type BenefitsErrorCopy,
} from "@/lib/benefits-errors";
import {
  blankBenefitScopedStep1Fields,
  draftTargetsBenefit,
  forgetDraftBenefit,
  isSameBenefitCategory,
  purgeDraftBenefit,
} from "@/lib/benefit-draft";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  invalidateClientCache,
  invalidateBenefitRowsCache,
} from "@/lib/fetch-client";
import { persistPlanSelection } from "@/lib/plan-selector-storage";
import {
  normalizePortalHeaderCta,
  portalHeaderCtaMissingFields,
} from "@/lib/portal-header-cta";
import { benefitRequiredFieldNotices } from "@/lib/benefits-required-fields";
import { usePageTitleContext } from "@/hooks/usePageTitleContext";
import { useAutosave } from "@/hooks/useAutosave";
import type { SaveStatus } from "@/components/layout/save-status-badge";
import { SaveStatusToast } from "@/components/layout/save-status-toast";
import {
  getBenefitPortalSegment,
  getBenefitsHubOpenPortalUrl,
} from "@/lib/marketing/hub-url";
import { withCommentsRail } from "@/lib/comments/portal-surface";
import {
  BENEFIT_TITLE_MAX_LENGTH,
  displayCategoryName,
  isCustomHubCategory,
  isPlaceholderBenefitName,
} from "@/lib/benefit-custom-name";
import {
  BenefitsStep1,
  BenefitsStep3,
  BenefitsStep4,
  BenefitsStep5,
} from "@/components/wizard/benefits-steps";
import { EditBenefitPreviewSection } from "@/components/pages/benefits/edit-benefit-preview-section";
import { CommentAnchor } from "@/components/comments/comment-anchor";
import { CommentableField } from "@/components/comments/commentable-field";
import { useCommentSurface } from "@/components/comments/comment-mode-provider";

/**
 * Edit Benefit tabs — mirrors the Edit Plan page (`/edit-client/[id]`): the tab
 * bar renders inside the fixed header.
 *
 * - **Branding** renders Step 1's accordions exactly as the wizard does
 *   (Benefit Logo, Messaging, Key Contact, Documents).
 * - **Preview** renders [`EditBenefitPreviewSection`](components/pages/benefits/edit-benefit-preview-section.tsx)
 *   — the live portal preview beside an inline Editing Panel (typography,
 *   branding, messaging, plan video, help cards, insurance). Like Edit Plan's
 *   Preview tab, the in-page header is hidden there; Cancel + Save Changes live
 *   in the fixed bottom action bar (which owns Save on every tab) and the preview
 *   shrinks while the panel is open.
 */
const EDIT_TABS = [
  { id: "branding", label: "Branding" },
  { id: "preview", label: "Preview" },
  { id: "contacts", label: "Contacts" },
  { id: "documents", label: "Documents" },
  { id: "disclaimers", label: "Disclosures" },
] as const;

type EditTabId = (typeof EDIT_TABS)[number]["id"];

/**
 * Phrase the advisor must type to unlock Delete Benefit. Deleting removes the whole
 * benefit page and cannot be undone, so a single click is too cheap a confirmation.
 */
const DELETE_BENEFIT_PHRASE = "delete benefit";

/**
 * Tabs that render Step 1 VISIBLY. Every other tab keeps a hidden instance mounted
 * instead (see the render below), so the store stays populated everywhere without
 * showing Step 1's accordions.
 *
 * Contacts is deliberately NOT here: it shows only the support team (Step 3).
 */
const STEP1_VISIBLE_TABS: EditTabId[] = ["branding"];

interface BenefitEditPageProps {
  planId: string;
  category: string;
}

export function BenefitEditPage({ planId, category }: BenefitEditPageProps) {
  const router = useRouter();
  const { setTitle, setSubtitle } = usePageTitleContext();
  const [activeTab, setActiveTab] = useState<EditTabId>("branding");
  /**
   * True while the draft may still be re-seeded by the page itself: on entry, and
   * right after a tab switch, the steps that mount fill the shared draft from the
   * server (Step 1's plan + Benefit-row pre-fill, Step 4's documents, Step 5's
   * disclaimers). Those writes are the app loading, not the advisor editing, so
   * the autosave baseline follows them until the advisor's first pointer or key
   * event — see the subscription in the autosave section below.
   */
  const absorbingSeedsRef = useRef(true);

  /**
   * Open a tab, re-arming that absorption: the tab being opened mounts a step
   * that re-seeds the draft from the server before the advisor can touch it.
   */
  const selectTab = (tab: EditTabId) => {
    absorbingSeedsRef.current = true;
    setActiveTab(tab);
  };
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [isHydrated, setIsHydrated] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  // Type-to-confirm gate for the delete dialog.
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  // Trimmed + case-insensitive: forgiving about a pasted trailing space, but still
  // requires the phrase to be typed rather than merely acknowledged.
  const isDeleteConfirmed =
    deleteConfirmText.trim().toLowerCase() === DELETE_BENEFIT_PHRASE;
  // Portal target for the tab bar — the Header renders <div id="header-tabs-portal" />
  // and we portal the TabsList into it so it appears inside the fixed header while
  // staying within the <Tabs> React context (same pattern as Edit Plan).
  const [headerPortalTarget, setHeaderPortalTarget] = useState<HTMLElement | null>(
    null,
  );

  const step1Data = useBenefitsWizardStore((s) => s.stepData.step1);
  const saveStepData = useBenefitsWizardStore((s) => s.saveStepData);
  const selectedPlan = step1Data?.selectedPlan as any;
  const companyName = selectedPlan?.companyName || "";

  // Local draft for the Custom Benefit Name input. `null` = untouched (show the resolved value
  // below); a string (including "") = the advisor's own text, so clearing the field is not undone
  // by the fallback. Reset when the route points at another plan or benefit.
  const [customNameDraft, setCustomNameDraft] = useState<string | null>(null);
  // True once the advisor edits the name here, so the load-time sync below never fights them.
  const customNameEditedRef = useRef(false);
  // Step 1 renders its own skeleton while it loads the plan; the name field sits above it, so it
  // must not appear until Step 1 reports ready (see `BenefitsStep1`'s `onReady`).
  const [step1Ready, setStep1Ready] = useState(false);
  useEffect(() => {
    setCustomNameDraft(null);
    customNameEditedRef.current = false;
    setStep1Ready(false);
  }, [planId, category]);

  // Comments: this page is the comment surface for this benefit category. A Benefit row
  // may not exist yet, but threads key off (plan, category), so commenting is available.
  useCommentSurface({
    clientId: planId,
    targetType: "benefit",
    category,
    persisted: true,
  });

  /**
   * Load the Custom benefit's SAVED name straight from its Benefit row.
   *
   * The field's value otherwise comes from the persisted wizard draft AND Step 1's cached row
   * snapshot, both of which can lag a rename made elsewhere (the Benefits list, another session) —
   * which is exactly why this page showed a stale name while Browse Benefits showed the current
   * one. `fetchBenefitRowsOnce` caches rows for 5s, so this read deliberately bypasses it with
   * `cache: "no-store"`. When the DB holds a name it re-seeds `benefitTitle` — the column
   * `saveBenefit()` writes — so the field, the page header and Step 1's Messaging headline all
   * show the same value. An advisor who has already typed here is left alone, and an empty DB
   * value leaves the existing draft/row fallbacks in place.
   */
  useEffect(() => {
    if (!planId || !isCustomHubCategory(category)) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(
          `/api/clients/${encodeURIComponent(planId)}/benefits/${encodeURIComponent(
            "Company / Plan Sponsor",
          )}`,
          { cache: "no-store", credentials: "same-origin" },
        );
        if (!res.ok) return;
        const body = await res.json().catch(() => null);
        if (cancelled || customNameEditedRef.current) return;
        const saved =
          typeof body?.benefit?.title === "string" ? body.benefit.title.trim() : "";
        if (!saved) return;
        const current = (useBenefitsWizardStore.getState().stepData.step1 ||
          {}) as Record<string, unknown>;
        if (current.benefitTitle !== saved) {
          saveStepData(1, { ...current, benefitTitle: saved });
        }
      } catch {
        // Fall back to the draft/row value already in the store.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [planId, category, saveStepData]);

  /**
   * The Custom benefit's name.
   *
   * The wizard's "Custom Category Name" input lives in the Plan & Benefit Selection card, which is
   * hidden in edit mode (`!isEditMode` inside `BenefitsStep1`), and `benefitTitle` is only hydrated
   * from the Benefit row by `handleCategoryChange` — which edit mode never calls. So the name is
   * read from the live draft when it holds a real one, and otherwise from the persisted Benefit row
   * this plan already loaded into the store (`categoryBenefitByApi`, keyed by the API-spelled
   * category). `isPlaceholderBenefitName` filters out the storage label and the generated
   * "Welcome to …" headline, neither of which is a name.
   */
  const storedCustomName = isPlaceholderBenefitName(step1Data?.benefitTitle)
    ? ""
    : String(step1Data?.benefitTitle ?? "").trim();
  const rowCustomName = String(
    (step1Data?.categoryBenefitByApi as any)?.["company / plan sponsor"]?.title ?? "",
  ).trim();
  const customBenefitName = customNameDraft ?? (storedCustomName || rowCustomName);

  const handleCustomNameChange = (value: string) => {
    customNameEditedRef.current = true;
    setCustomNameDraft(value);
    const current = useBenefitsWizardStore.getState().stepData.step1 || {};
    saveStepData(1, { ...current, benefitTitle: value });
  };

  /**
   * The category the header names.
   *
   * `category` arrives API-spelled, so the Custom hub reaches this page as its STORAGE key
   * and the subtitle read "Acme Corp - Company / Plan Sponsor". `customBenefitName` is the
   * advisor's own name for that hub (read from the draft or the Benefit row), and for every other
   * category `displayCategoryName` simply returns the category back.
   */
  const displayCategory = displayCategoryName(category, customBenefitName);

  useEffect(() => {
    setHeaderPortalTarget(document.getElementById("header-tabs-portal"));
  }, []);

  // Load the persisted draft, then point Step 1 at this plan + category so its
  // pre-fill effects populate the store for every tab.
  //
  // The wizard store is a module singleton that outlives client-side navigation, so the
  // draft may still be the benefit the advisor was editing a moment ago. Continuing THAT
  // draft here carried its Intro Headline (and copy, images, journey…) onto this category:
  // editing a Custom benefit's Intro Headline then made the same headline appear on
  // Retirement, Health and Life, and saving there wrote it to their rows. So only a draft
  // that already targets this plan + category is resumed (a refresh keeps in-session
  // edits); anything else starts this benefit clean and lets Step 1's pre-fill adopt its
  // own Benefit row.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      await useBenefitsWizardStore.persist.rehydrate();
      if (cancelled) return;
      const current = useBenefitsWizardStore.getState().stepData.step1 || {
        planId: "",
        benefitCategory: "",
        contactId: "",
        benefitTitle: "",
      };
      const sameBenefitDraft = draftTargetsBenefit(current, planId, category);
      const samePlan =
        String(current.planId ?? "").trim() === String(planId ?? "").trim();
      const isThisCategory = (raw: string | null | undefined) =>
        draftTargetsBenefit({ planId, benefitCategory: raw }, planId, category);
      const seed = sameBenefitDraft
        ? { ...current, benefitTitle: current.benefitTitle || category }
        : {
            ...current,
            // Plan-level fields survive the switch; the previous plan's snapshots do not.
            ...(samePlan
              ? {}
              : { selectedPlan: undefined, categoryBenefitByApi: undefined }),
            ...blankBenefitScopedStep1Fields(category),
            // Drop this category's "already loaded" markers so Step 1's pre-fill re-derives
            // its branding, copy and title from THIS benefit's row.
            benefitFieldsLoadedCategories: (
              current.benefitFieldsLoadedCategories ?? []
            ).filter((c) => !isThisCategory(c)),
            benefitLogoEditedCategories: (
              current.benefitLogoEditedCategories ?? []
            ).filter((c) => !isThisCategory(c)),
          };
      // A (re)entry is a fresh load, so let the baseline follow load-time writes again —
      // and take it from the LIVE store after the seed, not from the render that scheduled
      // this effect. Step 1 mounts with the plan and its Benefit rows already cached, so
      // its pre-fill can write before the page's passive effects flush; a baseline taken
      // from the stale render then disagreed with the store and the page reported
      // "Saving automatically…" → "All changes saved" the moment it opened.
      absorbingSeedsRef.current = true;
      useBenefitsWizardStore.getState().saveStepData(1, {
        ...seed,
        planId,
        benefitCategory: category,
      });
      setSavedSignature(
        benefitsDraftSignature(useBenefitsWizardStore.getState().stepData),
      );
      persistPlanSelection("benefits", planId);
      setIsHydrated(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [planId, category]);

  useEffect(() => {
    setTitle("Edit Benefit");
  }, [setTitle]);

  useEffect(() => {
    setSubtitle(companyName ? `${companyName} - ${displayCategory}`.replace(/ - $/, "") : "");
    return () => setSubtitle("");
  }, [companyName, displayCategory, setSubtitle]);

  // Deep link may target a tab, e.g. "/edit-benefit/<planId>/<category>?tab=documents".
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("tab");
    if (requested && EDIT_TABS.some((t) => t.id === requested)) {
      setActiveTab(requested as EditTabId);
    }
  }, []);

  // True while the Preview tab's inline Editing Panel is open
  // (`EditBenefitPreviewSection` dispatches `step5EditorStateChange`). Mirrors
  // Edit Client's `planEditorOpen`: used to offset the fixed bottom action bar so
  // its buttons clear the rail-collapsed sidebar *and* the panel.
  const [previewEditorOpen, setPreviewEditorOpen] = useState(false);
  useEffect(() => {
    const handler = (e: any) => setPreviewEditorOpen(!!e?.detail?.isOpen);
    window.addEventListener("step5EditorStateChange" as any, handler);
    return () =>
      window.removeEventListener("step5EditorStateChange" as any, handler);
  }, []);

  /**
   * Take the advisor to the Preview tab's Editing Panel, landed on a Portal
   * Header Button input (`fieldId`) — the field that is holding the save.
   *
   * The tab switch is a plain state update, but the panel belongs to the Preview
   * tab: it only exists once that tab has mounted. So the jump rides the same
   * `openBenefitsEditor` event the preview's own edit pencils dispatch (which
   * opens the panel, scrolls the input into view and focuses it), deferred a
   * tick so the Preview tab — and its listener — is mounted before it fires.
   */
  const openPortalHeaderField = (fieldId: string) => {
    selectTab("preview");
    window.setTimeout(() => {
      window.dispatchEvent(
        new CustomEvent("openBenefitsEditor", {
          detail: { sectionId: "headerCta", fieldId },
        }),
      );
    }, 0);
  };

  /**
   * Persist every section using the shared `saveBenefit()` helper (identical
   * merge logic to the Create Benefit wizard). Per-field autosave from the step
   * components keeps the draft current in between.
   *
   * `silent` is the page's own autosave mode: a debounced write must not announce
   * itself (or a not-yet-complete draft) with a toast — the bottom bar reports
   * the outcome instead. The explicit Save keeps every message.
   */
  const handleSave = async (
    options: { silent?: boolean } = {},
  ): Promise<boolean> => {
    // Re-assert the Custom benefit's name before saving.
    //
    // `benefitTitle` is the field `saveBenefit()` writes to `Benefit.title`, and for the Custom
    // hub that column IS the benefit's name. This page seeds `benefitTitle` from the route's
    // category key (a placeholder), and Step 1's own "Custom Category Name" input — the only
    // thing that would restore the saved name — is hidden in edit mode (`!isEditMode`). So the
    // value could still be the placeholder at save time, and `saveBenefit()` wrote
    // "Company / Plan Sponsor" over the name; `/api/benefits` then returned it and Browse
    // Benefits fell back to "Custom". Writing the field's current value here means what the
    // advisor sees in the input is exactly what is saved.
    if (isCustomHubCategory(category)) {
      const current = (useBenefitsWizardStore.getState().stepData.step1 ||
        {}) as Record<string, unknown>;
      const name = customBenefitName.trim();
      if (name && current.benefitTitle !== name) {
        saveStepData(1, { ...current, benefitTitle: name });
      }
    }

    const stepData = useBenefitsWizardStore.getState().stepData;
    if (!stepData.step1?.planId) {
      if (!options.silent) {
        toast.error("This benefit isn’t linked to a plan", {
          description:
            "Return to Step 1, select the plan this benefit belongs to, then try saving again.",
        });
      }
      return false;
    }
    // The Your Benefits at a Glance Card is required. Its image and body live on
    // Step 1's Branding tab, which may not be the tab the Save button was pressed
    // from — so each missing half gets its OWN toast naming it, with the same
    // "Open Branding" button.
    const landingCardNotices: {
      id: string;
      title: string;
      description: string;
    }[] = [];
    if (!stepData.step1?.landingCardImage?.url?.trim())
      landingCardNotices.push({
        id: "benefit-field-landingCardImage",
        title: "Your Benefits at a Glance Card image is required",
        description:
          "Add the card image in Branding → Your Benefits at a Glance Card before saving.",
      });
    if (!(stepData.step1?.landingCardBody || "").trim())
      landingCardNotices.push({
        id: "benefit-field-landingCardBody",
        title: "Your Benefits at a Glance Card body text is required",
        description:
          "Add the card body text in Branding → Your Benefits at a Glance Card before saving.",
      });
    if (landingCardNotices.length > 0) {
      if (!options.silent) {
        landingCardNotices.forEach((notice) =>
          toast.error(notice.title, {
            id: notice.id,
            description: notice.description,
            action: {
              label: "Open Branding",
              onClick: () => setActiveTab("branding"),
            },
          }),
        );
      }
      return false;
    }
    // Section 1's Portal Header button: while Login is selected the Login URL is
    // required (the button opens that address in a new tab), and while Schedule
    // a Call is selected the booking link and button label are both required.
    const headerCta = normalizePortalHeaderCta(
      stepData.step1?.headerCta ??
        (stepData.step1 as any)?.selectedPlan?.employeePortalPreview
          ?.headerCta,
    );
    const missingHeaderCtaFields = portalHeaderCtaMissingFields(headerCta);
    if (missingHeaderCtaFields.length > 0) {
      if (!options.silent) {
        // ONE toast per missing field, from the same copy the Create Benefit
        // wizard uses — each names its own field and carries the button that
        // opens the Editing Panel on it.
        benefitRequiredFieldNotices(missingHeaderCtaFields).forEach((notice) =>
          toast.error(notice.title, {
            id: `benefit-field-${notice.field}`,
            description: notice.description,
            // Written out even when undefined: Sonner merges same-id toasts, so
            // an omitted key would keep a previous attempt's button.
            action: openPreviewAction(notice.field),
          }),
        );
      }
      return false;
    }
    setSaving(true);
    try {
      const result = await saveBenefit(stepData);
      if (!result.success) {
        const copy = result.title
          ? { title: result.title, description: result.error || "" }
          : describeBenefitsActionError(new Error(result.error || ""));
        throw new BenefitsActionError(copy, result.status);
      }
      setSaved(true);
      setAutosaveFailure(null);
      if (!options.silent) toast.success("Benefit saved successfully!");
      setTimeout(() => setSaved(false), 2500);

      // Browse Benefits is a different route with its own SWR cache for `/api/benefits`, so a
      // rename would not show there until that read refetched — the delay the advisor saw.
      // Patch the cached payload in place so the new name is on screen the moment they navigate
      // back, and let the next read confirm it. Only the Custom hub has a name distinct from its
      // category label.
      if (isCustomHubCategory(category)) {
        const newName = customBenefitName.trim();
        if (newName) {
          void mutateSwr(
            "/api/benefits",
            (current: any) =>
              current?.benefits
                ? {
                    ...current,
                    benefits: current.benefits.map((row: any) =>
                      row.planId === planId &&
                      (row.category === "Company / Plan Sponsor" ||
                        row.visibilityKey === "Other")
                        ? { ...row, title: newName }
                        : row,
                    ),
                  }
                : current,
            { revalidate: false },
          );
        }
      }
      return true;
    } catch (error: any) {
      console.error("Benefit save error:", error);
      const copy = describeBenefitsActionError(error);
      if (!options.silent) {
        toast.error(copy.title, {
          description: copy.description,
          duration: 6000,
        });
      } else {
        setAutosaveFailure(copy);
      }
      return false;
    } finally {
      setSaving(false);
    }
  };

  // ── Autosave ───────────────────────────────────────────────────────────────
  // The page writes itself a beat after the last edit (see
  // [`useAutosave`](../../../hooks/useAutosave.ts:1)). The bottom bar keeps an
  // explicit Save only while the draft cannot be written yet: the Glance Card is
  // required, and the advisor has to see that before it disappears behind a
  // silently failing save.
  const stepDataAll = useBenefitsWizardStore((s) => s.stepData);

  /**
   * One string that changes whenever an ADVISOR EDIT changes what `saveBenefit`
   * would write.
   *
   * The projection drops the load-time bookkeeping the pre-fill writes (the
   * plan snapshot, the Benefit-row snapshot, the loaded-category markers) — see
   * [`benefitsDraftSignature`](../../../lib/benefits-wizard-dirty.ts:1) — so
   * Step 1 re-running its pre-fill (a tab remount, say) is not an edit.
   */
  const draftSignature = useMemo(
    () => benefitsDraftSignature(stepDataAll),
    [stepDataAll],
  );

  /**
   * What the last write committed. `null` until the page has hydrated, so the
   * load-time seeding is never mistaken for an edit.
   */
  const [savedSignature, setSavedSignature] = useState<string | null>(null);
  useEffect(() => {
    if (!isHydrated || savedSignature !== null) return;
    // Read the LIVE draft rather than this render's `draftSignature`: a step's load-time
    // write can land between the render that hydrated the page and this effect, and its
    // subscriber had no baseline to follow yet. Seeding the baseline from the stale render
    // left the page dirty the instant it opened.
    setSavedSignature((current) =>
      current !== null
        ? current
        : benefitsDraftSignature(useBenefitsWizardStore.getState().stepData),
    );
  }, [isHydrated, savedSignature]);

  /**
   * Let the baseline follow the loading writes until the advisor does something.
   *
   * The steps share this draft with the page and they fill it from the server as
   * they load: Step 1 fetches the plan and the Benefit rows and pre-fills the
   * branding/messaging fields, Step 4 loads the documents, Step 5 seeds the
   * disclaimers — and all of that again whenever a tab mounts its step. Those
   * writes are the app's own loading, not work the advisor did, but every one of
   * them moved the signature, so the page reported "Saving…" and wrote the
   * server's own data straight back on open and on every tab switch.
   *
   * So while the advisor has not touched anything since the page opened or the
   * tab changed, the baseline follows the store and the draft stays clean. The
   * first pointer or key event freezes it, and from then on a changed draft is
   * an edit the autosave writes. A write only ever moves the baseline while the
   * draft was clean before it, so an edit still waiting to be saved can never be
   * swallowed by a later seed write.
   */
  useEffect(() => {
    const freezeBaseline = () => {
      absorbingSeedsRef.current = false;
    };
    window.addEventListener("pointerdown", freezeBaseline, true);
    window.addEventListener("keydown", freezeBaseline, true);

    const unsubscribe = useBenefitsWizardStore.subscribe((state, previous) => {
      if (!absorbingSeedsRef.current) return;
      const previousSignature = benefitsDraftSignature(previous.stepData);
      const nextSignature = benefitsDraftSignature(state.stepData);
      if (previousSignature === nextSignature) return;
      setSavedSignature((current) =>
        current !== null && current === previousSignature
          ? nextSignature
          : current,
      );
    });

    return () => {
      unsubscribe();
      window.removeEventListener("pointerdown", freezeBaseline, true);
      window.removeEventListener("keydown", freezeBaseline, true);
    };
  }, []);

  const draftHeaderCta = normalizePortalHeaderCta(
    stepDataAll?.step1?.headerCta ??
      (stepDataAll?.step1 as any)?.selectedPlan?.employeePortalPreview
        ?.headerCta,
  );
  // Section 1's required fields for the selected mode: the Login URL while
  // Login is selected, the booking link and button label while Schedule a Call
  // is selected.
  const missingHeaderCtaFields =
    portalHeaderCtaMissingFields(draftHeaderCta);
  const headerCtaNeedsLoginUrl =
    missingHeaderCtaFields[0] === "headerCtaLoginUrl";
  const headerCtaNeedsScheduleDetails =
    missingHeaderCtaFields.length > 0 && !headerCtaNeedsLoginUrl;
  const landingCardNeedsWork =
    !stepDataAll?.step1?.landingCardImage?.url?.trim() ||
    !(stepDataAll?.step1?.landingCardBody || "").trim();
  const autosavePauseReason = landingCardNeedsWork
    ? "Add your Glance Card image and body text to save"
    : headerCtaNeedsLoginUrl
      ? "Add the Portal Header Login URL to save"
      : headerCtaNeedsScheduleDetails
        ? "Add the Portal Header Booking Link and Button Label to save"
        : null;
  /**
   * Is the page still loading the benefit it is about to show?
   *
   * Until hydration AND Step 1's pre-fill for this category have landed, a "hold" says
   * nothing about the advisor's work: an empty draft has no Glance Card and no Portal
   * Header fields, and the saved values arrive a beat later. Reporting the hold in that
   * window flashed its warning on arrival — and, the instant the pre-fill cleared it, an
   * "All changes saved" confirmation for a save nobody made. So the toast stays quiet
   * while the draft is loading.
   */
  const prefillSettled = (
    stepDataAll?.step1?.benefitFieldsLoadedCategories ?? []
  ).some((c) => isSameBenefitCategory(c, category));
  const draftLoading = !isHydrated || !prefillSettled;

  /** The advisor is looking at the Preview tab — and its Editing Panel. */
  const onPreviewTab = activeTab === "preview";

  /**
   * The "Open Preview" button for one Portal Header field.
   *
   * Only OUTSIDE the Preview tab: the Portal Header Button's inputs live in that
   * tab's Editing Panel, so a button whose whole job is "take me to Preview" is
   * redundant while the advisor is already there. On the Preview tab the toast
   * (or field error) still names the field; it just carries no button.
   */
  const openPreviewAction = (field: string) =>
    onPreviewTab
      ? undefined
      : {
          label: "Open Preview",
          onClick: () => openPortalHeaderField(field),
        };

  /**
   * Where the advisor clears the hold. The warning toast carries it as a button
   * so a paused save is one click away from the field that blocked it: the
   * Glance Card lives on the Branding tab, the Portal Header Button's inputs in
   * the Preview tab's Editing Panel.
   */
  const autosavePauseAction: { label: string; onClick: () => void } | undefined =
    landingCardNeedsWork
      ? { label: "Open Branding", onClick: () => selectTab("branding") }
      : missingHeaderCtaFields.length > 0
        ? openPreviewAction(missingHeaderCtaFields[0])
        : undefined;

  /** The last automatic write failed. The draft is kept; the toast says so. */
  const [autosaveFailure, setAutosaveFailure] =
    useState<BenefitsErrorCopy | null>(null);
  // A new edit is a new attempt, so the message clears as soon as they type.
  useEffect(() => {
    setAutosaveFailure(null);
  }, [draftSignature]);

  const hasUnsavedChanges =
    savedSignature !== null && savedSignature !== draftSignature;

  /**
   * The autosave's write. Silent on purpose — the autosave status toast reports
   * the outcome — and it moves the baseline only to the state it actually SENT,
   * so an edit made while the request was in flight stays dirty and goes out on
   * the next pass.
   */
  const autosaveBenefit = useCallback(async (): Promise<boolean> => {
    if (autosavePauseReason) return true;
    const sentSignature = draftSignature;
    const ok = await handleSave({ silent: true });
    if (!ok) {
      return false;
    }
    setSavedSignature(sentSignature);
    return true;
  }, [autosavePauseReason, draftSignature, handleSave]);

  useAutosave({
    isDirty: hasUnsavedChanges && !autosavePauseReason,
    version: draftSignature,
    save: autosaveBenefit,
  });

  /**
   * What this page is doing with the draft, so the advisor never has to wonder
   * whether their edit was kept. Reported as a toast so the header's action
   * cluster keeps its spacing; the footer bar keeps only Cancel/Save actions.
   */
  const autosaveStatus: {
    status: SaveStatus;
    label: string;
    title?: string;
    action?: { label: string; onClick: () => void };
  } = autosavePauseReason && !draftLoading
    ? {
        status: "paused",
        label: autosavePauseReason,
        action: autosavePauseAction,
      }
    : autosaveFailure
      ? {
          status: "error",
          label: autosaveFailure.title,
          title: autosaveFailure.description,
        }
      : saving
        ? { status: "saving", label: "Saving…" }
        : hasUnsavedChanges
          ? { status: "pending", label: "Saving automatically…" }
          : { status: "saved", label: "All changes saved" };

  /**
   * Delete this category's Benefit page, then forget it locally.
   *
   * Reuses the wizard's Cancel path ([`purgeDraftBenefit`](lib/benefit-draft.ts)) rather
   * than inventing a second delete: that helper hard-deletes the `Benefit` row AND drops
   * the category from the legacy `employeePortalPreview` mirror, which the portal falls
   * back to — leaving the mirror entry behind would keep the deleted benefit visible.
   *
   * The wizard draft for this plan + category is discarded as well
   * ([`forgetDraftBenefit`](lib/benefit-draft.ts)). That is required because the wizard
   * store is a module singleton, so it outlives the client-side navigation back to
   * /benefits and on into the "Add benefit" flow: otherwise the deleted row was still in
   * the draft's read-once Benefit-row snapshot (raising "… benefits already exist" for a
   * benefit that no longer exists) and Step 1's pre-fill skipped the category it had
   * already loaded, so the old title / description / logo came back. Deleting is meant to
   * give the advisor a genuinely fresh benefit, so only THIS category is forgotten — a
   * draft for another category or plan is left untouched.
   */
  const handleDeleteBenefit = async () => {
    if (!planId || !category) return;
    setIsDeleting(true);
    try {
      await purgeDraftBenefit(planId, category);
      // The row is gone: drop the local draft so re-entering create starts fresh.
      forgetDraftBenefit(planId, category);
      // Both the plan row and its Benefit rows changed.
      invalidateClientCache(planId);
      invalidateBenefitRowsCache(planId);
      toast.success(`${category} benefit deleted`);
      router.push("/benefits");
    } catch (error: any) {
      const copy = describeBenefitsActionError(error, BENEFITS_DELETE_ERROR);
      toast.error(copy.title, {
        description: copy.description,
      });
    } finally {
      setIsDeleting(false);
    }
  };

  /**
   * Open this benefit on the employee portal, WITH the Comments rail.
   *
   * The plan segment is the plan's own portal slug (falling back to its id, which the
   * portal resolves too), and the benefit segment is the category's portal page —
   * `/retirement`, `/health-insurance`, `/life-insurance`, or the Custom hub's own
   * name-slug. `getBenefitPortalSegment` returns "" for a category with no dedicated
   * page, so the plan root opens rather than a segment that would 404.
   *
   * The rail flag is applied to the FINISHED URL, after the segment — it has to be the last thing
   * in the URL, which is why `withCommentsRail` wraps the whole expression rather than feeding an
   * argument to the builder above. See lib/comments/portal-surface.
   */
  const handleOpenPortal = () => {
    const slugOrId = String(selectedPlan?.slug || planId || "").trim();
    if (!slugOrId) return;
    const segment = getBenefitPortalSegment(category, customBenefitName);
    const url = withCommentsRail(
      `${getBenefitsHubOpenPortalUrl(slugOrId)}${segment ? `/${segment}` : ""}`,
    );
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const tabList = (
    // `border-0` kills the shared TabsList border so the nav has no outline,
    // and `bg-transparent dark:bg-transparent` overrides the base TabsList
    // background so the nav element stays fully transparent.
    <TabsList
      className={cn(
        // Shared with Settings and Edit Plan: one line, no card chrome, and a
        // responsive step-down below `xl`/`2xl` (see lib/header-tabs.ts). This
        // strip is the longest one (six tabs), so it is what the header's centre
        // column has to fit.
        HEADER_TABS_LIST_CLASS,
        // Centring that survives an overflow. `justify-center` inside a scroll
        // container clips the START of an overlong strip, leaving the first tabs
        // off-screen and unreachable by scrolling. Auto margins centre the strip
        // while it fits and collapse to 0 when it does not, so the strip stays
        // flush with the start and scrolls normally. With the inline Editing Panel
        // open the strip has to hug the panel edge instead, so it starts flush
        // (the header also forces `justify-start` there for the tabs it portals).
        previewEditorOpen
          ? "justify-start"
          : "[&>*:first-child]:ml-auto [&>*:last-child]:mr-auto",
      )}
    >
      {EDIT_TABS.map((tab) => (
        <TabsTrigger
          key={tab.id}
          value={tab.id}
          className={HEADER_TAB_TRIGGER_CLASS}
        >
          {tab.label}
        </TabsTrigger>
      ))}
      {/* Jump to this plan's Edit Plan page from the header nav bar, right of
          the last tab — mirroring Edit Plan's "Benefits" menu, which opens a
          benefit from the other side. Same trigger styling as a tab, so the
          strip reads as one row even though this one navigates rather than
          switching tabs. */}
      <button
        type="button"
        data-testid="edit-plan-header-link"
        onClick={() => router.push(`/edit-client/${encodeURIComponent(planId)}`)}
        disabled={!planId}
        title="Open this plan's Edit Plan page"
        className={cn(
          HEADER_TAB_TRIGGER_CLASS,
          "text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
        )}
      >
        <Pencil aria-hidden />
        Edit Plan
      </button>
    </TabsList>
  );

  return (
    <div className="flex-1 pb-24 pt-4">
      <div className="mx-auto max-w-4xl px-4">
        {/* In-page header — hidden on the Preview tab, exactly like Edit Plan
            hides its EditClientHeader there: the preview is a full-bleed fixed
            layout, and Save lives in the fixed bottom action bar on every tab. */}
        {/* The band is what separates this row from the tab panels below it: every
            section under it is a white/card surface on the page background, so the header
            gets a muted tint and its own border instead of floating as loose text. */}
        <div
          className={cn(
            "mb-4 flex items-center justify-between gap-4 rounded-xl border bg-muted/40 px-3 py-2.5 dark:border-gray-700 dark:bg-gray-800/60",
            activeTab === "preview" && "hidden",
          )}
        >
          <div className="flex min-w-0 items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => router.push("/benefits")}
              title="Back to Benefits"
            >
              <ArrowLeft className="h-4 w-4" />
            </Button>
            {/* Just the page name. The plan and the benefit are already named in the
                sticky bar above, so repeating them here read as a duplicate of it —
                this band carries the controls, not the identity. */}
            <h1 className="text-xl font-bold text-foreground">Edit Benefit</h1>
          </div>
          {/* Save is not here — the fixed bottom action bar owns it on every tab (see
              the bar at the end of this component). This end of the row holds the
              page-level actions instead: open the published benefit on the employee
              portal, or delete it. The parent's `justify-between` puts them hard against
              the end. */}
          <div className="flex shrink-0 items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={handleOpenPortal}
              disabled={!isHydrated || !planId}
              title="Open this benefit on the employee portal"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Open Portal
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950/40"
              onClick={() => setIsDeleteOpen(true)}
              disabled={!isHydrated || isDeleting}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete Benefit
            </Button>
          </div>
        </div>

        {!isHydrated ? (
          <div className="flex items-center justify-center py-24 text-muted-foreground">
            <Loader2 className="mr-2 h-5 w-5 animate-spin" />
            Loading benefit...
          </div>
        ) : (
          <Tabs
            value={activeTab}
            onValueChange={(value) => selectTab(value as EditTabId)}
          >
            {/* Tab bar renders inside the fixed header via portal; falls back to
                an inline bar if the header portal isn't mounted. */}
            {headerPortalTarget
              ? createPortal(tabList, headerPortalTarget)
              : tabList}

            {/* Step 1 owns the benefit pre-fill effects. Every tab that does not
                render it visibly keeps one hidden instance mounted, so they all share
                the same populated store (Preview reads it; Contacts' Step 3 resolves
                the plan's contacts from it). */}
            {!STEP1_VISIBLE_TABS.includes(activeTab) && (
              <div className="hidden" aria-hidden="true">
                <BenefitsStep1 mode="edit" onReady={() => setStep1Ready(true)} />
              </div>
            )}

            {/* Branding — the wizard's Step 1 accordions, plus the Custom Benefit Name field.
                That field's only home is Step 1's Plan & Benefit Selection card, which is hidden in
                edit mode, so a Custom benefit could not be renamed from this page at all. Only the
                Custom hub gets it: every canonical category names itself. */}
            <TabsContent value="branding" className="mt-0">
              <CommentAnchor sectionKey="branding" label="Branding" className="space-y-6">
              {isCustomHubCategory(category) && step1Ready && (
                <Card className="mb-4 border-gray-200 shadow-sm dark:border-gray-700 dark:bg-gray-800">
                  <CardContent className="pt-5">
                    <div className="space-y-2">
                      <Label
                        htmlFor="custom-benefit-name"
                        className="block font-medium text-sm"
                      >
                        Custom Benefit Name <span className="text-red-500">*</span>
                      </Label>
                      <CommentableField
                        sectionKey="branding"
                        fieldKey="benefitTitle"
                      >
                        <Input
                          id="custom-benefit-name"
                          value={customBenefitName}
                          onChange={(e) => handleCustomNameChange(e.target.value)}
                          placeholder="e.g. Disability Insurance, Wellness Program, HSA..."
                          data-field="benefitTitle"
                          // Same cap as the wizard's Custom Category Name and the Messaging Intro
                          // Headline — all three write `Benefit.title`.
                          maxLength={BENEFIT_TITLE_MAX_LENGTH}
                          className="h-10"
                        />
                      </CommentableField>
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs text-muted-foreground">
                          The name shown for this benefit in the Benefits list and on the
                          portal.
                        </p>
                        <span
                          className={cn(
                            "shrink-0 text-[10px] font-semibold",
                            customBenefitName.length >= BENEFIT_TITLE_MAX_LENGTH
                              ? "text-red-500"
                              : customBenefitName.length < 10
                                ? "text-amber-500"
                                : "text-muted-foreground",
                          )}
                        >
                          {customBenefitName.length}/{BENEFIT_TITLE_MAX_LENGTH}
                        </span>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}
              <BenefitsStep1 mode="edit" onReady={() => setStep1Ready(true)} />
              </CommentAnchor>
            </TabsContent>

            {/* Preview — live portal preview + inline Editing Panel, scaled down
                while the panel is open (mirrors Edit Plan's Preview tab). */}
            <TabsContent value="preview" className="mt-0">
              <CommentAnchor sectionKey="preview" label="Preview">
                {/* Save lives in the fixed bottom action bar, not the toolbar. */}
                <EditBenefitPreviewSection />
              </CommentAnchor>
            </TabsContent>

            {/* Contacts shows ONLY the support team (Step 3). Step 1's "Key Contact"
                accordion is deliberately not rendered here: everything it edits — the
                benefit's primary contact, the designation list, the logo/header
                uploads — also appears on the Branding tab, which renders Step 1 in
                full. Showing it again here buried the support-team list the advisor
                opened this tab for.

                Step 1 still mounts hidden above, so its effects (contact + branding
                prefill, debounced auto-save) keep running and Step 3 sees the same
                state it did when both were rendered. */}
            <TabsContent value="contacts" className="mt-0 space-y-6">
              <CommentAnchor sectionKey="contacts" label="Contacts">
                {/* FAQs are no longer edited here: a hub answers questions with its
                    Quick Answers placements, so this tab is Contacts only. */}
                <BenefitsStep3 source="edit_benefit" />
              </CommentAnchor>
            </TabsContent>

            <TabsContent value="documents" className="mt-0">
              <CommentAnchor sectionKey="documents" label="Documents">
                <BenefitsStep4 />
              </CommentAnchor>
            </TabsContent>

            <TabsContent value="disclaimers" className="mt-0">
              <CommentAnchor sectionKey="disclaimers" label="Disclaimers">
                <BenefitsStep5 />
              </CommentAnchor>
            </TabsContent>
          </Tabs>
        )}
      </div>

      {/* Fixed bottom action bar — mirrors Edit Client's bar (`/edit-client/[id]`):
          Cancel leaves the editor, Save Changes persists every section. With the
          Preview tab's inline Editing Panel open the bar shifts right past the
          rail-collapsed sidebar *and* the panel, exactly like Edit Client. */}
      {/* `data-bottom-action-bar` lets the Preview tab measure this bar and end its
          fixed preview area above it, instead of the bar painting over the last
          section of the portal preview (see EditBenefitPreviewSection). */}
      {/* `right` clears whichever rail is open. `max` rather than the Comments inset alone: the
          Messages rail claims the same column (never both — the arbiter in lib/right-panel.ts), and
          Cancel + Save Changes are right-aligned, so a bar that ignored Messages would put them
          BEHIND it. The same expression `layout-client` gives the page content. */}
      <div
        data-bottom-action-bar
        className="fixed bottom-0 left-0 right-0 z-50 border-t bg-background shadow-lg"
        style={{
          right: "max(var(--comments-inset, 0px), var(--messages-inset, 0px))",
        }}
      >
        <div
          className={cn(
            "px-4 py-4 flex justify-end gap-3 transition-all duration-200",
            // Default: center the actions in the same max-width column the page
            // content uses (this page's column is `max-w-4xl`). While the Editing
            // Panel is open, align them to the right of the bar instead.
            !previewEditorOpen && "mx-auto max-w-4xl",
          )}
          style={
            previewEditorOpen
              ? {
                  marginLeft:
                    "calc(var(--sidebar-width, 16rem) + var(--editor-inset, 0px))",
                }
              : undefined
          }
        >
          {/* The draft's state is reported as a toast; only the actions stay in
              this bar. `SaveStatusToast` owns when it is visible (nothing on
              arrival, a short confirmation after a save). */}
          <SaveStatusToast
            status={autosaveStatus.status}
            label={autosaveStatus.label}
            title={autosaveStatus.title}
            action={autosaveStatus.action}
          />
          <Button
            variant="outline"
            onClick={() => router.push("/benefits")}
            disabled={saving}
          >
            Cancel
          </Button>
          {/* Only while the draft cannot be written on its own. */}
          {autosavePauseReason ? (
            <Button
              onClick={() => void handleSave()}
              disabled={saving || !isHydrated}
              className="gap-2"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              {saving ? "Saving..." : saved ? "Saved" : "Save changes"}
            </Button>
          ) : null}
        </div>
      </div>

      {/* Deleting a benefit is destructive and plan-visible, so it asks first.
          Radix's AlertDialog ignores Escape and outside clicks, so the answer is
          explicit. Rendered here purely for locality — it portals to document.body. */}
      <ConfirmDialog
        open={isDeleteOpen}
        onOpenChange={(open) => {
          setIsDeleteOpen(open);
          // Clear the typed phrase on every close, so a reopen starts locked again
          // instead of leaving the button already unlocked.
          if (!open) setDeleteConfirmText("");
        }}
        onConfirm={handleDeleteBenefit}
        // `displayCategory`, not `category`: the Custom hub's stored key is literally
        // "Company / Plan Sponsor", which told the reader nothing about which benefit they were
        // deleting. `displayCategory` is the advisor's own name (the header's subtitle reads the
        // same value), and for every other category it is simply the category back.
        title={`Delete the ${displayCategory || "benefit"} benefit?`}
        description="This removes this benefit page — its content, contacts, FAQs and documents — for this plan. The plan's other benefit categories are not affected. This cannot be undone."
        confirmText="Yes, delete"
        cancelText="No, keep it"
        variant="destructive"
        isLoading={isDeleting}
        loadingText="Deleting..."
        confirmDisabled={!isDeleteConfirmed}
      >
        <div className="mt-1 space-y-1.5">
          <Label
            htmlFor="delete-benefit-confirm"
            className="text-xs font-normal text-muted-foreground"
          >
            Type{" "}
            <span className="font-mono font-semibold text-foreground">
              {DELETE_BENEFIT_PHRASE}
            </span>{" "}
            to confirm
          </Label>
          <Input
            id="delete-benefit-confirm"
            value={deleteConfirmText}
            onChange={(e) => setDeleteConfirmText(e.target.value)}
            placeholder={DELETE_BENEFIT_PHRASE}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            autoFocus
            className="h-9 font-mono text-sm"
            // Enter would otherwise reach the dialog's confirm action and bypass the
            // gate, so swallow it while the phrase is still wrong.
            onKeyDown={(e) => {
              if (e.key === "Enter" && !isDeleteConfirmed) e.preventDefault();
            }}
          />
        </div>
      </ConfirmDialog>
    </div>
  );
}
