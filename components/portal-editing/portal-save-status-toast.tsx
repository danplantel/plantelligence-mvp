"use client";

import { SaveStatusToast } from "@/components/layout/save-status-toast";
import { useOptionalPortalEditing } from "@/components/portal-editing/portal-editing-provider";
import { describePortalSaveStatus } from "@/lib/portal-save-status";

/**
 * The portal Editing Panels' autosave status, as the shared Sonner toast.
 *
 * Every portal panel writes its draft by itself (see
 * [`usePortalAutosave`](./use-portal-autosave.ts:1)) and reports the write
 * through the provider's `beginSave` / `finishSave` / `failSave`. This turns
 * that provider state into the same in-place `SaveStatusToast` the Create/Edit
 * Plan and Benefit flows use:
 *
 *  - **Saving automatically…** while an edit waits for the debounce;
 *  - **Saving…** while the request is in flight (same toast, updated in place);
 *  - **All changes saved** for a few seconds after the write lands;
 *  - **Couldn’t save — your changes are kept** (with the server's reason as
 *    the description) until the next attempt resolves it;
 *  - nothing at all on arrival.
 *
 * Mounted once per panel by [`PortalEditingPanel`](./portal-editing-panel.tsx:1)
 * so the panel header and footer can keep only their own controls.
 */
export function PortalSaveStatusToast() {
  const editing = useOptionalPortalEditing();
  if (!editing) return null;

  const { status, label, title } = describePortalSaveStatus({
    saveState: editing.saveState,
    isDirty: editing.isDirty,
    saveError: editing.saveError,
  });

  return <SaveStatusToast status={status} label={label} title={title} />;
}
