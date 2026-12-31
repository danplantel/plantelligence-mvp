import React from "react";

import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  APP_HEADER_HEIGHT_CLASS,
  WIZARD_HEADER_HEIGHT_CLASS,
} from "@/lib/app-header-height";
import { EditorPanelWrapper } from "../components/editor-panel-wrapper";

/**
 * The panel's side of "open on that section".
 *
 * The portal page asks the provider to focus a section; the provider hands the
 * request down here, and this wrapper scrolls its own body — it is the one element
 * that knows where each section sits.
 */

const sections = [
  { title: "Typography", content: <p>typography</p> },
  { title: "Hero Content", content: <p>hero</p> },
  {
    title: "Mission Statement",
    // The Featured Image is the FIRST card of this section, addressed by an
    // anchor — pointing at a whole section would land on the wrong card.
    content: (
      <div>
        <div data-edit-anchor="featured-image">
          <p>featured image</p>
        </div>
        <p>mission</p>
      </div>
    ),
  },
];

function renderPanel(overrides: Record<string, unknown> = {}) {
  return render(
    <EditorPanelWrapper
      isOpen
      isAnimating={false}
      onClose={() => {}}
      sections={sections}
      {...overrides}
    />,
  );
}

describe("EditorPanelWrapper — focus a section", () => {
  const scrollTo = vi.fn();

  beforeEach(() => {
    scrollTo.mockClear();
    // jsdom implements no scrolling at all.
    Element.prototype.scrollTo = scrollTo as unknown as typeof Element.prototype.scrollTo;
  });

  it("addresses every section by its slugged title", () => {
    renderPanel();

    expect(
      document.querySelector('[data-section-id="typography"]'),
    ).toBeInTheDocument();
    expect(
      document.querySelector('[data-section-id="hero-content"]'),
    ).toBeInTheDocument();
    expect(
      document.querySelector('[data-section-id="mission-statement"]'),
    ).toBeInTheDocument();
  });

  it("scrolls to the requested section", async () => {
    renderPanel({ focusRequest: { id: "mission-statement", nonce: 1 } });

    await waitFor(() => expect(scrollTo).toHaveBeenCalledTimes(1));
  });

  it("scrolls again when the same section is asked for twice", async () => {
    const { rerender } = renderPanel({
      focusRequest: { id: "hero-content", nonce: 1 },
    });
    await waitFor(() => expect(scrollTo).toHaveBeenCalledTimes(1));

    rerender(
      <EditorPanelWrapper
        isOpen
        isAnimating={false}
        onClose={() => {}}
        sections={sections}
        // Same section, new request — without the nonce this would not re-run.
        focusRequest={{ id: "hero-content", nonce: 2 }}
      />,
    );
    await waitFor(() => expect(scrollTo).toHaveBeenCalledTimes(2));
  });

  it("scrolls to an anchor inside a section when no section matches", async () => {
    renderPanel({ focusRequest: { id: "featured-image", nonce: 1 } });

    await waitFor(() => expect(scrollTo).toHaveBeenCalledTimes(1));
  });

  it("does not scroll while the panel is closed", () => {
    renderPanel({
      isOpen: false,
      focusRequest: { id: "mission-statement", nonce: 1 },
    });

    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("lands on the section when the request arrives before the panel opens", async () => {
    // The portal's panel renders nothing while closed, so the request and the
    // opening can land in different commits — and a one-shot lookup would then
    // find no body to scroll and silently open the panel at the top.
    const { rerender } = renderPanel({
      isOpen: false,
      focusRequest: { id: "mission-statement", nonce: 1 },
    });
    expect(scrollTo).not.toHaveBeenCalled();

    rerender(
      <EditorPanelWrapper
        isOpen
        isAnimating={false}
        onClose={() => {}}
        sections={sections}
        focusRequest={{ id: "mission-statement", nonce: 1 }}
      />,
    );

    await waitFor(() => expect(scrollTo).toHaveBeenCalledTimes(1));
  });

  it("keeps looking for a section that mounts after the panel opened", async () => {
    // The editors seed themselves from the plan, so the sections can appear a
    // commit after the panel does (the footer Disclosure is one of them).
    const { rerender } = renderPanel({
      focusRequest: { id: "disclosure", nonce: 1 },
    });
    expect(scrollTo).not.toHaveBeenCalled();

    rerender(
      <EditorPanelWrapper
        isOpen
        isAnimating={false}
        onClose={() => {}}
        sections={[{ title: "Disclosure", content: <p>footer</p> }]}
        focusRequest={{ id: "disclosure", nonce: 1 }}
      />,
    );

    await waitFor(() => expect(scrollTo).toHaveBeenCalledTimes(1));
  });
});

describe("EditorPanelWrapper — dark surface", () => {
  it("paints the panel on the chrome background in dark mode", () => {
    renderPanel();

    const body = document.querySelector("[data-lenis-wrapper]") as HTMLElement;
    const panel = body.parentElement as HTMLElement;

    // The same token the Sidenav and Header use — not the gray-900 slab.
    expect(panel.className).toContain("dark:bg-background");
    expect(panel.className).not.toContain("dark:bg-gray-900");
    // The scrolling body carries the panel's surface, so nothing inside it
    // repaints the panel grey.
    expect(body.className).toContain("dark:bg-background");
    expect(body.className).not.toContain("dark:bg-gray-900");
  });

  it("lets a caller override the surface (the portal's light-grey panel)", () => {
    renderPanel({ surfaceClassName: "bg-gray-100 dark:bg-gray-900" });

    const body = document.querySelector("[data-lenis-wrapper]") as HTMLElement;
    const panel = body.parentElement as HTMLElement;

    expect(panel.className).toContain("bg-gray-100");
    expect(body.className).toContain("bg-gray-100");
  });
});

describe("EditorPanelWrapper — header bar", () => {
  const header = () =>
    document.querySelector("[data-editor-panel-header]") as HTMLElement;

  it("shows only the title — the 'Plan Branding & Messaging' eyebrow is gone", () => {
    renderPanel();

    expect(
      screen.queryByText("Plan Branding & Messaging"),
    ).not.toBeInTheDocument();
    expect(header().textContent).toContain("Editing Panel");
  });

  it("sizes the panel header to the app Header, on one line", () => {
    renderPanel();

    // The same class the app Header's nav carries on tab pages (Edit Plan /
    // Edit Benefit), so the two bars end on the same line.
    expect(header().className).toContain(APP_HEADER_HEIGHT_CLASS);
    // The pinned height replaces the vertical padding, or the bar would be
    // taller than the Header it is matching.
    expect(header().className).toContain("py-0");
    expect(header().className).not.toContain("py-4");
  });

  it("takes the taller wizard header height from a wizard caller", () => {
    renderPanel({ headerHeightClassName: WIZARD_HEADER_HEIGHT_CLASS });

    expect(header().className).toContain("h-[72px]");
    expect(header().className).not.toContain(APP_HEADER_HEIGHT_CLASS);
  });

  it("keeps its natural two-line height while an eyebrow is shown", () => {
    renderPanel({ eyebrow: "Portal Editing" });

    expect(screen.getByText("Portal Editing")).toBeInTheDocument();
    expect(header().className).not.toContain(APP_HEADER_HEIGHT_CLASS);
    expect(header().className).toContain("py-4");
  });
});

describe("EditorPanelWrapper — beside the sidebar", () => {
  const panel = () =>
    (document.querySelector("[data-lenis-wrapper]") as HTMLElement)
      .parentElement as HTMLElement;

  it("pins a fixed panel to the caller's left offset so the rail stays visible", () => {
    renderPanel({ leftOffset: "var(--sidebar-width, 18rem)" });

    // The fixed variant carries `left-0` in its classes; without an inline left
    // the panel slid straight over the sidebar (z-51 vs the rail's z-50) and the
    // nav looked like it had disappeared.
    expect(panel().className).toContain("fixed");
    expect(panel().style.left).toBe("var(--sidebar-width, 18rem)");
  });

  it("keeps the overlay default when no offset is given", () => {
    renderPanel();

    expect(panel().style.left).toBe("");
  });
});
