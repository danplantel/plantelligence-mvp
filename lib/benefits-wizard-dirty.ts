import type { BenefitsWizardState } from "@/lib/benefits-wizard-store";

export type BenefitsDirtySnapshot = Pick<
  BenefitsWizardState,
  "currentStep" | "stepData"
>;

/**
 * Fields that are re-fetched, re-synced, or used purely as tracking state when
 * the wizard rehydrates/resumes. The persist middleware's `partialize` resets the
 * tracking arrays on every save, and Step 1's pre-fill effects re-populate the
 * rest from the API on entry. Excluding them keeps a resumed draft (which the
 * user hasn't touched yet) from immediately reading as "unsaved changes".
 */
const STEP1_TRANSIENT_FIELDS = [
  "selectedPlan",
  "categoryBenefitByApi",
  "benefitFieldsLoadedCategories",
  // Tracking markers the pre-fill writes beside the fields it fills. The fields
  // themselves (companyLogo, brandImages, …) carry the real change, so a marker
  // moving on its own is never an edit — and excluding it here means re-running
  // the pre-fill (a tab remount, say) cannot read as one.
  "benefitLogoEditedCategories",
  "orgLogoSnapshot",
] as const;

const STEP3_TRANSIENT_FIELDS = [
  "supportContactsLoadedCategories",
  "supportContactsPlanId",
  "supportContactsCategory",
] as const;

function stripTransientFields(
  stepData: BenefitsWizardState["stepData"],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(stepData ?? {})) {
    if (value == null || typeof value !== "object") {
      out[key] = value;
      continue;
    }

    const cleaned: Record<string, unknown> = {
      ...(value as Record<string, unknown>),
    };
    if (key === "step1") {
      for (const field of STEP1_TRANSIENT_FIELDS) delete cleaned[field];
    } else if (key === "step3") {
      for (const field of STEP3_TRANSIENT_FIELDS) delete cleaned[field];
    }
    out[key] = cleaned;
  }
  return out;
}

function safeStringify(
  value: unknown,
  replacer?: (key: string, value: unknown) => unknown,
): string {
  try {
    return JSON.stringify(value, replacer);
  } catch {
    // Non-serializable transient value (e.g. a live File/Blob). Fall back to a
    // stable marker so a single unserializable write doesn't crash the guard.
    return "__unserializable__";
  }
}

/**
 * Reduce the two values that are never worth serialising in full: a live File,
 * and an inline data URL image (which can be megabytes long).
 */
function reduceDraftValue(_key: string, value: unknown): unknown {
  if (typeof File !== "undefined" && value instanceof File) {
    return `file:${value.name}:${value.size}:${value.lastModified}`;
  }
  if (
    typeof value === "string" &&
    value.length > 512 &&
    value.startsWith("data:")
  ) {
    return `data:${value.length}:${value.slice(0, 512)}`;
  }
  return value;
}

/** Serialize the wizard state, ignoring transient/prefill-only fields, for
 *  stable comparison against the load-time baseline. */
export function serializeBenefitsSnapshot(
  snapshot: BenefitsDirtySnapshot,
): string {
  return safeStringify({
    currentStep: snapshot.currentStep,
    stepData: stripTransientFields(snapshot.stepData),
  });
}

/**
 * One string that changes whenever an ADVISOR EDIT changes the draft the pages
 * write — the same projection `serializeBenefitsSnapshot` compares, with files
 * and inline data URLs reduced so a multi-megabyte image is not serialised on
 * every keystroke.
 *
 * The Edit Benefit page autosaves whenever this moves, so it has to ignore what
 * the load-time pre-fill writes (the plan snapshot, the Benefit-row snapshot,
 * the loaded-category markers) — those are the server's own data arriving, not
 * work the advisor did. `draftSignature` on that page used to serialise the raw
 * `stepData`, which made opening the page or switching tabs start a write.
 */
export function benefitsDraftSignature(
  stepData: BenefitsWizardState["stepData"],
): string {
  return safeStringify(stripTransientFields(stepData), reduceDraftValue);
}

/**
 * True when the live wizard state differs from the baseline captured after the
 * page finished initialising. `baseline === null` means "not initialised yet"
 * and is treated as clean so the leave guard never arms during rehydration.
 */
export function hasUnsavedBenefitsWork(
  snapshot: BenefitsDirtySnapshot,
  baseline: string | null,
): boolean {
  if (baseline === null) return false;
  return serializeBenefitsSnapshot(snapshot) !== baseline;
}
