import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The Landing Page Editing Panel's new Section 1: the Company Name, Company
 * Website and Portal URL fields Create Client's Step 1 shows.
 *
 * The panel is a live autosaving surface, so these tests pin the field values
 * (including the plan's slug), the optimistic portal patch, the PUT payload,
 * the availability check, and the renumbering of every section after it.
 */

const mocks = vi.hoisted(() => ({
  patchClientData: vi.fn(),
  refetchPortal: vi.fn(async () => null),
  beginSave: vi.fn(),
  finishSave: vi.fn(),
  failSave: vi.fn(),
  resetSave: vi.fn(),
  fetch: vi.fn(),
  /** When set, the PUT response reports a server-corrected slug (e.g. suffixed). */
  serverSlug: null as string | null,
  checkStatus: "available" as "available" | "taken",
  /** Hold the availability response open to test a pending validation. */
  checkGate: null as Promise<void> | null,
  putShouldFail: false,
  assign: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  toastLoading: vi.fn(),
  toastWarning: vi.fn(),
  toastDismiss: vi.fn(),
  toastInfo: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
    loading: mocks.toastLoading,
    warning: mocks.toastWarning,
    dismiss: mocks.toastDismiss,
    info: mocks.toastInfo,
  },
}));

const clientData = {
  id: "plan-1",
  slug: "acme",
  companyName: "Acme Corp",
  companyWebsite: "acme.test",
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

// The Disclosure section opens a full-width dialog; keep the suite about the
// fields rather than Radix's portal machinery.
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

function putCalls() {
  return mocks.fetch.mock.calls.filter(
    ([, init]) => (init as RequestInit | undefined)?.method === "PUT",
  );
}

function lastPutBody() {
  const call = putCalls().at(-1);
  if (!call) return null;
  return JSON.parse(String((call[1] as RequestInit).body));
}

function portalUrlToastOptions() {
  const call = mocks.toastSuccess.mock.calls.find(
    ([title]) => title === "Portal URL updated",
  );
  return call?.[1] as
    | {
        description?: string;
        duration?: number;
        action?: { label: string; onClick: () => void };
      }
    | undefined;
}

describe("PortalHomeEditor — Section 1 Company Information", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.serverSlug = null;
    mocks.checkStatus = "available";
    mocks.checkGate = null;
    mocks.putShouldFail = false;
    // The tab is on the plan's current slug; a rename should offer to move it.
    Object.defineProperty(window, "location", {
      configurable: true,
      value: {
        pathname: "/acme",
        search: "?edit=true",
        hash: "",
        origin: "http://localhost",
        href: "http://localhost/acme?edit=true",
        assign: mocks.assign,
      },
    });
    mocks.fetch.mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.startsWith("/api/check-portal-url")) {
          if (mocks.checkGate) await mocks.checkGate;
          return {
            ok: true,
            json: async () => ({
              available: mocks.checkStatus === "available",
              taken: mocks.checkStatus === "taken",
            }),
          };
        }
        if (url === "/api/clients/plan-1" && init?.method === "PUT") {
          if (mocks.putShouldFail) {
            return { ok: false, json: async () => ({ error: "Nope" }) };
          }
          const body = JSON.parse(String(init.body || "{}"));
          return {
            ok: true,
            json: async () => ({
              success: true,
              data: {
                companyName: body.companyName ?? clientData.companyName,
                companyWebsite: body.companyWebsite ?? clientData.companyWebsite,
                slug: mocks.serverSlug ?? body.portalUrl ?? clientData.slug,
              },
            }),
          };
        }
        return { ok: true, json: async () => ({ success: true }) };
      },
    );
    // Stub fetch only — `vi.unstubAllGlobals` would also remove the setup
    // file's ResizeObserver stub that Radix's sliders need on every test.
    vi.stubGlobal("fetch", mocks.fetch);
  });

  it("leads with Company Information and renumbers the remaining sections", () => {
    render(<PortalHomeEditor />);

    expect(
      screen.getByText(/Section 1: Company Information/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Section 2: Typography/)).toBeInTheDocument();
    expect(screen.getByText(/Section 3: Images/)).toBeInTheDocument();
    expect(screen.getByText(/Section 4: Hero Content/)).toBeInTheDocument();
    expect(screen.getByText(/Section 5: Mission Statement/)).toBeInTheDocument();
    expect(
      screen.getByText(/Section 6: Your Benefits at a Glance/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Section 7: Disclosure/)).toBeInTheDocument();
  });

  it("shows the plan's company name, website and portal URL", () => {
    render(<PortalHomeEditor />);

    expect(screen.getByLabelText(/Company Name/)).toHaveValue("Acme Corp");
    expect(screen.getByLabelText(/Company Website/)).toHaveValue("acme.test");
    expect(screen.getByLabelText(/Portal URL/)).toHaveValue("acme");
  });

  it("previews and saves a Company Name edit", async () => {
    const user = userEvent.setup();
    render(<PortalHomeEditor />);

    const input = screen.getByLabelText(/Company Name/);
    await user.clear(input);
    await user.type(input, "Acme Holdings");

    expect(mocks.patchClientData).toHaveBeenCalledWith({
      companyName: "Acme Holdings",
    });
    await waitFor(
      () => {
        expect(lastPutBody()).toEqual({ companyName: "Acme Holdings" });
      },
      { timeout: 3000 },
    );
  });

  it("normalises the Company Website on blur and saves the clean domain", async () => {
    const user = userEvent.setup();
    render(<PortalHomeEditor />);

    const input = screen.getByLabelText(/Company Website/);
    await user.clear(input);
    await user.type(input, "https://www.Acme.test");
    await user.tab();

    await waitFor(() =>
      expect(input).toHaveValue("www.Acme.test"),
    );
    await waitFor(
      () => {
        expect(lastPutBody()).toEqual({ companyWebsite: "www.Acme.test" });
      },
      { timeout: 3000 },
    );
  });

  it("checks Portal URL availability and saves the new slug", async () => {
    const user = userEvent.setup();
    render(<PortalHomeEditor />);

    const input = screen.getByLabelText(/Portal URL/);
    await user.clear(input);
    await user.type(input, "New Slug");

    await waitFor(
      () => {
        expect(
          mocks.fetch.mock.calls.some(
            ([url]) =>
              String(url) ===
              "/api/check-portal-url?slug=new-slug&clientId=plan-1",
          ),
        ).toBe(true);
      },
      { timeout: 3000 },
    );
    await waitFor(
      () => expect(screen.getByText(/is available/)).toBeInTheDocument(),
      { timeout: 3000 },
    );

    expect(mocks.patchClientData).toHaveBeenCalledWith({ slug: "new-slug" });
    await waitFor(
      () => {
        expect(lastPutBody()).toEqual({ portalUrl: "new-slug" });
      },
      { timeout: 3000 },
    );
  });

  it("offers to redirect to the new URL after a Portal URL change", async () => {
    const user = userEvent.setup();
    render(<PortalHomeEditor />);

    const input = screen.getByLabelText(/Portal URL/);
    await user.clear(input);
    await user.type(input, "new-slug");

    await waitFor(
      () => expect(portalUrlToastOptions()).toBeDefined(),
      { timeout: 3000 },
    );

    const options = portalUrlToastOptions();
    expect(options).toMatchObject({
      description: expect.stringContaining("/new-slug"),
      duration: 8000,
      action: { label: "Go to new URL" },
    });

    // The toast action moves the tab, preserving its query string.
    options?.action?.onClick();
    expect(mocks.assign).toHaveBeenCalledWith("/new-slug?edit=true");

    // The inline option stays in the panel as well, in case the toast is missed.
    const inline = await screen.findByRole("button", { name: /Go to new URL/i });
    mocks.assign.mockClear();
    await user.click(inline);
    expect(mocks.assign).toHaveBeenCalledWith("/new-slug?edit=true");
  });

  it("does not offer the redirect until the new slug is validated", async () => {
    let releaseCheck!: () => void;
    mocks.checkGate = new Promise<void>((resolve) => {
      releaseCheck = resolve;
    });
    const user = userEvent.setup();
    render(<PortalHomeEditor />);

    const input = screen.getByLabelText(/Portal URL/);
    await user.clear(input);
    await user.type(input, "new-slug");

    await waitFor(
      () => expect(lastPutBody()).toEqual({ portalUrl: "new-slug" }),
      { timeout: 3000 },
    );
    // The save landed, but the availability check is still open: no prompt yet.
    expect(
      screen.queryByRole("button", { name: /Go to new URL/i }),
    ).not.toBeInTheDocument();
    expect(portalUrlToastOptions()).toBeUndefined();

    releaseCheck();

    await waitFor(
      () =>
        expect(
          screen.getByRole("button", { name: /Go to new URL/i }),
        ).toBeInTheDocument(),
      { timeout: 3000 },
    );
    expect(portalUrlToastOptions()).toBeDefined();
  });

  it("does not offer the redirect when the new slug is reported taken", async () => {
    mocks.checkStatus = "taken";
    const user = userEvent.setup();
    render(<PortalHomeEditor />);

    const input = screen.getByLabelText(/Portal URL/);
    await user.clear(input);
    await user.type(input, "taken-slug");

    await waitFor(
      () => expect(screen.getByText(/is already taken/)).toBeInTheDocument(),
      { timeout: 3000 },
    );
    await waitFor(
      () => expect(lastPutBody()).toEqual({ portalUrl: "taken-slug" }),
      { timeout: 3000 },
    );

    expect(
      screen.queryByRole("button", { name: /Go to new URL/i }),
    ).not.toBeInTheDocument();
    expect(portalUrlToastOptions()).toBeUndefined();
  });

  it("does not offer the redirect when the save fails", async () => {
    mocks.putShouldFail = true;
    const user = userEvent.setup();
    render(<PortalHomeEditor />);

    const input = screen.getByLabelText(/Portal URL/);
    await user.clear(input);
    await user.type(input, "new-slug");

    await waitFor(
      () => expect(mocks.failSave).toHaveBeenCalledWith("Nope"),
      { timeout: 3000 },
    );
    expect(
      screen.queryByRole("button", { name: /Go to new URL/i }),
    ).not.toBeInTheDocument();
    expect(portalUrlToastOptions()).toBeUndefined();
  });

  it("adopts the slug the server corrected instead of retrying the taken one", async () => {
    mocks.serverSlug = "new-slug-2";
    const user = userEvent.setup();
    render(<PortalHomeEditor />);

    const input = screen.getByLabelText(/Portal URL/);
    await user.clear(input);
    await user.type(input, "new-slug");

    await waitFor(() => expect(input).toHaveValue("new-slug-2"), {
      timeout: 3000,
    });
    expect(mocks.patchClientData).toHaveBeenCalledWith({ slug: "new-slug-2" });
    expect(putCalls()).toHaveLength(1);
    await waitFor(
      () =>
        expect(portalUrlToastOptions()?.description).toContain("/new-slug-2"),
      { timeout: 3000 },
    );
    const inline = await screen.findByRole("button", { name: /Go to new URL/i });
    await user.click(inline);
    expect(mocks.assign).toHaveBeenCalledWith("/new-slug-2?edit=true");
  });
});
