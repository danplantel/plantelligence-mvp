"use client";

import { PortalEditorShell } from "@/components/portal-editing/portal-editor-shell";
import { PortalSaveStatusToast } from "@/components/portal-editing/portal-save-status-toast";
import { usePortalEditing } from "@/components/portal-editing/portal-editing-provider";
import { PortalHomeEditor } from "@/components/portal-editing/editors/portal-home-editor";
import { PortalBenefitEditor } from "@/components/portal-editing/editors/portal-benefit-editor";
import { PortalTeamEditor } from "@/components/portal-editing/editors/portal-team-editor";
import { PortalEmployeeResourcesEditor } from "@/components/portal-editing/editors/portal-employee-resources-editor";
import { PortalNewsEditor } from "@/components/portal-editing/editors/portal-news-editor";

function EditorForPage() {
  const { target } = usePortalEditing();
  switch (target?.page) {
    case "team":
      return <PortalTeamEditor />;
    // The `documents` target is the Employee Resources page: it owns that hub's
    // hero background and the plan's document rows.
    case "documents":
      return <PortalEmployeeResourcesEditor />;
    case "news":
      return <PortalNewsEditor />;
    default:
      return null;
  }
}

/** The portal's inline Editing Panel, rendered beside the live page. */
export function PortalEditingPanel() {
  const { target, canEdit } = usePortalEditing();
  if (!target || !canEdit) return null;

  // One autosave toast per panel, keyed to the page it belongs to so navigating
  // between editable pages dismisses the previous page's status instead of
  // replaying it. `SaveStatusToast` updates this single toast in place.
  const statusToast = (
    <PortalSaveStatusToast
      key={`save-status:${target.page}:${target.category ?? ""}`}
    />
  );

  // Home renders the exact Create Plan Step 2 / Edit Client Preview sections, so
  // it owns its own panel shell (it needs to pass sections rather than children).
  if (target.page === "home") {
    return (
      <>
        {statusToast}
        <PortalHomeEditor />
      </>
    );
  }

  // Benefit hubs render the exact Create/Edit Benefits panel, which owns its own
  // `EditorPanelWrapper`. Remount per category so the store hydration is clean.
  if (target.page === "benefit" || target.page === "videos") {
    return (
      <>
        {statusToast}
        <PortalBenefitEditor key={`benefit:${target.category ?? ""}`} />
      </>
    );
  }

  // News & Events owns its panel too, because it carries the page's hero
  // background and its own draft Save/Cancel bar.
  if (target.page === "news") {
    return (
      <>
        {statusToast}
        <PortalNewsEditor />
      </>
    );
  }

  // Employee Resources owns its shell as well (it needs its own footer action bar).
  // Wrapping it again drew a SECOND fixed panel on top of the first — both `left: 0`,
  // both `max-w-xl` — and the inner one's header and footer landed over the outer's,
  // which is what made the panel's contents look mis-fitted.
  if (target.page === "documents") {
    return (
      <>
        {statusToast}
        <PortalEmployeeResourcesEditor />
      </>
    );
  }

  // What is left is an editor that renders bare content: Team.
  return (
    <>
      {statusToast}
      <PortalEditorShell>
        <EditorForPage />
      </PortalEditorShell>
    </>
  );
}
