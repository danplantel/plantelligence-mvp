import React from "react";

import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ClientsListDashboardPage } from "@/components/pages/clients-list-dashboard";

/**
 * All Plans (View Clients) page.
 *
 * SWR, routing, the debounce hook and the wizard store are mocked, so these
 * tests assert the page's own behaviour: the query it builds, what the table
 * renders, and what each action does. The API contract itself has its own
 * checklist in `docs/testing/clients-tests.md`.
 */

const mocks = vi.hoisted(() => ({
  swrData: null as any,
  swrError: null as any,
  swrLoading: false,
  swrKeys: [] as string[],
  swrOptions: [] as any[],
  mutate: vi.fn(),
  push: vi.fn(),
  prefetch: vi.fn(),
  open: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  toastInfo: vi.fn(),
  storePendingDraftSelection: vi.fn(),
  persistPlanSelection: vi.fn(),
  resetWizard: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock("swr", () => ({
  default: (key: string, _fetcher: unknown, options: unknown) => {
    mocks.swrKeys.push(key);
    mocks.swrOptions.push(options);
    return {
      data: mocks.swrData,
      error: mocks.swrError,
      isLoading: mocks.swrLoading,
      isValidating: false,
      mutate: mocks.mutate,
    };
  },
}));

vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: { user: { id: "user-1" } } }),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mocks.push,
    prefetch: mocks.prefetch,
    replace: vi.fn(),
    back: vi.fn(),
  }),
}));

// The real Link needs an App Router context that this unit environment does not
// mount; an anchor preserves the href the page computes.
vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: any) => (
    <a href={typeof href === "string" ? href : String(href)} {...props}>
      {children}
    </a>
  ),
}));

// The debounce itself is usehooks-ts' concern; the page only needs the settled
// value, so return it synchronously and assert the query it produces.
vi.mock("usehooks-ts", () => ({
  useDebounceValue: (value: unknown) => [value, value],
}));

vi.mock("sonner", () => ({
  toast: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
    info: mocks.toastInfo,
  },
}));

vi.mock("@/lib/draft-utils", () => ({
  storePendingDraftSelection: mocks.storePendingDraftSelection,
}));

// The Marketing quick action records the row's plan before navigating, so the
// Marketing page's sticky picker opens on it.
vi.mock("@/lib/plan-selector-storage", () => ({
  persistPlanSelection: mocks.persistPlanSelection,
}));

vi.mock("@/lib/marketing/hub-url", () => ({
  getBenefitsHubOpenPortalUrl: (slug: string) => `https://hub.test/${slug}`,
}));

vi.mock("@/lib/comments/portal-surface", () => ({
  withCommentsRail: (url: string) => `${url}?edit=true`,
}));

vi.mock("@/lib/new-client-wizard-store", () => ({
  useNewClientWizardStore: {
    getState: () => ({ resetWizard: mocks.resetWizard }),
  },
}));

vi.mock("@/components/ui/branding-image", () => ({
  BrandingImage: ({ src, alt }: any) => <img src={src} alt={alt} />,
}));

const activePlan = {
  id: "plan-active",
  slug: "acme",
  companyName: "Acme Corp",
  companyLogo: "https://cdn.test/logo.png",
  brandColor: "#112233",
  status: "Active",
  type: "client",
  createdAt: "2026-01-05T12:00:00",
  updatedAt: "2026-02-10T12:00:00",
  currentStep: 5,
  keyContactsCount: 3,
};

const draftPlan = {
  id: "plan-draft",
  slug: "draft-co",
  companyName: "Draft Co",
  brandColor: "#445566",
  status: "Draft",
  type: "prospect",
  createdAt: "2026-03-01T12:00:00",
  updatedAt: "2026-03-02T12:00:00",
  currentStep: 3,
  keyContactsCount: 0,
};

const archivedPlan = {
  ...activePlan,
  id: "plan-archived",
  slug: "archived-co",
  companyName: "Archived Co",
  status: "Archived",
  type: "client",
  keyContactsCount: 0,
};

function listResponse(
  plans: unknown[] = [activePlan, draftPlan],
  total = plans.length,
  page = 1,
  limit = 25,
) {
  return {
    success: true,
    data: plans,
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  };
}

function latestKey(): string {
  return mocks.swrKeys[mocks.swrKeys.length - 1] ?? "";
}

function latestParams(): URLSearchParams {
  return new URL(latestKey(), "http://localhost").searchParams;
}

function rowFor(name: string): HTMLElement {
  const cell = screen.getByText(name);
  const row = cell.closest("tr");
  if (!row) throw new Error(`No table row for ${name}`);
  return row;
}

beforeEach(() => {
  mocks.swrKeys.length = 0;
  mocks.swrOptions.length = 0;
  mocks.swrData = listResponse();
  mocks.swrError = null;
  mocks.swrLoading = false;
  mocks.mutate.mockReset().mockResolvedValue(undefined);
  mocks.push.mockReset();
  mocks.prefetch.mockReset();
  mocks.open.mockReset();
  mocks.toastSuccess.mockReset();
  mocks.toastError.mockReset();
  mocks.toastInfo.mockReset();
  mocks.storePendingDraftSelection.mockReset();
  mocks.resetWizard.mockReset();
  mocks.fetch
    .mockReset()
    .mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
  vi.stubGlobal("fetch", mocks.fetch);
  window.open = mocks.open as unknown as typeof window.open;
});

describe("ClientsListDashboardPage", () => {
  describe("query construction", () => {
    it("requests the table projection with the default filters, sort and page", () => {
      render(<ClientsListDashboardPage />);

      const params = latestParams();
      expect(params.get("view")).toBe("table");
      expect(params.get("search")).toBe("");
      expect(params.get("status")).toBe("all");
      expect(params.get("type")).toBe("all");
      expect(params.get("page")).toBe("1");
      expect(params.get("limit")).toBe("25");
      expect(params.get("sortColumn")).toBe("updatedAt");
      expect(params.get("sortDirection")).toBe("desc");
    });

    it("sends the typed search term and returns to page 1", async () => {
      const user = userEvent.setup();
      render(<ClientsListDashboardPage />);

      await user.type(screen.getByPlaceholderText("Search plans..."), "Acme");

      expect(latestParams().get("search")).toBe("Acme");
      expect(latestParams().get("page")).toBe("1");
    });

    it("filters by plan type with the quick buttons and resets the page", async () => {
      const user = userEvent.setup();
      mocks.swrData = listResponse([activePlan], 60, 1, 25);
      render(<ClientsListDashboardPage />);

      await user.click(screen.getByRole("button", { name: "Next" }));
      expect(latestParams().get("page")).toBe("2");

      await user.click(screen.getByRole("button", { name: "Prospect" }));
      expect(latestParams().get("type")).toBe("prospect");
      expect(latestParams().get("page")).toBe("1");
    });

    it("filters by status with the quick buttons — no Advanced Filter menu", async () => {
      const user = userEvent.setup();
      render(<ClientsListDashboardPage />);

      // The dropdown is gone; status is a row of buttons like plan type.
      expect(
        screen.queryByRole("button", { name: /Advanced Filter/i }),
      ).not.toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Draft" }));

      expect(latestParams().get("status")).toBe("draft");
      expect(latestParams().get("page")).toBe("1");
    });

    it("marks the pressed option in each filter group", async () => {
      const user = userEvent.setup();
      render(<ClientsListDashboardPage />);

      // Defaults: both groups on their "all" option.
      expect(
        screen.getByRole("button", { name: "All statuses" }),
      ).toHaveAttribute("aria-pressed", "true");
      expect(
        screen.getByRole("button", { name: "All plans" }),
      ).toHaveAttribute("aria-pressed", "true");

      await user.click(screen.getByRole("button", { name: "Active" }));
      await user.click(screen.getByRole("button", { name: "Client" }));

      expect(screen.getByRole("button", { name: "Active" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      expect(
        screen.getByRole("button", { name: "All statuses" }),
      ).toHaveAttribute("aria-pressed", "false");
      expect(screen.getByRole("button", { name: "Client" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      expect(latestParams().get("status")).toBe("active");
      expect(latestParams().get("type")).toBe("client");
    });

    it("toggles each sortable column between ascending and descending", async () => {
      const user = userEvent.setup();
      render(<ClientsListDashboardPage />);

      await user.click(screen.getByRole("button", { name: "Plan" }));
      expect(latestParams().get("sortColumn")).toBe("companyName");
      expect(latestParams().get("sortDirection")).toBe("asc");

      await user.click(screen.getByRole("button", { name: "Plan" }));
      expect(latestParams().get("sortDirection")).toBe("desc");
    });

    it.each([
      ["Status", "status"],
      ["Type", "type"],
      ["Created", "createdAt"],
      ["Updated", "updatedAt"],
    ])("sorts by %s and returns to the first page", async (label, column) => {
      const user = userEvent.setup();
      mocks.swrData = listResponse([activePlan], 60, 1, 25);
      render(<ClientsListDashboardPage />);

      await user.click(screen.getByRole("button", { name: "Next" }));
      expect(latestParams().get("page")).toBe("2");

      await user.click(screen.getByRole("button", { name: label }));

      expect(latestParams().get("sortColumn")).toBe(column);
      expect(latestParams().get("sortDirection")).toBe("asc");
      expect(latestParams().get("page")).toBe("1");
    });

    it("clears both filters with Reset filters, which only shows once one is set", async () => {
      const user = userEvent.setup();
      render(<ClientsListDashboardPage />);

      // Nothing to reset yet, so the button is not on screen.
      expect(
        screen.queryByRole("button", { name: /Reset filters/i }),
      ).not.toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Prospect" }));
      await user.click(screen.getByRole("button", { name: "Draft" }));
      expect(latestParams().get("type")).toBe("prospect");
      expect(latestParams().get("status")).toBe("draft");

      await user.click(screen.getByRole("button", { name: /Reset filters/i }));

      expect(latestParams().get("type")).toBe("all");
      expect(latestParams().get("status")).toBe("all");
      expect(latestParams().get("page")).toBe("1");
      // Both groups are back on their "all" option, and Reset is gone again.
      expect(
        screen.getByRole("button", { name: "All statuses" }),
      ).toHaveAttribute("aria-pressed", "true");
      expect(
        screen.getByRole("button", { name: "All plans" }),
      ).toHaveAttribute("aria-pressed", "true");
      expect(
        screen.queryByRole("button", { name: /Reset filters/i }),
      ).not.toBeInTheDocument();
    });

    it("changes the page size from the footer and returns to page 1", async () => {
      const user = userEvent.setup();
      mocks.swrData = listResponse([activePlan], 60, 1, 25);
      render(<ClientsListDashboardPage />);

      await user.click(screen.getByRole("button", { name: "Next" }));
      expect(latestParams().get("page")).toBe("2");

      await user.click(screen.getByRole("combobox"));
      await user.click(await screen.findByRole("option", { name: "50" }));

      expect(latestParams().get("limit")).toBe("50");
      expect(latestParams().get("page")).toBe("1");
    });
  });

  describe("table content", () => {
    it("renders logos, initials, badges, dates and contact counts", () => {
      render(<ClientsListDashboardPage />);

      expect(screen.getByAltText("Acme Corp")).toHaveAttribute(
        "src",
        "https://cdn.test/logo.png",
      );
      // Draft Co has no logo, so the brand-coloured initial tile renders.
      expect(screen.getByText("D")).toBeInTheDocument();

      // The quick type filters also render "Client"/"Prospect", so the badge
      // assertions are scoped to their rows.
      const activeRow = within(rowFor("Acme Corp"));
      expect(activeRow.getByText("Active")).toBeInTheDocument();
      expect(activeRow.getByText("Client")).toBeInTheDocument();

      const draftRow = within(rowFor("Draft Co"));
      expect(draftRow.getByText("Draft")).toBeInTheDocument();
      expect(draftRow.getByText("Prospect")).toBeInTheDocument();

      expect(screen.getByText("01/05/26")).toBeInTheDocument();
      expect(screen.getByText("02/10/26")).toBeInTheDocument();
      expect(screen.getByText("3 contacts")).toBeInTheDocument();
      expect(screen.getByText("0 contacts")).toBeInTheDocument();
    });

    it("falls back to a neutral badge for an archived status", () => {
      mocks.swrData = listResponse([archivedPlan]);
      render(<ClientsListDashboardPage />);

      expect(screen.getByText("Archived")).toBeInTheDocument();
    });

    it("shows the skeleton rows while the first page loads", () => {
      mocks.swrLoading = true;
      const { container } = render(<ClientsListDashboardPage />);

      expect(container.querySelectorAll("tbody tr")).toHaveLength(5);
      expect(screen.queryByText("No plans found.")).not.toBeInTheDocument();
    });

    it("shows the empty state when there are no plans", () => {
      mocks.swrData = listResponse([], 0);
      render(<ClientsListDashboardPage />);

      expect(screen.getByText("No plans found.")).toBeInTheDocument();
      expect(screen.queryByText(/Showing/)).not.toBeInTheDocument();
    });

    it("shows the failure state and retries instead of claiming the list is empty", async () => {
      const user = userEvent.setup();
      mocks.swrData = null;
      mocks.swrError = new Error("boom");
      render(<ClientsListDashboardPage />);

      expect(screen.getByText(/Couldn't load plans/)).toBeInTheDocument();
      expect(screen.queryByText("No plans found.")).not.toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: /Try again/ }));

      expect(mocks.mutate).toHaveBeenCalledTimes(1);
    });

    it("counts contacts from either stored JSON shape on the full projection", () => {
      mocks.swrData = listResponse([
        {
          ...activePlan,
          id: "plan-array",
          companyName: "Array Co",
          keyContactsCount: undefined,
          keyContacts: [{}, {}],
        },
        {
          ...activePlan,
          id: "plan-object",
          companyName: "Object Co",
          keyContactsCount: undefined,
          keyContacts: { contacts: [{}] },
        },
        {
          ...activePlan,
          id: "plan-invalid",
          companyName: "Invalid Co",
          keyContactsCount: undefined,
          keyContacts: { contacts: "nope" },
        },
        {
          ...activePlan,
          id: "plan-null",
          companyName: "Null Co",
          keyContactsCount: undefined,
          keyContacts: null,
        },
      ]);
      render(<ClientsListDashboardPage />);

      expect(screen.getByText("2 contacts")).toBeInTheDocument();
      expect(screen.getByText("1 contacts")).toBeInTheDocument();
      expect(screen.getAllByText("0 contacts")).toHaveLength(2);
    });

    it("renders a placeholder for a legacy row without a name or brand colour", () => {
      mocks.swrData = listResponse([
        {
          ...activePlan,
          id: "plan-legacy",
          companyName: "   ",
          companyLogo: undefined,
          brandColor: undefined,
        },
      ]);
      render(<ClientsListDashboardPage />);

      expect(screen.getByText("Untitled plan")).toBeInTheDocument();
      expect(screen.getByText("U")).toBeInTheDocument();
    });
  });

  describe("row actions", () => {
    it("opens the hub, documents, meetings and edit destinations", async () => {
      const user = userEvent.setup();
      render(<ClientsListDashboardPage />);
      const row = within(rowFor("Acme Corp"));

      await user.click(row.getByRole("button", { name: "Hub" }));
      expect(mocks.open).toHaveBeenCalledWith(
        "https://hub.test/acme?edit=true",
        "_blank",
      );

      await user.click(row.getByRole("button", { name: "Documents" }));
      expect(mocks.push).toHaveBeenLastCalledWith(
        "/documents?company=Acme+Corp",
      );

      await user.click(row.getByRole("button", { name: "Meetings" }));
      // The meetings page is `/communications/meetings` — `/communications` is not
      // a route, so that link used to 404.
      expect(mocks.push).toHaveBeenLastCalledWith(
        "/communications/meetings?planId=plan-active&client=Acme+Corp",
      );

      await user.click(row.getByRole("button", { name: "Edit" }));
      expect(mocks.prefetch).toHaveBeenCalledWith("/edit-client/plan-active");
      expect(mocks.push).toHaveBeenLastCalledWith("/edit-client/plan-active");
    });

    it("opens Marketing on the row's plan instead of an 'coming soon' toast", async () => {
      const user = userEvent.setup();
      render(<ClientsListDashboardPage />);

      await user.click(
        within(rowFor("Acme Corp")).getByRole("button", { name: "Marketing" }),
      );

      // The Marketing page opens on the sticky plan, so the row records its plan first.
      expect(mocks.persistPlanSelection).toHaveBeenCalledWith(
        "marketing",
        "plan-active",
      );
      expect(mocks.push).toHaveBeenLastCalledWith("/communications/marketing");
      expect(mocks.toastInfo).not.toHaveBeenCalled();
    });

    it("links the contact count to the plan's contacts tab", async () => {
      const user = userEvent.setup();
      render(<ClientsListDashboardPage />);

      await user.click(screen.getByRole("button", { name: "3 contacts" }));

      expect(mocks.push).toHaveBeenCalledWith(
        "/edit-client/plan-active?tab=contacts",
      );
    });

    it("limits a draft to Cancel Draft and a resume path", async () => {
      const user = userEvent.setup();
      render(<ClientsListDashboardPage />);
      const row = within(rowFor("Draft Co"));

      expect(
        row.queryByRole("button", { name: "Hub" }),
      ).not.toBeInTheDocument();
      expect(
        row.queryByRole("button", { name: "Documents" }),
      ).not.toBeInTheDocument();
      expect(
        row.queryByRole("button", { name: "Meetings" }),
      ).not.toBeInTheDocument();
      expect(
        row.queryByRole("button", { name: "Marketing" }),
      ).not.toBeInTheDocument();
      expect(
        row.queryByRole("button", { name: "Edit" }),
      ).not.toBeInTheDocument();
      expect(
        row.queryByRole("button", { name: "Delete" }),
      ).not.toBeInTheDocument();
      expect(
        row.getByRole("button", { name: "Cancel Draft" }),
      ).toBeInTheDocument();

      await user.click(row.getByRole("button", { name: /Finish Draft/ }));

      expect(mocks.storePendingDraftSelection).toHaveBeenCalledWith(
        "plan-draft",
      );
      expect(mocks.push).toHaveBeenCalledWith("/new-client?step=3");
    });

    it.each([undefined, 0, 9])(
      "resumes a draft with currentStep=%s at the wizard start",
      async (currentStep) => {
        const user = userEvent.setup();
        mocks.swrData = listResponse([{ ...draftPlan, currentStep }]);
        render(<ClientsListDashboardPage />);

        await user.click(
          within(rowFor("Draft Co")).getByRole("button", {
            name: /Finish Draft/,
          }),
        );

        expect(mocks.storePendingDraftSelection).toHaveBeenCalledWith(
          "plan-draft",
        );
        expect(mocks.push).toHaveBeenCalledWith("/new-client");
      },
    );

    it("falls back to the plan id when the hub link has no slug", async () => {
      const user = userEvent.setup();
      mocks.swrData = listResponse([
        {
          ...activePlan,
          id: "plan-no-slug",
          companyName: "No Slug Co",
          slug: undefined,
        },
      ]);
      render(<ClientsListDashboardPage />);

      await user.click(
        within(rowFor("No Slug Co")).getByRole("button", { name: "Hub" }),
      );

      expect(mocks.open).toHaveBeenCalledWith(
        "https://hub.test/plan-no-slug?edit=true",
        "_blank",
      );
    });
  });

  describe("pagination", () => {
    it("reports the visible range and pages through the result set", async () => {
      const user = userEvent.setup();
      mocks.swrData = listResponse([activePlan], 60, 1, 25);
      render(<ClientsListDashboardPage />);

      expect(
        screen.getByText("Showing 1 to 25 of 60 plans"),
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();

      await user.click(screen.getByRole("button", { name: "Next" }));
      expect(latestParams().get("page")).toBe("2");
      expect(screen.getByText("Page 2 of 3")).toBeInTheDocument();
    });

    it("disables Next on the final page", () => {
      mocks.swrData = listResponse([activePlan], 25, 1, 25);
      render(<ClientsListDashboardPage />);

      expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    });

    it("clamps back to the last page when the total shrinks", async () => {
      const user = userEvent.setup();
      mocks.swrData = listResponse([activePlan], 30, 1, 25);
      const { rerender } = render(<ClientsListDashboardPage />);

      await user.click(screen.getByRole("button", { name: "Next" }));
      expect(latestParams().get("page")).toBe("2");

      // Simulate the deleted row taking the result set from 30 to 25 plans: the
      // page requested no longer exists, so the table must not stay on it.
      mocks.swrData = listResponse([], 25, 2, 25);
      rerender(<ClientsListDashboardPage />);

      await waitFor(() => expect(latestParams().get("page")).toBe("1"));
    });

    it("leaves the page alone when the filter simply matches nothing", () => {
      mocks.swrData = listResponse([], 0);
      render(<ClientsListDashboardPage />);

      expect(latestParams().get("page")).toBe("1");
      expect(screen.getByText("No plans found.")).toBeInTheDocument();
    });
  });

  describe("refresh", () => {
    it("has no Refresh button in the toolbar any more", () => {
      render(<ClientsListDashboardPage />);

      // The list revalidates on focus and on every query change, so the manual
      // button was redundant; the failure state keeps its own "Try again".
      expect(
        screen.queryByRole("button", { name: "Refresh" }),
      ).not.toBeInTheDocument();
    });

    it("revalidates without rebuilding the key", async () => {
      const user = userEvent.setup();
      mocks.swrData = null;
      mocks.swrError = new Error("boom");
      render(<ClientsListDashboardPage />);

      const keyBeforeRetry = latestKey();

      await user.click(screen.getByRole("button", { name: /Try again/ }));

      expect(latestKey()).toBe(keyBeforeRetry);
      expect(mocks.mutate).toHaveBeenCalledTimes(1);
    });

    it("keeps stale rows on screen while revalidating", () => {
      render(<ClientsListDashboardPage />);

      const options = mocks.swrOptions[mocks.swrOptions.length - 1];
      expect(options).toMatchObject({
        keepPreviousData: true,
        dedupingInterval: 2_000,
        revalidateOnFocus: true,
      });
    });
  });

  describe("delete flow", () => {
    it("asks first, cancels without a request, then deletes and revalidates", async () => {
      const user = userEvent.setup();
      render(<ClientsListDashboardPage />);
      const row = within(rowFor("Acme Corp"));

      await user.click(row.getByRole("button", { name: "Delete" }));
      let dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByText("Acme Corp")).toBeInTheDocument();
      expect(
        within(dialog).getByText(/This action cannot be undone/),
      ).toBeInTheDocument();

      await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
      expect(mocks.fetch).not.toHaveBeenCalled();

      await user.click(row.getByRole("button", { name: "Delete" }));
      dialog = await screen.findByRole("dialog");
      await user.click(within(dialog).getByRole("button", { name: "Delete" }));

      await waitFor(() =>
        expect(mocks.fetch).toHaveBeenCalledWith("/api/clients/plan-active", {
          method: "DELETE",
        }),
      );
      await waitFor(() =>
        expect(mocks.toastSuccess).toHaveBeenCalledWith(
          "Client deleted successfully",
        ),
      );
      expect(mocks.mutate).toHaveBeenCalled();
      // The Create Plan draft must not be resumable after its plan is deleted.
      expect(mocks.resetWizard).toHaveBeenCalled();
    });

    it("cancels a draft from its Cancel Draft button", async () => {
      const user = userEvent.setup();
      mocks.swrData = listResponse([draftPlan]);
      render(<ClientsListDashboardPage />);

      await user.click(
        within(rowFor("Draft Co")).getByRole("button", {
          name: "Cancel Draft",
        }),
      );

      const dialog = await screen.findByRole("dialog");
      expect(
        within(dialog).getByRole("heading", { name: "Cancel Draft" }),
      ).toBeInTheDocument();
      expect(
        within(dialog).getByText(/cancel the draft for/),
      ).toBeInTheDocument();

      await user.click(
        within(dialog).getByRole("button", { name: "Cancel Draft" }),
      );

      await waitFor(() =>
        expect(mocks.fetch).toHaveBeenCalledWith("/api/clients/plan-draft", {
          method: "DELETE",
        }),
      );
      await waitFor(() =>
        expect(mocks.toastSuccess).toHaveBeenCalledWith(
          "Draft cancelled successfully",
        ),
      );
    });

    it("reports a failed deletion and leaves the row in place", async () => {
      const user = userEvent.setup();
      // The page logs the failure before toasting; keep the test output clean.
      vi.spyOn(console, "error").mockImplementation(() => {});
      mocks.fetch.mockResolvedValue({ ok: false, json: async () => ({}) });
      render(<ClientsListDashboardPage />);

      await user.click(
        within(rowFor("Acme Corp")).getByRole("button", { name: "Delete" }),
      );
      const dialog = await screen.findByRole("dialog");
      await user.click(within(dialog).getByRole("button", { name: "Delete" }));

      await waitFor(() =>
        expect(mocks.toastError).toHaveBeenCalledWith(
          "Failed to delete client",
        ),
      );
      expect(mocks.mutate).not.toHaveBeenCalled();
      expect(mocks.resetWizard).not.toHaveBeenCalled();
      await waitFor(() =>
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
      );
      expect(screen.getByText("Acme Corp")).toBeInTheDocument();
    });

    it("locks the dialog while the deletion is in flight", async () => {
      const user = userEvent.setup();
      let resolveFetch: (value: unknown) => void = () => {};
      mocks.fetch.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveFetch = resolve;
          }),
      );
      render(<ClientsListDashboardPage />);

      await user.click(
        within(rowFor("Acme Corp")).getByRole("button", { name: "Delete" }),
      );
      const dialog = await screen.findByRole("dialog");
      await user.click(within(dialog).getByRole("button", { name: "Delete" }));

      await waitFor(() =>
        expect(
          within(dialog).getByRole("button", { name: /Deleting/ }),
        ).toBeDisabled(),
      );
      expect(
        within(dialog).getByRole("button", { name: "Cancel" }),
      ).toBeDisabled();
      expect(mocks.mutate).not.toHaveBeenCalled();

      resolveFetch({ ok: true, json: async () => ({ success: true }) });

      await waitFor(() =>
        expect(mocks.toastSuccess).toHaveBeenCalledWith(
          "Client deleted successfully",
        ),
      );
    });

    it("reports a thrown delete request and unlocks the dialog", async () => {
      const user = userEvent.setup();
      vi.spyOn(console, "error").mockImplementation(() => {});
      mocks.fetch.mockRejectedValue(new Error("network down"));
      render(<ClientsListDashboardPage />);

      await user.click(
        within(rowFor("Acme Corp")).getByRole("button", { name: "Delete" }),
      );
      const dialog = await screen.findByRole("dialog");
      await user.click(within(dialog).getByRole("button", { name: "Delete" }));

      await waitFor(() =>
        expect(mocks.toastError).toHaveBeenCalledWith(
          "Failed to delete client",
        ),
      );
      await waitFor(() =>
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
      );
      expect(mocks.mutate).not.toHaveBeenCalled();
      expect(mocks.resetWizard).not.toHaveBeenCalled();
      expect(screen.getByText("Acme Corp")).toBeInTheDocument();
    });
  });
});
