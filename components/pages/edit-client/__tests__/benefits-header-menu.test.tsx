import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { BenefitsHeaderMenu } from "../benefits-header-menu";

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  data: undefined as any,
  error: undefined as any,
  key: null as string | null,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
}));

vi.mock("swr", () => ({
  default: (key: string | null) => {
    mocks.key = key;
    return { data: mocks.data, error: mocks.error };
  },
}));

vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: any) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: any) => <>{children}</>,
  DropdownMenuContent: ({ children }: any) => <div>{children}</div>,
  DropdownMenuLabel: ({ children }: any) => <div>{children}</div>,
  DropdownMenuItem: ({ children, disabled, onSelect, ...rest }: any) => (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onSelect}
      {...rest}
    >
      {children}
    </button>
  ),
}));

const planRows = [
  {
    planId: "plan-1",
    category: "Retirement",
    label: "Retirement Plan Benefits",
    title: "Retirement Plan Benefits",
    visibilityKey: "Retirement",
    exists: true,
  },
  {
    planId: "plan-1",
    category: "Group Health",
    label: "Health Insurance",
    title: "Health Insurance",
    visibilityKey: "Group Health",
    exists: false,
  },
  {
    planId: "plan-2",
    category: "Group Life",
    label: "Life Insurance",
    title: "Life Insurance",
    visibilityKey: "Group Life",
    exists: true,
  },
];

beforeEach(() => {
  mocks.push.mockReset();
  mocks.data = { benefits: planRows };
  mocks.error = undefined;
  mocks.key = null;
});

describe("BenefitsHeaderMenu", () => {
  it("lists only this plan's benefits with whether each is added or edited", () => {
    render(<BenefitsHeaderMenu planId="plan-1" />);

    expect(screen.getByRole("button", { name: "Benefits" })).toBeInTheDocument();
    expect(mocks.key).toBe("/api/benefits");
    expect(screen.getByText("Retirement Plan Benefits")).toBeInTheDocument();
    expect(screen.getByText("Health Insurance")).toBeInTheDocument();
    expect(screen.getAllByText("Editing a Benefit")).toHaveLength(1);
    expect(screen.getAllByText("Adding a Benefit")).toHaveLength(1);
    // Another plan's benefits never appear in this plan's menu.
    expect(screen.queryByText("Life Insurance")).not.toBeInTheDocument();
  });

  it("opens Edit Benefit for an existing benefit and Create Benefit for a missing one", async () => {
    const user = userEvent.setup();
    render(<BenefitsHeaderMenu planId="plan-1" />);

    await user.click(
      screen.getByRole("menuitem", { name: /Retirement Plan Benefits/ }),
    );
    expect(mocks.push).toHaveBeenLastCalledWith("/edit-benefit/plan-1/retirement");

    await user.click(screen.getByRole("menuitem", { name: /Health Insurance/ }));
    expect(mocks.push).toHaveBeenLastCalledWith(
      "/new-benefits?planId=plan-1&category=Group%20Health",
    );
  });

  it("calls the Custom hub a Custom Benefit, or the advisor's own title once named", async () => {
    const user = userEvent.setup();
    mocks.data = {
      benefits: [
        {
          planId: "plan-1",
          category: "Company / Plan Sponsor",
          label: "Wellness Programs",
          title: "Acme Wellness",
          visibilityKey: "Other",
          exists: true,
        },
      ],
    };
    const named = render(<BenefitsHeaderMenu planId="plan-1" />);

    expect(screen.getByText("Acme Wellness")).toBeInTheDocument();
    await user.click(screen.getByRole("menuitem", { name: /Acme Wellness/ }));
    expect(mocks.push).toHaveBeenLastCalledWith(
      "/edit-benefit/plan-1/company-plan-sponsor",
    );
    named.unmount();

    // The seeded "Wellness Programs" default is not a chosen name — the menu
    // presents it as the Custom Benefit instead.
    mocks.data = {
      benefits: [
        {
          planId: "plan-1",
          category: "Company / Plan Sponsor",
          label: "Wellness Programs",
          title: "Wellness Programs",
          visibilityKey: "Other",
          exists: false,
        },
      ],
    };
    const legacy = render(<BenefitsHeaderMenu planId="plan-1" />);

    expect(screen.getByText("Custom Benefit")).toBeInTheDocument();
    expect(screen.queryByText("Wellness Programs")).not.toBeInTheDocument();
    await user.click(screen.getByRole("menuitem", { name: /Custom Benefit/ }));
    expect(mocks.push).toHaveBeenLastCalledWith(
      "/new-benefits?planId=plan-1&category=Company%20%2F%20Plan%20Sponsor",
    );
    legacy.unmount();

    mocks.data = {
      benefits: [
        {
          planId: "plan-1",
          category: "Company / Plan Sponsor",
          label: "Wellness Programs",
          title: "Company / Plan Sponsor",
          visibilityKey: "Other",
          exists: true,
        },
      ],
    };
    render(<BenefitsHeaderMenu planId="plan-1" />);

    expect(screen.getByText("Custom Benefit")).toBeInTheDocument();
    await user.click(screen.getByRole("menuitem", { name: /Custom Benefit/ }));
    expect(mocks.push).toHaveBeenLastCalledWith(
      "/edit-benefit/plan-1/company-plan-sponsor",
    );
  });

  it("shows loading, empty and failed reads as disabled menu entries", () => {
    mocks.data = undefined;
    const view = render(<BenefitsHeaderMenu planId="plan-1" />);
    expect(screen.getByRole("menuitem", { name: "Loading benefits…" })).toBeDisabled();
    view.unmount();

    mocks.data = { benefits: [] };
    const empty = render(<BenefitsHeaderMenu planId="plan-1" />);
    expect(screen.getByRole("menuitem", { name: "No benefits available" })).toBeDisabled();
    empty.unmount();

    mocks.data = undefined;
    mocks.error = new Error("nope");
    render(<BenefitsHeaderMenu planId="plan-1" />);
    expect(screen.getByRole("menuitem", { name: "Couldn't load benefits" })).toBeDisabled();
  });

  it("waits for a plan id before fetching", () => {
    render(<BenefitsHeaderMenu />);

    expect(mocks.key).toBeNull();
  });
});
