import type { SaveStatus } from "@/components/layout/save-status-badge";

/**
 * Tooltip shown while the video wizard holds work.
 *
 * The wizard's draft lives in `localStorage` (zustand `persist` under
 * `video-wizard-storage`) — there is no server-side draft for a video, so the
 * pill must not imply the plan already has it. This copy says exactly where the
 * work is until the wizard finishes.
 */
export const VIDEO_DRAFT_STORAGE_TITLE =
  "This draft is saved in this browser, so a refresh keeps it. Finish the wizard to attach the video to the plan.";

export interface VideoWizardStatusSnapshot {
  /** The wizard's own completion write, or the leave guard's save-and-exit. */
  isCompleting: boolean;
  /** The wizard holds answers that have not become a video yet. */
  hasDraftContent: boolean;
}

/**
 * Map the video wizard onto the header's `SaveStatusBadge`.
 *
 * Unlike the client/benefit wizards, nothing here is written to the database
 * until the user finishes, so the resting state is the local draft rather than
 * "All changes saved": every keystroke is already in `localStorage`, but the
 * plan does not have a video yet.
 */
export function describeVideoWizardSaveStatus(
  snapshot: VideoWizardStatusSnapshot,
): { status: SaveStatus; label: string; title?: string } {
  if (snapshot.isCompleting) {
    return {
      status: "saving",
      label: "Saving…",
      title: "Finish the wizard to attach the video to the plan.",
    };
  }

  if (snapshot.hasDraftContent) {
    return {
      status: "saved",
      label: "Draft saved on this device",
      title: VIDEO_DRAFT_STORAGE_TITLE,
    };
  }

  return { status: "saved", label: "All changes saved" };
}
