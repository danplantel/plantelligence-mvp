import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  pathname: "/dashboard",
  search: "",
}));

vi.mock("next/navigation", () => ({
  usePathname: () => mocks.pathname,
  useSearchParams: () => new URLSearchParams(mocks.search),
}));

vi.mock("next/link", () => ({
  default: ({ href, children, prefetch: _prefetch, ...rest }: any) => (
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import { NavItemComponent } from "../nav-item";

beforeEach(() => {
  mocks.pathname = "/dashboard";
  mocks.search = "";
});

describe("NavItemComponent", () => {
  it("renders a leaf destination as a real anchor with its href", () => {
    render(
      <NavItemComponent item={{ title: "Benefits", href: "/benefits" }} isOpen />,
    );

    const link = screen.getByRole("link", { name: "Benefits" });
    expect(link).toHaveAttribute("href", "/benefits");
    // The unsaved-changes guard keys off data-nav-href for sidebar rows.
    expect(link).toHaveAttribute("data-nav-href", "/benefits");
  });

  it("keeps an accessible name on the collapsed rail's icon-only link", () => {
    render(
      <NavItemComponent
        item={{ title: "Benefits", href: "/benefits" }}
        isOpen={false}
      />,
    );

    const link = screen.getByRole("link", { name: "Benefits" });
    expect(link).toHaveAttribute("href", "/benefits");
  });

  it("expands a group to reveal its children as links", async () => {
    const user = userEvent.setup();
    render(
      <NavItemComponent
        item={{
          title: "Plans",
          href: "/clients",
          items: [
            { title: "View Plans", href: "/clients" },
            { title: "Create Plan", href: "/new-client" },
          ],
        }}
        isOpen
      />,
    );

    // The parent stays a toggle, not a destination.
    expect(screen.getByRole("button", { name: /Plans/ })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Plans/ }));

    expect(screen.getByRole("link", { name: "View Plans" })).toHaveAttribute(
      "href",
      "/clients",
    );
    expect(screen.getByRole("link", { name: "Create Plan" })).toHaveAttribute(
      "href",
      "/new-client",
    );
  });

  it("never navigates a placeholder '#' destination", () => {
    render(
      <NavItemComponent item={{ title: "Placeholder", href: "#" }} isOpen />,
    );

    const link = screen.getByRole("link", { name: "Placeholder" });
    expect(fireEvent.click(link)).toBe(false);
  });

  it("draws an open leaf row as a full-width flex row, not an inline anchor", () => {
    render(
      <NavItemComponent item={{ title: "Benefits", href: "/benefits" }} isOpen />,
    );

    const link = screen.getByRole("link", { name: "Benefits" });
    // `width` and vertical padding do not apply to an inline box, so the anchor
    // this used to be painted its hover/active background as a ragged strip
    // around the text — the row wobbled on hover and when it was the active
    // page. A flex row fills the track, like the group buttons do.
    expect(link.className).toContain("flex");
    expect(link.className).toContain("w-full");
    expect(link.className).toContain("items-center");
    expect(link.className).toContain("py-2");
  });

  it("draws a collapsed leaf row full-width and centred", () => {
    render(
      <NavItemComponent
        item={{ title: "Benefits", href: "/benefits" }}
        isOpen={false}
      />,
    );

    const link = screen.getByRole("link", { name: "Benefits" });
    expect(link.className).toContain("flex");
    expect(link.className).toContain("w-full");
    expect(link.className).toContain("justify-center");
  });

  it("draws expanded sub-item rows as flex rows too", async () => {
    const user = userEvent.setup();
    render(
      <NavItemComponent
        item={{
          title: "Plans",
          href: "/clients",
          items: [{ title: "View Plans", href: "/clients" }],
        }}
        isOpen
      />,
    );

    await user.click(screen.getByRole("button", { name: /Plans/ }));

    const subItem = screen.getByRole("link", { name: "View Plans" });
    expect(subItem.className).toContain("flex");
    expect(subItem.className).toContain("w-full");
    expect(subItem.className).toContain("items-center");
  });

  it("uses the tighter row padding instead of the old xl padding", () => {
    render(
      <NavItemComponent item={{ title: "Benefits", href: "/benefits" }} isOpen />,
    );

    const link = screen.getByRole("link", { name: "Benefits" });
    // `px-2.5 / xl:px-3` and `py-2 / xl:py-2.5` — the old `px-2 xl:px-4` /
    // `py-2 xl:py-3` inset left a long label too little room in a 13rem rail.
    expect(link.className).toContain("px-2.5");
    expect(link.className).toContain("xl:px-3");
    expect(link.className).toContain("xl:py-2.5");
    expect(link.className).not.toContain("xl:px-4");
    expect(link.className).not.toContain("xl:py-3");
  });

  it("marks the current destination with aria-current", () => {
    mocks.pathname = "/benefits";
    render(
      <NavItemComponent item={{ title: "Benefits", href: "/benefits" }} isOpen />,
    );

    expect(screen.getByRole("link", { name: "Benefits" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("announces a group as a disclosure tied to its submenu", async () => {
    const user = userEvent.setup();
    render(
      <NavItemComponent
        item={{
          title: "Plans",
          href: "/clients",
          items: [{ title: "View Plans", href: "/clients" }],
        }}
        isOpen
      />,
    );

    const toggle = screen.getByRole("button", { name: /Plans/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");

    await user.click(toggle);

    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const submenu = document.getElementById(
      toggle.getAttribute("aria-controls") as string,
    );
    expect(submenu).not.toBeNull();
    expect(submenu).toContainElement(
      screen.getByRole("link", { name: "View Plans" }),
    );
  });
});
