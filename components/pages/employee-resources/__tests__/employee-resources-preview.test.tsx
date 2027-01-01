import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { EmployeeResourcesPreview } from "@/components/pages/employee-resources/employee-resources-preview";

/**
 * The Employee Resources admin page:
 *  · while the Editing Panel is CLOSED the dashboard Header carries the page's
 *    Title/Subtitle ("Employee Resources Preview" / the company name);
 *  · while it is OPEN the Header hides them — the panel's own header beside it
 *    carries "Employee Resources", the Live tag and the company name in accent
 *    blue, exactly as the Edit Client / Edit Benefit preview panels behave.
 */

const mocks = vi.hoisted(() => {
  const clientData = {
    id: "plan-1",
    companyName: "Acme Corp",
    brandColor: "#1F3A60",
    secondaryColor: "#6B7280",
    // Set per test: the plan's typography theme, which decides the font roles the
    // portal root publishes (`--font-headline` / `--font-body` / `--font-ui`).
    typographyTheme: undefined as string | undefined,
  };
  // Stable identities: `PanelControlBridge` re-reports on provider identity
  // changes, so a fresh object per call would loop forever.
  const clientPortal = {
    clientData,
    profile: null,
    patchClientData: () => {},
    refetch: async () => null,
  };
  const portalEditing = {
    isOpen: false,
    openPanel: () => {},
    closePanel: () => {},
    saveState: "idle" as const,
    isDirty: false,
    saveError: null,
    planId: "plan-1",
  };
  const hub = {
    data: { enabled: true, slug: "acme" },
    error: null,
    isLoading: false,
    mutate: async () => null,
  };
  // `useSWR` returns `{ data }`; the read's body is itself `{ data: rows }`.
  const planList = {
    data: { data: [{ id: "plan-1", companyName: "Acme Corp" }] },
    error: null,
    isLoading: false,
    mutate: async () => null,
  };
  return {
    setTitle: vi.fn(),
    setSubtitle: vi.fn(),
    clientPortal,
    portalEditing,
    hub,
    planList,
  };
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("swr", () => ({
  // The hub read is keyed by `.../employee-resources`; the plan picker's summary
  // read carries `summary=1`. Only the latter yields the plan's company name.
  default: (key: string | null) =>
    typeof key === "string" && key.includes("summary=1")
      ? mocks.planList
      : mocks.hub,
}));

vi.mock("@/hooks/usePageTitleContext", () => ({
  usePageTitleContext: () => ({
    title: "",
    subtitle: "",
    setTitle: mocks.setTitle,
    setSubtitle: mocks.setSubtitle,
  }),
}));

vi.mock("@/hooks/useViewerAccess", () => ({
  useViewerAccess: () => ({
    isCollaborator: false,
    can: () => true,
    isLoading: false,
  }),
}));

vi.mock("@/lib/preview-editor-layout", () => ({
  usePreviewEditorLayout: vi.fn(),
}));

vi.mock("@/contexts/client-portal-context", () => ({
  ClientPortalProvider: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  useClientPortal: () => mocks.clientPortal,
}));

vi.mock("@/components/portal-editing/portal-editing-provider", () => ({
  PortalEditingProvider: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  usePortalEditing: () => mocks.portalEditing,
}));

vi.mock("@/components/portal-editing/portal-editing-panel", () => ({
  PortalEditingPanel: () => null,
}));

vi.mock("@/components/pages/client-portal/sections/portal-header", () => ({
  PortalHeader: () => null,
}));

vi.mock(
  "@/components/pages/employee-resources/employee-resources-portal-page",
  () => ({
    EmployeeResourcesPortalPage: () => <div data-testid="portal-page" />,
  }),
);

vi.mock("@/components/layout/footer", () => ({
  Footer: () => null,
}));

describe("EmployeeResourcesPreview header", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.portalEditing.isOpen = false;
  });

  it("sets the Header's Title and Subtitle while the Edit Panel is closed", () => {
    render(<EmployeeResourcesPreview planId="plan-1" />);

    expect(mocks.setTitle).toHaveBeenCalledWith("Employee Resources Preview");
    expect(mocks.setSubtitle).toHaveBeenCalledWith("Acme Corp");
  });

  it("tells the Header the panel is open so the Title/Subtitle hide, and back when it closes", async () => {
    const events: boolean[] = [];
    const listener = (event: Event) =>
      events.push(!!(event as CustomEvent).detail?.isOpen);
    window.addEventListener("step5EditorStateChange", listener);

    try {
      const { rerender } = render(
        <EmployeeResourcesPreview planId="plan-1" />,
      );

      // Panel closed on arrival: the Header shows the page's identity.
      expect(events).toContain(false);

      // Opening the panel flips the shared Header into its editor state.
      mocks.portalEditing.isOpen = true;
      rerender(<EmployeeResourcesPreview planId="plan-1" />);
      await waitFor(() => expect(events).toContain(true));

      // Closing it brings the Title/Subtitle back.
      mocks.portalEditing.isOpen = false;
      rerender(<EmployeeResourcesPreview planId="plan-1" />);
      await waitFor(() =>
        expect(events[events.length - 1]).toBe(false),
      );
    } finally {
      window.removeEventListener("step5EditorStateChange", listener);
    }
  });
});

/**
 * The preview is a PHOTOGRAPH of the portal page, so it has to be drawn with the
 * plan's typography theme — every font role, not just the corner treatment.
 *
 * The radius alone was the gap: without `--font-headline` / `--font-body` scoped to
 * the replica, the section headings fell through to the app's `:root` default, the
 * legacy DM Serif Display stack — a heavy display face that reads BOLD — while the
 * live portal drew them in the plan's own theme headline, and body copy fell back to
 * Red Hat where the portal uses the theme's body font.
 */
describe("EmployeeResourcesPreview theme scope", () => {
  it("scopes the plan's typography theme over the replica, as the portal root does", () => {
    const original = mocks.clientPortal.clientData;
    // Editorial: Playfair Display headlines over a Lora body, round corners.
    mocks.clientPortal.clientData = { ...original, typographyTheme: "editorial" };

    try {
      render(<EmployeeResourcesPreview planId="plan-1" />);

      const page = screen.getByTestId("portal-page");
      const replicaRoot = page.closest<HTMLElement>(
        '[style*="--font-headline"]',
      );

      expect(replicaRoot).not.toBeNull();
      // The headline role is the plan's theme font, never the legacy DM Serif stack
      // the dashboard's `:root` falls back to.
      expect(
        replicaRoot!.style.getPropertyValue("--font-headline"),
      ).toContain("Playfair Display");
      expect(
        replicaRoot!.style.getPropertyValue("--font-headline"),
      ).not.toContain("DM Serif Display");
      // …and the body role rides along, so paragraphs match the portal too.
      expect(replicaRoot!.style.getPropertyValue("--font-body")).toContain(
        "Lora",
      );
      // The theme's shape still comes through.
      expect(replicaRoot!.style.getPropertyValue("--portal-radius")).toBe(
        "0.75rem",
      );
      // UI chrome uses the theme's UI font, the way `.portal-root` sets it.
      expect(replicaRoot!.style.fontFamily).toContain("var(--font-ui)");
    } finally {
      mocks.clientPortal.clientData = original;
    }
  });
});
