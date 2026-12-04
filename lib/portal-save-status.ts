import type { SaveStatus } from "@/components/layout/save-status-badge";

/** The shape the portal editing provider reports about its current write. */
export interface PortalSaveSnapshot {
  saveState: "idle" | "saving" | "saved" | "error";
  /** The mounted editor holds something the server does not have yet. */
  isDirty: boolean;
  /** The server's message when `saveState` is `"error"`. */
  saveError?: string | null;
  /** The hub-visibility switch's own write, which is outside the panel's save. */
  publishing?: boolean;
}

/**
 * Map the portal panel's save state onto the header's `SaveStatusBadge`.
 *
 * The Employee Resources admin page edits through the portal's own Editing
 * Panel, whose editors autosave (see `usePortalAutosave`) and report through
 * `beginSave` / `finishSave` / `failSave`. This turns that provider state into
 * the same pill Edit Client, Edit Benefit and the Create flows show, so the
 * advisor can leave the panel scrolled away and still see whether their edit
 * was kept.
 *
 * `"saved"` is the resting state: with no edit and no write in flight, the
 * hub on screen is exactly what the server holds.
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

  if (snapshot.saveState === "saving" || snapshot.publishing) {
    return { status: "saving", label: "Saving…" };
  }

  if (snapshot.isDirty) {
    return { status: "pending", label: "Saving automatically…" };
  }

  return { status: "saved", label: "All changes saved" };
}
