import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A benefit hub's Edit Panel ends with **Disclosure**, editing that hub's own
 * `disclaimers.byCategory` row — the one `layout.tsx` reads FIRST on a hub page.
 *
 * Two things have to hold and are pinned here: the section edits THIS benefit's
 * entry (never the portal-wide Home Page row), and the panel's autosave writes it
 * to the plan, because `saveBenefit()` deliberately drops Step 5 so one hub's
 * write cannot rewrite another benefit's disclosures.
 */

const portal = vi.hoisted(() => ({
  clientData: {
    id: "plan-1",
    companyName: "Acme Corp",
    companyWebsite: "",
    brandColor: "#1F3A60",
    secondaryColor: "#6B7280",
  } as Record<string, any>,
  /** Re-applied per test: a patch mutates `clientData` in place. */
  disclaimers: {
    disclaimers: [
      { id: "home", text: "Portal-wide footer.", locations: ["Home Page"] },
    ],
    byCategory: {
      Retirement: {
        id: "r",
        text: "Retirement footer.",
        locations: ["Retirement"],
      },
      "Group Health": { text: "Health footer." },
    },
  },
}));

const mocks = vi.hoisted(() => ({
  patchClientData: vi.fn(),
  beginSave: vi.fn(),
  finishSave: vi.fn(),
  failSave: vi.fn(),
  resetSave: vi.fn(),
  refetchPortal: vi.fn(async () => portal.clientData),
  mutate: vi.fn(async () => undefined),
  saveBenefit: vi.fn(async () => ({ success: true })),
  saveStepData: vi.fn(),
  fetch: vi.fn(async () => ({
    ok: true,
    json: async () => ({ success: true }),
  })),
}));

vi.mock("@/contexts/client-portal-context", () => ({
  useClientPortal: () => ({ clientData: portal.clientData }),
}));

const editingValue = {
  target: { page: "benefit", category: "Retirement", label: "Retirement" },
  planId: "plan-1",
  isOpen: true,
  canEdit: true,
  canEditFunction: () => true,
  closePanel: () => {},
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

vi.mock("swr", () => ({
  default: () => ({
    data: { benefit: { title: "Retirement Plan" } },
    error: undefined,
  }),
  useSWRConfig: () => ({ mutate: mocks.mutate }),
}));

// Section 1's Portal Header Login URL is required while Login is selected, so
// the draft carries one — these tests are about the disclosure write.
const stepData = {
  step1: {
    planId: "plan-1",
    headerCta: { mode: "login", loginUrl: "https://portal.test/login" },
  },
  step3: {},
};

vi.mock("@/lib/benefits-wizard-store", () => {
  const store = (
    selector?: (state: { stepData: typeof stepData }) => unknown,
  ) => (selector ? selector({ stepData }) : { stepData });
  (store as any).getState = () => ({
    stepData,
    saveStepData: mocks.saveStepData,
  });
  return { useBenefitsWizardStore: store };
});

vi.mock("@/lib/save-benefit", () => ({ saveBenefit: mocks.saveBenefit }));

// The real panel is 2,300 lines of wizard UI; this suite is about the section it
// is handed and the write that follows Save.
vi.mock("@/components/wizard/benefits-steps/benefits-editor-panel", () => ({
  BenefitsEditorPanel: ({
    extraSections,
    footer,
  }: {
    extraSections?: { title: string; content: React.ReactNode }[];
    footer?: React.ReactNode;
  }) => (
    <div>
      {extraSections?.map((section) => (
        <section key={section.title}>{section.content}</section>
      ))}
      {footer}
    </div>
  ),
}));

// The Disclosure section is now the same full-width dialog as every other
// portal panel. A plain conditional wrapper keeps this suite about the
// `byCategory` write, not Radix's portal machinery.
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }: any) =>
    open ? <div role="dialog">{children}</div> : null,
  DialogContent: ({ children }: any) => <div>{children}</div>,
  DialogDescription: ({ children }: any) => <p>{children}</p>,
  DialogFooter: ({ children }: any) => <div>{children}</div>,
  DialogHeader: ({ children }: any) => <div>{children}</div>,
  DialogTitle: ({ children }: any) => <h2>{children}</h2>,
}));

// The bar is shared chrome; this suite cares about the write the panel triggers
// by itself, so the footer is reduced to its Done button.
vi.mock("@/components/portal-editing/portal-editor-action-bar", () => ({
  PortalEditorActionBar: () => <div data-testid="action-bar" />,
}));

import { PortalBenefitEditor } from "@/components/portal-editing/editors/portal-benefit-editor";

describe("PortalBenefitEditor — the hub's own disclosure", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    portal.clientData.disclaimers = JSON.parse(
      JSON.stringify(portal.disclaimers),
    );
    // A patch updates the plan the editor reads back, so the save payload carries
    // exactly what the advisor typed.
    mocks.patchClientData.mockImplementation((patch: Record<string, any>) => {
      Object.assign(portal.clientData, patch);
    });
    vi.stubGlobal("fetch", mocks.fetch);
  });

  it("offers the section, scoped to this hub", async () => {
    const user = userEvent.setup();
    render(<PortalBenefitEditor />);

    // The panel card names THIS page…
    expect(screen.getByText("Retirement Plan page")).toBeInTheDocument();

    // …and the dialog edits this hub's own row.
    await user.click(
      screen.getByRole("button", { name: /Open footer editor/i }),
    );
    // The dialog's "Applies to:" pill names THIS hub, and the editor is scoped to
    // its `byCategory.Retirement` row.
    expect(screen.getByText("Applies to:")).toBeInTheDocument();
    expect(screen.getByLabelText("Disclosure Text")).toHaveValue(
      "Retirement footer.",
    );
  });

  it("edits this benefit's row, not the portal-wide one", async () => {
    const user = userEvent.setup();
    render(<PortalBenefitEditor />);

    await user.click(
      screen.getByRole("button", { name: /Open footer editor/i }),
    );
    await user.type(screen.getByLabelText("Disclosure Text"), "!");

    const patch = mocks.patchClientData.mock.calls.at(-1)?.[0] as {
      disclaimers: { byCategory: Record<string, any>; disclaimers: unknown[] };
    };
    expect(patch.disclaimers.byCategory.Retirement.text).toBe(
      "Retirement footer.!",
    );
    expect(patch.disclaimers.byCategory["Group Health"]).toEqual({
      text: "Health footer.",
    });
    expect(patch.disclaimers.disclaimers).toEqual([
      { id: "home", text: "Portal-wide footer.", locations: ["Home Page"] },
    ]);
  });

  it("writes the disclosure to the plan by itself, alongside the benefit", async () => {
    const user = userEvent.setup();
    render(<PortalBenefitEditor />);

    await user.click(
      screen.getByRole("button", { name: /Open footer editor/i }),
    );
    await user.type(screen.getByLabelText("Disclosure Text"), "!");

    // No Save button: the panel writes a beat after the typing stops.
    await waitFor(() => expect(mocks.saveBenefit).toHaveBeenCalledTimes(1), {
      timeout: 3000,
    });
    await waitFor(() => expect(mocks.fetch).toHaveBeenCalled(), {
      timeout: 3000,
    });

    const [url, init] = mocks.fetch.mock.calls.at(-1) as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("/api/clients/plan-1");
    const body = JSON.parse(String(init.body));
    expect(body.disclaimers.byCategory.Retirement.text).toBe(
      "Retirement footer.!",
    );
    expect(mocks.finishSave).toHaveBeenCalled();
  });

  it("refuses to write while the Portal Header Login URL is missing", async () => {
    const user = userEvent.setup();
    (stepData.step1 as any).headerCta = { mode: "login" };
    try {
      render(<PortalBenefitEditor />);

      await user.click(
        screen.getByRole("button", { name: /Open footer editor/i }),
      );
      await user.type(screen.getByLabelText("Disclosure Text"), "!");

      await waitFor(
        () =>
          expect(mocks.failSave).toHaveBeenCalledWith(
            expect.stringContaining("Portal Header Login URL"),
          ),
        { timeout: 3000 },
      );
      expect(mocks.saveBenefit).not.toHaveBeenCalled();
    } finally {
      (stepData.step1 as any).headerCta = {
        mode: "login",
        loginUrl: "https://portal.test/login",
      };
    }
  });

  it("refuses to write while the Schedule a Call fields are missing", async () => {
    const user = userEvent.setup();
    (stepData.step1 as any).headerCta = {
      mode: "schedule",
      url: "https://cal.com/team",
    };
    try {
      render(<PortalBenefitEditor />);

      await user.click(
        screen.getByRole("button", { name: /Open footer editor/i }),
      );
      await user.type(screen.getByLabelText("Disclosure Text"), "!");

      await waitFor(
        () =>
          expect(mocks.failSave).toHaveBeenCalledWith(
            "Button label is required",
          ),
        { timeout: 3000 },
      );
      expect(mocks.saveBenefit).not.toHaveBeenCalled();
    } finally {
      (stepData.step1 as any).headerCta = {
        mode: "login",
        loginUrl: "https://portal.test/login",
      };
    }
  });

  it("reports each missing Schedule a Call field as its own toast", async () => {
    const user = userEvent.setup();
    const toastError = vi
      .spyOn(toast, "error")
      .mockImplementation((() => 0) as typeof toast.error);
    (stepData.step1 as any).headerCta = { mode: "schedule" };
    try {
      render(<PortalBenefitEditor />);

      await user.click(
        screen.getByRole("button", { name: /Open footer editor/i }),
      );
      await user.type(screen.getByLabelText("Disclosure Text"), "!");

      // The shared save-status toast carries the first missing field...
      await waitFor(
        () =>
          expect(mocks.failSave).toHaveBeenCalledWith("Booking link is required"),
        { timeout: 3000 },
      );
      // ...and the other missing field gets its own toast with a button that
      // scrolls the panel to that input.
      expect(toastError).toHaveBeenCalledWith(
        "Button label is required",
        expect.objectContaining({
          id: "benefit-field-headerCtaScheduleLabel",
          action: expect.objectContaining({ label: "Show field" }),
        }),
      );
      expect(mocks.saveBenefit).not.toHaveBeenCalled();
    } finally {
      toastError.mockRestore();
      (stepData.step1 as any).headerCta = {
        mode: "login",
        loginUrl: "https://portal.test/login",
      };
    }
  });
});
