"use client";

import { EditorPanelWrapper } from "@/components/wizard/new-client-steps/sections/components/editor-panel-wrapper";
import type { EditorSection } from "@/components/wizard/new-client-steps/sections/components/editor-panel-wrapper";
import { PortalLiveBadge } from "@/components/portal-editing/portal-live-badge";
import { usePortalEditing } from "@/components/portal-editing/portal-editing-provider";

interface PortalEditorShellProps {
  children?: React.ReactNode;
  /** Structured sections (Home uses the exact Step 2 / Edit Client list). */
  sections?: EditorSection[];
  /**
   * Optional action footer (the Home editor's Done bar). The panel's save
   * status is reported by the autosave toast, not in this row.
   */
  footer?: React.ReactNode;
  /** Title shown in the panel header. */
  title?: string;
  /**
   * Small label above the title. Defaults to "Portal Editing"; pass `null` to
   * show only the title (a single-line bar).
   */
  eyebrow?: string | null;
  /**
   * Height of the panel's header bar, forwarded to `EditorPanelWrapper`. Lets a
   * host pin it to its app Header's height so the two bars line up, exactly as
   * the Create/Edit Benefit and Client Preview panels do.
   */
  headerHeightClassName?: string;
  /**
   * Extra badge rendered beside the title. The red **Live** badge is always
   * rendered first, on every portal panel; the write's status is the shared
   * autosave toast rather than a header chip.
   */
  headerBadge?: React.ReactNode;
  /**
   * Panel surface override. Defaults to the portal's light-grey tool surface
   * (so the panel reads as distinct from the white page); a host may pass the
   * app's own surface instead, e.g. the Employee Resources admin panel paints
   * dark mode on the app background token like Create/Edit Client and Benefit.
   */
  surfaceClassName?: string;
}

/**
 * The portal's inline Editing Panel chrome.
 *
 * Kept in one place so the Home editor (which renders the shared plan-preview
 * sections) and the page-specific editors share the same panel surface, close
 * behaviour and position.
 */
export function PortalEditorShell({
  children,
  sections,
  footer,
  title,
  eyebrow,
  headerHeightClassName,
  headerBadge,
  surfaceClassName,
}: PortalEditorShellProps) {
  const {
    isOpen,
    closePanel,
    target,
    focusRequest,
    panelLeftOffset,
    panelTopOffset,
  } = usePortalEditing();
  if (!target) return null;

  const resolvedEyebrow =
    eyebrow === null ? undefined : (eyebrow ?? "Portal Editing");

  return (
    <EditorPanelWrapper
      isOpen={isOpen}
      isAnimating={isOpen}
      onClose={closePanel}
      eyebrow={resolvedEyebrow}
      title={title ?? target.label}
      headerHeightClassName={headerHeightClassName}
      // A light grey tool surface makes the panel distinct from the white portal
      // (dark mode uses the app background token, like Create/Edit Client and
      // Benefit, unless a host overrides the surface).
      surfaceClassName={surfaceClassName ?? "bg-gray-100 dark:bg-gray-900"}
      // Red, not neutral: the Live badge says the panel is editing the LIVE page,
      // and every portal panel wears it — alongside any page-specific badge.
      headerBadge={
        <>
          <PortalLiveBadge />
          {headerBadge}
        </>
      }
      sections={sections}
      footer={footer}
      // The page's blue edit affordances ask the provider to open the panel at a
      // section; the wrapper owns the scrolling.
      focusRequest={focusRequest}
      // On the portal these are undefined (the panel is `left: 0`, full height). A
      // host outside the portal — the dashboard's Employee Resources preview — sets
      // them so the panel clears the sidebar and sits in the reserved column.
      leftOffset={panelLeftOffset}
      topOffset={panelTopOffset}
    >
      {children}
    </EditorPanelWrapper>
  );
}
