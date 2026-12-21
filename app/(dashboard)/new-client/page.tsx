"use client";

import { NewClientWizard } from "@/components/wizard/new-client-wizard";
import {
  useNewClientWizardStore,
  newClientWizardSteps,
  getCompanyBasicsSubStep,
  isWizardTransitionActive,
  enqueueDraftSave,
} from "@/lib/new-client-wizard-store";
import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { usePageTitleContext } from "@/hooks/usePageTitleContext";
import { useAutosave } from "@/hooks/useAutosave";
import type { SaveStatus } from "@/components/layout/save-status-badge";
import { SaveStatusToast } from "@/components/layout/save-status-toast";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { isDuplicatePlanNameError } from "@/lib/duplicate-plan-name-error";
import {
  WIZARD_UPLOAD_TOO_LARGE_ERROR,
  describeWizardActionError,
  describeWizardPublishError,
  describeWizardSaveError,
  isWizardPayloadTooLarge,
  type WizardErrorCopy,
} from "@/lib/new-client-wizard-errors";
import { sanitizeWizardStepDataForSave } from "@/lib/new-client-wizard-payload";
import {
  NewClientStep1,
  NewClientStep2,
  NewClientStep3,
  NewClientStep4,
  NewClientStep5,
} from "@/components/wizard/new-client-steps";
import { hasUnsavedWizardWork } from "@/lib/new-client-wizard-dirty";
import { useNavigateAwayGuard } from "@/hooks/use-navigate-away-guard";
import { NavigateAwayWarningDialog } from "@/components/ui/navigate-away-warning-dialog";
import { ResumeOrNewPlanDialog } from "@/components/ui/resume-or-new-plan-dialog";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { consumePendingDraftSelection } from "@/lib/draft-utils";
import {
  clearWizardBrowserState,
  formatSavedAt,
  hasMeaningfulLocalWork,
  lookupDraft,
  peekPendingDraftId,
  readLocalSavedAt,
  rememberWizardOwner,
  wizardBlobBelongsTo,
} from "@/lib/new-client-wizard-resume";

export default function NewClientPage() {
  const router = useRouter();
  const { setTitle } = usePageTitleContext();
  // The signed-in user, needed to attribute the browser-side wizard snapshot to its owner.
  const { data: session, status: sessionStatus } = useSession();
  const sessionUserId = session?.user?.id ?? null;
  const [isLoading, setIsLoading] = useState(false);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [showSavingDialog, setShowSavingDialog] = useState(false);
  // The automatic write is in flight — drives the "Saving…" status badge.
  const [isAutosaving, setIsAutosaving] = useState(false);
  // The last automatic write failed. The draft is kept; the toast explains
  // what went wrong and what the advisor can do about it.
  const [autosaveFailure, setAutosaveFailure] = useState<WizardErrorCopy | null>(
    null,
  );
  const autosaveFailureRef = useRef<WizardErrorCopy | null>(null);
  const autosaveFailed = autosaveFailure !== null;
  // The automatic write met a plan-name clash. Advancing (Next / Complete Setup)
  // raises the wizard's conflict dialog, so this is a paused state, not an error.
  const [autosaveNameConflict, setAutosaveNameConflict] = useState(false);
  // Signature (JSON) of `stepData` as of the last load/save. The leave guard compares
  // against it so a state identical to what was last saved never prompts.
  const [savedSignature, setSavedSignature] = useState<string | null>(null);
  // Bumped by the store on every successful save; watched to re-baseline.
  const draftSaveCount = useNewClientWizardStore((s) => s.draftSaveCount);
  // True once initialization has loaded the draft row from the server (either the
  // View-Plans hand-off or a refresh whose snapshot still pointed at the row), so
  // the resume dialog does not fetch it twice.
  const resumedFromServerRef = useRef(false);
  const {
    currentStep,
    totalSteps,
    steps,
    stepData,
    nextStep,
    previousStep,
    completeStep,
    completeWizard,
    loadAllWizardData,
    loadDraftById,
    createNewSession,
    seedAdvisorDefaultsFromProfile,
    syncCurrentStepToFirstIncomplete,
    resetWizard,
    saveAsDraft,
    goToStep,
    updateCurrentStep,
    errorFields,
  } = useNewClientWizardStore();

  // ── Resume-or-new-plan dialog state ───────────────────────────────────
  const [showResumeDialog, setShowResumeDialog] = useState(false);
  const [resumePlanName, setResumePlanName] = useState("");
  const [resumeSavedAt, setResumeSavedAt] = useState("");

  const handleDiscardLeaveCreatePlan = useCallback(async () => {
    const draftClientId = useNewClientWizardStore.getState().draftClientId;

    if (draftClientId) {
      // Always attempt to delete — the previous GET pre-check + status === "draft"
      // gate could skip deletion when autosave races with the discard flow.
      const res = await fetch(`/api/clients/${draftClientId}`, {
        method: "DELETE",
      });
      if (!res.ok && res.status !== 404) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        console.error(
          "Failed to delete draft client:",
          data.error || res.statusText,
        );
      } else if (res.ok) {
        toast.success("Draft plan deleted");
      }
    }

    resetWizard();
    await createNewSession();
    await seedAdvisorDefaultsFromProfile();
    try {
      sessionStorage.removeItem("plantelligence:selectedDraftId");
    } catch {
      /* ignore */
    }
  }, [resetWizard, createNewSession, seedAdvisorDefaultsFromProfile]);

  useEffect(() => {
    setTitle("Create Plan");
  }, [setTitle]);

  /**
   * One string that changes whenever anything the draft writes changes — the
   * same signature shape Edit Client uses, so image/file edits are visible even
   * though `JSON.stringify` would flatten a `File` to `{}`.
   */
  const draftSignature = useMemo(() => draftSignatureOf(stepData), [stepData]);

  // ── Initialization ─────────────────────────────────────────────────────
  // Whether to offer resuming a draft is decided by the SERVER, never by browser storage.
  // See lib/new-client-wizard-resume.ts for the reasoning; the short version is that a draft
  // is a row, and a browser snapshot is only a cache of typing.
  //
  // Two browser-side candidates are considered, and BOTH are verified against
  // `/api/clients/:id` before anything is shown:
  //
  //   1. a hand-off pointer from View Plans (sessionStorage), and
  //   2. the rehydrated snapshot's own `draftClientId`.
  //
  // Consequences worth knowing:
  //   - An empty database can no longer produce a resume prompt: the snapshot may remember a
  //     draft id, but the verification below finds no row and clears it.
  //   - Local typing with no server draft is NOT a plan, so it no longer raises the dialog.
  //   - Local state is discarded only when the server says the draft is gone — never on a
  //     network error, which would throw away real work.
  useEffect(() => {
    // Ownership cannot be judged without a user id, and evaluating the gate with an unknown
    // id would clear every snapshot on every load. Wait for the session to resolve.
    if (sessionStatus === "loading") return;

    let cancelled = false;

    /** Reset local state and open a fresh server session. */
    const startFresh = async (): Promise<void> => {
      resetWizard();
      await createNewSession();
      // Seeding advisor defaults reads the (slow) /api/profile. Don't hold the
      // "Loading Your Plan" spinner for it — render now and let the defaults fill in.
      void seedAdvisorDefaultsFromProfile();
    };

    const initializeWizard = async () => {
      setIsInitialLoading(true);
      try {
        // ── Ownership gate ──
        // The snapshot is keyed by browser, not by user, so establish whose work it is
        // BEFORE rehydrating it. An unattributable or foreign snapshot is discarded rather
        // than adopted — adopting one is how a second advisor on the same machine inherits
        // the first advisor's company name, contacts and images.
        if (!wizardBlobBelongsTo(sessionUserId)) {
          clearWizardBrowserState();
        }
        rememberWizardOwner(sessionUserId);

        // ── 1. Hand-off pointer from View Plans ──
        const pendingDraftId = peekPendingDraftId();
        if (pendingDraftId) {
          const lookup = await lookupDraft(pendingDraftId);
          if (cancelled) return;

          if (lookup === "missing") {
            // The pointer outlived the plan — deleted in View Plans, or this browser was
            // pointed at a fresh database. Drop it instead of offering a phantom resume.
            consumePendingDraftSelection();
            clearWizardBrowserState();
            await startFresh();
            if (cancelled) return;
            setIsInitialLoading(false);
            return;
          }

          if (lookup === "exists") {
            await loadDraftById(pendingDraftId);
            resumedFromServerRef.current = true;
            if (cancelled) return;

            const planName =
              useNewClientWizardStore.getState().stepData.companyBasics
                ?.companyName || "";
            setResumePlanName(planName);
            setResumeSavedAt(await fetchDraftSavedAt(pendingDraftId));
            setShowResumeDialog(true);
            // isInitialLoading stays true — a dialog callback finalises.
            return;
          }
          // "unknown" — cannot tell if it exists. Fall through to the snapshot check rather
          // than guessing, and never delete the pointer on an inconclusive answer.
        }

        // ── 2. The rehydrated snapshot ──
        await useNewClientWizardStore.persist.rehydrate();
        if (cancelled) return;

        const state = useNewClientWizardStore.getState();
        const localDraftId = state.draftClientId;

        if (localDraftId) {
          const lookup = await lookupDraft(localDraftId);
          if (cancelled) return;

          if (lookup === "missing") {
            // THE case that produced a resume prompt on a fresh database: the snapshot
            // remembered a draft id, but no such row exists.
            clearWizardBrowserState();
            await startFresh();
            if (cancelled) return;
            setIsInitialLoading(false);
            return;
          }

          if (lookup === "exists") {
            // The row is the source of truth for a saved draft. The browser
            // snapshot is only a cache of typing and can be missing or stripped
            // (quota eviction, another tab, a refresh before the first write
            // landed) — which is exactly how a refresh used to offer a resume
            // that then rendered an empty form. Load the row here, under the
            // snapshot, so the dialog names the plan and Continue cannot land
            // on blank inputs.
            const localSnapshot = state.stepData;
            try {
              const loaded = await loadDraftById(localDraftId);
              if (loaded?.success) {
                resumedFromServerRef.current = true;
                const serverSnapshot =
                  useNewClientWizardStore.getState().stepData;
                useNewClientWizardStore.setState({
                  stepData: mergeResumeStepData(
                    localSnapshot,
                    serverSnapshot,
                  ),
                });
              }
            } catch {
              // Keep whatever the snapshot holds; the dialog still offers it.
            }
            if (cancelled) return;

            const resumedState = useNewClientWizardStore.getState();
            setResumePlanName(
              resumedState.stepData.companyBasics?.companyName || "",
            );
            setResumeSavedAt(readLocalSavedAt());
            setShowResumeDialog(true);
            return;
          }
          // "unknown" — keep the snapshot and continue without prompting.
        }

        // ── 3. The newest server draft ──
        // The snapshot can be gone entirely (cleared storage, a different browser,
        // quota eviction) while the plan still exists. A draft is a row, not a blob:
        // ask the server for the user's most recently touched Draft and offer THAT.
        // Without this, refreshing after the snapshot was lost silently started a
        // new plan and left the saved one stranded in View Plans.
        const newestDraftId = await fetchLatestDraftId();
        if (cancelled) return;

        if (newestDraftId) {
          const localSnapshot = useNewClientWizardStore.getState().stepData;
          try {
            const loaded = await loadDraftById(newestDraftId);
            if (loaded?.success) {
              resumedFromServerRef.current = true;
              const serverSnapshot =
                useNewClientWizardStore.getState().stepData;
              useNewClientWizardStore.setState({
                stepData: mergeResumeStepData(localSnapshot, serverSnapshot),
              });
            }
          } catch {
            // The row could not be re-read; the dialog still offers its id.
          }
          if (cancelled) return;

          const resumedState = useNewClientWizardStore.getState();
          setResumePlanName(
            resumedState.stepData.companyBasics?.companyName || "",
          );
          setResumeSavedAt(await fetchDraftSavedAt(newestDraftId));
          setShowResumeDialog(true);
          // isInitialLoading stays true — a dialog callback finalises.
          return;
        }

        // ── 4. No server draft ──
        // The snapshot may still hold unsaved typing (the user typed a company name but the
        // autosave had not fired yet). That is not a plan, so no dialog — and it must not be
        // wiped, because the server never saw it. Autosave creates the draft lazily on the
        // next edit, which is exactly what the store's missing-session path already handles.
        if (hasMeaningfulLocalWork(state.stepData)) {
          setIsInitialLoading(false);
          return;
        }

        await startFresh();
        if (cancelled) return;
        setIsInitialLoading(false);
      } catch (error) {
        console.error("Failed to initialize wizard:", error);
        if (!cancelled) setIsInitialLoading(false);
      }
    };

    initializeWizard();
    return () => {
      cancelled = true;
    };
  }, [
    sessionStatus,
    sessionUserId,
    createNewSession,
    resetWizard,
    loadDraftById,
    seedAdvisorDefaultsFromProfile,
  ]);

  // ── Resume-dialog callbacks ────────────────────────────────────────────
  // These are called AFTER the dialog state is set, so the store already has
  // the loaded draft data (for pendingDraftId) or rehydrated localStorage data.

  const handleResumeContinue = useCallback(async () => {
    setShowResumeDialog(false);

    // Consume the pending draft selection so it won't re-fire on next load.
    try {
      const pendingDraftId = sessionStorage.getItem(
        "plantelligence:selectedDraftId",
      );
      if (pendingDraftId) {
        const { consumePendingDraftSelection } = await import(
          "@/lib/draft-utils"
        );
        consumePendingDraftSelection();
      }
    } catch {
      /* ignore */
    }

    // Re-seed advisor defaults for any empty fields (safe — only fills empty).
    // Fire-and-forget so it never gates the wizard loading UI on /api/profile.
    void seedAdvisorDefaultsFromProfile();

    // Ensure the store knows which draft Client row it's editing. When resuming
    // via localStorage rehydration the persisted snapshot can lack draftClientId
    // (e.g. the Client row was created by autosave after the last persist), which
    // makes saveAsDraft treat this draft as a brand-new plan and wrongly show the
    // "Plan name already in use" dialog for the user's own draft. Resolve the id
    // from the server by company name when missing.
    const resumeState = useNewClientWizardStore.getState();
    if (!resumeState.draftClientId) {
      const companyName =
        resumeState.stepData.companyBasics?.companyName?.trim();
      if (companyName) {
        try {
          const clientsRes = await fetch(
            `/api/clients?status=Draft&search=${encodeURIComponent(
              companyName,
            )}&limit=10`,
          );
          if (clientsRes.ok) {
            const clientsJson = await clientsRes.json();
            const clientsList: any[] = clientsJson?.data || [];
            const nameLower = companyName.toLowerCase();
            const match = clientsList.find(
              (c: any) =>
                String(c?.companyName || "")
                  .trim()
                  .toLowerCase() === nameLower,
            );
            if (match?.id) {
              useNewClientWizardStore.setState({ draftClientId: match.id });
            }
          }
        } catch {
          // Non-blocking — save-draft's same-name draft fallback will still work.
        }
      }
    }

    // If initialization could not load the row (a snapshot resume whose load
    // failed, or an id just recovered by company name), fetch it now and merge
    // it under any local typing so the saved values cannot be missing.
    const draftToRehydrate = useNewClientWizardStore.getState().draftClientId;
    if (draftToRehydrate && !resumedFromServerRef.current) {
      const localSnapshot = useNewClientWizardStore.getState().stepData;
      try {
        const loaded = await loadDraftById(draftToRehydrate);
        if (loaded?.success) {
          const serverSnapshot = useNewClientWizardStore.getState().stepData;
          useNewClientWizardStore.setState({
            stepData: mergeResumeStepData(localSnapshot, serverSnapshot),
          });
        }
      } catch {
        // Server unreachable — the local snapshot (if any) still renders.
      }
    }

    // Navigate to the correct step based on URL param or the saved currentStep.
    const params = new URLSearchParams(
      typeof window !== "undefined" ? window.location.search : "",
    );
    const rawStep = params.get("step");
    const parsed = rawStep ? parseInt(rawStep, 10) : NaN;
    if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= 5) {
      goToStep(parsed);
      await updateCurrentStep(parsed);
    } else {
      // Use the step the user was last on (restored by loadDraftById or persist rehydration)
      // instead of recalculating from data completeness, so the user returns to
      // their most recent position in the wizard.
      const savedStep = useNewClientWizardStore.getState().currentStep;
      goToStep(savedStep);
      await updateCurrentStep(savedStep);
    }

    setIsInitialLoading(false);
  }, [
    seedAdvisorDefaultsFromProfile,
    loadDraftById,
    goToStep,
    updateCurrentStep,
  ]);

  const handleResumeNewPlan = useCallback(async () => {
    setShowResumeDialog(false);

    // Reset local state and start a fresh session.
    // The existing draft on the server is preserved so it remains visible
    // in View Plans if the user wants to come back to it later.
    resetWizard();
    await createNewSession();
    // Non-blocking advisor-default seeding (does not gate the loading UI).
    void seedAdvisorDefaultsFromProfile();

    try {
      sessionStorage.removeItem("plantelligence:selectedDraftId");
    } catch {
      /* ignore */
    }

    setIsInitialLoading(false);
  }, [resetWizard, createNewSession, seedAdvisorDefaultsFromProfile]);

  // ── Stale-draft guard (non-blocking) ────────────────────────────────────
  // Initialization verifies the draft once; this re-checks after it finishes, because the
  // draft can disappear while the page is open — deleted from View Plans in another tab, or
  // cleared by another session. It stays outside the initialization path so it never holds
  // isInitialLoading, and therefore never delays autosave.
  //
  // Only an explicit "the server says it is gone" clears local state. The previous version
  // reset on ANY non-OK response, so a 500 or a 401 threw away the user's work — `lookupDraft`
  // separates "missing" from "could not tell".
  useEffect(() => {
    if (isInitialLoading) return;

    const draftId = useNewClientWizardStore.getState().draftClientId;
    if (!draftId) return;

    let cancelled = false;

    (async () => {
      const lookup = await lookupDraft(draftId);
      if (cancelled || lookup !== "missing") return;

      // The draft is gone: drop local state so the wizard cannot be completed against a row
      // that no longer exists.
      const { resetWizard, createNewSession, seedAdvisorDefaultsFromProfile } =
        useNewClientWizardStore.getState();
      clearWizardBrowserState();
      resetWizard();
      await createNewSession();
      await seedAdvisorDefaultsFromProfile();
    })();

    return () => {
      cancelled = true;
    };
  }, [isInitialLoading]);

  // ── Autosave the draft (the Edit Client rhythm) ────────────────────────
  // The page writes itself a beat after the last edit through the shared
  // [`useAutosave`](hooks/useAutosave.ts:1) hook — one write per quiet period,
  // one write in flight, a failure latched until the next edit, and a pending
  // draft flushed on unmount. The draft is what /clients (View Plans) reads, so
  // it is created on the first meaningful edit and updated from then on.
  const autosavePauseReason = autosaveNameConflict
    ? "This plan name is already in use. Click Save draft to overwrite it or save this plan under a new name."
    : !(
          stepData.companyBasics?.companyName?.trim() ||
          stepData.companyBasics?.planType?.trim()
        )
      ? "Enter a company name to start saving this draft automatically."
      : null;

  // A new edit is a new attempt: the previous failure or name clash no longer
  // applies. A completed save clears them too, whoever started it — the
  // autosave, the retry button, or the wizard's own duplicate-name resolution.
  useEffect(() => {
    autosaveFailureRef.current = null;
    setAutosaveFailure(null);
    setAutosaveNameConflict(false);
  }, [draftSignature, draftSaveCount]);

  // Re-baseline the leave guard once initialization finishes (so a resumed/rehydrated
  // draft counts as "saved"), and again after every successful save — the store bumps
  // `draftSaveCount` for Next/Complete and this autosave. Without this, a saved draft
  // is treated as dirty forever because `hasUnsavedWizardWork` returns true whenever
  // a `draftClientId` exists.
  useEffect(() => {
    if (isInitialLoading) return;
    setSavedSignature(
      draftSignatureOf(useNewClientWizardStore.getState().stepData),
    );
  }, [isInitialLoading, draftSaveCount]);

  const autosaveDraft = useCallback(async (): Promise<boolean> => {
    if (autosavePauseReason) return true;

    // A Next/Complete transition already persists this draft explicitly, through
    // the same `enqueueDraftSave` serializer. Skip the duplicate write — the
    // transition's `draftSaveCount` bump re-baselines us when it finishes.
    if (isWizardTransitionActive()) return false;

    type AutosaveOutcome =
      | { status: "ok" }
      | { status: "duplicate" }
      | { status: "failed"; error: WizardErrorCopy };

    const sentSignature = draftSignature;
    setIsAutosaving(true);
    try {
      const outcome = await enqueueDraftSave(
        async (): Promise<AutosaveOutcome> => {
          const state = useNewClientWizardStore.getState();

          // The store may have been reset while this write waited in the queue.
          if (
            !state.stepData.companyBasics?.companyName?.trim() &&
            !state.stepData.companyBasics?.planType?.trim()
          ) {
            return { status: "ok" };
          }

          const body = JSON.stringify({
            stepData: sanitizeWizardStepDataForSave(state.stepData),
            currentStep: state.currentStep,
            clientId: state.draftClientId || undefined,
          });

          // Stop before the platform's bare 413: explain which kind of file is
          // likely responsible and how to make the save succeed.
          if (isWizardPayloadTooLarge(body)) {
            return { status: "failed", error: WIZARD_UPLOAD_TOO_LARGE_ERROR };
          }

          const response = await fetch("/api/new-client-wizard/save-draft", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body,
          });

          const result = (await response.json().catch(() => ({}))) as {
            success?: boolean;
            clientId?: string;
            error?: string;
            details?: string;
            code?: string;
          };

          if (result.success) {
            // Remember the row so the next autosave updates the same draft.
            if (result.clientId) {
              const currentDraftId =
                useNewClientWizardStore.getState().draftClientId;
              if (!currentDraftId || currentDraftId !== result.clientId) {
                useNewClientWizardStore.setState({
                  draftClientId: result.clientId,
                });
              }
            }
            // The state just persisted is the new "saved" baseline — leaving
            // without further edits must not raise the leave prompt.
            useNewClientWizardStore.setState((s) => ({
              draftSaveCount: (s.draftSaveCount ?? 0) + 1,
            }));
            return { status: "ok" };
          }

          if (result.code === "DUPLICATE_PLAN_NAME") {
            // Expected while typing a name already in use. Advancing (Next / Complete
            // Setup) raises the wizard's conflict dialog, so this is a paused state
            // rather than an error.
            return { status: "duplicate" };
          }

          if (result.error) {
            console.warn("[Autosave] Failed to save draft:", result.error);
          } else if (!response.ok) {
            console.warn(
              "[Autosave] Failed to save draft:",
              `HTTP ${response.status}`,
            );
          }
          return {
            status: "failed",
            error: describeWizardSaveError({
              status: response.status,
              error: result.error,
              details: result.details,
            }),
          };
        },
      );

      if (outcome.status === "duplicate") {
        setAutosaveNameConflict(true);
        return false;
      }
      if (outcome.status === "failed") {
        autosaveFailureRef.current = outcome.error;
        setAutosaveFailure(outcome.error);
        return false;
      }

      // Only the state actually sent becomes the baseline, so an edit made while
      // the request was in flight stays dirty and goes out on the next pass.
      setSavedSignature(sentSignature);
      return true;
    } catch (error) {
      console.warn("[Autosave] Error saving draft:", error);
      const copy = describeWizardSaveError({ networkError: error });
      autosaveFailureRef.current = copy;
      setAutosaveFailure(copy);
      return false;
    } finally {
      setIsAutosaving(false);
    }
  }, [autosavePauseReason, draftSignature]);

  const onNext = async () => {
    // Complete the current step - validation is handled in new-client-wizard.tsx
    completeStep(currentStep);

    // Ensure current step data is saved to server before moving forward
    // This is already handled in nextStep() within new-client-wizard-store.ts
  };

  const onPrevious = () => {
    previousStep();
  };

  const onComplete = async () => {
    setIsLoading(true);
    setShowSavingDialog(true);
    try {
      completeStep(currentStep);
      await completeWizard();

      // ── Land on View Plans (All Plans) ──
      // completeWizard() resets the store on success (step 1, empty data), so the wizard
      // still mounted behind this click is already blank — a success dialog left the
      // advisor staring at a blank Step 1 the moment they dismissed it, and "View Portal"
      // (which opens a new tab) stranded them there outright. The published plan is listed
      // under All Plans with its own row actions, so that is where the flow goes now.
      setShowSavingDialog(false);
      // Fired before the navigation and survives it: sonner's Toaster lives in the root
      // layout, so it is still on screen once /clients renders.
      toast.success("Plan published", {
        description: "It's listed under All Plans.",
      });
      router.push("/clients");
    } catch (error: any) {
      setShowSavingDialog(false);
      const copy = describeWizardPublishError(error);
      toast.error(copy.title, {
        description: copy.description,
        duration: 6000,
        dismissible: true,
      });
    } finally {
      setIsLoading(false);
    }
  };

  const companyBasicsSubStep = getCompanyBasicsSubStep(stepData);
  const isFirstStep = currentStep === 1 && companyBasicsSubStep === "branding";

  const hasUnsavedStoreWork = useNewClientWizardStore((s) =>
    hasUnsavedWizardWork({
      isCompleted: s.isCompleted,
      stepData: s.stepData,
      currentStep: s.currentStep,
      draftClientId: s.draftClientId,
    }),
  );
  // `hasUnsavedWizardWork` reports ANY saved draft as unsaved work, which is right for
  // "is there a plan in progress?" but wrong for the leave prompt: resuming or saving a
  // draft and then walking away WITHOUT edits must not ask "Leave this setup?". A state
  // byte-identical to the last loaded/saved snapshot has nothing to lose, so it is
  // subtracted here.
  const hasUnsavedChanges = useMemo(() => {
    if (!hasUnsavedStoreWork) return false;
    if (savedSignature === null) return true;
    return draftSignature !== savedSignature;
  }, [hasUnsavedStoreWork, savedSignature, draftSignature]);

  const { saveNow } = useAutosave({
    isDirty: hasUnsavedChanges && !autosavePauseReason,
    version: draftSignature,
    save: autosaveDraft,
  });

  // ── The two manual escape hatches ──────────────────────────────────────
  // The automatic write is the model here; these exist ONLY for the states it
  // cannot resolve by itself:
  //
  //   1. a refused write — the hook latches rather than hammering a failing
  //      endpoint, so without a retry the advisor's only way out is to edit
  //      something again, and
  //   2. a plan-name clash — the paused label already tells them to "save a
  //      draft", which needs the wizard's duplicate-name decision.
  //
  // Every other state has no button at all, so the footer stays Previous / Next.
  const [isManualSaving, setIsManualSaving] = useState(false);

  const handleRetrySave = useCallback(async () => {
    setIsManualSaving(true);
    try {
      const saved = await saveNow();
      if (saved) {
        autosaveFailureRef.current = null;
        setAutosaveFailure(null);
      } else {
        const copy =
          autosaveFailureRef.current ??
          describeWizardSaveError({});
        toast.error(copy.title, {
          description: copy.description,
          duration: 6000,
        });
      }
    } finally {
      setIsManualSaving(false);
    }
  }, [saveNow]);

  const handleResolveNameClash = useCallback(async () => {
    setIsManualSaving(true);
    try {
      // Raises the wizard's duplicate-plan dialog (overwrite / save as new)
      // rather than deciding for the advisor.
      await saveAsDraft();
      setAutosaveNameConflict(false);
    } catch (error) {
      // The clash is expected: the store has already opened its dialog.
      if (!isDuplicatePlanNameError(error)) {
        const copy = describeWizardActionError(error);
        toast.error(copy.title, {
          description: copy.description,
          duration: 6000,
        });
      }
    } finally {
      setIsManualSaving(false);
    }
  }, [saveAsDraft]);

  const saveDraftAction = autosaveNameConflict ? (
    <Button
      type="button"
      variant="outline"
      size="lg"
      onClick={() => void handleResolveNameClash()}
      disabled={isManualSaving || isLoading}
      className="dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700"
    >
      Save draft
    </Button>
  ) : autosaveFailed ? (
    <Button
      type="button"
      variant="outline"
      size="lg"
      onClick={() => void handleRetrySave()}
      disabled={isManualSaving || isLoading}
      className="dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700"
    >
      Retry save
    </Button>
  ) : null;

  /**
   * Where the advisor clears an autosave hold. The warning toast carries it as
   * a button: a name clash asks the wizard to resolve it (the existing "Save
   * draft" path), and a missing company name goes back to Step 1 where it lives.
   */
  const autosavePauseAction: { label: string; onClick: () => void } | undefined =
    autosaveNameConflict
      ? { label: "Save draft", onClick: () => void handleResolveNameClash() }
      : !(
            stepData.companyBasics?.companyName?.trim() ||
            stepData.companyBasics?.planType?.trim()
          ) && currentStep !== 1
        ? { label: "Go to Step 1", onClick: () => goToStep(1) }
        : undefined;

  // The same status mapping Edit Client uses, so the toast means the same thing
  // in both flows. The paused label stays generic; the specific reason rides in
  // the toast description.
  const autosaveStatus: {
    status: SaveStatus;
    label: string;
    title?: string;
    action?: { label: string; onClick: () => void };
  } = autosavePauseReason
    ? {
        status: "paused",
        label: "Not saved yet",
        title: autosavePauseReason,
        action: autosavePauseAction,
      }
    : autosaveFailed
      ? {
          status: "error",
          label: autosaveFailure?.title ?? "Your draft wasn’t saved",
          title: autosaveFailure?.description,
        }
      : isAutosaving || isLoading
        ? { status: "saving", label: "Saving…" }
        : hasUnsavedChanges
          ? { status: "pending", label: "Saving automatically…" }
          : { status: "saved", label: "All changes saved" };

  const leaveGuard = useNavigateAwayGuard({
    enabled: !isInitialLoading && !isLoading,
    hasUnsavedChanges,
    onSaveAndExit: async () => {
      await saveAsDraft({ showDuplicatePlanDialog: false });
    },
    onDiscard: handleDiscardLeaveCreatePlan,
  });

  const step5SubStep =
    stepData.employeePortalPreview?.step5SubStep || "disclaimers";
  const isLastStep =
    currentStep === totalSteps &&
    (step5SubStep === "benefits-team" ||
      step5SubStep === "step5d" ||
      step5SubStep === "disclaimers");

  const renderStep = () => {
    switch (currentStep) {
      case 1:
        return <NewClientStep1 errorFields={errorFields} />;
      case 2:
        return <NewClientStep2 errorFields={errorFields} />;
      case 3:
        return <NewClientStep3 errorFields={errorFields} />;
      case 4:
        return <NewClientStep4 errorFields={errorFields} />;
      case 5:
        return <NewClientStep5 errorFields={errorFields} />;
      default:
        return <NewClientStep1 errorFields={errorFields} />;
    }
  };

  return (
    <>
      {/* Always-mounted dialog — renders even over the loading spinner */}
      <ResumeOrNewPlanDialog
        open={showResumeDialog}
        planName={resumePlanName}
        savedAt={resumeSavedAt}
        onContinue={handleResumeContinue}
        onCreateNew={handleResumeNewPlan}
      />

      {isInitialLoading ? (
        <div className="flex flex-col items-center justify-center min-h-screen bg-background">
          <div className="flex flex-col items-center space-y-4">
            <div className="w-12 h-12 border-4 border-accent-blue border-t-transparent rounded-full animate-spin"></div>
            <p className="text-gray-500 font-medium animate-pulse">
              Loading your plan...
            </p>
          </div>
        </div>
      ) : (
        <>
          {/* The draft's state is reported as a toast so the header's action
              cluster keeps its spacing. `SaveStatusToast` owns when it is
              visible: nothing on arrival, a short confirmation after a save. */}
          <SaveStatusToast
            status={autosaveStatus.status}
            label={autosaveStatus.label}
            title={autosaveStatus.title}
            action={autosaveStatus.action}
          />

          <NewClientWizard
            steps={newClientWizardSteps}
            currentStep={currentStep}
            totalSteps={totalSteps}
            onNext={onNext}
            onPrevious={onPrevious}
            onComplete={onComplete}
            isFirstStep={isFirstStep}
            isLastStep={isLastStep}
            isLoading={isLoading}
            saveAction={saveDraftAction}
          >
            {renderStep()}
          </NewClientWizard>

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

          {/* Saving / Completing Plan Loading Dialog */}
          {showSavingDialog && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60">
              <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl max-w-sm w-full mx-4 p-8 flex flex-col items-center space-y-5">
                <div className="w-14 h-14 border-[5px] border-accent-blue border-t-transparent rounded-full animate-spin" />
                <div className="text-center space-y-1">
                  <h3 className="text-lg font-bold text-gray-900 dark:text-white">
                    Saving Your Plan
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    Please wait while we publish your client portal...
                  </p>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </>
  );
}

// ── Helpers ──────────────────────────────────────────────────────────────

/**
 * One string that changes whenever anything the draft writes changes.
 *
 * `JSON.stringify(File)` is `{}`, so a replaced upload would otherwise look
 * identical to the previous one; the data-URL guard keeps a long inline image
 * from dominating the string. Mirrors Edit Client's signature exactly.
 */
function draftSignatureOf(value: unknown): string {
  return JSON.stringify(value, (_key, entry) => {
    if (typeof File !== "undefined" && entry instanceof File) {
      return `file:${entry.name}:${entry.size}:${entry.lastModified}`;
    }
    if (
      typeof entry === "string" &&
      entry.length > 512 &&
      entry.startsWith("data:")
    ) {
      return `data:${entry.length}:${entry.slice(0, 512)}`;
    }
    return entry;
  });
}

/**
 * Merge the saved draft (the server's copy) under the browser snapshot.
 *
 * The row supplies every value that was written; the snapshot supplies anything
 * typed after the last write. Objects merge recursively, arrays prefer a
 * non-empty local list, and an empty local field never blanks a saved one — so a
 * refresh shows the saved draft in full without discarding unsaved typing.
 */
function mergeResumeStepData(local: unknown, server: unknown): any {
  const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    !!value && typeof value === "object" && !Array.isArray(value);

  if (!isPlainObject(server)) return local ?? server;
  if (!isPlainObject(local)) return server;

  const merged: Record<string, unknown> = { ...server };
  for (const [key, localValue] of Object.entries(local)) {
    const serverValue = merged[key];

    if (isPlainObject(localValue) && isPlainObject(serverValue)) {
      merged[key] = mergeResumeStepData(localValue, serverValue);
      continue;
    }

    if (Array.isArray(localValue)) {
      merged[key] = localValue.length > 0 ? localValue : serverValue;
      continue;
    }

    if (localValue === undefined || localValue === null) continue;
    if (typeof localValue === "string" && localValue.trim() === "") {
      // An empty local field must not overwrite the saved value.
      if (serverValue !== undefined && serverValue !== null) continue;
    }

    merged[key] = localValue;
  }

  return merged;
}

/**
 * The user's most recently touched Draft plan, or null.
 *
 * Used only when the browser has no verified draft pointer — the row is the
 * source of truth for a saved draft, so a refresh whose snapshot was cleared or
 * evicted can still offer the plan the advisor was just working on.
 */
async function fetchLatestDraftId(): Promise<string | null> {
  try {
    const response = await fetch(
      "/api/clients?status=Draft&sortColumn=updatedAt&sortDirection=desc&limit=1&summary=1",
      { cache: "no-store" },
    );
    if (!response.ok) return null;
    const json = (await response.json().catch(() => ({}))) as {
      data?: Array<{ id?: string }>;
    };
    const newest = Array.isArray(json.data) ? json.data[0] : undefined;
    return typeof newest?.id === "string" && newest.id ? newest.id : null;
  } catch {
    return null;
  }
}

/**
 * The server's own "last saved" timestamp for a draft, for the resume dialog.
 *
 * Falls back to the browser's companion timestamp when the request fails, so a dialog already
 * known to be about a real plan still shows something useful rather than nothing.
 */
async function fetchDraftSavedAt(draftId: string): Promise<string> {
  try {
    const response = await fetch(
      `/api/clients/${encodeURIComponent(draftId)}`,
      {
        cache: "no-store",
      },
    );
    if (!response.ok) return readLocalSavedAt();
    const json = (await response.json()) as {
      data?: { updatedAt?: string };
      updatedAt?: string;
    };
    const updatedAt = json?.data?.updatedAt ?? json?.updatedAt;
    return updatedAt ? formatSavedAt(updatedAt) : readLocalSavedAt();
  } catch {
    return readLocalSavedAt();
  }
}
