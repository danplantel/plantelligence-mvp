import type { SaveStatus } from "@/components/layout/save-status-badge";

/** The shape the portal editing provider reports about its current write. */
export interface PortalSaveSnapshot {
  saveState: "idle" | "saving" | "saved" | "error";
  /** The mounted editor holds something the server does not have yet. */
  isDirty: boolean;
  /** The server's message when `saveState` is `"error"`. */
  saveError?: string | null;
}

/**
 * Map the portal panel's save state onto the autosave toast's status.
 *
 * The portal Edit Panels autosave through `usePortalAutosave` and report the
 * write through `beginSave` / `finishSave` / `failSave`. This turns that
 * provider state into the same `SaveStatusToast` copy the Create/Edit Plan and
 * Benefit flows show, so an advisor who scrolls the page away from the panel
 * still sees whether the edit was kept.
 *
 * `"saved"` is the resting state: with no edit and no write in flight, the
 * page on screen is exactly what the server holds.
 */
export function describePortalSaveStatus(
  snapshot: PortalSaveSnapshot,
): { status: SaveStatus; label: string; title?: string } {
  if (snapshot.saveState === "error") {
    return {
      status: "error",
      label: "Couldn’t save — your changes are kept",
      title: snapshot.saveError ?? undefined,
    };
  }

  if (snapshot.saveState === "saving") {
    return { status: "saving", label: "Saving…" };
  }

  if (snapshot.isDirty) {
    return { status: "pending", label: "Saving automatically…" };
  }

  return { status: "saved", label: "All changes saved" };
}
