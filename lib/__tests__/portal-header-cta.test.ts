import { describe, expect, it } from "vitest";

import {
  DEFAULT_SCHEDULE_CTA_LABEL,
  PORTAL_HEADER_CTA_SCHEDULE_FIELDS,
  normalizePortalHeaderCta,
  portalHeaderCtaIncomplete,
  portalHeaderCtaLabel,
  portalHeaderCtaLink,
  portalHeaderCtaMissingFields,
  portalHeaderCtaMissingScheduleFields,
  portalHeaderCtaNeedsLoginUrl,
  resolvePortalHeaderCtaHref,
} from "../portal-header-cta";

/**
 * The plan-level Portal Header button (Section 1 of the editing panel).
 *
 * The important property is the fallback: an absent or unrecognized value must
 * resolve to `login`, because that is what every plan rendered before the setting
 * existed — no backfill, no visual change on deploy.
 */

describe("normalizePortalHeaderCta", () => {
  it("falls back to Login when nothing is stored", () => {
    expect(normalizePortalHeaderCta(undefined)).toEqual({ mode: "login" });
    expect(normalizePortalHeaderCta(null)).toEqual({ mode: "login" });
    expect(normalizePortalHeaderCta("")).toEqual({ mode: "login" });
    expect(normalizePortalHeaderCta("schedule")).toEqual({ mode: "login" });
  });

  it("falls back to Login for a mode it does not know", () => {
    expect(normalizePortalHeaderCta({ mode: "telepathy" })).toEqual({
      mode: "login",
    });
  });

  it("trims the booking details", () => {
    expect(
      normalizePortalHeaderCta({
        mode: "schedule",
        url: "  https://cal.com/team  ",
        label: "  Book a review  ",
      }),
    ).toEqual({
      mode: "schedule",
      url: "https://cal.com/team",
      label: "Book a review",
    });
  });

  it("drops blank details instead of storing empty strings", () => {
    expect(
      normalizePortalHeaderCta({ mode: "schedule", url: "   ", label: "" }),
    ).toEqual({ mode: "schedule" });
  });

  it("keeps the booking details when the mode is not schedule", () => {
    // So switching back to Schedule finds the advisor's link where they left it.
    expect(
      normalizePortalHeaderCta({ mode: "none", url: "https://cal.com/team" }),
    ).toEqual({ mode: "none", url: "https://cal.com/team" });
  });

  it("accepts the two non-default modes as-is", () => {
    expect(normalizePortalHeaderCta({ mode: "schedule" })).toEqual({
      mode: "schedule",
    });
    expect(normalizePortalHeaderCta({ mode: "none" })).toEqual({ mode: "none" });
  });

  it("trims the Login URL and keeps it when the mode changes", () => {
    expect(
      normalizePortalHeaderCta({
        mode: "login",
        loginUrl: "  https://portal.example.com/auth  ",
      }),
    ).toEqual({
      mode: "login",
      loginUrl: "https://portal.example.com/auth",
    });
    // Switching away and back finds the Login URL where it was left.
    expect(
      normalizePortalHeaderCta({
        mode: "none",
        loginUrl: "https://portal.example.com/auth",
      }),
    ).toEqual({
      mode: "none",
      loginUrl: "https://portal.example.com/auth",
    });
    // Whitespace is not a Login URL.
    expect(
      normalizePortalHeaderCta({ mode: "login", loginUrl: "   " }),
    ).toEqual({ mode: "login" });
  });
});

describe("portalHeaderCtaLink", () => {
  it("returns the Login URL while Login is selected", () => {
    expect(
      portalHeaderCtaLink({
        mode: "login",
        loginUrl: "https://portal.example.com/auth",
      }),
    ).toBe("https://portal.example.com/auth");
  });

  it("returns the booking link while Schedule is selected", () => {
    expect(
      portalHeaderCtaLink({ mode: "schedule", url: "https://cal.com/team" }),
    ).toBe("https://cal.com/team");
  });

  it("returns nothing for None", () => {
    expect(
      portalHeaderCtaLink({
        mode: "none",
        loginUrl: "https://portal.example.com/auth",
      }),
    ).toBe("");
  });
});

describe("portalHeaderCtaNeedsLoginUrl", () => {
  it("requires a Login URL while Login is selected", () => {
    expect(portalHeaderCtaNeedsLoginUrl({ mode: "login" })).toBe(true);
    expect(portalHeaderCtaNeedsLoginUrl({ mode: "login", loginUrl: "   " })).toBe(
      true,
    );
  });

  it("is satisfied once the Login URL is filled in", () => {
    expect(
      portalHeaderCtaNeedsLoginUrl({
        mode: "login",
        loginUrl: "https://portal.example.com/auth",
      }),
    ).toBe(false);
  });

  it("does not ask Schedule or None for a Login URL", () => {
    expect(portalHeaderCtaNeedsLoginUrl({ mode: "schedule" })).toBe(false);
    expect(portalHeaderCtaNeedsLoginUrl({ mode: "none" })).toBe(false);
  });
});

describe("portalHeaderCtaMissingScheduleFields", () => {
  it("asks Schedule a Call for both the booking link and the button label", () => {
    expect(portalHeaderCtaMissingScheduleFields({ mode: "schedule" })).toEqual([
      PORTAL_HEADER_CTA_SCHEDULE_FIELDS.url,
      PORTAL_HEADER_CTA_SCHEDULE_FIELDS.label,
    ]);
  });

  it("flags only the half that is still empty", () => {
    expect(
      portalHeaderCtaMissingScheduleFields({
        mode: "schedule",
        url: "https://cal.com/team",
      }),
    ).toEqual([PORTAL_HEADER_CTA_SCHEDULE_FIELDS.label]);
    expect(
      portalHeaderCtaMissingScheduleFields({
        mode: "schedule",
        label: "Book a review",
      }),
    ).toEqual([PORTAL_HEADER_CTA_SCHEDULE_FIELDS.url]);
  });

  it("is satisfied once both are filled in", () => {
    expect(
      portalHeaderCtaMissingScheduleFields({
        mode: "schedule",
        url: "https://cal.com/team",
        label: "Book a review",
      }),
    ).toEqual([]);
    // Whitespace is not a value.
    expect(
      portalHeaderCtaMissingScheduleFields({
        mode: "schedule",
        url: "   ",
        label: "   ",
      }),
    ).toHaveLength(2);
  });

  it("says nothing for Login or None", () => {
    expect(portalHeaderCtaMissingScheduleFields({ mode: "login" })).toEqual([]);
    expect(portalHeaderCtaMissingScheduleFields({ mode: "none" })).toEqual([]);
  });
});

describe("portalHeaderCtaMissingFields / portalHeaderCtaIncomplete", () => {
  it("names the Login URL while Login is selected", () => {
    expect(portalHeaderCtaMissingFields({ mode: "login" })).toEqual([
      "headerCtaLoginUrl",
    ]);
    expect(
      portalHeaderCtaMissingFields({
        mode: "login",
        loginUrl: "https://portal.example.com/auth",
      }),
    ).toEqual([]);
  });

  it("names the Schedule a Call fields while that option is selected", () => {
    expect(portalHeaderCtaMissingFields({ mode: "schedule" })).toEqual([
      PORTAL_HEADER_CTA_SCHEDULE_FIELDS.url,
      PORTAL_HEADER_CTA_SCHEDULE_FIELDS.label,
    ]);
    expect(portalHeaderCtaIncomplete({ mode: "schedule" })).toBe(true);
    expect(
      portalHeaderCtaIncomplete({
        mode: "schedule",
        url: "https://cal.com/team",
        label: "Book a review",
      }),
    ).toBe(false);
  });

  it("asks None for nothing", () => {
    expect(portalHeaderCtaMissingFields({ mode: "none" })).toEqual([]);
    expect(portalHeaderCtaIncomplete({ mode: "none" })).toBe(false);
  });
});

describe("portalHeaderCtaLabel", () => {
  it("names the Login button", () => {
    expect(portalHeaderCtaLabel({ mode: "login" })).toBe("Login");
  });

  it("returns nothing for None", () => {
    expect(portalHeaderCtaLabel({ mode: "none" })).toBe("");
  });

  it("defaults the booking label and honours an override", () => {
    expect(portalHeaderCtaLabel({ mode: "schedule" })).toBe(
      DEFAULT_SCHEDULE_CTA_LABEL,
    );
    expect(
      portalHeaderCtaLabel({ mode: "schedule", label: "Book a review" }),
    ).toBe("Book a review");
    // Whitespace is not a label.
    expect(portalHeaderCtaLabel({ mode: "schedule", label: "   " })).toBe(
      DEFAULT_SCHEDULE_CTA_LABEL,
    );
  });
});

describe("resolvePortalHeaderCtaHref", () => {
  it("returns nothing for a missing link", () => {
    expect(resolvePortalHeaderCtaHref("")).toEqual({ href: "", external: false });
    expect(resolvePortalHeaderCtaHref(undefined)).toEqual({
      href: "",
      external: false,
    });
    expect(resolvePortalHeaderCtaHref("   ")).toEqual({
      href: "",
      external: false,
    });
  });

  it("treats a bare domain as https", () => {
    expect(resolvePortalHeaderCtaHref("calendly.com/team")).toEqual({
      href: "https://calendly.com/team",
      external: true,
    });
  });

  it("honours an explicit scheme", () => {
    expect(resolvePortalHeaderCtaHref("http://intranet/book")).toEqual({
      href: "http://intranet/book",
      external: true,
    });
  });

  it("keeps portal paths, anchors, mail and tel in the tab", () => {
    expect(resolvePortalHeaderCtaHref("/plan-1/my-benefits-team")).toEqual({
      href: "/plan-1/my-benefits-team",
      external: false,
    });
    expect(resolvePortalHeaderCtaHref("#have-questions")).toEqual({
      href: "#have-questions",
      external: false,
    });
    expect(resolvePortalHeaderCtaHref("mailto:benefits@example.com")).toEqual({
      href: "mailto:benefits@example.com",
      external: false,
    });
    expect(resolvePortalHeaderCtaHref("tel:+15551234567")).toEqual({
      href: "tel:+15551234567",
      external: false,
    });
  });
});
