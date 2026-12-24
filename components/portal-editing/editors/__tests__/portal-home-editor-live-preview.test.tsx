import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The portal Home panel must preview every keystroke in the live page beside it.
 *
 * The page reads `clientData` from the portal context, so the panel's only way to
 * repaint it before Save is `patchClientData`. This pins that the shared Step 2
 * sections actually route their edits into that patch — the regression that
 * silently turned the panel back into save-only.
 */

const mocks = vi.hoisted(() => ({
  patchClientData: vi.fn(),
  refetchPortal: vi.fn(),
  beginSave: vi.fn(),
  finishSave: vi.fn(),
  failSave: vi.fn(),
  resetSave: vi.fn(),
}));

const clientData = {
  id: "plan-1",
  companyName: "Acme Corp",
  companyWebsite: "",
  companyLogo: "",
  logoFileName: "",
  brandColor: "#1F3A60",
  secondaryColor: "#6B7280",
  typographyTheme: "classic",
  heroTitle: "Hello team",
  heroDescription: "Body copy",
  missionHeadline: "Our mission",
  missionBody: "Mission body",
  keyContacts: [],
};

vi.mock("@/contexts/client-portal-context", () => ({
  useClientPortal: () => ({
    clientData,
    patchClientData: mocks.patchClientData,
  }),
}));

const editingValue = {
  target: { page: "home", label: "Landing Page" },
  planId: "plan-1",
  isOpen: true,
  canEdit: true,
  saveState: "idle" as const,
  saveError: null,
  beginSave: mocks.beginSave,
  finishSave: mocks.finishSave,
  failSave: mocks.failSave,
  resetSave: mocks.resetSave,
  patchClientData: mocks.patchClientData,
  refetchPortal: mocks.refetchPortal,
};

vi.mock("@/components/portal-editing/portal-editing-provider", () => ({
  usePortalEditing: () => editingValue,
  useOptionalPortalEditing: () => editingValue,
}));

// The Disclosure section now opens a full-width dialog. A plain conditional
// wrapper keeps the test about the draft, not about Radix's portal machinery.
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }: any) =>
    open ? <div role="dialog">{children}</div> : null,
  DialogContent: ({ children }: any) => <div>{children}</div>,
  DialogDescription: ({ children }: any) => <p>{children}</p>,
  DialogFooter: ({ children }: any) => <div>{children}</div>,
  DialogHeader: ({ children }: any) => <div>{children}</div>,
  DialogTitle: ({ children }: any) => <h2>{children}</h2>,
}));

import { PortalHomeEditor } from "@/components/portal-editing/editors/portal-home-editor";

describe("PortalHomeEditor live preview", () => {
  beforeEach(() => {
    mocks.patchClientData.mockClear();
  });

  it("patches the portal context when the banner headline changes", async () => {
    const user = userEvent.setup();
    render(<PortalHomeEditor />);

    expect(screen.getByText("Live")).toBeInTheDocument();

    const headline = screen.getByDisplayValue("Hello team");
    await user.type(headline, "!");

    expect(mocks.patchClientData).toHaveBeenCalled();
    const patches = mocks.patchClientData.mock.calls.map(([patch]) => patch);
    // One patch per keystroke, carrying the live value the portal will render.
    expect(patches.at(-1)).toEqual(
      expect.objectContaining({ heroTitle: "Hello team!" }),
    );
  });

  it("paints each section's controls on the Employee Resources card surface", () => {
    const { container } = render(<PortalHomeEditor />);

    for (const id of [
      "typography",
      "images",
      "hero-content",
      "mission-statement",
    ]) {
      const section = container.querySelector(
        `[data-section-id="${id}"]`,
      ) as HTMLElement | null;
      expect(section, id).not.toBeNull();
      const surface = section?.querySelector(
        ".rounded-lg.border-muted.bg-white",
      ) as HTMLElement | null;
      expect(surface, id).not.toBeNull();
      expect(surface?.className, id).toContain("dark:bg-gray-800");
    }
  });

  it("scrolls the live home page to the region a focused control edits", async () => {
    const region = (field: string) => {
      const element = document.createElement("div");
      element.setAttribute("data-preview-field", field);
      element.setAttribute("data-scroll-target", "");
      const scrollIntoView = vi.fn();
      element.scrollIntoView = scrollIntoView;
      document.body.appendChild(element);
      return scrollIntoView;
    };
    const banner = region("banner");
    const mission = region("mission");

    try {
      render(<PortalHomeEditor />);

      // The welcome headline sits in the Home page's banner region.
      act(() => {
        screen.getByDisplayValue("Hello team").focus();
      });
      await waitFor(() =>
        expect(banner).toHaveBeenCalledWith({
          behavior: "smooth",
          block: "start",
        }),
      );

      // Typography is the whole page's frame, so it also aims at the top.
      banner.mockClear();
      act(() => {
        screen
          .getByRole("button", { name: /Classic typography theme/i })
          .focus();
      });
      await waitFor(() => expect(banner).toHaveBeenCalled());

      // The mission headline belongs to the mission statement band.
      act(() => {
        screen.getByDisplayValue("Our mission").focus();
      });
      await waitFor(() => expect(mission).toHaveBeenCalled());
    } finally {
      document
        .querySelectorAll("[data-scroll-target]")
        .forEach((node) => node.remove());
    }
  });

  it("carries the footer disclosure as the panel's own last section, opened at full width", async () => {
    const user = userEvent.setup();
    render(<PortalHomeEditor />);

    // The section is there, numbered by the panel, but the narrow column only
    // holds a preview card — the editor itself opens in the full-width dialog.
    expect(screen.getByText(/Section \d+: Disclosure/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Disclosure Text")).not.toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: /Open footer editor/i }),
    );

    // …and the dialog carries Create Client Step 5's editor.
    expect(
      screen.getByRole("radio", { name: /Use Default/i }),
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText("Disclosure Text"), "T");

    // The edit is a `disclaimers` patch — the value the portal layout resolves the
    // footer from — and it creates the Home Page row the non-hub pages read.
    const patches = mocks.patchClientData.mock.calls.map(([patch]) => patch);
    const last = patches.at(-1) as {
      disclaimers?: { disclaimers?: { locations?: string[] }[] };
    };
    expect(last.disclaimers?.disclaimers).toHaveLength(1);
    expect(last.disclaimers?.disclaimers?.[0].locations).toEqual(["Home Page"]);
  });
});
