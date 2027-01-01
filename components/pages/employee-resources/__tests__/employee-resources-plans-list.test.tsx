import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { EmployeeResourcesListPage } from "@/components/pages/employee-resources/employee-resources-plans-list";

/**
 * The Actions column of the Employee Resources table.
 *
 * A plan's hub can be hidden in two ways — switched off after being set up, or never
 * set up at all — and BOTH still have to offer "Open Portal". Opening a hidden hub
 * lands on the "not available yet" notice, which is the honest answer an advisor needs
 * to see; withholding the button left a whole row with no way to look at what
 * participants get, and the disabled variant read as a dead control rather than a page
 * that can be checked.
 */

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  setTitle: vi.fn(),
  rows: [] as any[],
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
}));

vi.mock("swr", () => ({
  default: () => ({
    data: {
      data: mocks.rows,
      pagination: { total: mocks.rows.length },
    },
    error: null,
    isLoading: false,
    mutate: vi.fn(),
  }),
}));

vi.mock("usehooks-ts", () => ({
  useDebounceValue: (value: unknown) => [value, () => {}],
}));

vi.mock("@/hooks/usePageTitleContext", () => ({
  usePageTitleContext: () => ({
    title: "",
    subtitle: "",
    setTitle: mocks.setTitle,
    setSubtitle: vi.fn(),
  }),
}));

vi.mock("@/hooks/useViewerAccess", () => ({
  useViewerAccess: () => ({
    isCollaborator: false,
    can: () => true,
    isLoading: false,
  }),
}));

// The portal URL is deployment-shaped; pin it so the assertion names the exact link.
vi.mock("@/lib/marketing/hub-url", () => ({
  getBenefitsHubOpenPortalUrl: (idOrSlug: string) =>
    `https://portal.test/${idOrSlug}`,
}));

// The pagination chooser is the only Radix select on the page and takes no part in
// the Actions column — a plain stand-in keeps the row assertions about the buttons.
vi.mock("@/components/ui/select", () => ({
  Select: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  SelectTrigger: ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  ),
  SelectValue: () => null,
  SelectContent: ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  ),
  SelectItem: ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

/** One `view=table` row, plus the hub's two facts. */
function plan(overrides: Record<string, unknown> = {}) {
  return {
    id: "plan-1",
    slug: "acme",
    companyName: "Acme Corp",
    status: "active",
    type: "client",
    createdAt: "2026-01-02T00:00:00.000Z",
    updatedAt: "2026-01-03T00:00:00.000Z",
    employeeResourcesEnabled: true,
    employeeResourcesCreated: true,
    ...overrides,
  };
}

describe("EmployeeResourcesListPage Actions column", () => {
  beforeEach(() => {
    mocks.rows = [];
  });

  it("opens the portal from a published plan alongside Edit Page", async () => {
    mocks.rows = [plan({ id: "p-pub", slug: "acme" })];
    const open = vi.spyOn(window, "open").mockImplementation(() => null);

    render(<EmployeeResourcesListPage />);

    expect(screen.getByText("Published")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /edit page/i }),
    ).toBeInTheDocument();

    const openPortal = screen.getByRole("button", { name: /open portal/i });
    expect(openPortal).toBeEnabled();

    await userEvent.click(openPortal);

    expect(open).toHaveBeenCalledWith(
      "https://portal.test/acme/employee-resources?edit=true",
      "_blank",
      "noopener,noreferrer",
    );
  });

  it("keeps Open Portal clickable on a hidden plan whose page exists", async () => {
    mocks.rows = [
      plan({
        id: "p-hidden",
        slug: "acme",
        employeeResourcesEnabled: false,
        employeeResourcesCreated: true,
      }),
    ];
    const open = vi.spyOn(window, "open").mockImplementation(() => null);

    render(<EmployeeResourcesListPage />);

    expect(screen.getByText("Hidden")).toBeInTheDocument();

    const openPortal = screen.getByRole("button", { name: /open portal/i });
    expect(openPortal).toBeEnabled();
    // The old label explained a disabled button; a hidden plan opens like any other.
    expect(openPortal).not.toHaveAttribute("title", "Publish the hub first");

    await userEvent.click(openPortal);

    expect(open).toHaveBeenCalledWith(
      "https://portal.test/acme/employee-resources?edit=true",
      "_blank",
      "noopener,noreferrer",
    );
  });

  it("offers Open Portal on a hidden plan whose page was never created", () => {
    mocks.rows = [
      plan({
        id: "p-new",
        slug: "beta",
        employeeResourcesEnabled: false,
        employeeResourcesCreated: false,
      }),
    ];

    render(<EmployeeResourcesListPage />);

    expect(screen.getByText("Hidden")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /create page/i }),
    ).toBeInTheDocument();

    const openPortal = screen.getByRole("button", { name: /open portal/i });
    expect(openPortal).toBeEnabled();
  });
});
