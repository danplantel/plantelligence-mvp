import { describe, expect, it } from "vitest";

import {
  buildComposeText,
  buildShareContent,
  buildSubject,
  escapeHtml,
  normalizeExternalUrl,
  normalizeHexColor,
  readableTextColor,
  selectResources,
} from "../content";
import type { MeetingSharePayload, ShareResource } from "../types";

const resources: ShareResource[] = [
  {
    id: "document:doc-1",
    kind: "document",
    title: "Open Enrollment Flyer",
    description: "Important dates and enrollment details.",
    url: "https://portal.example/acme/api/documents/doc-1/view?clientSlug=acme",
    ctaLabel: "View PDF",
  },
  {
    id: "video:vid-1",
    kind: "video",
    title: "Your 401(k) Retirement Plan",
    url: "https://portal.example/acme/retirement",
    ctaLabel: "Watch Video",
  },
];

function buildPayload(
  overrides: Partial<MeetingSharePayload> = {},
): MeetingSharePayload {
  return {
    meeting: {
      id: "meeting-1",
      title: "2027 Open Enrollment Meeting",
      meetingType: "Open Enrollment",
      dateLabel: "Thursday, December 10, 2026",
      dateIso: "2026-12-10",
      timeLabel: "12:00 PM PT",
      duration: "30 minutes",
      durationMinutes: 30,
      format: "Virtual",
      platform: "Microsoft Teams",
      joinUrl: "https://teams.example/join/123",
      audience: "Precision Optical Employees",
      description: "Please join us for our upcoming benefits education meeting.",
      timezone: "America/Los_Angeles",
      startAtUtcIso: "2026-12-10T20:00:00.000Z",
    },
    branding: {
      organizationName: "Waypoint Financial Advisors",
      companyName: "Precision Optical",
      brandColor: "#1F3A60",
      secondaryColor: "#C9A961",
    },
    resources,
    portalUrl: "https://portal.example/acme",
    portalResourcesUrl: "https://portal.example/acme/news-events",
    icsPath: "/api/meetings/meeting-1/ics",
    ...overrides,
  };
}

// Assembled from a unicode-escaped ampersand so this source contains no
// literal entity sequences (some tools normalise those on write).
const AMP = "\u0026";

describe("normalizeExternalUrl", () => {
  it("gives a bare host an https scheme", () => {
    expect(normalizeExternalUrl("google.com")).toBe("https://google.com");
    expect(normalizeExternalUrl("  meet.google.com/abc-def  ")).toBe(
      "https://meet.google.com/abc-def",
    );
  });

  it("leaves absolute links, protocol-relative links and paths alone", () => {
    expect(normalizeExternalUrl("https://zoom.us/j/1")).toBe(
      "https://zoom.us/j/1",
    );
    expect(normalizeExternalUrl("//zoom.us/j/1")).toBe("https://zoom.us/j/1");
    expect(normalizeExternalUrl("/api/meetings/1/ics")).toBe(
      "/api/meetings/1/ics",
    );
    expect(normalizeExternalUrl(undefined)).toBe("");
  });
});

describe("escapeHtml", () => {
  it("escapes markup so a meeting title cannot break out of the email", () => {
    expect(escapeHtml("<script>alert(1)</script> & 'quoted'")).toBe(
      `${AMP}lt;script${AMP}gt;alert(1)${AMP}lt;/script${AMP}gt; ${AMP}amp; ${AMP}#39;quoted${AMP}#39;`,
    );
  });

  it("leaves plain text untouched", () => {
    expect(escapeHtml("Open Enrollment")).toBe("Open Enrollment");
  });
});

describe("normalizeHexColor / readableTextColor", () => {
  it("accepts 3- and 6-digit hex and rejects anything else", () => {
    expect(normalizeHexColor("#abc", "#000000")).toBe("#abc");
    expect(normalizeHexColor("#1F3A60", "#000000")).toBe("#1F3A60");
    expect(normalizeHexColor("red", "#000000")).toBe("#000000");
    expect(normalizeHexColor("url(javascript:1)", "#000000")).toBe("#000000");
    expect(normalizeHexColor(null, "#123456")).toBe("#123456");
  });

  it("switches ink on pale brand colours", () => {
    expect(readableTextColor("#1F3A60")).toBe("#FFFFFF");
    expect(readableTextColor("#FFF8DC")).toBe("#111827");
  });
});

describe("selectResources", () => {
  it("means 'all' when no selection is supplied", () => {
    expect(selectResources(resources, undefined)).toHaveLength(2);
  });

  it("keeps only the ticked resources", () => {
    expect(selectResources(resources, ["video:vid-1"])).toEqual([resources[1]]);
    expect(selectResources(resources, [])).toEqual([]);
  });
});

describe("buildSubject", () => {
  it("names the employer on an email but keeps the invite subject pure", () => {
    const payload = buildPayload();
    expect(buildSubject(payload, "email")).toBe(
      "2027 Open Enrollment Meeting — Precision Optical",
    );
    expect(buildSubject(payload, "calendar")).toBe("2027 Open Enrollment Meeting");
  });
});

describe("brand ink", () => {
  // The tinted band belongs to the calendar invitation; the email is plain.
  it("puts brand-coloured type on a light brand tint in the calendar invite", () => {
    const { html } = buildShareContent(buildPayload(), {
      channel: "calendar",
    });

    // 10%-brand tint of #1F3A60.
    expect(html).toContain('bgcolor="#E9EBEF"');
    // Brand ink declared on the div and the legacy <font>.
    expect(html).toContain('<font color="#1F3A60" style="color:#1F3A60;">');
    // Solid brand rule keeps the brand visible under the tinted band.
    expect(html).toContain("background-color:#1F3A60");
    // Nothing depends on white-on-dark any more, so no client can strand white
    // text on a lightened band.
    expect(html).not.toContain("color:#FFFFFF");
  });

  it("uses near-black lettering on a pale brand", () => {
    const payload = buildPayload({
      branding: {
        ...buildPayload().branding,
        brandColor: "#FFF8DC",
        secondaryColor: "#C9A961",
      },
    });
    const { html } = buildShareContent(payload, { channel: "calendar" });

    expect(html).toContain('<font color="#111827" style="color:#111827;">');
    expect(html).not.toContain('<font color="#FFF8DC"');
  });

  it("falls back to the standard navy when the stored colour is not a hex value", () => {
    const payload = buildPayload({
      branding: {
        ...buildPayload().branding,
        brandColor: "hsl(210 52% 25%)",
      },
    });
    const { html } = buildShareContent(payload, { channel: "calendar" });

    expect(html).toContain('bgcolor="#E9EBEF"');
    expect(html).toContain('<font color="#1F3A60"');
  });

  it("only ever puts white ink on the brand-filled button", () => {
    for (const channel of ["email", "calendar"] as const) {
      const { html } = buildShareContent(buildPayload(), { channel });
      // Strip the brand-filled Join button: white lettering on that fill has
      // real contrast. Everything else must avoid white text on a light band.
      const withoutJoinButton = html.replace(
        /<a [^>]*background-color:#1F3A60[^>]*>[\s\S]*?<\/a>/g,
        "",
      );
      // `background-color:#FFFFFF` is the page canvas and is fine; white TEXT
      // anywhere else is what must never happen.
      expect(withoutJoinButton).not.toContain('<font color="#FFFFFF"');
      expect(withoutJoinButton).not.toContain(";color:#FFFFFF");
    }
  });
});

describe("buildShareContent — email", () => {
  it("renders a plain, personal email with brand-coloured accents", () => {
    const { subject, html } = buildShareContent(buildPayload(), {
      channel: "email",
    });

    expect(subject).toContain("Precision Optical");
    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain("Waypoint Financial Advisors");
    expect(html).toContain("2027 Open Enrollment Meeting");
    expect(html).toContain("Precision Optical");
    expect(html).toContain("Thursday, December 10, 2026");
    // Brand colour is carried by type and links, not by a template shell.
    expect(html).toContain("color:#1F3A60");
    // Deliberately no table layout, background blocks, images or hidden text —
    // that template shape is what providers file as bulk/promotional mail.
    expect(html).not.toContain("<table");
    expect(html).not.toContain("bgcolor");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("display:none");
  });

  it("always says something, even when the meeting has no description", () => {
    const payload = buildPayload({
      meeting: { ...buildPayload().meeting, description: undefined },
    });
    const { html, text } = buildShareContent(payload, { channel: "email" });

    expect(html).toContain("Please join us for our upcoming benefits education meeting.");
    expect(text).toContain("Please join us for our upcoming benefits education meeting.");
  });

  it("links each resource by name with a button", () => {
    const { html } = buildShareContent(buildPayload(), { channel: "email" });

    expect(html).toContain("Open Enrollment Flyer");
    expect(html).toContain("Your 401(k) Retirement Plan");
    expect(html).toContain(
      'href="https://portal.example/acme/api/documents/doc-1/view?clientSlug=acme"',
    );
    // The "view everything on the portal" link is gone from the message.
    expect(html).not.toContain("View all meeting resources");
    expect(html).not.toContain("https://portal.example/acme/news-events");
  });

  it("groups the resources under their own headings", () => {
    const payload = buildPayload({
      resources: [
        ...resources,
        {
          id: "flyer:flyer-1",
          kind: "flyer",
          title: "2027 Benefits Flyer",
          url: "https://portal.example/acme/flyers/flyer-1",
          ctaLabel: "View Flyer",
          imageUrl: "https://cdn.example/flyer.jpg",
        },
      ],
    });
    const { html, text } = buildShareContent(payload, { channel: "email" });

    expect(html).toContain(">Flyers</p>");
    expect(html).toContain(">Files</p>");
    expect(html).toContain(">Videos</p>");
    // The flyer's artwork leads its section; the title doubles as the alt text
    // for clients that block images.
    expect(html).toContain(
      '<img src="https://cdn.example/flyer.jpg" alt="2027 Benefits Flyer"',
    );
    // Files and videos are drawn as buttons, not underlined text links.
    expect(html).toContain("border-radius:6px;padding:8px 14px");
    expect(text).toContain("Flyers");
    expect(text).toContain("Files");
    expect(text).toContain("Videos");
  });

  it("draws no artwork for a flyer that has no photo", () => {
    const payload = buildPayload({
      resources: [
        {
          id: "flyer:flyer-1",
          kind: "flyer",
          title: "2027 Benefits Flyer",
          url: "https://portal.example/acme/flyers/flyer-1",
          ctaLabel: "View Flyer",
        },
      ],
    });
    const { html } = buildShareContent(payload, { channel: "email" });

    expect(html).not.toContain("<img");
    expect(html).toContain(">Flyers</p>");
  });

  it("drops the company/date/time subtitle", () => {
    const { html } = buildShareContent(buildPayload(), { channel: "email" });

    expect(html).not.toContain("Precision Optical · Thursday");
    // The logistics appear once, in the When line.
    expect(html.match(/Thursday, December 10, 2026/g)).toHaveLength(1);
  });

  it("drops unticked resources and hides the section when none remain", () => {
    const onlyVideo = buildShareContent(buildPayload(), {
      channel: "email",
      resourceIds: ["video:vid-1"],
    });
    expect(onlyVideo.html).toContain("Your 401(k) Retirement Plan");
    expect(onlyVideo.html).not.toContain("Open Enrollment Flyer");

    const none = buildShareContent(buildPayload(), {
      channel: "email",
      resourceIds: [],
    });
    expect(none.html).not.toContain("Meeting Resources");
    expect(none.text).not.toContain("Meeting Resources");
  });

  it("draws the join action as one filled brand button", () => {
    const { html } = buildShareContent(buildPayload(), { channel: "email" });

    expect(html).toContain('href="https://teams.example/join/123"');
    // One button, labelled on its own — no "Join the meeting: <link>" sentence.
    expect(html).toContain("Join the Meeting</font></a>");
    expect(html).not.toContain("Join the meeting: <a");
    // Filled with the brand's primary colour.
    expect(html).toContain(
      "background-color:#1F3A60;border:1px solid #1F3A60",
    );
  });

  it("puts the logistics in a bordered panel under the description", () => {
    const { html } = buildShareContent(buildPayload(), { channel: "email" });

    expect(html).toContain("border:1px solid #e6eaf0;border-radius:8px");
    expect(html).toContain("background-color:#F7F9FB");
    expect(html).toContain("<strong>When:</strong>");
    expect(html).toContain("<strong>Where:</strong>");
    expect(html).toContain("<strong>Duration:</strong>");
  });

  it("opens the join link in a new tab", () => {
    const { html } = buildShareContent(buildPayload(), { channel: "email" });
    expect(html).toContain(
      'href="https://teams.example/join/123" target="_blank" rel="noopener noreferrer"',
    );
  });

  it("resolves a hand-typed join link that has no scheme", () => {
    // "google.com" without a scheme became a RELATIVE href, so the preview frame
    // requested /communications/google.com instead of the meeting.
    const payload = buildPayload();
    const { html, text } = buildShareContent(
      {
        ...payload,
        meeting: { ...payload.meeting, joinUrl: "google.com" },
      },
      { channel: "email" },
    );
    expect(html).toContain('href="https://google.com"');
    expect(html).not.toContain('href="google.com"');
    expect(text).toContain("Join the meeting: https://google.com");
  });

  it("escapes user-controlled fields", () => {
    const payload = buildPayload({
      meeting: {
        ...buildPayload().meeting,
        title: 'Open <img src=x onerror="alert(1)"> Enrollment',
        description: "A & B",
      },
    });
    const { html, text } = buildShareContent(payload, { channel: "email" });

    expect(html).not.toContain("<img src=x");
    expect(html).toContain(`${AMP}lt;img src=x`);
    expect(html).toContain(`${AMP}amp; B`);
    expect(text).toContain("A & B");
  });

  it("produces a plain-text twin that needs no HTML client", () => {
    const { text } = buildShareContent(buildPayload(), { channel: "email" });

    expect(text).toContain("2027 Open Enrollment Meeting");
    expect(text).toContain("- Open Enrollment Flyer");
    expect(text).toContain(
      "View PDF: https://portal.example/acme/api/documents/doc-1/view?clientSlug=acme",
    );
    // No subtitle, and no "view all" link in the text twin either.
    expect(text).not.toContain("Precision Optical");
    expect(text).not.toContain("View all meeting resources");
    expect(text).toContain("Powered by PlanTelligence");
    expect(text).not.toContain("<");
  });
});

describe("buildComposeText", () => {
  it("stays small enough for a mail compose URL and keeps both links", () => {
    const text = buildComposeText(buildPayload());

    expect(text.length).toBeLessThan(700);
    expect(text).toContain(
      "Open the portal: https://portal.example/acme/news-events",
    );
    expect(text).toContain("Join: https://teams.example/join/123");
    expect(text).not.toContain("Open Enrollment Flyer");
  });

  it("shortens a long description instead of blowing the URL limit", () => {
    const payload = buildPayload({
      meeting: {
        ...buildPayload().meeting,
        description: "word ".repeat(100),
      },
    });
    const text = buildComposeText(payload);

    expect(text.length).toBeLessThan(800);
    expect(text).toContain("…");
  });
});

describe("buildShareContent — plain text", () => {
  it("keeps only the join URL and groups the resources by library", () => {
    const { subject, html, text } = buildShareContent(buildPayload(), {
      channel: "plain",
    });

    expect(subject).toContain("Precision Optical");
    expect(text).toContain("When: Thursday, December 10, 2026");
    expect(text).toContain("Where: Microsoft Teams");
    expect(text).toContain("Join the meeting: https://teams.example/join/123");
    expect(text).toContain("Files (on your benefits portal):");
    expect(text).toContain("Videos (on your benefits portal):");
    expect(text).toContain("- Open Enrollment Flyer");
    // No "view everything on the portal" link any more.
    expect(text).not.toContain("Open the portal");
    // Text-only mode deliberately omits per-resource links.
    expect(text).not.toContain("/api/documents/");
    expect(text).not.toContain("<");
    // The preview is escaped text, not a second HTML email.
    expect(html).toContain("Files (on your benefits portal)");
    expect(html).not.toContain("<table");
    expect(html).not.toContain("<img");
  });
});

describe("buildShareContent — calendar invitation", () => {
  it("leads with the logistics rather than the marketing copy", () => {
    const { html, text } = buildShareContent(buildPayload(), {
      channel: "calendar",
    });

    expect(html).toContain("When");
    expect(html).toContain("Where");
    expect(html).toContain("Audience");
    expect(html).toContain("Microsoft Teams");
    expect(text).toContain("Meeting details");
    expect(text).toContain("Where: Microsoft Teams");
  });

  it("uses the meeting title as the subject", () => {
    const { subject } = buildShareContent(buildPayload(), {
      channel: "calendar",
    });
    expect(subject).toBe("2027 Open Enrollment Meeting");
  });

  it("falls back to the format when no location or platform is set", () => {
    const payload = buildPayload({
      meeting: {
        ...buildPayload().meeting,
        platform: undefined,
        joinUrl: undefined,
        format: "In-Person",
        location: "1 Main St, Austin, TX, 78701",
      },
    });
    const { text } = buildShareContent(payload, { channel: "calendar" });
    expect(text).toContain("Where: 1 Main St, Austin, TX, 78701");
  });
});
