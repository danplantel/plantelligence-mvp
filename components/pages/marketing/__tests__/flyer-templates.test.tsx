import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/hooks/useBrandingImageUrl", () => ({
  useBrandingImageUrl: (url?: string | null) => ({ url: url ?? null }),
}));

import {
  FLYER_TEMPLATE_BENEFITS_CATEGORY,
  FLYER_TEMPLATE_CHAR_LIMITS,
  FLYER_TEMPLATES_WITH_HEADER_LOGOS,
  FLYER_TEMPLATES_WITH_HELP_LINE,
  clampFlyerText,
  flyerTextLength,
  toggleFlyerBullets,
  toggleFlyerMarker,
  FlyerPreview,
  MeetingTemplate1,
  MeetingTemplate2,
  MeetingTemplate3,
  TemplateThumbnail,
  TopicalTemplate2,
  TopicalTemplate3,
  TopicalTemplate4,
  TopicalTemplate5,
  TopicalTemplate1,
  adjustColor,
  contrastRatio,
  hasUserBullets,
  isLightSurface,
  readableAccent,
  parseBodySegments,
  renderBodyParts,
  renderFormattedText,
  truncateText,
  wrapSingleLine,
  type BodyPart,
  type FlyerPreviewProps,
} from "../flyer-templates";
import {
  flyerHeadlineAccentColor,
  headlineColorSegments,
} from "@/lib/marketing/flyer-headline-color";
import { toggleAccentMarkupRange } from "@/lib/marketing/flyer-headline-markup";
import {
  FLYER_COLOR_TEXT_FIELDS,
  flyerColorDefaultMode,
  flyerSupportsColoredText,
} from "@/lib/marketing/flyer-color-fields";
import { flyerColorInputTheme } from "@/lib/marketing/flyer-input-theme";

const baseProps: FlyerPreviewProps = {
  headline: "Hi",
  body: "Body",
  ctaText: "",
  bgColor: "#111111",
  startDate: "2026-07-29",
  planName: "Acme",
  flyerTemplate: "TopicalTemplate2",
};

function renderFormatted(line: string) {
  const { container, unmount } = render(
    <svg>
      <text>{renderFormattedText(line)}</text>
    </svg>,
  );
  const text = container.querySelector("text");
  const html = text?.innerHTML ?? "";
  const content = text?.textContent ?? "";
  unmount();
  return { html, content };
}

describe("flyer theme", () => {
  it("reads contrast off the surface rather than a fixed list", () => {
    expect(isLightSurface("#f3f3f3")).toBe(true);
    expect(isLightSurface("#ffffff")).toBe(true);
    expect(isLightSurface("#111111")).toBe(false);
    // A saturated brand teal is dark enough for white headings.
    expect(isLightSurface("#23919c")).toBe(false);
    expect(isLightSurface("")).toBe(false);
  });

  it("paints the dark footer band with the theme colour", () => {
    const { container } = render(
      <MeetingTemplate3
        {...baseProps}
        bgColor="#23919c"
        flyerTemplate="MeetingTemplate3"
      />,
    );

    // The band is the theme, not a fixed navy.
    expect(container.querySelector('rect[fill="#23919c"]')).not.toBeNull();
    expect(container.querySelector('rect[fill="#05091f"]')).toBeNull();
  });

  it("leaves the logo band white whatever the theme", () => {
    const { container } = render(
      <MeetingTemplate2
        {...baseProps}
        bgColor="#23919c"
        flyerTemplate="MeetingTemplate2"
      />,
    );

    // No themed strip across the logo strip, and the plan name keeps flyer ink.
    expect(container.querySelector('rect[width="612"][height="112"]')).toBeNull();
    expect(screen.getByText("Acme")).toHaveAttribute("fill", "#0b1733");
  });

  it("recolours the headline's accent line with a brand accent", () => {
    const branded = render(
      <TopicalTemplate1
        {...baseProps}
        flyerTemplate="TopicalTemplate1"
        headline={"Your benefits\nstart here"}
        accentColor="#123456"
      />,
    );
    const brandedLines = Array.from(
      branded.container.querySelectorAll("text[data-headline-fit]"),
    );
    expect(brandedLines.at(-1)).toHaveAttribute("fill", "#123456");
    branded.unmount();

    // Light and Dark pass no accent, so the template keeps its own gold.
    const plain = render(
      <TopicalTemplate1
        {...baseProps}
        flyerTemplate="TopicalTemplate1"
        headline={"Your benefits\nstart here"}
      />,
    );
    const plainLines = Array.from(
      plain.container.querySelectorAll("text[data-headline-fit]"),
    );
    expect(plainLines.at(-1)).toHaveAttribute("fill", "#ce8c2b");
  });

  it("paints the TopicalTemplate1 subtitle with the flyer theme colour", () => {
    const branded = render(
      <TopicalTemplate1
        {...baseProps}
        flyerTemplate="TopicalTemplate1"
        flyerSubtitle="Retirement · Health"
        accentColor="#123456"
      />,
    );
    const brandedSubtitle = branded.container.querySelector(
      'text[data-flyer-field="subtitle"]',
    );
    expect(brandedSubtitle?.textContent).toBe("Retirement · Health");
    expect(brandedSubtitle).toHaveAttribute("fill", "#123456");
    branded.unmount();

    // Light and Dark pass no accent, so the subtitle keeps the template gold.
    const plain = render(
      <TopicalTemplate1
        {...baseProps}
        flyerTemplate="TopicalTemplate1"
        flyerSubtitle="Retirement · Health"
      />,
    );
    const plainSubtitle = plain.container.querySelector(
      'text[data-flyer-field="subtitle"]',
    );
    expect(plainSubtitle?.textContent).toBe("Retirement · Health");
    expect(plainSubtitle).toHaveAttribute("fill", "#ce8c2b");
  });

  it("recolours a meeting template's headline accent too", () => {
    const { container } = render(
      <MeetingTemplate3
        {...baseProps}
        flyerTemplate="MeetingTemplate3"
        headline="Open Enrollment"
        accentColor="#123456"
      />,
    );

    // "Join Us for" stays navy; the event name takes the brand accent.
    expect(container.querySelector('tspan[fill="#123456"]')).toBeInTheDocument();
  });

  it("colors only the closing wrapped line so typing cannot flood the headline cue", () => {
    const typed = "All Your Benefits. One Place. Now";
    const segments = headlineColorSegments(typed, "TopicalTemplate1");
    const accent = segments
      .filter((segment) => segment.accent)
      .map((segment) => segment.text)
      .join("");

    expect(segments.map((segment) => segment.text).join("")).toBe(typed);
    expect(accent).not.toBe(typed);
    expect(typed.endsWith(accent)).toBe(true);
  });

  it("uses the brand accent when set and the template preset on Light/Dark", () => {
    expect(flyerHeadlineAccentColor("TopicalTemplate1", "#123456")).toBe("#123456");
    expect(flyerHeadlineAccentColor("TopicalTemplate1")).toBe("#ce8c2b");
    expect(flyerHeadlineAccentColor("MeetingTemplate1", "#123456")).toBe("#123456");
    expect(flyerHeadlineAccentColor("MeetingTemplate1")).toBe("#ce8c2b");
  });

  it("enables colored text for Headline, Subtitle and Body on every template", () => {
    const templates = Object.keys(FLYER_COLOR_TEXT_FIELDS);
    expect(templates).toHaveLength(8);
    for (const template of templates) {
      for (const field of ["headline", "subtitle", "body"] as const) {
        expect(flyerSupportsColoredText(template, field)).toBe(true);
      }
    }
    // Known designs declare their default colored portion for future imports to follow.
    expect(flyerColorDefaultMode("TopicalTemplate1", "headline")).toBe("closing-line");
    expect(flyerColorDefaultMode("TopicalTemplate1", "subtitle")).toBe("all");
    expect(flyerColorDefaultMode("TopicalTemplate5", "headline")).toBe("closing-words");
    expect(flyerColorDefaultMode("MeetingTemplate2", "subtitle")).toBe("all");
  });

  it("adapts the Color-modifier input surface to the flyer theme and accent", () => {
    const darkTheme = flyerColorInputTheme("#111111", "#111111");
    expect(darkTheme.color).toBe("#000000");
    expect(contrastRatio("#111111", darkTheme.backgroundColor)).toBeGreaterThanOrEqual(4.5);

    const lightTheme = flyerColorInputTheme("#f3f3f3", "#ce8c2b");
    expect(lightTheme.color).toBe("#FFFFFF");
    expect(contrastRatio("#ce8c2b", lightTheme.backgroundColor)).toBeGreaterThanOrEqual(4.5);
  });

  it("renders accent markers in subtitle and body text with the theme accent", () => {
    const { container } = render(
      <TopicalTemplate1
        {...baseProps}
        flyerTemplate="TopicalTemplate1"
        flyerSubtitle={"Retirement {#accent}Health{/}"}
        body={"Save {#accent}now{/}"}
        accentColor="#123456"
      />,
    );

    expect(
      container.querySelector(
        'text[data-flyer-field="subtitle"] tspan[fill="#123456"]',
      ),
    ).toHaveTextContent("Health");
    expect(
      container.querySelector(
        'g[data-flyer-field="body"] tspan[fill="#123456"]',
      ),
    ).toHaveTextContent("now");
  });

  it("colors only the highlighted headline range instead of the designed line", () => {
    const plain = "All Your Benefits. One Place.";
    const marked = toggleAccentMarkupRange(plain, 0, "All Your Benefits.".length);
    expect(marked.added).toBe(true);
    expect(marked.value).toBe("{#accent}All Your Benefits.{/} One Place.");

    const segments = headlineColorSegments(marked.value, "TopicalTemplate1");
    const accentText = segments
      .filter((segment) => segment.accent)
      .map((segment) => segment.text)
      .join("");
    expect(accentText).toBe("All Your Benefits.");
    expect(segments.map((segment) => segment.text).join("")).toBe(plain);

    const cleared = toggleAccentMarkupRange(
      marked.value,
      0,
      "All Your Benefits.".length,
    );
    expect(cleared.added).toBe(false);
    expect(cleared.value).toBe(plain);
  });

  it("renders explicitly marked headline words in the accent instead of the closing line", () => {
    const { container } = render(
      <TopicalTemplate1
        {...baseProps}
        flyerTemplate="TopicalTemplate1"
        headline={"{#accent}Hi{/} there"}
        accentColor="#123456"
      />,
    );

    // The designed closing-line accent is skipped when markers pick the words.
    expect(container.querySelector("text[data-headline-fit]")).toHaveAttribute(
      "fill",
      "#08091a",
    );
    const accent = container.querySelector('tspan[fill="#123456"]');
    expect(accent).toHaveTextContent("Hi");
  });

  it("prints marked headline words plain when Color is switched off", () => {
    const { container } = render(
      <TopicalTemplate1
        {...baseProps}
        flyerTemplate="TopicalTemplate1"
        headline={"{#accent}Hi{/} there"}
        accentColor="#123456"
        headlineColor={false}
      />,
    );

    expect(container.querySelector('tspan[fill="#123456"]')).toBeNull();
    expect(container.querySelector("text[data-headline-fit]")).toHaveAttribute(
      "fill",
      "#08091a",
    );
  });

  it("keeps a whole-headline accent marker balanced across explicit lines", () => {
    const { container } = render(
      <TopicalTemplate1
        {...baseProps}
        flyerTemplate="TopicalTemplate1"
        headline={"{#accent}All Your Benefits.\nOne Place.{/}"}
        accentColor="#123456"
      />,
    );

    // No raw marker leaks into the printed copy, and every fitted line takes
    // the accent because the whole headline was highlighted.
    expect(container.textContent).not.toContain("{/}");
    expect(container.textContent).not.toContain("{#accent}");
    expect(container.textContent).toContain("All Your");
    expect(container.textContent).toContain("One Place.");
    expect(
      container.querySelectorAll('tspan[fill="#123456"]').length,
    ).toBeGreaterThan(0);
  });

  it("turns the TopicalTemplate1 headline accent off when Color is switched off", () => {
    const { container } = render(
      <TopicalTemplate1
        {...baseProps}
        flyerTemplate="TopicalTemplate1"
        headline={"Your benefits\nstart here"}
        accentColor="#123456"
        headlineColor={false}
      />,
    );

    const lines = Array.from(
      container.querySelectorAll("text[data-headline-fit]"),
    );
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(line).toHaveAttribute("fill", "#08091a");
    }
  });

  it("colours a single-line TopicalTemplate1 headline while Color is on", () => {
    const { container } = render(
      <TopicalTemplate1
        {...baseProps}
        flyerTemplate="TopicalTemplate1"
        headline="Hi"
        accentColor="#123456"
      />,
    );

    const lines = Array.from(
      container.querySelectorAll("text[data-headline-fit]"),
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toHaveAttribute("fill", "#123456");
  });

  it("turns the closing-word accent off on the other themed headline templates", () => {
    const meeting = render(
      <MeetingTemplate3
        {...baseProps}
        flyerTemplate="MeetingTemplate3"
        headline="Open Enrollment"
        accentColor="#123456"
        headlineColor={false}
      />,
    );
    expect(meeting.container.querySelector('tspan[fill="#123456"]')).toBeNull();
    expect(
      meeting.container.querySelector('tspan[fill="#08091a"]'),
    ).toBeInTheDocument();
    meeting.unmount();

    const hub = render(
      <TopicalTemplate5
        {...baseProps}
        flyerTemplate="TopicalTemplate5"
        headline={"All Your Benefits.\nOne Place."}
        headlineColor={false}
      />,
    );
    expect(hub.container.querySelector('tspan[fill="#8cc3e6"]')).toBeNull();
    expect(
      hub.container.querySelector('tspan[fill="#ffffff"]'),
    ).toBeInTheDocument();
  });
});

describe("help-line badge", () => {
  it("lists only the templates whose footer can print it", () => {
    expect(FLYER_TEMPLATES_WITH_HELP_LINE).toEqual([
      "TopicalTemplate1",
      "TopicalTemplate2",
      "TopicalTemplate3",
      "TopicalTemplate4",
      "TopicalTemplate5",
      "MeetingTemplate1",
      "MeetingTemplate2",
      "MeetingTemplate3",
    ]);
  });

  it("offers Spanish in the dark footer only when asked", () => {
    const off = render(
      <MeetingTemplate2 {...baseProps} flyerTemplate="MeetingTemplate2" />,
    );
    expect(screen.queryByText("Ayuda en español")).not.toBeInTheDocument();
    off.unmount();

    render(
      <MeetingTemplate2
        {...baseProps}
        flyerTemplate="MeetingTemplate2"
        showHelpLine
      />,
    );
    expect(screen.getByText("Ayuda en español")).toBeInTheDocument();
  });

  it("adds the badge without switching the flyer's own copy", () => {
    const { container } = render(
      <TopicalTemplate1
        {...baseProps}
        flyerTemplate="TopicalTemplate1"
        showHelpLine
      />,
    );

    // English copy stays put; only the help badge is added.
    expect(container.textContent).toContain("Scan to explore");
    expect(container.textContent).toContain("Ayuda en español");
  });

  it("mirrors the offer on a Spanish flyer: Listen in English", () => {
    const { container } = render(
      <MeetingTemplate2
        {...baseProps}
        flyerTemplate="MeetingTemplate2"
        flyerLanguage="es"
        showHelpLine
      />,
    );

    expect(container.textContent).toContain("Listen in English");
    expect(container.textContent).not.toContain("Ayuda en español");
  });

  it("paints the offer as a bubble badge over a footer-sized capsule", () => {
    const { container } = render(
      <MeetingTemplate3
        {...baseProps}
        flyerTemplate="MeetingTemplate3"
        showHelpLine
      />,
    );

    const label = screen.getByText("Ayuda en español");
    const badge = label.parentElement as unknown as Element;
    // A gold capsule, a chat bubble, and the label — the three parts of the design.
    const rect = badge.querySelector("rect");
    const bubble = badge.querySelector("path");
    expect(rect).not.toBeNull();
    expect(rect).toHaveAttribute("fill", "#ce8c2b");
    expect(Number(rect!.getAttribute("height"))).toBeLessThan(30);
    expect(bubble).not.toBeNull();
    expect(container.querySelectorAll("g").length).toBeGreaterThan(0);
  });

  it("gives the help badge its own row below the scan copy when no contact line is printed", () => {
    const scan80 =
      "Scan to save your seat and explore all of the benefits available in your plan today!".slice(
        0,
        80,
      );
    const { container } = render(
      <TopicalTemplate1
        {...baseProps}
        flyerTemplate="TopicalTemplate1"
        contactPhone=""
        contactEmail=""
        flyerQrUrl="https://hub.example/rsvp"
        showQrLink={false}
        scanText={scan80}
        showHelpLine
      />,
    );

    const label = screen.getByText("Ayuda en español");
    const pill = label.parentElement!.querySelector("rect") as SVGRectElement;
    const pillY = Number(pill.getAttribute("y"));

    const scanLines = Array.from(
      container.querySelectorAll('[data-flyer-field="scanText"] text'),
    );
    const scanBottom = Math.max(
      ...scanLines.map((node) => {
        const y = Number(node.getAttribute("y"));
        const font = Number(node.getAttribute("font-size"));
        return y + font * 0.2;
      }),
    );

    // The badge sits below the scan copy instead of sharing its baseline.
    expect(pillY).toBeGreaterThanOrEqual(scanBottom);
    expect(Number(pill.getAttribute("height"))).toBe(22);
  });

  it("keeps an email-only contact line clear of the help badge", () => {
    const { container } = render(
      <TopicalTemplate1
        {...baseProps}
        flyerTemplate="TopicalTemplate1"
        contactPhone=""
        contactEmail="eddielacrosse2@gmail.com"
        flyerQrUrl="https://hub.example/rsvp"
        showHelpLine
      />,
    );

    const emailLine = container.querySelector(
      '[data-flyer-field="contactEmail"]',
    )!;
    const text = (emailLine.textContent ?? "").trim();
    const font = Number(emailLine.getAttribute("font-size"));
    const x = Number(emailLine.getAttribute("x"));
    // 0.58em per glyph is the QRFooter's conservative contact-width estimate.
    const estimatedRight = x + text.length * font * 0.58;

    const badge = screen.getByText("Ayuda en español").parentElement!;
    const pill = badge.querySelector("rect")!;
    const pillX = Number(pill.getAttribute("x"));

    expect(text).toContain("eddielacrosse2@gmail.com");
    expect(estimatedRight).toBeLessThanOrEqual(pillX);
  });

  it("prints the help badge, contact block and QR on the converted QRFooter footers", () => {
    const converted = [
      ["TopicalTemplate2", TopicalTemplate2],
      ["TopicalTemplate3", TopicalTemplate3],
      ["TopicalTemplate4", TopicalTemplate4],
      ["MeetingTemplate1", MeetingTemplate1],
    ] as const;
    for (const [template, Component] of converted) {
      const view = render(
        <Component
          {...baseProps}
          flyerTemplate={template}
          showHelpLine
          contactPhone="8777573263"
          contactEmail="advisor@example.com"
          flyerQrUrl="https://hub.example/rsvp"
        />,
      );
      expect(view.container.textContent, template).toContain("Ayuda en español");
      expect(view.container.textContent, template).toContain(
        "Questions? (877) 757-3263",
      );
      expect(view.container.textContent, template).toContain(
        "advisor@example.com",
      );
      expect(
        view.container.querySelector('image[href*="api.qrserver.com"]'),
        template,
      ).toBeInTheDocument();
      view.unmount();
    }
  });
});

describe("QR footer link visibility", () => {
  const templates = [
    ["TopicalTemplate1", TopicalTemplate1],
    ["TopicalTemplate2", TopicalTemplate2],
    ["TopicalTemplate3", TopicalTemplate3],
    ["TopicalTemplate4", TopicalTemplate4],
    ["TopicalTemplate5", TopicalTemplate5],
    ["MeetingTemplate1", MeetingTemplate1],
    ["MeetingTemplate2", MeetingTemplate2],
    ["MeetingTemplate3", MeetingTemplate3],
  ] as const;

  const contactY = (container: HTMLElement) => {
    const line = Array.from(container.querySelectorAll("text")).find((node) =>
      (node.textContent ?? "").includes("Questions?"),
    );
    return Number(line?.getAttribute("y") ?? NaN);
  };

  it.each(templates)(
    "hides the QR destination on %s while keeping the QR code scannable",
    (template, Component) => {
      const shown = render(
        <Component
          {...baseProps}
          flyerTemplate={template}
          flyerQrUrl="https://hub.example/rsvp"
        />,
      );
      expect(shown.container.textContent, template).toContain("hub.example/rsvp");
      shown.unmount();

      const hidden = render(
        <Component
          {...baseProps}
          flyerTemplate={template}
          flyerQrUrl="https://hub.example/rsvp"
          showQrLink={false}
        />,
      );
      expect(hidden.container.textContent, template).not.toContain(
        "hub.example/rsvp",
      );
      expect(
        hidden.container.querySelector('image[href*="api.qrserver.com"]'),
        template,
      ).toBeInTheDocument();
      hidden.unmount();
    },
  );

  it("closes the URL gap and drops the rule in the rich footer", () => {
    const shown = render(
      <TopicalTemplate1
        {...baseProps}
        flyerTemplate="TopicalTemplate1"
        flyerQrUrl="https://hub.example/rsvp"
      />,
    );
    const hidden = render(
      <TopicalTemplate1
        {...baseProps}
        flyerTemplate="TopicalTemplate1"
        flyerQrUrl="https://hub.example/rsvp"
        showQrLink={false}
      />,
    );

    expect(contactY(hidden.container)).toBeLessThan(contactY(shown.container));
    expect(
      shown.container.querySelectorAll('rect[width="42"][height="3"]').length,
    ).toBe(1);
    expect(
      hidden.container.querySelectorAll('rect[width="42"][height="3"]').length,
    ).toBe(0);
  });

  it("tightens a compact footer onto the scan copy without the URL", () => {
    const shown = render(
      <MeetingTemplate3
        {...baseProps}
        flyerTemplate="MeetingTemplate3"
        flyerQrUrl="https://hub.example/rsvp"
      />,
    );
    const hidden = render(
      <MeetingTemplate3
        {...baseProps}
        flyerTemplate="MeetingTemplate3"
        flyerQrUrl="https://hub.example/rsvp"
        showQrLink={false}
      />,
    );

    expect(hidden.container.textContent).toContain("Scan to save your seat.");
    expect(contactY(hidden.container)).toBeLessThan(contactY(shown.container));
  });

  it.each(templates)(
    "overrides the large QR footer scan text on %s",
    (template, Component) => {
      const { container } = render(
        <Component
          {...baseProps}
          flyerTemplate={template}
          flyerQrUrl="https://hub.example/rsvp"
          scanText="Tap to enroll"
        />,
      );
      expect(container.textContent, template).toContain("Tap to enroll");
    },
  );

  it("keeps the template's designed scan copy when no override is set", () => {
    const { container } = render(
      <MeetingTemplate3
        {...baseProps}
        flyerTemplate="MeetingTemplate3"
        flyerQrUrl="https://hub.example/rsvp"
      />,
    );
    expect(container.textContent).toContain("Scan to save your seat.");
  });

  it("drops the second scan line when custom scan text replaces the rich footer copy", () => {
    const { container } = render(
      <TopicalTemplate1
        {...baseProps}
        flyerTemplate="TopicalTemplate1"
        flyerQrUrl="https://hub.example/rsvp"
        scanText="Scan to save your seat"
      />,
    );
    expect(container.textContent).toContain("Scan to save your seat");
    expect(container.textContent).not.toContain("your Benefits Hub.");

    // The URL row follows the scan text closely instead of keeping the old
    // rich-layout gap that was reserved for the template's second line.
    const scan = Array.from(container.querySelectorAll("text")).find(
      (node) => node.textContent === "Scan to save your seat",
    )!;
    const url = Array.from(container.querySelectorAll("text")).find((node) =>
      (node.textContent ?? "").includes("hub.example/rsvp"),
    )!;
    expect(Number(url.getAttribute("y")) - Number(scan.getAttribute("y"))).toBeLessThan(45);
  });

  it("vertically centres the footer copy stack in the band", () => {
    const { container } = render(
      <MeetingTemplate3
        {...baseProps}
        flyerTemplate="MeetingTemplate3"
        flyerQrUrl="https://hub.example/rsvp"
        scanText="Scan to save your seat"
      />,
    );
    const scan = Array.from(container.querySelectorAll("text")).find(
      (node) => node.textContent === "Scan to save your seat",
    )!;
    const contact = Array.from(container.querySelectorAll("text")).find((node) =>
      (node.textContent ?? "").includes("Questions?"),
    )!;
    const scanFont = Number(scan.getAttribute("font-size"));
    const contactFont = Number(contact.getAttribute("font-size"));
    const top = Number(scan.getAttribute("y")) - scanFont * 0.8;
    const bottom = Number(contact.getAttribute("y")) + contactFont * 0.2;
    const bandCenter = (558 + 693) / 2;
    expect(Math.abs((top + bottom) / 2 - bandCenter)).toBeLessThan(2);
  });
});

describe("header logo band emphasis", () => {
  // The plan sponsor's mark leads the band; the advisor's extras sit smaller
  // beside it so the company brand is the one that reads first.
  it.each([
    ["TopicalTemplate1", TopicalTemplate1],
    ["MeetingTemplate2", MeetingTemplate2],
    ["MeetingTemplate3", MeetingTemplate3],
  ] as const)("sizes the company logo above the extras on %s", (template, Component) => {
    const { container } = render(
      <Component
        {...baseProps}
        flyerTemplate={template}
        planLogo="https://cdn.example/company.png"
        additionalLogos={[
          "https://cdn.example/one.png",
          "https://cdn.example/two.png",
          "https://cdn.example/three.png",
        ]}
      />,
    );

    const company = container.querySelector(
      'image[href="https://cdn.example/company.png"]',
    )!;
    const extra = container.querySelector('image[href="https://cdn.example/one.png"]')!;
    expect(Number(company.getAttribute("width"))).toBeGreaterThan(
      Number(extra.getAttribute("width")),
    );
    expect(Number(company.getAttribute("height"))).toBeGreaterThan(
      Number(extra.getAttribute("height")),
    );
  });
});

describe("flyer template shared helpers", () => {
  it("returns short text untouched and truncates long text with an ellipsis", () => {
    expect(truncateText("Short", 10)).toBe("Short");
    expect(truncateText("Hello world", 8)).toBe("Hello...");
    expect(truncateText("Hello world", 5)).toBe("He...");
  });

  it("lightens and darkens hex colors while clamping channels", () => {
    expect(adjustColor("#000000", 20)).toBe("#141414");
    expect(adjustColor("#ffffff", -20)).toBe("#ebebeb");
    expect(adjustColor("#ffffff", 50)).toBe("#ffffff");
    expect(adjustColor("#000000", -50)).toBe("#000000");
    expect(adjustColor("#23919c", 0)).toBe("#23919c");
  });

  it("declares per-template copy limits", () => {
    expect(FLYER_TEMPLATE_CHAR_LIMITS.TopicalTemplate1).toEqual({
      headline: 30,
      subtitle: 30,
      body: 125,
      disclaimer: 425,
    });
    // The Benefits Hub template shares TopicalTemplate1's 125-character body.
    expect(FLYER_TEMPLATE_CHAR_LIMITS.TopicalTemplate5).toEqual({ body: 125 });
    // Every meeting flyer caps each field so the editor can show counters.
    for (const id of [
      "MeetingTemplate1",
      "MeetingTemplate2",
      "MeetingTemplate3",
    ] as const) {
      const limits = FLYER_TEMPLATE_CHAR_LIMITS[id];
      expect(limits).toBeTruthy();
      for (const key of ["headline", "subtitle", "body", "disclaimer"] as const) {
        expect(typeof limits?.[key]).toBe("number");
      }
    }
  });

  it("declares the benefits category for every template", () => {
    expect(FLYER_TEMPLATE_BENEFITS_CATEGORY).toEqual({
      TopicalTemplate2: "Retirement",
      TopicalTemplate3: "Retirement",
      TopicalTemplate4: "Retirement",
      TopicalTemplate5: "Retirement",
      TopicalTemplate1: "Retirement",
      MeetingTemplate1: "Retirement",
      MeetingTemplate2: "Retirement",
      MeetingTemplate3: "Retirement",
    });
  });

  it("counts flyer copy without its formatting markers", () => {
    expect(flyerTextLength("")).toBe(0);
    expect(flyerTextLength("**Bold**")).toBe(4);
    expect(flyerTextLength("_Italic_")).toBe(6);
    expect(flyerTextLength("{#ff0000}Red{/}")).toBe(3);
    // A bullet's dash AND its trailing space are markers, and line breaks are
    // structure — splitting a line into bullets never eats into the limit.
    expect(flyerTextLength("- Item")).toBe(4);
    expect(flyerTextLength("One\n- Two")).toBe(6);
    expect(flyerTextLength("A\nB")).toBe(2);
    expect(flyerTextLength("Plain")).toBe(5);
  });

  it("does not charge the limit for bulletizing or splitting a paragraph", () => {
    const body =
      "Explore your benefits, discover helpful resources, and access plan documents and important contacts whenever you need them.";
    const bulletized = `- ${body}`;
    const split = `- Explore your benefits,\n- discover helpful resources, and access plan documents and important contacts whenever you need them.`;
    expect(flyerTextLength(bulletized)).toBe(flyerTextLength(body));
    // Splitting on a word boundary turns the separating space into the line
    // break, so the split copy can only ever be shorter than the original.
    expect(flyerTextLength(split)).toBe(flyerTextLength(body) - 1);
  });

  it("clamps flyer copy without breaking its formatting markers", () => {
    expect(clampFlyerText("abcdef", 20)).toBe("abcdef");
    expect(clampFlyerText("abcdef", 3)).toBe("abc");
    expect(clampFlyerText("**abcdef**", 3)).toBe("**abc**");
    expect(clampFlyerText("_abcdef_", 3)).toBe("_abc_");
    expect(clampFlyerText("{#ff0000}abcd{/}", 2)).toBe("{#ff0000}ab{/}");
    expect(clampFlyerText("- abcdef", 3)).toBe("- abc");
  });

  it("toggles bold/italic markers around the selection", () => {
    // Wrapping a selection marks the text and keeps it selected inside them.
    expect(toggleFlyerMarker("Hello world", 6, 11, "**")).toEqual({
      value: "Hello **world**",
      start: 8,
      end: 13,
    });
    // Toggling again unwraps it.
    expect(toggleFlyerMarker("Hello **world**", 8, 13, "**")).toEqual({
      value: "Hello world",
      start: 6,
      end: 11,
    });
    // A collapsed caret parks itself between the markers.
    expect(toggleFlyerMarker("Hi", 2, 2, "_")).toEqual({
      value: "Hi__",
      start: 3,
      end: 3,
    });
    expect(toggleFlyerMarker("Hi", 2, 2, "**")).toEqual({
      value: "Hi****",
      start: 4,
      end: 4,
    });
  });

  it("toggles a bullet on every line the selection touches", () => {
    expect(toggleFlyerBullets("One\nTwo", 0, 7)).toEqual({
      value: "- One\n- Two",
      start: 0,
      end: 11,
    });
    expect(toggleFlyerBullets("- One\n- Two", 0, 11)).toEqual({
      value: "One\nTwo",
      start: 0,
      end: 7,
    });
  });

  it("declares the templates whose header band takes extra logos", () => {
    // These render `AdditionalLogo` beside the plan sponsor's mark, so the
    // editor can offer the "Additional header logos" section for them.
    expect(FLYER_TEMPLATES_WITH_HEADER_LOGOS).toEqual([
      "TopicalTemplate1",
      "TopicalTemplate5",
      "MeetingTemplate2",
      "MeetingTemplate3",
    ]);
  });

  it("detects user bullet markers only for dash-prefixed lines", () => {
    expect(hasUserBullets("")).toBe(false);
    expect(hasUserBullets("Plain body")).toBe(false);
    expect(hasUserBullets("* star bullet")).toBe(false);
    expect(hasUserBullets("First line\n  - nested bullet")).toBe(true);
  });

  it("parses body text into text, bullet, and blank segments", () => {
    expect(parseBodySegments("")).toEqual([]);
    expect(parseBodySegments("Intro\n\n- First\n  - Second")).toEqual<BodyPart[]>([
      { kind: "text", text: "Intro" },
      { kind: "text", text: "" },
      { kind: "bullet", text: "First" },
      { kind: "bullet", text: "Second" },
    ]);
  });

  it("wraps a single line at the requested width", () => {
    expect(wrapSingleLine("one two three four", 9)).toEqual(["one two", "three", "four"]);
    expect(wrapSingleLine("short", 20)).toEqual(["short"]);
    expect(wrapSingleLine("", 20)).toEqual([""]);
  });

  it("returns plain text as a single node", () => {
    const { html, content } = renderFormatted("Plain headline");

    expect(content).toBe("Plain headline");
    expect(html).toBe("Plain headline");
  });

  it("renders italic markers as an italic tspan", () => {
    expect(renderFormatted("Try _this_ today")).toEqual({
      html: 'Try <tspan font-style="italic">this</tspan> today',
      content: "Try this today",
    });
  });

  it("renders bold markers as a bold tspan", () => {
    const { html, content } = renderFormatted("Save **more** today");

    expect(content).toBe("Save more today");
    expect(html).toContain('font-weight="bold"');
    expect(html).toContain("more");
  });

  it("renders color markers as a filled tspan", () => {
    const { html, content } = renderFormatted("Get {#ffcb0a}gold{/} now");

    expect(content).toBe("Get gold now");
    expect(html).toContain('fill="#ffcb0a"');
    expect(html).toContain("gold");
  });

  it("renders bullet parts with a marker and indented continuation lines", () => {
    const { container } = render(
      <svg>
        {renderBodyParts(
          [
            { kind: "text", text: "Intro" },
            { kind: "bullet", text: "A long bullet line that needs wrapping" },
            { kind: "text", text: "" },
          ],
          {
            x: 10,
            startY: 20,
            lineHeight: 10,
            maxChars: 20,
            bulletColor: "#cc0000",
            maxLines: 6,
          },
        )}
      </svg>,
    );

    const markers = container.querySelectorAll("polygon");
    expect(markers).toHaveLength(1);
    expect(markers[0].getAttribute("fill")).toBe("#cc0000");
    expect(container.textContent).toContain("Intro");
    expect(container.textContent).toContain("A long bullet line");
  });

  it("stops rendering body parts at the max line count", () => {
    const parts: BodyPart[] = Array.from({ length: 10 }, (_, i) => ({
      kind: "text",
      text: `Line ${i}`,
    }));
    const { container } = render(
      <svg>
        {renderBodyParts(parts, {
          x: 0,
          startY: 0,
          lineHeight: 10,
          maxChars: 40,
          maxLines: 3,
        })}
      </svg>,
    );

    expect(container.querySelectorAll("text")).toHaveLength(3);
    expect(container.textContent).not.toContain("Line 3");
  });
});

describe("TemplateThumbnail", () => {
  it.each([
    "TopicalTemplate1",
    "TopicalTemplate2",
    "TopicalTemplate3",
    "TopicalTemplate4",
    "MeetingTemplate1",
    "MeetingTemplate2",
    "MeetingTemplate3",
  ])("renders an SVG thumbnail for %s", (id) => {
    const { container } = render(<TemplateThumbnail id={id} bgColor="#23919c" />);

    expect(container.querySelector("svg")).toBeInTheDocument();
    expect(container.querySelector("svg")?.getAttribute("viewBox")).toBe("0 0 60 80");
  });

  it("returns nothing for an unknown template", () => {
    const { container } = render(<TemplateThumbnail id="Unknown" bgColor="#23919c" />);

    expect(container).toBeEmptyDOMElement();
  });
});

describe("FlyerPreview router", () => {
  it.each([
    ["TopicalTemplate1", TopicalTemplate1],
    ["TopicalTemplate2", TopicalTemplate2],
    ["TopicalTemplate3", TopicalTemplate3],
    ["TopicalTemplate4", TopicalTemplate4],
    ["MeetingTemplate1", MeetingTemplate1],
    ["MeetingTemplate2", MeetingTemplate2],
    ["MeetingTemplate3", MeetingTemplate3],
  ] as const)("routes %s to its template", (template, Component) => {
    const { container, unmount } = render(
      <FlyerPreview {...baseProps} flyerTemplate={template} />,
    );
    const routed = container.innerHTML;
    unmount();

    const { container: direct } = render(
      <Component {...baseProps} flyerTemplate={template} />,
    );

    expect(direct.innerHTML).toBe(routed);
  });

  it("falls back to the first topical template for an unknown id", () => {
    const { container, unmount } = render(
      <FlyerPreview {...baseProps} flyerTemplate={"Unknown" as any} />,
    );
    const routed = container.innerHTML;
    unmount();

    const { container: direct } = render(
      <TopicalTemplate1 {...baseProps} flyerTemplate={"Unknown" as any} />,
    );

    expect(direct.innerHTML).toBe(routed);
  });
});

describe("TopicalTemplate2", () => {
  it("uppercases and truncates the headline", () => {
    render(<TopicalTemplate2 {...baseProps} headline="Retirement Planning" />);

    expect(screen.getByText("RETIREM...")).toBeInTheDocument();
  });

  it("renders the default body copy when no body is provided", () => {
    const { container } = render(<TopicalTemplate2 {...baseProps} body="" />);

    expect(container.textContent).toContain("Retirement Savings");
    expect(container.textContent).toContain("From Your Former Employer");
  });

  it("renders a custom flyer image instead of the default piggy bank", () => {
    const { container } = render(
      <TopicalTemplate2 {...baseProps} flyerImage="https://cdn.example/photo.png" />,
    );

    expect(
      container.querySelector('image[href="https://cdn.example/photo.png"]'),
    ).toBeInTheDocument();
  });

  it("renders bullet polygons and bullet text for user bullets", () => {
    const { container } = render(
      <TopicalTemplate2 {...baseProps} body={"Intro\n- First benefit\n- Second benefit"} />,
    );

    expect(container.querySelectorAll("polygon")).toHaveLength(2);
    expect(container.textContent).toContain("First benefit");
    expect(container.textContent).toContain("Second benefit");
  });

  it("renders an inline QR data URL when provided", () => {
    const { container } = render(
      <TopicalTemplate2 {...baseProps} flyerQrDataUrl="data:image/png;base64,AAA" />,
    );

    expect(
      container.querySelector('image[href="data:image/png;base64,AAA"]'),
    ).toBeInTheDocument();
  });

  it("falls back to the QR service when only a destination URL exists", () => {
    const { container } = render(
      <TopicalTemplate2 {...baseProps} flyerQrUrl="https://hub.example/x?a=1" />,
    );

    const qr = container.querySelector('image[href*="api.qrserver.com"]');
    expect(qr).toBeInTheDocument();
    expect(qr?.getAttribute("href")).toContain(
      encodeURIComponent("https://hub.example/x?a=1"),
    );
  });

  it("renders a dashed placeholder when no QR data exists", () => {
    const { container } = render(<TopicalTemplate2 {...baseProps} />);

    const placeholder = container.querySelector('rect[stroke-dasharray="4,4"]');
    expect(placeholder).toBeInTheDocument();
  });

  it("keeps the plan logo in the hero and prints no extra footer logo", () => {
    const { container } = render(
      <TopicalTemplate2
        {...baseProps}
        planLogo="https://cdn.example/plan.png"
        organizationLogo="https://cdn.example/org.png"
      />,
    );

    const plan = container.querySelector('image[href="https://cdn.example/plan.png"]');
    expect(plan).toBeInTheDocument();
    expect(plan?.getAttribute("width")).toBe("157");
    // QRFooter has no logo slot; the sponsor mark lives only in the hero.
    expect(
      container.querySelector('image[href="https://cdn.example/org.png"]'),
    ).not.toBeInTheDocument();
  });

  it("uses the Spanish footer labels when the flyer language is es", () => {
    const { container } = render(
      <TopicalTemplate2 {...baseProps} flyerLanguage="es" />,
    );

    expect(container.textContent).toContain("Escanee este código QR");
    expect(container.textContent).toContain("y programe una consulta.");
  });

  it("renders the provided disclaimer text", () => {
    const { container } = render(
      <TopicalTemplate2 {...baseProps} disclaimerText="Custom disclosure line" />,
    );

    expect(container.textContent).toContain("Custom disclosure line");
  });
});

describe("TopicalTemplate1", () => {
  it("renders the default editorial hero photo when no custom image is set", () => {
    const { container } = render(
      <TopicalTemplate1 {...baseProps} flyerTemplate="TopicalTemplate1" />,
    );

    expect(
      container.querySelector(
        'image[href="/create-flyer-images/topical/template_05/hero.jpg"]',
      ),
    ).toBeInTheDocument();
  });

  it("prints a line that starts with a dash as a bullet point", () => {
    const { container } = render(
      <TopicalTemplate1
        {...baseProps}
        flyerTemplate="TopicalTemplate1"
        body={"- First tip\n- Second tip"}
      />,
    );

    expect(container.textContent).toContain("\u2022 First tip");
    expect(container.textContent).toContain("\u2022 Second tip");
    expect(container.textContent).not.toContain("- First tip");
  });

  it("only shows the header divider once additional logos are supplied", () => {
    const { container, unmount } = render(
      <TopicalTemplate1 {...baseProps} flyerTemplate="TopicalTemplate1" />,
    );
    expect(container.querySelector('line[x1="230"]')).not.toBeInTheDocument();
    unmount();

    const { container: withLogos } = render(
      <TopicalTemplate1
        {...baseProps}
        flyerTemplate="TopicalTemplate1"
        additionalLogos={["https://cdn.example/a.png", "https://cdn.example/b.png"]}
      />,
    );
    expect(withLogos.querySelector('line[x1="230"]')).toBeInTheDocument();
    expect(
      withLogos.querySelector('image[href="https://cdn.example/a.png"]'),
    ).toBeInTheDocument();
  });

  it("keeps the headline's full size when it fits the text column", () => {
    const { container } = render(
      <TopicalTemplate1 {...baseProps} flyerTemplate="TopicalTemplate1" />,
    );

    const line = container.querySelector("text[data-headline-fit]");
    expect(Number(line!.getAttribute("data-headline-fit"))).toBe(54);
  });

  it("shrinks a long headline so it never reaches the hero photograph", () => {
    const { container } = render(
      <TopicalTemplate1
        {...baseProps}
        flyerTemplate="TopicalTemplate1"
        headline="All of your benefits in one place"
      />,
    );

    const lines = Array.from(
      container.querySelectorAll("text[data-headline-fit]"),
    );
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      const font = Number(line.getAttribute("fontSize"));
      expect(font).toBeLessThan(54);
      // The text column has to end before the hero's left edge (x=350).
      const estimatedWidth = (line.textContent || "").length * font * 0.55;
      expect(68 + estimatedWidth).toBeLessThanOrEqual(350);
    }
  });

  it("keeps the gold QR URL, and only moves it off a gold band", () => {
    const urlLabel = (container: Element) =>
      Array.from(container.querySelectorAll("text")).find((node) =>
        (node.textContent || "").includes("hub.example"),
      );

    // Default dark band: gold reads, so the label stays gold.
    const plain = render(
      <TopicalTemplate1
        {...baseProps}
        flyerTemplate="TopicalTemplate1"
        flyerQrUrl="https://hub.example/benefits"
      />,
    );
    expect(urlLabel(plain.container)).toHaveAttribute("fill", "#ce8c2b");
    plain.unmount();

    // A gold flyer theme swallows a gold label, so it deepens just enough.
    const gold = render(
      <TopicalTemplate1
        {...baseProps}
        bgColor="#ce8c2b"
        flyerTemplate="TopicalTemplate1"
        flyerQrUrl="https://hub.example/benefits"
      />,
    );
    const fill = urlLabel(gold.container)!.getAttribute("fill")!;
    expect(fill).not.toBe("#ce8c2b");
    expect(contrastRatio(fill, "#ce8c2b")).toBeGreaterThanOrEqual(3);
  });

  it("renders the dark footer scan copy and QR placeholder", () => {
    const { container } = render(
      <TopicalTemplate1
        {...baseProps}
        flyerTemplate="TopicalTemplate1"
        flyerQrUrl="https://hub.example/benefits"
      />,
    );

    expect(container.textContent).toContain("Scan to explore");
    expect(container.textContent).toContain("your Benefits Hub.");
    expect(
      container.querySelector('image[href*="api.qrserver.com"]'),
    ).toBeInTheDocument();
  });

  it("composes the footer contact block from a phone, an email, both, or neither", () => {
    // Default: no props, the template's own number.
    const defaults = render(
      <TopicalTemplate1 {...baseProps} flyerTemplate="TopicalTemplate1" />,
    );
    expect(defaults.container.textContent).toContain("Questions? 877-757-3263");
    defaults.unmount();

    // Phone only.
    const phoneOnly = render(
      <TopicalTemplate1
        {...baseProps}
        flyerTemplate="TopicalTemplate1"
        contactPhone="8777573263"
      />,
    );
    expect(phoneOnly.container.textContent).toContain("Questions? (877) 757-3263");
    phoneOnly.unmount();

    // Email only — no phone anywhere.
    const emailOnly = render(
      <TopicalTemplate1
        {...baseProps}
        flyerTemplate="TopicalTemplate1"
        contactPhone=""
        contactEmail="advisor@example.com"
      />,
    );
    expect(emailOnly.container.textContent).toContain(
      "Questions? advisor@example.com",
    );
    expect(emailOnly.container.textContent).not.toContain("877");
    emailOnly.unmount();

    // Both: the phone on the "Questions?" line, the email on its own line.
    const both = render(
      <TopicalTemplate1
        {...baseProps}
        flyerTemplate="TopicalTemplate1"
        contactPhone="8777573263"
        contactEmail="advisor@example.com"
      />,
    );
    const lines = Array.from(both.container.querySelectorAll("text")).map(
      (node) => node.textContent,
    );
    expect(lines).toContain("Questions? (877) 757-3263");
    expect(lines).toContain("advisor@example.com");
    both.unmount();

    // Neither: the contact line disappears completely.
    const empty = render(
      <TopicalTemplate1
        {...baseProps}
        flyerTemplate="TopicalTemplate1"
        contactPhone=""
        contactEmail=""
      />,
    );
    expect(empty.container.textContent).not.toContain("Questions?");
    expect(empty.container.textContent).not.toContain("877");
    empty.unmount();

    // A very long email shrinks and then ellipsizes so it never runs into the
    // help-line badge or leaves the footer band.
    const longEmail = "very.long.contact.address.for.brand.new.england@example-organization.com";
    const long = render(
      <TopicalTemplate1
        {...baseProps}
        flyerTemplate="TopicalTemplate1"
        contactPhone=""
        contactEmail={longEmail}
        showHelpLine
      />,
    );
    const longLine = Array.from(long.container.querySelectorAll("text")).find(
      (node) => (node.textContent ?? "").includes("Questions?"),
    );
    expect(longLine?.textContent).not.toContain(longEmail);
    expect(longLine?.textContent).toContain("...");
    expect(Number(longLine?.getAttribute("font-size"))).toBeLessThanOrEqual(13);
  });
});

describe("MeetingTemplate2", () => {
  it("renders the default hero photo, date badge, and hero headline", () => {
    const { container } = render(
      <MeetingTemplate2
        {...baseProps}
        flyerTemplate="MeetingTemplate2"
        headline="Open Enrollment"
        startDate="2026-11-17"
        meetingTime="10:00"
        meetingLocation="Main Conference Room"
        meetingType="Open Enrollment Meeting"
      />,
    );

    expect(
      container.querySelector(
        'image[href="/create-flyer-images/meeting/template_05/hero.jpg"]',
      ),
    ).toBeInTheDocument();
    // The headline prints exactly as typed — the template adds no prefix.
    expect(container.textContent).toContain("Open Enrollment");
    expect(container.textContent).not.toContain("Join Us for");
    expect(container.textContent).toContain("NOV");
    expect(container.textContent).toContain("17");
    expect(container.textContent).toContain("TUESDAY");
    expect(container.textContent).toContain("OPEN ENROLLMENT MEETING");
    expect(container.textContent).toContain("10:00 AM");
    expect(container.textContent).toContain("Main Conference Room");
  });

  it("darkens the hero gradient so the headline stays legible on any photo", () => {
    const { container } = render(
      <MeetingTemplate2
        {...baseProps}
        flyerTemplate="MeetingTemplate2"
        headline="Open Enrollment"
      />,
    );

    const overlay = Array.from(
      container.querySelectorAll('linearGradient[id^="m2-overlay"] stop'),
    ).map((stop) => Number(stop.getAttribute("stop-opacity")));
    // The old band faded to fully transparent (0.6 → 0.14 → 0); the left side
    // now stays dark enough to hold white type over a bright photograph while
    // the right side still lets the photo show through.
    expect(overlay).toHaveLength(3);
    expect(overlay[0]).toBeGreaterThanOrEqual(0.85);
    expect(overlay[1]).toBeGreaterThanOrEqual(0.6);
    expect(overlay[2]).toBeGreaterThanOrEqual(0.3);
    expect(overlay[2]).toBeLessThan(0.5);

    const shade = Array.from(
      container.querySelectorAll('linearGradient[id^="m2-shade"] stop'),
    ).map((stop) => Number(stop.getAttribute("stop-opacity")));
    // A second, bottom-left shade deepens the corner the headline starts from
    // and eases off toward the top-right.
    expect(shade).toHaveLength(3);
    expect(shade[0]).toBeGreaterThanOrEqual(0.5);
    expect(shade[0]).toBeGreaterThan(shade[shade.length - 1]);
    const shadeGradient = container.querySelector(
      'linearGradient[id^="m2-shade"]',
    );
    expect(shadeGradient).toHaveAttribute("x1", "0");
    expect(shadeGradient).toHaveAttribute("y1", "1");
    expect(shadeGradient).toHaveAttribute("x2", "1");
    expect(shadeGradient).toHaveAttribute("y2", "0");
    expect(
      container.querySelector('rect[fill^="url(#m2-shade"]'),
    ).toBeInTheDocument();
  });

  it("renders the shared dark QR footer with the save-your-seat copy", () => {
    const { container } = render(
      <MeetingTemplate2
        {...baseProps}
        flyerTemplate="MeetingTemplate2"
        flyerQrUrl="https://hub.example/rsvp"
      />,
    );

    expect(container.textContent).toContain("Scan to save your seat.");
    // Same footer treatment as MeetingTemplate3: the QR destination is named in
    // the accent colour, with no Spanish help pill.
    expect(container.textContent).toContain("hub.example/rsvp");
    expect(container.textContent).not.toContain("Ayuda en español");
    expect(
      container.querySelector('image[href*="api.qrserver.com"]'),
    ).toBeInTheDocument();
  });

  it("renders session cards when multiple meetings are selected", () => {
    const { container } = render(
      <MeetingTemplate2
        {...baseProps}
        flyerTemplate="MeetingTemplate2"
        headline="Open Enrollment"
        body="Body copy that should be hidden for a multi-session flyer"
        meetingSessions={[
          { id: "a", time: "10:00 AM", location: "Main Conference Room" },
          { id: "b", time: "2:00 PM", location: "East Wing" },
        ]}
      />,
    );

    expect(container.textContent).toContain("2 SESSIONS \u2014 PICK ONE");
    expect(container.textContent).toContain("10:00 AM");
    expect(container.textContent).toContain("East Wing");
    expect(container.textContent).toContain("SESSION 1");
    expect(container.textContent).toContain("SESSION 2");
    // The long-form body is replaced by the session grid.
    expect(container.textContent).not.toContain("Body copy that should be hidden");
  });

  it("prints an in-person session's whole address on its card", () => {
    const address = "24108 Manistee Lane, Florence, KY 41042";
    const { container } = render(
      <MeetingTemplate2
        {...baseProps}
        flyerTemplate="MeetingTemplate2"
        headline="Open Enrollment"
        meetingSessions={[
          { id: "a", time: "9:00 AM", location: address },
          { id: "b", time: "10:00 AM", location: "East Wing" },
          { id: "c", time: "11:00 AM", location: "East Wing" },
          { id: "d", time: "12:00 PM", location: "East Wing" },
        ]}
      />,
    );

    // Four cards on one row leave ~105px of copy per card, so the venue wraps
    // onto a second line rather than being ellipsized at 26 characters — the
    // address is the reason the room is findable.
    const printed = Array.from(container.querySelectorAll("text"))
      .map((el) => (el.textContent ?? "").trim())
      .filter(Boolean)
      .join(" ")
      .replace(/\s+/g, " ");
    expect(printed).toContain(address);
  });

  it("dresses the date badge in the flyer theme", () => {
    // Dark: the badge is the theme surface, with white date ink.
    const dark = render(
      <MeetingTemplate2
        {...baseProps}
        flyerTemplate="MeetingTemplate2"
        startDate="2026-11-18"
      />,
    );
    expect(
      dark.container.querySelector('rect[x="452"][fill="#111111"]'),
    ).not.toBeNull();
    const darkBadge =
      dark.container.querySelector('rect[x="452"]')!.parentElement!;
    expect(darkBadge.querySelector('text[fill="#ffffff"]')).not.toBeNull();
    dark.unmount();

    // Light: the same plate in the light surface, with navy date ink.
    const light = render(
      <MeetingTemplate2
        {...baseProps}
        bgColor="#f3f3f3"
        flyerTemplate="MeetingTemplate2"
        startDate="2026-11-18"
      />,
    );
    expect(
      light.container.querySelector('rect[x="452"][fill="#f3f3f3"]'),
    ).not.toBeNull();
    const lightBadge =
      light.container.querySelector('rect[x="452"]')!.parentElement!;
    expect(lightBadge.querySelector('text[fill="#0b1733"]')).not.toBeNull();
  });

  it("colours the session label and date with the flyer theme", () => {
    const sessions = [
      { id: "a", date: "2026-11-18", time: "10:00 AM", location: "Main" },
      { id: "b", date: "2026-11-19", time: "2:00 PM", location: "East" },
    ];

    // Dark theme: the cards follow the surface colour.
    const dark = render(
      <MeetingTemplate2
        {...baseProps}
        flyerTemplate="MeetingTemplate2"
        headline="Open Enrollment"
        meetingSessions={sessions}
      />,
    );
    expect(dark.container.querySelector('rect[stroke="#111111"]')).not.toBeNull();
    const darkLabels = Array.from(
      dark.container.querySelectorAll('text[fill="#111111"]'),
    ).map((node) => node.textContent ?? "");
    expect(darkLabels.some((text) => text.startsWith("SESSION"))).toBe(true);
    // The date line ("WED \u00b7 NOV 18") follows it too.
    expect(darkLabels.some((text) => text.includes("\u00b7"))).toBe(true);
    dark.unmount();

    // Brand theme: the cards take the accent the theme supplies.
    const branded = render(
      <MeetingTemplate2
        {...baseProps}
        flyerTemplate="MeetingTemplate2"
        headline="Open Enrollment"
        accentColor="#123456"
        meetingSessions={sessions}
      />,
    );
    expect(
      branded.container.querySelector('rect[stroke="#123456"]'),
    ).not.toBeNull();
  });

  it("lightens a dark headline accent so it reads on the hero scrim", () => {
    // The default Dark theme (#111111) deepens to this scrim.
    const scrim = "#0b0b0b";
    const scrimStop = (container: Element) =>
      container.querySelector('stop[offset="0%"]') as SVGStopElement;

    for (const accent of ["#1a0ea4", "#0b57cf"]) {
      const view = render(
        <MeetingTemplate2
          {...baseProps}
          flyerTemplate="MeetingTemplate2"
          accentColor={accent}
        />,
      );
      const ink = readableAccent(accent, scrim);

      // The brand colour is tinted, never drawn raw on the photo…
      expect(ink).not.toBe(accent);
      // …and clears the large-type contrast floor against the scrim.
      expect(contrastRatio(ink, scrim)).toBeGreaterThanOrEqual(4.5);
      // The accent is a tspan inside the hero headline's text run.
      expect(view.container.querySelector(`tspan[fill="${ink}"]`)).not.toBeNull();
      // The scrim itself stays dark, so the white "Join Us for" line holds.
      expect(scrimStop(view.container)).toHaveAttribute("stop-color", scrim);
      view.unmount();
    }

    // A gold accent already passes, so it is drawn untouched.
    const gold = render(
      <MeetingTemplate2 {...baseProps} flyerTemplate="MeetingTemplate2" />,
    );
    expect(
      gold.container.querySelector('text[fill="#bb995a"]'),
    ).not.toBeNull();
  });

  it("paints the benefit category with the flyer theme", () => {
    // Single-meeting layout: the category leads the location row.
    const single = render(
      <MeetingTemplate2
        {...baseProps}
        flyerTemplate="MeetingTemplate2"
        benefitsCategory="Group Life"
        accentColor="#123456"
      />,
    );
    const singleLabels = Array.from(
      single.container.querySelectorAll('tspan[fill="#123456"]'),
    ).map((node) => node.textContent ?? "");
    expect(singleLabels.some((text) => text.includes("GROUP LIFE"))).toBe(true);
    single.unmount();

    // Session cards carry each meeting's own category in the same colour.
    const cards = render(
      <MeetingTemplate2
        {...baseProps}
        flyerTemplate="MeetingTemplate2"
        accentColor="#123456"
        meetingSessions={[
          { id: "a", time: "10:00 AM", location: "Main", category: "Group Health" },
          { id: "b", time: "2:00 PM", location: "East", category: "Group Life" },
        ]}
      />,
    );
    // The card's category is its own text row now (no longer a tspan sharing
    // the location line), so match the text elements carrying the accent.
    const cardLabels = Array.from(
      cards.container.querySelectorAll('text[fill="#123456"]'),
    ).map((node) => node.textContent ?? "");
    expect(cardLabels.some((text) => text.includes("GROUP HEALTH"))).toBe(true);
    expect(cardLabels.some((text) => text.includes("GROUP LIFE"))).toBe(true);
  });

  it("shrinks a long weekday so it clears the badge edges", () => {
    const { container } = render(
      <MeetingTemplate2
        {...baseProps}
        flyerTemplate="MeetingTemplate2"
        startDate="2026-11-18"
        meetingSessions={[{ id: "a", date: "2026-11-18", time: "10:00 AM" }]}
      />,
    );

    const weekday = Array.from(container.querySelectorAll("text")).find(
      (el) => (el.textContent ?? "").trim() === "WEDNESDAY",
    );
    expect(weekday).toBeTruthy();
    expect(weekday?.getAttribute("font-size")).toBe("13");
  });

  it("stacks each meeting's date in the badge and on its session card", () => {
    const { container } = render(
      <MeetingTemplate2
        {...baseProps}
        flyerTemplate="MeetingTemplate2"
        startDate="2027-05-10"
        meetingSessions={[
          { id: "a", time: "10:00 AM", location: "Main Conference Room", date: "2027-05-10" },
          { id: "b", time: "2:00 PM", location: "East Wing", date: "2027-05-11" },
        ]}
      />,
    );

    const text = container.textContent ?? "";
    // Two distinct dates are stacked in the gold badge…
    expect(text).toContain("MON");
    expect(text).toContain("TUE");
    // …and each session card names its own date.
    expect(text).toContain("MON \u00b7 MAY 10");
    expect(text).toContain("TUE \u00b7 MAY 11");
  });

  it("uses the added logos for the header band and labels each card", () => {
    const { container } = render(
      <MeetingTemplate2
        {...baseProps}
        flyerTemplate="MeetingTemplate2"
        planLogo="https://cdn.example/plan.png"
        organizationLogo="https://cdn.example/advisor.png"
        additionalLogos={["https://cdn.example/carrier.png"]}
        meetingSessions={[
          { id: "a", category: "Retirement" },
          { id: "b", category: "Group Health" },
          { id: "c", category: "Group Life" },
        ]}
      />,
    );

    expect(
      container.querySelector('image[href="https://cdn.example/plan.png"]'),
    ).toBeInTheDocument();
    // The band starts blank — the organization's own mark is not seeded in as
    // a lone "additional" logo; only what the advisor adds beside it prints.
    expect(
      container.querySelector('image[href="https://cdn.example/advisor.png"]'),
    ).not.toBeInTheDocument();
    expect(
      container.querySelector('image[href="https://cdn.example/carrier.png"]'),
    ).toBeInTheDocument();
    // Each card carries its own benefit label; the chip row is hidden.
    expect(container.textContent).toContain("RETIREMENT");
    expect(container.textContent).toContain("GROUP HEALTH");
    expect(container.textContent).toContain("GROUP LIFE");
  });

  it("shows only the benefit categories tied to the selected meetings", () => {
    const { container } = render(
      <MeetingTemplate2
        {...baseProps}
        flyerTemplate="MeetingTemplate2"
        benefitsCategory="Group Life"
        meetingSessions={[
          { id: "a", time: "10:00 AM", location: "Main", date: "2027-05-10", category: "Retirement" },
          { id: "b", time: "2:00 PM", location: "East", date: "2027-05-11", category: "Group Health" },
        ]}
      />,
    );

    expect(container.textContent).toContain("RETIREMENT");
    expect(container.textContent).toContain("GROUP HEALTH");
    // The flyer's own category is only a fallback; the sessions decide.
    expect(container.textContent).not.toContain("GROUP LIFE");
    // The category and the location are separate rows: the category label sits
    // on its own line, with the location/platform on the line below it.
    const rows = Array.from(container.querySelectorAll("text"));
    const categoryRow = rows.find(
      (el) => (el.textContent ?? "").trim() === "GROUP HEALTH",
    );
    const locationRow = rows.find(
      (el) => (el.textContent ?? "").trim() === "East",
    );
    expect(categoryRow).toBeTruthy();
    expect(locationRow).toBeTruthy();
    expect(Number(locationRow!.getAttribute("y"))).toBeGreaterThan(
      Number(categoryRow!.getAttribute("y")),
    );
  });

  it("falls back to the flyer's category when the session has none", () => {
    const { container } = render(
      <MeetingTemplate2
        {...baseProps}
        flyerTemplate="MeetingTemplate2"
        benefitsCategory="Group Health"
      />,
    );

    // A single meeting shows one benefit label under its details.
    expect(container.textContent).toContain("GROUP HEALTH");
    expect(container.textContent).not.toContain("RETIREMENT");
  });

  it("shows the subtitle under the hero and wraps a long headline", () => {
    const { container } = render(
      <MeetingTemplate2
        {...baseProps}
        flyerTemplate="MeetingTemplate2"
        headline="Open Enrollment and Benefits Review Session"
        flyerSubtitle="Join us for this important session"
      />,
    );

    const text = container.textContent ?? "";
    // The subtitle replaces the meeting-type eyebrow so the headline is not
    // repeated under the hero.
    expect(text).toContain("JOIN US FOR THIS IMPORTANT SESSION");
    expect(text).not.toContain("OPEN ENROLLMENT MEETING");
    // The headline wraps instead of running under the date badge.
    for (const word of ["Enrollment", "Benefits", "Review", "Session"]) {
      expect(text).toContain(word);
    }
    expect(text).not.toContain("...");
  });
});

describe("MeetingTemplate3", () => {
  it("shows the QR destination in its compact footer", () => {
    const { container } = render(
      <MeetingTemplate3
        {...baseProps}
        flyerTemplate="MeetingTemplate3"
        flyerQrUrl="https://hub.example/rsvp"
      />,
    );

    const text = container.textContent ?? "";
    expect(text).toContain("Scan to save your seat.");
    expect(text).toContain("hub.example/rsvp");
  });

  it("renders the default artboard photo and the serif headline", () => {
    const { container } = render(
      <MeetingTemplate3
        {...baseProps}
        flyerTemplate="MeetingTemplate3"
        headline="Open Enrollment"
      />,
    );

    expect(
      container.querySelector(
        'image[href="/create-flyer-images/meeting/template_06/hero.jpg"]',
      ),
    ).toBeInTheDocument();
    expect(container.textContent).toContain("Open Enrollment");
    expect(container.textContent).not.toContain("Join Us for");
    expect(container.textContent).toContain("Scan to save your seat.");
  });

  it("uses a custom header image instead of the artboard photo", () => {
    const { container } = render(
      <MeetingTemplate3
        {...baseProps}
        flyerTemplate="MeetingTemplate3"
        flyerImage="https://cdn.example/hero.png"
      />,
    );

    expect(
      container.querySelector('image[href="https://cdn.example/hero.png"]'),
    ).toBeInTheDocument();
    expect(
      container.querySelector(
        'image[href="/create-flyer-images/meeting/template_06/hero.jpg"]',
      ),
    ).not.toBeInTheDocument();
  });

  it("puts the plan logo and only the added logos in the top band", () => {
    const { container } = render(
      <MeetingTemplate3
        {...baseProps}
        flyerTemplate="MeetingTemplate3"
        planLogo="https://cdn.example/plan.png"
        organizationLogo="https://cdn.example/advisor.png"
        additionalLogos={["https://cdn.example/carrier.png"]}
      />,
    );

    for (const name of ["plan", "carrier"]) {
      expect(
        container.querySelector(`image[href="https://cdn.example/${name}.png"]`),
      ).toBeInTheDocument();
    }
    // The organization's own mark does not occupy a slot by default.
    expect(
      container.querySelector('image[href="https://cdn.example/advisor.png"]'),
    ).not.toBeInTheDocument();
  });

  it("lays the selected meetings out in a grid, each with its category", () => {
    const { container } = render(
      <MeetingTemplate3
        {...baseProps}
        flyerTemplate="MeetingTemplate3"
        startDate="2027-05-10"
        meetingSessions={[
          { id: "a", time: "10:00 AM", location: "Main", date: "2027-05-10", category: "Retirement" },
          { id: "b", time: "2:00 PM", location: "East", date: "2027-05-11", category: "Group Health" },
        ]}
      />,
    );

    const text = container.textContent ?? "";
    expect(text).toContain("2 SESSIONS \u2014 PICK ONE");
    expect(text).toContain("10:00 AM");
    expect(text).toContain("East");
    // Each item carries its meeting's benefit label (the chip row is hidden).
    expect(text).toContain("RETIREMENT");
    expect(text).toContain("GROUP HEALTH");
    expect(text).not.toContain("GROUP LIFE");
    // Sessions stay text items here (no cards).
    expect(text).toContain("SESSION 1");
    expect(text).toContain("SESSION 2");
    expect(container.querySelectorAll('rect[rx="7"]')).toHaveLength(0);
    // Each item's benefit label shares the row with its location.
    const locationRow = Array.from(container.querySelectorAll("text")).find(
      (el) =>
        (el.textContent ?? "").includes("RETIREMENT") &&
        (el.textContent ?? "").includes("Main"),
    );
    expect(locationRow).toBeTruthy();
    // Two columns: the items share a row but sit at different x positions.
    const labels = Array.from(container.querySelectorAll("text")).filter((el) =>
      (el.textContent ?? "").startsWith("SESSION "),
    );
    expect(labels).toHaveLength(2);
    expect(labels[0].getAttribute("y")).toBe(labels[1].getAttribute("y"));
    expect(labels[0].getAttribute("x")).not.toBe(labels[1].getAttribute("x"));
  });

  it("prints an in-person session's whole address on its item", () => {
    const address = "24108 Manistee Lane, Florence, KY 41042";
    const { container } = render(
      <MeetingTemplate3
        {...baseProps}
        flyerTemplate="MeetingTemplate3"
        headline="Open Enrollment"
        meetingSessions={[
          {
            id: "a",
            time: "10:00 AM",
            location: address,
            date: "2027-05-10",
            category: "Retirement",
          },
          {
            id: "b",
            time: "2:00 PM",
            location: "East",
            date: "2027-05-11",
            category: "Group Health",
          },
        ]}
      />,
    );

    // The venue used to be cut at 26 characters ("24108 Manistee Lane, Fl…");
    // the whole address prints, wrapping inside its own row when it must.
    const printed = Array.from(container.querySelectorAll("text"))
      .map((el) => (el.textContent ?? "").trim())
      .filter(Boolean)
      .join(" ")
      .replace(/\s+/g, " ");
    expect(printed).toContain(address);
  });

  it("wraps a long headline instead of truncating it", () => {
    const { container } = render(
      <MeetingTemplate3
        {...baseProps}
        flyerTemplate="MeetingTemplate3"
        headline="Open Enrollment and Benefits Review Session"
      />,
    );

    const text = container.textContent ?? "";
    for (const word of ["Enrollment", "Benefits", "Review", "Session"]) {
      expect(text).toContain(word);
    }
    expect(text).not.toContain("...");
    expect(text).not.toContain("\u2026");
  });

  it("keeps the date, location, and body for a single meeting", () => {
    const { container } = render(
      <MeetingTemplate3
        {...baseProps}
        flyerTemplate="MeetingTemplate3"
        startDate="2027-05-10"
        meetingTime="10:00"
        meetingLocation="Main Conference Room"
        body="Learn about your plan options."
      />,
    );

    const text = container.textContent ?? "";
    expect(text).toContain("Monday, May 10 \u00b7 10:00 AM");
    expect(text).toContain("Main Conference Room");
    expect(text).toContain("Learn about your plan options.");
    expect(text).not.toContain("PICK ONE");
    expect(container.querySelectorAll('rect[rx="7"]')).toHaveLength(0);
  });

  it("keeps the long Spanish scan copy inside the footer band", () => {
    const { container } = render(
      <MeetingTemplate3
        {...baseProps}
        flyerTemplate="MeetingTemplate3"
        flyerLanguage="es"
        flyerQrUrl="https://hub.example/rsvp"
      />,
    );

    // "Escanee para reservar su lugar." used to run off the flyer's right edge.
    const copyLines = Array.from(
      container.querySelectorAll('text[font-weight="600"]'),
    ).filter((node) => /Escanee|reservar|lugar/i.test(node.textContent ?? ""));

    expect(copyLines.length).toBeGreaterThan(0);
    for (const line of copyLines) {
      const font = Number(line.getAttribute("font-size"));
      const estimatedWidth = (line.textContent ?? "").length * font * 0.52;
      // The copy column ends 24px short of the flyer's edge.
      expect(232 + estimatedWidth).toBeLessThanOrEqual(612 - 24);
    }
  });

  it("colours the Session labels with the flyer theme", () => {
    const { container } = render(
      <MeetingTemplate3
        {...baseProps}
        flyerTemplate="MeetingTemplate3"
        accentColor="#123456"
        meetingSessions={[
          { id: "a", date: "2027-05-10", time: "10:00 AM", location: "Main" },
          { id: "b", date: "2027-05-11", time: "2:00 PM", location: "East" },
        ]}
      />,
    );

    const labels = Array.from(
      container.querySelectorAll('text[fill="#123456"]'),
    ).map((node) => node.textContent ?? "");
    expect(labels.some((text) => text.startsWith("SESSION"))).toBe(true);
  });

  it("shrinks a long headline so it stays inside the page gutters", () => {
    const { container } = render(
      <MeetingTemplate3
        {...baseProps}
        flyerTemplate="MeetingTemplate3"
        headline="Join Us for the Annual Open Enrollment and Benefits Review Session"
      />,
    );

    const line = container.querySelector("text[data-headline-fit]")!;
    const font = Number(line.getAttribute("data-headline-fit"));
    expect(font).toBeLessThan(34);
    const width = (line.textContent || "").length * font * 0.55;
    expect(34 + width).toBeLessThanOrEqual(612 - 40);
  });

  it("prints the headline verbatim and falls back only when it is blank", () => {
    const typed = render(
      <MeetingTemplate3
        {...baseProps}
        flyerTemplate="MeetingTemplate3"
        headline="Join Us for Open Enrollment"
      />,
    );
    const occurrences =
      (typed.container.textContent ?? "").match(/Join Us for/g)?.length ?? 0;
    expect(occurrences).toBe(1);
    expect(typed.container.textContent).toContain("Open Enrollment");
    typed.unmount();

    const blank = render(
      <MeetingTemplate3 {...baseProps} flyerTemplate="MeetingTemplate3" headline="" />,
    );
    expect(blank.container.textContent).toContain("Join Us for");
  });

  it("highlights the last two words of the headline", () => {
    const { container } = render(
      <MeetingTemplate3
        {...baseProps}
        flyerTemplate="MeetingTemplate3"
        headline="Join Us for Open Enrollment"
        accentColor="#123456"
      />,
    );

    const spans = Array.from(container.querySelectorAll("text > tspan"));
    // "Join Us for" stays in flyer ink; "Open Enrollment" takes the accent.
    expect(
      spans.find((span) => (span.textContent ?? "").trim() === "Join Us for"),
    ).toHaveAttribute("fill", "#08091a");
    expect(
      spans.find(
        (span) => (span.textContent ?? "").trim() === "Open Enrollment",
      ),
    ).toHaveAttribute("fill", "#123456");
  });
});

describe("TopicalTemplate5", () => {
  it("renders the full-bleed hero photo and the serif headline", () => {
    const { container } = render(
      <TopicalTemplate5
        {...baseProps}
        flyerTemplate="TopicalTemplate5"
        headline={"All Your Benefits.\nOne Place."}
      />,
    );

    expect(
      container.querySelector(
        'image[href="/create-flyer-images/meeting/template_05/hero.jpg"]',
      ),
    ).toBeInTheDocument();
    // The opening words stay white; the closing ones take the design's sky blue.
    expect(container.querySelector('tspan[fill="#ffffff"]')?.textContent).toContain(
      "All Your Benefits.",
    );
    expect(container.querySelector('tspan[fill="#8cc3e6"]')?.textContent).toBe(
      "One Place.",
    );
  });

  it("darkens the hero gradient so the headline stays legible on any photo", () => {
    const { container } = render(
      <TopicalTemplate5
        {...baseProps}
        flyerTemplate="TopicalTemplate5"
        headline={"All Your Benefits.\nOne Place."}
      />,
    );

    const overlay = Array.from(
      container.querySelectorAll('linearGradient[id^="t2-overlay"] stop'),
    ).map((stop) => Number(stop.getAttribute("stop-opacity")));
    // The old band dropped to 0.38 on the right, leaving the accent words at
    // the mercy of a bright photo; the left side now stays dark while the
    // right side still lets the photo show through.
    expect(overlay).toHaveLength(3);
    expect(overlay[0]).toBeGreaterThanOrEqual(0.85);
    expect(overlay[1]).toBeGreaterThanOrEqual(0.7);
    expect(overlay[2]).toBeGreaterThanOrEqual(0.4);
    expect(overlay[2]).toBeLessThan(0.6);

    const shade = Array.from(
      container.querySelectorAll('linearGradient[id^="t2-shade"] stop'),
    ).map((stop) => Number(stop.getAttribute("stop-opacity")));
    expect(shade).toHaveLength(3);
    expect(shade[0]).toBeGreaterThanOrEqual(0.5);
    expect(shade[0]).toBeGreaterThan(shade[shade.length - 1]);
    const shadeGradient = container.querySelector(
      'linearGradient[id^="t2-shade"]',
    );
    expect(shadeGradient).toHaveAttribute("x1", "0");
    expect(shadeGradient).toHaveAttribute("y1", "1");
    expect(shadeGradient).toHaveAttribute("x2", "1");
    expect(shadeGradient).toHaveAttribute("y2", "0");
    expect(
      container.querySelector('rect[fill^="url(#t2-shade"]'),
    ).toBeInTheDocument();
  });

  it("swaps in a custom hero image", () => {
    const { container } = render(
      <TopicalTemplate5
        {...baseProps}
        flyerTemplate="TopicalTemplate5"
        flyerImage="https://cdn.example/hero.png"
      />,
    );

    expect(
      container.querySelector('image[href="https://cdn.example/hero.png"]'),
    ).toBeInTheDocument();
    expect(
      container.querySelector(
        'image[href="/create-flyer-images/meeting/template_05/hero.jpg"]',
      ),
    ).not.toBeInTheDocument();
  });

  it("lightens a brand accent until it reads on the hero scrim", () => {
    const { container } = render(
      <TopicalTemplate5
        {...baseProps}
        flyerTemplate="TopicalTemplate5"
        headline={"All Your Benefits.\nOne Place."}
        accentColor="#1a0ea4"
      />,
    );

    const scrim = container
      .querySelector("linearGradient stop")
      ?.getAttribute("stop-color");
    const tail = container
      .querySelector("text[data-headline-fit] tspan:last-child")
      ?.getAttribute("fill");
    expect(scrim).toBeTruthy();
    expect(tail).not.toBe("#8cc3e6");
    expect(contrastRatio(tail!, scrim!)).toBeGreaterThanOrEqual(4.5);
  });

  it("prints the three benefit capsules, localised for a Spanish flyer", () => {
    const english = render(
      <TopicalTemplate5 {...baseProps} flyerTemplate="TopicalTemplate5" />,
    );
    for (const label of ["Retirement", "Group Health", "Group Life"]) {
      expect(english.container.textContent).toContain(label);
    }

    const spanish = render(
      <TopicalTemplate5
        {...baseProps}
        flyerTemplate="TopicalTemplate5"
        flyerLanguage="es"
      />,
    );
    for (const label of ["Jubilación", "Salud Grupal", "Vida Grupal"]) {
      expect(spanish.container.textContent).toContain(label);
    }
  });

  it("paints the footer band in the theme and prints the help-line badge", () => {
    const { container } = render(
      <TopicalTemplate5
        {...baseProps}
        flyerTemplate="TopicalTemplate5"
        bgColor="#23919c"
        showHelpLine
      />,
    );

    expect(container.querySelector('rect[y="466"]')).toHaveAttribute(
      "fill",
      "#23919c",
    );
    expect(container.textContent).toContain("Ayuda en español");
  });

  it("shares the editorial logo band: plan sponsor plus three extra logos", () => {
    const { container } = render(
      <TopicalTemplate5
        {...baseProps}
        flyerTemplate="TopicalTemplate5"
        planLogo="https://cdn.example/plan.png"
        additionalLogos={[
          "https://cdn.example/a.png",
          "https://cdn.example/b.png",
          "https://cdn.example/c.png",
        ]}
      />,
    );

    for (const name of ["plan", "a", "b", "c"]) {
      expect(
        container.querySelector(`image[href="https://cdn.example/${name}.png"]`),
      ).toBeInTheDocument();
    }
    expect(container.querySelector('line[x1="230"]')).toBeInTheDocument();
  });
});

describe("MeetingTemplate1", () => {
  it("formats the date, time, and location", () => {
    const { container } = render(
      <MeetingTemplate1
        {...baseProps}
        flyerTemplate="MeetingTemplate1"
        startDate="2026-07-29"
        meetingTime="14:30"
        meetingLocation="Room 12"
      />,
    );

    expect(container.textContent).toContain("Wednesday, July 29, 2026 at 2:30 PM");
    expect(container.textContent).toContain("Room 12");
    expect(container.textContent).toContain("Acme");
  });

  it("falls back to TBD details when dates and location are missing", () => {
    const { container } = render(
      <MeetingTemplate1
        {...baseProps}
        flyerTemplate="MeetingTemplate1"
        startDate=""
        meetingLocation=""
      />,
    );

    expect(container.textContent).toContain("Date & time TBD");
    expect(container.textContent).toContain("Virtual via Zoom");
  });

  it("uses the default hero image unless a custom one is provided", () => {
    const { container, unmount } = render(
      <MeetingTemplate1 {...baseProps} flyerTemplate="MeetingTemplate1" />,
    );
    expect(
      container.querySelector(
        'image[href="/create-flyer-images/meeting/template_04/counting_money.jpg"]',
      ),
    ).toBeInTheDocument();
    unmount();

    const { container: custom } = render(
      <MeetingTemplate1
        {...baseProps}
        flyerTemplate="MeetingTemplate1"
        flyerImage="https://cdn.example/custom.jpg"
      />,
    );
    expect(
      custom.querySelector('image[href="https://cdn.example/custom.jpg"]'),
    ).toBeInTheDocument();
  });
});

describe("click-to-edit regions", () => {
  it("tags the editable regions on every template", () => {
    const cases = [
      ["TopicalTemplate1", TopicalTemplate1],
      ["TopicalTemplate2", TopicalTemplate2],
      ["TopicalTemplate3", TopicalTemplate3],
      ["TopicalTemplate4", TopicalTemplate4],
      ["TopicalTemplate5", TopicalTemplate5],
      ["MeetingTemplate1", MeetingTemplate1],
      ["MeetingTemplate2", MeetingTemplate2],
      ["MeetingTemplate3", MeetingTemplate3],
    ] as const;
    for (const [template, Component] of cases) {
      const view = render(
        <Component
          {...baseProps}
          flyerTemplate={template}
          headline="Your benefits start here"
          body="Explore your benefits."
          flyerSubtitle="Retirement · Health"
          flyerQrUrl="https://hub.example/benefits"
        />,
      );
      const region = (name: string) =>
        view.container.querySelector(`[data-flyer-field="${name}"]`);
      expect(region("headline"), `${template} headline`).toBeTruthy();
      expect(region("body"), `${template} body`).toBeTruthy();
      expect(region("scanText"), `${template} scanText`).toBeTruthy();
      expect(region("qrLink"), `${template} qrLink`).toBeTruthy();
      expect(region("headerImage"), `${template} headerImage`).toBeTruthy();
      expect(region("disclaimer"), `${template} disclaimer`).toBeTruthy();
      if (
        template === "TopicalTemplate1" ||
        template === "TopicalTemplate5" ||
        template === "MeetingTemplate2" ||
        template === "MeetingTemplate3"
      ) {
        expect(region("headerLogos"), `${template} headerLogos`).toBeTruthy();
      } else {
        expect(region("headerLogos"), `${template} has no logo band`).toBeNull();
      }
      if (template !== "TopicalTemplate5" && template !== "MeetingTemplate3") {
        expect(region("subtitle"), `${template} subtitle`).toBeTruthy();
      }
      view.unmount();
    }
  });

  it("tags the footer phone and email as separate regions", () => {
    const both = render(
      <TopicalTemplate1
        {...baseProps}
        flyerTemplate="TopicalTemplate1"
        contactPhone="8777573263"
        contactEmail="advisor@example.com"
      />,
    );
    expect(
      both.container.querySelector('[data-flyer-field="contactPhone"]')?.textContent,
    ).toContain("Questions? (877) 757-3263");
    expect(
      both.container.querySelector('[data-flyer-field="contactEmail"]')?.textContent,
    ).toBe("advisor@example.com");
    both.unmount();

    const emailOnly = render(
      <TopicalTemplate1
        {...baseProps}
        flyerTemplate="TopicalTemplate1"
        contactPhone=""
        contactEmail="advisor@example.com"
      />,
    );
    expect(
      emailOnly.container.querySelector('[data-flyer-field="contactEmail"]')?.textContent,
    ).toContain("advisor@example.com");
    expect(
      emailOnly.container.querySelector('[data-flyer-field="contactPhone"]'),
    ).toBeNull();
  });
});
