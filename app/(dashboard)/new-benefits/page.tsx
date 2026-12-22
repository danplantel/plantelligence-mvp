"use client";

import { BenefitsWizard } from "@/components/wizard/benefits-wizard";
import {
  useBenefitsWizardStore,
  BENEFITS_WIZARD_STORAGE_KEY,
} from "@/lib/benefits-wizard-store";
import { persistPlanSelection } from "@/lib/plan-selector-storage";
import { fetchProfileOnce } from "@/lib/fetch-profile";
import { fetchBenefitRowsOnce } from "@/lib/fetch-client";
import { SaveStatusToast } from "@/components/layout/save-status-toast";
import type { SaveStatus } from "@/components/layout/save-status-badge";
import {
  resetBenefitsSave,
  useBenefitsSaveStatus,
} from "@/lib/benefits-save-status";
import { useEffect, useRef, useState, Suspense } from "react";
import { usePageTitleContext } from "@/hooks/usePageTitleContext";
import { toast } from "sonner";
import { useSearchParams } from "next/navigation";
import {
  BenefitsStep1,
  BenefitsStep2,
  BenefitsStep3,
  BenefitsStep4,
  BenefitsStep5,
} from "@/components/wizard/benefits-steps";
import { BenefitsCategory } from "@/types/new-client-wizard";
import { saveBenefit, normalizeCategory } from "@/lib/save-benefit";
import {
  BenefitsActionError,
  BENEFITS_DISCARD_ERROR,
  describeBenefitsActionError,
  describeBenefitsPublishError,
} from "@/lib/benefits-errors";
import { toApiBenefitCategory } from "@/lib/benefit-draft";
import {
  purgeDraftBenefit,
  sessionCreatedBenefitRow,
} from "@/lib/benefit-draft";
import {
  hasUnsavedBenefitsWork,
  serializeBenefitsSnapshot,
} from "@/lib/benefits-wizard-dirty";
import { useNavigateAwayGuard } from "@/hooks/use-navigate-away-guard";
import { NavigateAwayWarningDialog } from "@/components/ui/navigate-away-warning-dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { PublishingAttestationDialog } from "@/components/wizard/benefits-steps/publishing-attestation-dialog";
import { useCommentSurface } from "@/components/comments/comment-mode-provider";
import {
  normalizePortalHeaderCta,
  portalHeaderCtaMissingFields,
} from "@/lib/portal-header-cta";
import {
  benefitFieldEditorSection,
  benefitRequiredFieldNotices,
} from "@/lib/benefits-required-fields";

/**
 * Drop the persisted Create Benefits draft from localStorage without touching the
 * in-memory store.
 *
 * Used by the Cancel flow, where a document navigation follows immediately:
 * calling `resetWizard()` empties the store, which repaints the wizard as an
 * empty "No plan selected" step for the few hundred milliseconds before the
 * browser unloads the page — and the advisor should never see the screen they
 * just discarded. The in-memory copy dies with the document anyway, so only the
 * persisted copy actually has to be cleared.
 */
function clearPersistedBenefitsDraft(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(BENEFITS_WIZARD_STORAGE_KEY);
  } catch {
    // Storage can be unavailable (private mode) — the draft is also dropped the
    // next time the wizard is opened and finds the store empty.
  }
}

/** Serialize the wizard's current state for comparison against the dirty baseline. */
function snapshotBenefitsStore(): string {
  const state = useBenefitsWizardStore.getState();
  return serializeBenefitsSnapshot({
    currentStep: state.currentStep,
    stepData: state.stepData,
  });
}

function NewBenefitsPageInner() {
  const { setTitle, setSubtitle } = usePageTitleContext();
  const [isLoading, setIsLoading] = useState(false);
  // True until the persisted store is rehydrated (or the deep-link state is
  // applied) and a clean baseline has been captured. The leave guard stays
  // disabled during this window so a resume never flashes the warning dialog.
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const benefitsBaselineRef = useRef<string | null>(null);
  // The success-path delay that rewinds the wizard and leaves. Kept in a ref so
  // unmounting during that 1.5s window cannot run a store write or a navigation
  // for a page the advisor has already left.
  const leaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // True once the user has interacted with the page. Until then every store write is
  // treated as the app's own pre-fill rather than user work — see the subscription below.
  const userInteractedRef = useRef(false);
  const [, bumpBaselineVersion] = useState(0);
  const [isAttestationOpen, setIsAttestationOpen] = useState(false);
  // True while Cancel is discarding the draft and (when it owns the row) purging
  // the Benefit row it created. Drives the footer's busy/loading state.
  const [isCancelling, setIsCancelling] = useState(false);
  // "Are you sure?" for the footer's Cancel — the discard only runs once the
  // advisor confirms, so a stray click can't throw the work away.
  const [isCancelDialogOpen, setIsCancelDialogOpen] = useState(false);
  // Set when this page is leaving on purpose — either the Cancel flow has been
  // confirmed, or Previous was pressed on Step 1. It disarms the leave guard (see
  // `enabled` below) and triggers the exit; together they are what makes those two
  // actions land on /benefits instead of asking again or staying put.
  const [isLeavingToBenefits, setIsLeavingToBenefits] = useState(false);
  // "Leave this setup?" for Step 1's Previous. That button has no previous step to
  // step back to, so it leaves the wizard altogether — which must warn about unsaved
  // work first, the way a sidebar link already does through the leave guard.
  const [isStep1LeavePromptOpen, setIsStep1LeavePromptOpen] = useState(false);
  // Mirrors the leave guard's trick: Radix can report the dialog as closed on the
  // Discard button's pointerdown, which would tear that button out from under the
  // click. Noting the intent lets the close handler ignore that one signal.
  const step1DiscardPointerRef = useRef(false);
  const searchParams = useSearchParams();
  const planIdParam = searchParams.get("planId");
  const categoryRaw = searchParams.get("category");
  /** Decode + normalize (encodeURIComponent uses %20; + may appear in legacy URLs). */
  const categoryParam = categoryRaw
    ? decodeURIComponent(categoryRaw.replace(/\+/g, " "))
    : null;

  const {
    currentStep,
    totalSteps,
    steps,
    nextStep,
    previousStep,
    completeStep,
    resetWizard,
    saveStepData,
    stepData,
  } = useBenefitsWizardStore();

  /**
   * What the page reports as a toast.
   *
   * The steps write to the Benefit row on their own debounce and report through
   * `lib/benefits-save-status`; this page is the one place that turns that into
   * user feedback. "Saved" is the resting state — the hub on screen is what the
   * server holds — and the steps flip it to saving/error around THEIR write, so
   * the toast never claims work the page has not sent yet.
   */
  const benefitsSave = useBenefitsSaveStatus();
  const benefitsSaveStatus: {
    status: SaveStatus;
    label: string;
    title?: string;
  } =
    benefitsSave.status === "error"
      ? {
          status: "error",
          label:
            benefitsSave.errorTitle ||
            "Your changes weren’t saved — they’re still here",
          title: benefitsSave.error ?? undefined,
        }
      : benefitsSave.status === "saving"
        ? { status: "saving", label: "Saving…" }
        : { status: "saved", label: "All changes saved" };

  useEffect(() => {
    // A fresh entry starts clean; the previous benefit's result must not linger.
    resetBenefitsSave();
  }, []);

  /**
   * Whether the Step 2 Editing Panel is on screen.
   *
   * The wizard opens that panel for the whole Preview & Edit step, so an
   * "Open Preview" button on a validation toast would point at the panel the
   * advisor is already looking at — it is only offered while the panel is
   * closed. `step5EditorStateChange` is the panel's own on/off signal (see
   * `useBenefitsEditorState`).
   */
  const [previewEditorOpen, setPreviewEditorOpen] = useState(false);
  useEffect(() => {
    const handler = (event: any) =>
      setPreviewEditorOpen(!!event?.detail?.isOpen);
    window.addEventListener("step5EditorStateChange" as any, handler);
    return () =>
      window.removeEventListener("step5EditorStateChange" as any, handler);
  }, []);
  // Selected plan's company name (set by Step 1 when a plan is chosen), shown
  // in the page header next to the "Create Benefits" title.
  const selectedPlanName = useBenefitsWizardStore(
    (s) =>
      (s.stepData.step1?.selectedPlan as { companyName?: string } | null)
        ?.companyName ?? "",
  );
  // Benefit category for the selected plan (e.g. "Retirement"), appended to the
  // company name in the header subtitle ("Acme Corp - Retirement").
  const benefitCategoryName = useBenefitsWizardStore(
    (s) => s.stepData.step1?.benefitCategory ?? "",
  );
  // The Custom Category Name the advisor typed on Step 1. A Custom benefit is named by
  // it — the hub's storage label is not a name — so the header reads this instead.
  const customBenefitTitle = useBenefitsWizardStore(
    (s) => s.stepData.step1?.benefitTitle ?? "",
  );

  /**
   * Comments: Create Benefit is a surface for ONE benefit — a thread is keyed by
   * (plan, category) — so it follows the wizard's own Step 1 selection rather than only the
   * entry URL. The URL params are the initial values, not the authority: the category picker
   * is hidden only when the URL already carries a category, so an advisor who arrives without
   * one chooses it here, and the surface has to re-scope when they do. Reading the URL alone
   * would file everything from this session into the entry category — or into the empty one.
   *
   * The category is canonicalised before it becomes a key, because threads are bucketed by that
   * string: `Custom` is the legacy deep-link alias for the hub whose stored label is
   * `Company / Plan Sponsor`, and the Edit Benefit route resolves its slug back to the label.
   * Registering the alias would give one benefit two threads that never see each other.
   *
   * BOTH parts are required. A surface with no category would file into the empty bucket, which
   * becomes unreachable the moment a category is chosen — an orphaned thread by construction.
   */
  const step1PlanId = useBenefitsWizardStore(
    (s) => s.stepData.step1?.planId ?? "",
  );
  const surfaceCategoryRaw = (
    benefitCategoryName ||
    categoryParam ||
    ""
  ).trim();
  const surfaceCategory = /^custom$/i.test(surfaceCategoryRaw)
    ? "Company / Plan Sponsor"
    : surfaceCategoryRaw;
  // The live store value wins once Step 1 has loaded — the advisor can change the plan in the
  // wizard even when the URL named one — with the param as the pre-load fallback.
  const surfacePlanId = step1PlanId || planIdParam;
  useCommentSurface(
    surfacePlanId && surfaceCategory
      ? {
          clientId: surfacePlanId,
          targetType: "benefit",
          category: surfaceCategory,
          persisted: true,
        }
      : null,
  );

  const hasUnsavedChanges = useBenefitsWizardStore((s) =>
    hasUnsavedBenefitsWork(
      {
        currentStep: s.currentStep,
        stepData: s.stepData,
      },
      benefitsBaselineRef.current,
    ),
  );
  const leaveGuard = useNavigateAwayGuard({
    // `isLeavingToBenefits` stands the guard down while we exit on purpose: the
    // advisor has either answered the "Discard this benefit?" dialog or pressed
    // Previous on Step 1, so this guard must not ask a second time — or hold on to
    // the page's history state while we try to leave.
    enabled: !isInitialLoading && !isLoading && !isLeavingToBenefits,
    hasUnsavedChanges,
    onSaveAndExit: async () => {
      // Benefits wizard uses persisted zustand storage as its draft source.
      // Save-and-exit is satisfied once local persisted state is current.
      return;
    },
  });

  /**
   * Leave for the Benefits list once the leave guard has stood down.
   *
   * Declared *after* `useNavigateAwayGuard` on purpose: React tears down the
   * changed effects in declaration order before creating the new ones, so the
   * guard's `beforeunload` listener is already gone by the time this runs.
   * Without that ordering the real navigation below would raise the browser's
   * own "Leave site?" prompt on top of the action the advisor just took.
   *
   * A document navigation rather than `router.push` is deliberate. While the
   * guard is armed it installs its own entry in the history state, and the
   * client-side push out of the wizard did not take effect from the handler —
   * the page stayed put after the draft was reset. A document navigation cannot
   * be vetoed, and it additionally guarantees the Benefits list is read fresh,
   * which is what we want after leaving a wizard that writes benefit rows.
   */
  useEffect(() => {
    if (!isLeavingToBenefits) return;
    window.location.assign("/benefits");
  }, [isLeavingToBenefits]);

  /**
   * Keep the dirty baseline in step with the app's own writes.
   *
   * On entry the wizard fills itself in programmatically: Step 1's pre-fill rebuilds the
   * benefit fields from the API, and the org-logo sync further down writes `companyLogo`
   * and `orgLogoSnapshot`. Both land *after* the initial baseline is captured, so before
   * the user had touched anything the page already compared as dirty and navigating away
   * raised "Leave this setup?".
   *
   * The baseline therefore follows every store update until the user interacts with the
   * page, and freezes on the first pointer or key event. Programmatic pre-fill is
   * absorbed, while anything the user does afterwards still counts as unsaved work.
   */
  useEffect(() => {
    const freezeBaseline = () => {
      userInteractedRef.current = true;
    };
    window.addEventListener("pointerdown", freezeBaseline, true);
    window.addEventListener("keydown", freezeBaseline, true);

    const unsubscribe = useBenefitsWizardStore.subscribe(() => {
      if (userInteractedRef.current) return;
      benefitsBaselineRef.current = snapshotBenefitsStore();
      // `hasUnsavedChanges` reads the baseline through a ref, which is not a reactive
      // dependency, so nudge a re-render to re-evaluate it against the new baseline.
      bumpBaselineVersion((version) => version + 1);
    });

    return () => {
      unsubscribe();
      window.removeEventListener("pointerdown", freezeBaseline, true);
      window.removeEventListener("keydown", freezeBaseline, true);
    };
  }, []);

  useEffect(() => {
    setTitle("Create Benefits");
  }, [setTitle]);

  useEffect(
    () => () => {
      if (leaveTimerRef.current) {
        clearTimeout(leaveTimerRef.current);
        leaveTimerRef.current = null;
      }
    },
    [],
  );

  // Show the selected plan's company name + benefit category in the page header
  // (next to the "Create Benefits" title) instead of inside the plan selection
  // card, e.g. "Loading Company - Retirement".
  //
  // The Custom hub is the exception. "Company / Plan Sponsor" is only its label in the
  // database; the benefit the advisor is creating is named by them, and that name is
  // the Custom Category Name on Step 1. So the header carries what they typed — and
  // while the field is still empty the header names the plan alone, rather than falling
  // back to the storage label.
  useEffect(() => {
    const normalize = (raw: string) =>
      raw.toLowerCase().trim().replace(/\s+/g, " ");
    // Either spelling of the hub (the deep link passes "Custom", the store and the
    // database keep "Company / Plan Sponsor") means the same category.
    const isCustomHub =
      normalize(benefitCategoryName) === "custom" ||
      normalize(benefitCategoryName) === "company / plan sponsor";
    // A stored value that IS a hub label is not a name the advisor chose — it is the
    // label the field exists to replace — so it contributes nothing either.
    const storedName = normalize(customBenefitTitle);
    const isHubLabel =
      storedName === "custom" || storedName === "company / plan sponsor";
    const customName = isHubLabel ? "" : customBenefitTitle.trim();
    const category = isCustomHub ? customName : benefitCategoryName.trim();
    setSubtitle(
      selectedPlanName
        ? category
          ? `${selectedPlanName} - ${category}`
          : selectedPlanName
        : "",
    );
  }, [selectedPlanName, benefitCategoryName, customBenefitTitle, setSubtitle]);

  // Scroll to the top whenever the user navigates between steps so each step
  // starts at its beginning (e.g. going back from Step 5 to Step 1).
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [currentStep]);

  /**
   * Portal deep link: `/new-benefits?planId=<clientId>&category=<BenefitsCategory>`
   *
   * A `planId` alone (e.g. the "Create Benefit" action after a plan is created)
   * preselects the plan and leaves the benefit category blank so the advisor
   * picks which benefit to create. When `category` is also present it is
   * preselected too (per-category create links).
   *
   * When deep-link params exist they take priority over any persisted state —
   * re-apply after timeouts so persisted localStorage rehydration cannot
   * overwrite the URL-driven step1 values.
   *
   * When there is NO deep link, rehydrate the persisted store.  Only reset the
   * wizard when the store is truly empty after rehydration (fresh entry from
   * the dashboard), so that Brand Logo / Benefit Description and other fields
   * survive a page refresh.
   */
  useEffect(() => {
    const hasPlanParam = !!planIdParam;

    /** Both spellings of the plan-sponsor hub are the same category, as everywhere else. */
    const normalizeForMatch = (raw: string | null | undefined) =>
      normalizeCategory(toApiBenefitCategory(raw || ""));

    /**
     * Is the store's current draft for exactly this plan + category?
     *
     * This is the difference between the Benefits list's "Continue" and an "Add": Continue
     * links to the plan + category the draft already names, so the URL is asking to RESUME
     * the draft, not to start one. Read BEFORE the URL is written — afterwards the store's
     * own plan/category ARE the URL's, and the comparison could no longer tell the two
     * apart.
     */
    const isResumeOf = (
      step1:
        | { planId?: string | null; benefitCategory?: string | null }
        | null
        | undefined,
    ): boolean =>
      !!categoryParam &&
      !!step1?.planId &&
      step1.planId === planIdParam &&
      normalizeForMatch(step1.benefitCategory) ===
        normalizeForMatch(categoryParam);

    const applyFromUrl = ({
      resumedDraft,
      snapshotDraft,
    }: {
      resumedDraft: boolean;
      snapshotDraft: boolean;
    }) => {
      if (!planIdParam) return;
      const step1Data = useBenefitsWizardStore.getState().stepData.step1 || {
        planId: "",
        benefitCategory: "",
        contactId: "",
        benefitTitle: "",
      };
      const next: Record<string, any> = {
        ...step1Data,
        planId: planIdParam,
      };
      if (categoryParam) {
        next.benefitCategory = categoryParam as BenefitsCategory;
        if (resumedDraft) {
          // Resuming: the draft's own fields are the advisor's work, so nothing here
          // replaces them. `benefitTitle` in particular is the Custom Category Name (or a
          // headline they rewrote) — seeding it with the category name, as a fresh start
          // does, would throw that work away.
          //
          // Mark the category as already loaded ONLY when the browser snapshot actually
          // held this draft. Step 1's pre-fill then leaves those fields alone. A
          // server-only resume — a refresh whose local snapshot was lost or evicted —
          // has an EMPTY draft, and Step 1 must load it from the saved Benefit row;
          // marking it loaded here would suppress exactly that fill and leave the form
          // blank.
          if (snapshotDraft) {
            next.benefitFieldsLoadedCategories = Array.from(
              new Set([
                ...(step1Data.benefitFieldsLoadedCategories ?? []),
                categoryParam,
              ]),
            );
          }
        } else {
          // A Custom category's name is the advisor's to choose, so it starts BLANK rather
          // than inheriting the category. The storage label is checked too: the portal's
          // Custom page is linked with `category=Company / Plan Sponsor`, and seeding that
          // would drop the category name into the field meant to name the benefit.
          next.benefitTitle =
            categoryParam === "Custom" ||
            categoryParam === "Company / Plan Sponsor"
              ? ""
              : categoryParam;
        }
      } else {
        // Plan-only deep link: preselect the plan, clear any category so the
        // wizard starts at "pick a benefit category" for this plan.
        next.benefitCategory = "";
        next.benefitTitle = "";
        next.contactId = "";
        next.companyLogo = null;
      }
      saveStepData(1, next);
      // Keep the plan picker in sync so this plan shows as the most recent.
      persistPlanSelection("benefits", planIdParam);
    };

    // Snapshot the store after the initial state is settled (URL-driven or
    // rehydrated). Anything that changes after this point is real user work.
    const captureBaseline = () => {
      benefitsBaselineRef.current = snapshotBenefitsStore();
    };

    if (hasPlanParam) {
      // Hydrate FIRST, and gate every apply on that same promise.
      //
      // The store is `skipHydration`, so until this resolves `getState()` holds the empty
      // defaults — and `applyFromUrl` builds its write from exactly that base. Applying the
      // deep link first therefore wrote a record holding little more than planId +
      // benefitCategory, which the persist middleware then stored OVER the saved draft:
      // "Continue" on the Benefits list arrived with nothing left to continue, and the
      // draft itself was gone. Layering the URL on top of the draft instead leaves every
      // field it does not name intact — which is everything except the plan and category
      // the draft identifies itself by.
      let cancelled = false;
      // Two separate questions, now that a draft can be restored from the row:
      //  - `snapshotDraft`: the persisted wizard snapshot IS this plan + category,
      //    so its fields are the advisor's work and Step 1 must not overwrite them.
      //  - `serverDraft`: no usable snapshot, but the saved Benefit row exists, so
      //    this is still a RESUME — one Step 1 must be allowed to pre-fill from.
      let snapshotDraft = false;
      let serverDraft = false;
      let draftStateDerivation: Promise<void> | null = null;

      /**
       * Decide whether this deep link resumes an existing benefit.
       *
       * The snapshot is read first because only it can say the browser was
       * working on this draft. When it is missing (cleared storage, another tab,
       * quota eviction), the Benefit row is the remaining evidence — and the row
       * also carries the advisor's saved content, so a refresh can restore it
       * instead of presenting a blank "new benefit" form.
       */
      const deriveDraftState = (): Promise<void> => {
        if (!draftStateDerivation) {
          draftStateDerivation = (async () => {
            // Read BEFORE the URL is written — afterwards the store's own
            // plan/category ARE the URL's and the comparison could no longer
            // tell a resume from a fresh start.
            snapshotDraft = isResumeOf(
              useBenefitsWizardStore.getState().stepData.step1,
            );
            if (!snapshotDraft && planIdParam && categoryParam) {
              const rows = await fetchBenefitRowsOnce(planIdParam).catch(
                () => null,
              );
              const wanted = normalizeForMatch(
                toApiBenefitCategory(categoryParam),
              );
              serverDraft = !!rows?.some(
                (row: any) =>
                  normalizeForMatch(String(row?.category ?? "")) === wanted,
              );
            }
          })();
        }
        return draftStateDerivation;
      };

      // Typed as a Promise explicitly: zustand declares `rehydrate()` as
      // `void | Promise<void>`, and every apply below is gated on it.
      const hydration: Promise<void> = (async () => {
        try {
          await useBenefitsWizardStore.persist.rehydrate();
        } catch (error) {
          // The persisted draft is an optimisation, not a requirement: a storage
          // failure (private mode, quota, corrupt payload) must still let the
          // page start and the deep link apply. Without this catch the rejection
          // stayed unhandled and `isInitialLoading` never cleared.
          console.error("[new-benefits] rehydrate failed", error);
        }
      })();
      const applyOnceHydrated = () =>
        void hydration
          .then(() => deriveDraftState())
          .then(() => {
            if (cancelled) return;
            applyFromUrl({
              resumedDraft: snapshotDraft || serverDraft,
              snapshotDraft,
            });
          });

      applyOnceHydrated();
      void hydration.then(() => {
        if (cancelled) return;
        // Captured after the URL params are applied: they are this page's entry state, not
        // work the advisor did.
        captureBaseline();
        setIsInitialLoading(false);
      });

      // Re-applied on a few timeouts so a late localStorage write or a step component's own
      // effect cannot replace the URL's values. `resumedDraft` is carried across them on
      // purpose: after the first apply the store's category IS the URL's, so re-deriving it
      // would report a resume for what was in fact a fresh start.
      const t0 = setTimeout(applyOnceHydrated, 0);
      const t1 = setTimeout(applyOnceHydrated, 50);
      const t2 = setTimeout(applyOnceHydrated, 200);
      return () => {
        cancelled = true;
        clearTimeout(t0);
        clearTimeout(t1);
        clearTimeout(t2);
      };
    }

    // No deep link — rehydrate persisted state and only reset if truly empty
    let cancelled = false;
    const init = async () => {
      try {
        await useBenefitsWizardStore.persist.rehydrate();
      } catch (error) {
        console.error("[new-benefits] rehydrate failed", error);
      }
      if (cancelled) return;
      const sd = useBenefitsWizardStore.getState().stepData;
      if (!sd.step1?.planId && !sd.step1?.benefitCategory) {
        resetWizard();
      }
      captureBaseline();
      setIsInitialLoading(false);
    };
    init();
    return () => {
      cancelled = true;
    };
  }, [planIdParam, categoryParam, saveStepData, resetWizard]);

  /**
   * ── Propagate a changed Organization Logo into this benefit ──
   *
   * Settings → Branding changes `User.advisorLogoUrl`, but the Benefit Logo (Step 1)
   * and Provider Logo (Step 2) both read `step1.companyLogo` from a draft hydrated out
   * of localStorage — and the pre-fill prefers the Benefit row's `partnerLogo`, which
   * normally holds the PREVIOUS org logo because this page's auto-save writes it back.
   * Without this the new org logo only appeared after re-saving the benefit by hand.
   *
   * Deliberately page-level rather than only in Step 1's pre-fill: the wizard resumes on
   * whatever step was persisted, so landing directly on Step 2 would otherwise never run
   * the Step 1 effect. `orgLogoSnapshot` makes this fire only on an actual change, so a
   * deliberately chosen provider logo is left alone.
   */
  useEffect(() => {
    if (isInitialLoading) return;

    let cancelled = false;
    (async () => {
      const profile: any = await fetchProfileOnce().catch(() => null);
      if (cancelled || !profile) return;

      const orgLogo: string | null =
        profile.advisorLogoUrl ||
        profile.advisorLogo ||
        profile.wizardSessions?.[0]?.branding?.logo ||
        null;
      if (!orgLogo || !String(orgLogo).trim()) return;

      const latest = useBenefitsWizardStore.getState().stepData.step1;
      if (!latest?.planId || !latest.benefitCategory) return;

      // The org logo is only the default logo for the advisor's PRIMARY categories —
      // mirrors the Step 1 pre-fill so both agree.
      const primaryCats: string[] = Array.isArray(
        profile.primaryServiceCategories,
      )
        ? profile.primaryServiceCategories
        : [];
      const apiCat =
        latest.benefitCategory === "Custom"
          ? "Company / Plan Sponsor"
          : latest.benefitCategory;
      const isPrimary = primaryCats.some(
        (pc) =>
          normalizeCategory(String(pc)) === normalizeCategory(apiCat) ||
          (normalizeCategory(String(pc)) === "other" &&
            normalizeCategory(apiCat) === "company / plan sponsor"),
      );
      if (!isPrimary) return;

      const snapshot = String(latest.orgLogoSnapshot ?? "").trim();
      if (String(orgLogo).trim() === snapshot) return;

      // Mirror the new logo into the read-once Benefit snapshot too, so
      // `handleCategoryChange` and the Step 1 pre-fill (both of which rebuild the logo
      // from it) can't re-read the previous image.
      const rowKey = normalizeCategory(apiCat);
      const existingRow = latest.categoryBenefitByApi?.[rowKey];
      const categoryBenefitByApi =
        existingRow && latest.categoryBenefitByApi
          ? {
              ...latest.categoryBenefitByApi,
              [rowKey]: { ...existingRow, partnerLogo: orgLogo },
            }
          : latest.categoryBenefitByApi;

      useBenefitsWizardStore.getState().saveStepData(1, {
        ...latest,
        companyLogo: {
          url: orgLogo,
          fileName: latest.companyLogo?.fileName || "logo.png",
          fileSize: 0,
          width: 0,
          height: 0,
          hasTransparency: false,
          warnings: [],
        },
        orgLogoSnapshot: orgLogo,
        categoryBenefitByApi,
      });

      // This write is the app's, not the user's, and it resolves asynchronously — so it
      // can land after the subscription above has already been frozen by a click. Keep
      // it out of the comparison unless the user has genuinely started editing.
      if (!userInteractedRef.current) {
        benefitsBaselineRef.current = snapshotBenefitsStore();
      }
    })().catch(() => {});

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isInitialLoading]);

  const onNext = async () => {
    if (currentStep === 1) {
      const step1Data = useBenefitsWizardStore.getState().stepData.step1;

      // Validate 1a - Selection, Branding & Messaging. Collect the specific
      // missing required fields so Step 1 can open the owning accordion and
      // scroll straight to the offending control.
      const missingFields: string[] = [];
      if (!step1Data?.planId) missingFields.push("planId");
      if (!step1Data?.benefitCategory) missingFields.push("benefitCategory");
      if (!step1Data?.companyLogo) missingFields.push("companyLogo");
      if (!step1Data?.benefitTitle?.trim()) missingFields.push("benefitTitle");
      if (!step1Data?.shortDescription?.trim())
        missingFields.push("shortDescription");
      // The Your Benefits at a Glance Card is required, not optional.
      if (!step1Data?.landingCardImage?.url?.trim())
        missingFields.push("landingCardImage");
      if (!step1Data?.landingCardBody?.trim())
        missingFields.push("landingCardBody");
      if (!step1Data?.contactId) missingFields.push("contactId");

      if (missingFields.length > 0) {
        // Prefer the direct handler registered by Step 1 (guaranteed to exist
        // once the step is mounted); fall back to the event for decoupling.
        const scrollToFields = (window as any).__benefitsStep1ScrollToFields;
        if (typeof scrollToFields === "function") {
          scrollToFields(missingFields);
        } else {
          window.dispatchEvent(
            new CustomEvent("benefitsStep1ValidationError", {
              detail: { fields: missingFields },
            }),
          );
        }
        toast.error("Complete the required fields to continue", {
          description:
            "Select a plan, category, contact, upload a logo, complete the Intro Headline & Message, and add the Your Benefits at a Glance Card image and text.",
        });
        return;
      }
      // Validation passed — go directly to Step 2 (Preview & Edit)
      completeStep(currentStep);
      nextStep();
      return;
    }

    if (currentStep === 2) {
      const step1Data = useBenefitsWizardStore.getState().stepData.step1;

      // Validate Insurance fields: only the Login URL is required. The Plan /
      // Group ID is optional — the editor panel shows it without a required
      // marker, so it must not block moving to the next step.
      // Flag any missing required Step 2 fields (in document order) so the
      // editor paints them red and scrolls to the first one. Prefer the direct
      // handler registered by Step 2; fall back to the editor event.
      const missingFields: string[] = [];
      // Section 1's Portal Header button: a Login button is required to carry
      // the URL it sends participants to, and a Schedule a Call button needs its
      // booking link and its button label.
      const headerCta = normalizePortalHeaderCta(
        step1Data?.headerCta ??
          (step1Data as any)?.selectedPlan?.employeePortalPreview?.headerCta,
      );
      missingFields.push(...portalHeaderCtaMissingFields(headerCta));
      if (!step1Data?.companyLogo?.url?.trim())
        missingFields.push("companyLogo");
      if (!step1Data?.brandImages?.header?.url?.trim())
        missingFields.push("brandImages.header");
      if (!step1Data?.benefitTitle?.trim()) missingFields.push("benefitTitle");
      if (!step1Data?.shortDescription?.trim())
        missingFields.push("shortDescription");
      if (!step1Data?.insuranceLoginUrl?.trim())
        missingFields.push("insuranceLoginUrl");

      if (missingFields.length > 0) {
        const scrollToFields = (window as any).__benefitsStep2ScrollToFields;
        if (typeof scrollToFields === "function") {
          scrollToFields(missingFields);
        } else {
          window.dispatchEvent(
            new CustomEvent("openBenefitsEditor", {
              detail: {
                sectionId:
                  benefitFieldEditorSection(missingFields[0]) ?? "insurance",
                fieldId: missingFields[0],
              },
            }),
          );
        }
        // ONE error toast per missing field instead of one sentence listing
        // them all: each names its own field and carries the button that opens
        // the Editing Panel on it. Stable ids keep a repeated Next from stacking
        // duplicates, and the finite duration lets them clear once it passes.
        benefitRequiredFieldNotices(missingFields).forEach((notice) => {
          toast.error(notice.title, {
            id: `benefit-field-${notice.field}`,
            description: notice.description,
            duration: 6000,
            // Only while the Editing Panel is closed — on the Preview step the
            // panel is already open, and same-id toasts merge, so the key is
            // written out even when undefined.
            action: previewEditorOpen
              ? undefined
              : {
                  label: "Open Preview",
                  onClick: () =>
                    window.dispatchEvent(
                      new CustomEvent("openBenefitsEditor", {
                        detail: {
                          sectionId: notice.sectionId,
                          fieldId: notice.field,
                        },
                      }),
                    ),
                },
          });
        });
        return;
      }
    }

    if (currentStep === 3) {
      const step3Data = useBenefitsWizardStore.getState().stepData.step3;

      // Validation: At least one contact
      const enabledContacts =
        step3Data?.supportContacts?.filter((sc) => sc.enabled) || [];
      if (enabledContacts.length === 0) {
        toast.error("Add at least one support contact", {
          description:
            "Employees need someone to reach out to for questions. Enable a contact in Contacts, then click Next.",
        });
        return;
      }
      // Proceed to next step
      completeStep(currentStep);
      nextStep();
      return;
    }

    completeStep(currentStep);
    nextStep();
  };

  /**
   * Previous (footer): step back inside the wizard. Step 1 has no previous step, so
   * there it leaves for the Benefits list — and because that abandons the setup, it
   * asks first when there is unsaved work (see the Step 1 leave prompt below). The
   * draft is deliberately KEPT on the way out, so re-opening Create Benefits resumes
   * where the advisor left off; the exit itself is handled by the
   * `isLeavingToBenefits` effect above.
   */
  const onPrevious = () => {
    if (currentStep !== 1) {
      previousStep();
      return;
    }
    // Nothing at risk → leave without a prompt.
    if (!hasUnsavedChanges) {
      setIsLeavingToBenefits(true);
      return;
    }
    setIsStep1LeavePromptOpen(true);
  };

  /**
   * Cancel (footer, left of Next) — step one: ask. The discard itself runs from
   * `handleConfirmCancel` once the advisor answers, so a stray click can't throw
   * the work away. That handler documents exactly what "discard" covers.
   */
  const onCancel = () => {
    setIsCancelDialogOpen(true);
  };

  /**
   * Confirmed cancel: discard the benefit being created and go straight to the
   * Benefits list.
   *
   * Two things are discarded:
   *
   * 1. The local draft. `resetWizard()` empties `stepData`, and the persist
   *    middleware writes that empty state straight to localStorage — so reopening
   *    Create Benefits starts clean instead of resuming the abandoned draft.
   * 2. The Benefit row — but ONLY when this session created it. The Step 1 and
   *    Step 2 auto-saves send `?updateOnly=1` and can never insert, so a
   *    mid-wizard row comes only from an explicit save (the contact persist in
   *    Step 3, the editor save, the publish/hide toggle). `sessionCreatedBenefitRow` compares
   *    the wizard's read-once snapshot against the category, so a benefit that
   *    already existed — this wizard is also opened to change one — is never
   *    touched, and an unloaded snapshot counts as "not ours".
   *
   * The exit itself is left to the `isLeavingToBenefits` effect above, which runs
   * once the leave guard has been disarmed — see that effect for why leaving from
   * here with a client-side push did not work.
   */
  const handleConfirmCancel = async () => {
    const step1 = useBenefitsWizardStore.getState().stepData.step1;
    const planId = step1?.planId;
    const category = step1?.benefitCategory;

    setIsCancelling(true);
    try {
      if (planId && category && sessionCreatedBenefitRow(step1, category)) {
        await purgeDraftBenefit(planId, category);
      }
    } catch (error: any) {
      // The advisor must still be able to leave — report the incomplete cleanup
      // instead of trapping them on the page.
      const copy = describeBenefitsActionError(error, BENEFITS_DISCARD_ERROR);
      toast.error(copy.title, {
        description: copy.description,
      });
    } finally {
      // Persisted draft only — deliberately NOT `resetWizard()`. Emptying the
      // in-memory store re-renders the wizard as an empty "No plan selected"
      // step, and that repaint stays visible until the document navigation below
      // takes over. The in-memory copy is discarded with the document.
      clearPersistedBenefitsDraft();
      setIsCancelling(false);
      // Hand the exit to the effect above, which navigates once the leave guard
      // has been disarmed.
      setIsLeavingToBenefits(true);
    }
  };

  /**
   * Persist the benefit using the shared `saveBenefit()` helper (the same merge
   * logic the Edit Benefit page uses). UI concerns — loading state, toasts,
   * step navigation — stay here.
   */
  const submitBenefits = async () => {
    const store = useBenefitsWizardStore.getState();
    const stepData = store.stepData;
    const planId = stepData.step1?.planId;

    if (!planId) {
      toast.error("This benefit isn’t linked to a plan", {
        description:
          "Return to Step 1, select a plan, then try confirming the publish again.",
      });
      return;
    }

    setIsLoading(true);
    try {
      const result = await saveBenefit(stepData);
      if (!result.success) {
        const copy = result.title
          ? { title: result.title, description: result.error || "" }
          : describeBenefitsPublishError(new Error(result.error || ""));
        throw new BenefitsActionError(copy, result.status);
      }

      const categoryName = stepData.step1?.benefitCategory || "Benefit";
      completeStep(currentStep);
      toast.success(`${categoryName} benefits created successfully!`);

      // Small delay so the success toast is seen, then leave for the Benefits list —
      // the category that was just published now shows there. This reuses the Cancel
      // and Previous exit (`isLeavingToBenefits`): the leave guard is disarmed and
      // then a real document navigation runs, because a client-side push out of a
      // guarded wizard does not take effect.
      if (leaveTimerRef.current) clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = setTimeout(() => {
        leaveTimerRef.current = null;
        // Rewind the wizard first, so a later visit doesn't resume on the publish
        // step of an already-published benefit.
        useBenefitsWizardStore.getState().goToStep(1);
        setIsLeavingToBenefits(true);
      }, 1500);
    } catch (error: any) {
      console.error("Completion error:", error);
      const copy = describeBenefitsPublishError(error);
      toast.error(copy.title, {
        description: copy.description,
        duration: 6000,
      });
    } finally {
      setIsLoading(false);
    }
  };

  /**
   * Intercept the submit attempt on Step 5 (the wizard's "Complete" button is
   * only shown on the last step). Instead of publishing immediately, show the
   * Publishing Attestation dialog so the user must confirm both attestations
   * before the Benefit is submitted.
   */
  const onComplete = () => {
    setIsAttestationOpen(true);
  };

  const handleConfirmPublish = async () => {
    setIsAttestationOpen(false);
    await submitBenefits();
  };

  const isFirstStep = currentStep === 1;
  const isLastStep = currentStep === totalSteps;

  const renderStep = () => {
    switch (currentStep) {
      case 1:
        // The category is pinned by the deep link when the Browse Benefits page's
        // per-row "+ Add" opens this wizard (`?planId&category`), so Step 1 hides
        // its redundant "Benefit Category" picker. Plan-only entry points (sidebar
        // "Create Benefit", right after a plan is created, dashboard tasks) keep it.
        return <BenefitsStep1 hideCategoryPicker={!!categoryParam} />;
      case 2:
        return <BenefitsStep2 />;
      case 3:
        return <BenefitsStep3 />;
      case 4:
        return <BenefitsStep4 />;
      case 5:
        return <BenefitsStep5 />;
      default:
        return <BenefitsStep1 hideCategoryPicker={!!categoryParam} />;
    }
  };

  return (
    <>
      <SaveStatusToast
        status={benefitsSaveStatus.status}
        label={benefitsSaveStatus.label}
        title={benefitsSaveStatus.title}
      />
      <BenefitsWizard
        steps={steps}
        currentStep={currentStep}
        totalSteps={totalSteps}
        onNext={onNext}
        onPrevious={onPrevious}
        onComplete={onComplete}
        onCancel={onCancel}
        isCancelling={isCancelling}
        isFirstStep={isFirstStep}
        isLastStep={isLastStep}
        isLoading={isLoading}
      >
        {renderStep()}
      </BenefitsWizard>
      <NavigateAwayWarningDialog
        open={leaveGuard.dialogOpen}
        isSaving={leaveGuard.isSaving}
        isDiscarding={leaveGuard.isDiscarding}
        onStay={leaveGuard.stayAndKeepEditing}
        onSaveAndExit={leaveGuard.saveAndExit}
        onDiscardWithoutSaving={leaveGuard.discardWithoutSaving}
        onDialogOpenChange={leaveGuard.dialogOnOpenChange}
        onDiscardPointerDownCapture={leaveGuard.suppressStayOnNextClose}
      />
      {/* Step 1's Previous asks the same question the leave guard asks for a sidebar
          link. A dedicated instance (rather than the guard's) because this prompt has
          exactly one destination, and the guard's exits are driven by whatever href a
          click supplied — overriding them here would mis-route those sidebar links.

          The draft is persisted locally on every edit, so "Save and exit" simply
          leaves; "Discard without saving" also drops the persisted draft. Purging a
          Benefit row this session created stays Cancel's job — Previous is a step
          back, not an abandonment. */}
      <NavigateAwayWarningDialog
        open={isStep1LeavePromptOpen}
        onStay={() => setIsStep1LeavePromptOpen(false)}
        onSaveAndExit={() => {
          setIsStep1LeavePromptOpen(false);
          setIsLeavingToBenefits(true);
        }}
        onDiscardWithoutSaving={() => {
          setIsStep1LeavePromptOpen(false);
          // Persisted copy only — see `clearPersistedBenefitsDraft`.
          clearPersistedBenefitsDraft();
          setIsLeavingToBenefits(true);
        }}
        onDialogOpenChange={(open) => {
          if (open) return;
          if (step1DiscardPointerRef.current) {
            step1DiscardPointerRef.current = false;
            return;
          }
          setIsStep1LeavePromptOpen(false);
        }}
        onDiscardPointerDownCapture={() => {
          step1DiscardPointerRef.current = true;
        }}
      />
      <PublishingAttestationDialog
        open={isAttestationOpen}
        onOpenChange={setIsAttestationOpen}
        onConfirm={handleConfirmPublish}
        submitting={isLoading}
      />
      {/* Cancel is destructive — it discards the draft and, when this session
          created the benefit, removes the row — so it always asks first. Radix's
          AlertDialog ignores Escape and outside clicks, so the answer is explicit. */}
      <ConfirmDialog
        open={isCancelDialogOpen}
        onOpenChange={setIsCancelDialogOpen}
        onConfirm={handleConfirmCancel}
        title="Discard this benefit?"
        description="Changes you haven't saved will be lost. If you created this benefit in this session, it will also be removed."
        confirmText="Yes, discard"
        cancelText="No, go back"
        variant="destructive"
        isLoading={isCancelling}
        loadingText="Discarding..."
      />
    </>
  );
}

export default function NewBenefitsPage() {
  return (
    <Suspense fallback={null}>
      <NewBenefitsPageInner />
    </Suspense>
  );
}
