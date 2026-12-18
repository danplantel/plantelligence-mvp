"use client";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useOptionalPortalEditing } from "@/components/portal-editing/portal-editing-provider";

interface PortalEditorActionBarProps {
  /**
   * What **Done** does. Defaults to closing the panel, which is all there is
   * left to do now that the panel writes by itself.
   */
  onClose?: () => void;
  className?: string;
}

/**
 * The portal Editing Panel's footer row.
 *
 * Portal panels write their own drafts a beat after the advisor stops typing
 * (see [`usePortalAutosave`](./use-portal-autosave.ts:1)), so there is nothing
 * to Save and nothing to Cancel — only a way out. The write's status is the
 * shared autosave toast ([`PortalSaveStatusToast`](./portal-save-status-toast.tsx:1)),
 * exactly like Create/Edit Plan and Create/Edit Benefit, so this bar keeps just
 * the Done action.
 *
 * It is handed to the panel's own `footer` slot (`EditorPanelWrapper`), so it
 * docks to the bottom of the Editing Panel — inside the tool column, not over
 * the portal — and stays visible while the sections above it scroll.
 */
export function PortalEditorActionBar({
  onClose,
  className,
}: PortalEditorActionBarProps) {
  const editing = useOptionalPortalEditing();
  const close = onClose ?? editing?.closePanel;

  return (
    <div
      className={cn("flex w-full items-center justify-end gap-3", className)}
      data-portal-editor-action-bar
    >
      <Button
        type="button"
        variant="outline"
        className="shrink-0"
        onClick={() => close?.()}
        data-portal-editor-done
      >
        Done
      </Button>
    </div>
  );
}
