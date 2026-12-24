import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { APP_HEADER_HEIGHT_CLASS } from "@/lib/app-header-height";

/**
 * The Employee Resources panel carries the same Hero Background section as the
 * News & Events one, bound to the plan's "Employee Resources Header" slot.
 *
 * That slot has no Client column — the save route stores it inside
 * `employeePortalPreview.employeeResourcesHeroImage` and writes the value
 * verbatim — so the panel must upload the crop to R2 itself before the PUT, and
 * live-preview through that same blob while the advisor works.
 */

const mocks = vi.hoisted(() => ({
  patchClientData: vi.fn(),
  refetchPortal: vi.fn(async () => null),
  beginSave: vi.fn(),
  finishSave: vi.fn(),
  failSave: vi.fn(),
  resetSave: vi.fn(),
  uploadBrandingToR2: vi.fn(
    async () => "org/plan-1/branding/employeeResourcesHero.png",
  ),
  fetch: vi.fn(async (_input: unknown, _init?: RequestInit) => ({
    ok: true,
    json: async () => ({ success: true }),
  })),
}));

// Stable references: the editor re-seeds its hero draft from `clientData`.
const portal = vi.hoisted(() => ({
  clientData: {
    id: "plan-1",
    companyName: "Acme Corp",
    companyLogo: "https://cdn.test/logo.png",
    // The page falls back to this when the hub has no header of its own.
    secondaryBannerImg: "org/plan-1/branding/secondaryBanner.png",
    secondaryBannerImgName: "banner.png",
    employeePortalPreview: {},
    documents: [],
  },
}));

vi.mock("@/contexts/client-portal-context", () => ({
  useClientPortal: () => portal,
}));

vi.mock("@/components/portal-editing/portal-editing-provider", () => {
  const value = {
    target: { page: "documents", label: "Employee Resources" },
    planId: "plan-1",
    canEdit: true,
    isOpen: true,
    closePanel: () => {},
    beginSave: mocks.beginSave,
    finishSave: mocks.finishSave,
    failSave: mocks.failSave,
    resetSave: mocks.resetSave,
    saveState: "idle",
    saveError: null,
    patchClientData: mocks.patchClientData,
    refetchPortal: mocks.refetchPortal,
  };
  return {
    usePortalEditing: () => value,
    useOptionalPortalEditing: () => value,
  };
});

vi.mock("@/lib/branding-r2", () => ({
  uploadBrandingToR2: mocks.uploadBrandingToR2,
}));

// The placement board is the shared builder; stubbed so this suite covers the
// panel's own wiring and the modes it mounts. The Card Layout reads the same board
// through `useTopicBoard`, and "Move to Quick Answers" goes through the builder's
// own demote/reorder writes — all stubbed here.
vi.mock("@/components/wizard/benefits-steps/quick-answers-builder", () => ({
  QuickAnswersBuilder: ({
    planId,
    location,
    mode,
  }: {
    planId: string;
    location: string;
    mode?: string;
  }) => (
    <div
      data-testid="quick-answers-builder"
      data-plan={planId}
      data-location={location}
      data-mode={mode ?? "full"}
      // Focusable so the suite can drive the panel's focus → scroll hand-off.
      tabIndex={0}
    />
  ),
  QuickAnswersDestinationDialog: () => (
    <div data-testid="quick-answers-destination" />
  ),
  useTopicBoard: () => ({ data: undefined, key: null }),
  demoteFeaturedCard: vi.fn(async () => {}),
  reorderFeaturedCards: vi.fn(async () => {}),
  restoreTopicBoard: vi.fn(async () => {}),
  saveTopicText: vi.fn(async () => {}),
  scrollToQuickAnswersTopic: vi.fn(() => true),
  MOVEMENT_TOAST_DURATION: 8000,
}));

// The Card Layout control is the shared dnd-kit list; stubbed here so this suite
// covers the panel wiring (the Account Access switch, drafts and the plan PUT).
vi.mock("@/components/wizard/benefits-steps/help-card-layout-editor", () => ({
  HelpCardLayoutEditor: ({
    catalog,
    showEnabledToggle,
  }: {
    catalog?: unknown[];
    showEnabledToggle?: boolean;
  }) => (
    <div
      data-testid="help-card-layout-editor"
      data-catalog={String(Boolean(catalog && catalog.length > 0))}
      data-enabled-toggle={String(showEnabledToggle !== false)}
      tabIndex={0}
    />
  ),
}));

// The real section is the Create Plan control; stubbed here so this test covers
// the portal wiring (live preview, R2 upload, plan PUT), not the uploader.
vi.mock(
  "@/components/wizard/new-client-steps/sections/brand-images-section",
  () => ({
    BrandImagesSection: ({
      brandImages,
      visibleSlots,
      onBrandImagesChange,
      showNewsEventsPreview,
    }: {
      brandImages: { employeeResourcesHero?: { url?: string } | null };
      visibleSlots: string[];
      onBrandImagesChange: (next: unknown) => void;
      showNewsEventsPreview?: boolean;
    }) => (
      <button
        type="button"
        data-testid="upload-header"
        data-slots={visibleSlots.join(",")}
        data-current={brandImages?.employeeResourcesHero?.url ?? ""}
        data-preview={String(showNewsEventsPreview !== false)}
        onClick={() =>
          onBrandImagesChange({
            ...brandImages,
            employeeResourcesHero: {
              url: "data:image/png;base64,BBBB",
              fileName: "hr-header.png",
              fileSize: 1,
              width: 1440,
              height: 400,
              status: "ok",
              warnings: [],
            },
          })
        }
      >
        upload
      </button>
    ),
  }),
);

import { PortalEmployeeResourcesEditor } from "@/components/portal-editing/editors/portal-employee-resources-editor";

function putCalls() {
  return mocks.fetch.mock.calls.filter(
    ([, init]) => (init as RequestInit | undefined)?.method === "PUT",
  );
}

describe("PortalEmployeeResourcesEditor hero background", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", mocks.fetch);
  });

  it("offers the header slot plus the page's two question sections", () => {
    render(<PortalEmployeeResourcesEditor />);

    // Every portal panel header wears the red Live tag.
    expect(screen.getByText("Live")).toBeInTheDocument();

    // Section 4 is the shared footer disclosure, on the page's own anchor.
    expect(
      screen.getByRole("button", { name: /Open footer editor/i }),
    ).toBeInTheDocument();
    expect(
      document.querySelector('[data-edit-anchor="disclosure"]'),
    ).toBeInTheDocument();

    const slot = screen.getByTestId("upload-header");
    expect(slot.dataset.slots).toBe("employeeResourcesHero");
    // No header of its own yet, so the slot is empty (the page falls back).
    expect(slot.dataset.current).toBe("");
    // The live page is beside the panel, so no header mock-up.
    expect(slot.dataset.preview).toBe("false");

    // Section 3 is "How Can We Help You Today?" — the SAME structure a Benefit Hub
    // shows: the Account Access switch first, its fields, then the Card Layout.
    expect(
      screen.getByTestId("employee-resources-account-access-visible"),
    ).toBeInTheDocument();
    expect(screen.getByText("Show the Account Access card")).toBeInTheDocument();
    expect(
      screen.getByTestId("help-card-layout-editor"),
    ).toBeInTheDocument();
    // With no placements loaded the layout falls back to the catalog, and the
    // per-card show/hide switch is offered here too.
    expect(
      screen.getByTestId("help-card-layout-editor").dataset.catalog,
    ).toBe("false");
    expect(
      screen.getByTestId("help-card-layout-editor").dataset.enabledToggle,
    ).toBe("true");

    // Section 4 is "Quick Answers" — the grouped questions half of the SAME board.
    const builders = screen.getAllByTestId("quick-answers-builder");
    expect(builders.map((node) => node.dataset.mode)).toEqual(["answers"]);
    expect(builders.map((node) => node.dataset.location)).toEqual([
      "employee_resources",
    ]);
    expect(builders.map((node) => node.dataset.plan)).toEqual(["plan-1"]);
  });

  it("paints the panel on the app background in dark mode, like Create/Edit Client", () => {
    const { container } = render(<PortalEmployeeResourcesEditor />);

    const panel = container.querySelector(
      "[data-editor-panel-header]",
    )?.parentElement as HTMLElement | null;
    expect(panel).not.toBeNull();
    // Light mode keeps the portal's grey tool surface…
    expect(panel?.className).toContain("bg-gray-100");
    // …while dark mode uses the app background token (#18181a), not gray-900.
    expect(panel?.className).toContain("dark:bg-background");
    expect(panel?.className).not.toContain("dark:bg-gray-900");
  });

  it("matches the app Header's height with a single-line panel header", () => {
    const { container } = render(<PortalEmployeeResourcesEditor />);

    const header = container.querySelector(
      "[data-editor-panel-header]",
    ) as HTMLElement | null;
    expect(header).not.toBeNull();
    // Same class the app Header's nav carries on this tab page, so the two bars'
    // bottom borders line up — exactly like Create/Edit Benefit and Client.
    expect(header?.className).toContain(APP_HEADER_HEIGHT_CLASS);
    // The pinned height replaces the vertical padding, or the bar would be
    // taller than the Header it is matching.
    expect(header?.className).toContain("py-0");
    expect(header?.className).not.toContain("py-4");
    // No "Portal Editing" eyebrow: the title sits on the one line.
    expect(screen.queryByText("Portal Editing")).not.toBeInTheDocument();
    expect(header?.textContent).toContain("Employee Resources");
    expect(screen.getByText("Live")).toBeInTheDocument();
  });

  it("puts the plan's company name in the panel header, in accent blue", () => {
    const { container } = render(<PortalEmployeeResourcesEditor />);

    const header = container.querySelector(
      "[data-editor-panel-header]",
    ) as HTMLElement | null;
    expect(header).not.toBeNull();

    // The dashboard Header no longer carries the company as a subtitle — it
    // moved here, wearing the accent-blue pill the Edit Benefit / Home panels use.
    const company = within(header as HTMLElement).getByText("Acme Corp");
    expect(company.parentElement?.className).toContain("text-accent-blue");
    expect(company.parentElement?.className).toContain("bg-accent-blue/10");
  });

  it("previews the band through employeePortalPreview without writing", async () => {
    const user = userEvent.setup();
    render(<PortalEmployeeResourcesEditor />);

    await user.click(screen.getByTestId("upload-header"));

    await waitFor(() =>
      expect(mocks.patchClientData).toHaveBeenCalledWith(
        expect.objectContaining({
          employeePortalPreview: expect.objectContaining({
            employeeResourcesHeroImage: "data:image/png;base64,BBBB",
          }),
        }),
      ),
    );
    expect(putCalls()).toHaveLength(0);
    expect(mocks.uploadBrandingToR2).not.toHaveBeenCalled();
  });

  it("uploads the crop to R2 and saves the key by itself", async () => {
    const user = userEvent.setup();
    render(<PortalEmployeeResourcesEditor />);

    await user.click(screen.getByTestId("upload-header"));

    // No Save button: the panel writes a beat after the last edit.
    await waitFor(
      () =>
        expect(mocks.uploadBrandingToR2).toHaveBeenCalledWith(
          expect.objectContaining({
            dataUrlOrFile: "data:image/png;base64,BBBB",
            clientId: "plan-1",
            slot: "employeeResourcesHero",
          }),
        ),
      { timeout: 3000 },
    );

    await waitFor(() => expect(putCalls()).toHaveLength(1), { timeout: 3000 });
    const [url, init] = putCalls()[0] as [string, RequestInit];
    expect(url).toBe("/api/clients/plan-1");
    const body = JSON.parse(String(init.body));
    // The stored key — never the data URL — is what the plan carries.
    expect(body.brandImages.employeeResourcesHero.url).toBe(
      "org/plan-1/branding/employeeResourcesHero.png",
    );

    expect(mocks.finishSave).toHaveBeenCalled();
    await waitFor(() => expect(mocks.refetchPortal).toHaveBeenCalled());
  });

  it("writes the crop even if the panel closes before the debounce fires", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<PortalEmployeeResourcesEditor />);

    await user.click(screen.getByTestId("upload-header"));
    // Still inside the quiet period: nothing has been written yet…
    expect(putCalls()).toHaveLength(0);
    expect(mocks.uploadBrandingToR2).not.toHaveBeenCalled();

    unmount();

    // …but closing the panel flushes the draft instead of dropping it.
    await waitFor(() => expect(putCalls()).toHaveLength(1));
  });
});

/**
 * Focusing a control scrolls the portal page beside the panel to the region it
 * edits — the same hand-off the Create/Edit Benefit and Client flows make their
 * previews perform. The page is stubbed here by stand-in regions carrying the
 * markers the real hub page has.
 */
describe("PortalEmployeeResourcesEditor preview scroll hand-off", () => {
  function scrollableRegion(attrs: { id?: string; helpCard?: string }) {
    const element = document.createElement("div");
    element.setAttribute("data-scroll-target", "");
    if (attrs.id) element.id = attrs.id;
    if (attrs.helpCard) {
      element.setAttribute("data-help-card", attrs.helpCard);
    }
    const scrollIntoView = vi.fn();
    element.scrollIntoView = scrollIntoView;
    document.body.appendChild(element);
    return scrollIntoView;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", mocks.fetch);
  });

  afterEach(() => {
    document
      .querySelectorAll("[data-scroll-target]")
      .forEach((node) => node.remove());
  });

  it("scrolls the live page to the section whose control is focused", async () => {
    const hero = scrollableRegion({ id: "employee-resources-hero" });
    const help = scrollableRegion({ id: "how-can-we-help" });
    const accountAccess = scrollableRegion({ helpCard: "account-access" });
    const quickAnswers = scrollableRegion({ id: "quick-answers" });
    const footer = scrollableRegion({ id: "portal-footer" });

    render(<PortalEmployeeResourcesEditor />);

    // Hero Background → the page's header band.
    screen.getByTestId("upload-header").focus();
    await waitFor(() =>
      expect(hero).toHaveBeenCalledWith({
        behavior: "smooth",
        block: "start",
      }),
    );

    // Account Access fields → the Account Access card.
    screen.getByPlaceholderText("xxxx-xxxx-xxxx").focus();
    await waitFor(() => expect(accountAccess).toHaveBeenCalled());

    // Card layout → the "How Can We Help You Today?" section.
    screen.getByTestId("help-card-layout-editor").focus();
    await waitFor(() => expect(help).toHaveBeenCalled());

    // Quick Answers → its own band.
    screen.getByTestId("quick-answers-builder").focus();
    await waitFor(() => expect(quickAnswers).toHaveBeenCalled());

    // Disclosure → the footer band below the page.
    screen
      .getByRole("button", { name: /Open footer editor/i })
      .focus();
    await waitFor(() => expect(footer).toHaveBeenCalled());
  });

  it("falls back to the help section while the Account Access card is hidden", async () => {
    const help = scrollableRegion({ id: "how-can-we-help" });
    // No `[data-help-card="account-access"]` region: the card is unticked.

    render(<PortalEmployeeResourcesEditor />);

    screen.getByPlaceholderText("xxxx-xxxx-xxxx").focus();
    await waitFor(() => expect(help).toHaveBeenCalled());
  });
});
