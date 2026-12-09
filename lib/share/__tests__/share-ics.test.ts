import { describe, expect, it } from "vitest";

import {
  buildMeetingIcs,
  durationMinutesFromLabel,
  escapeIcsText,
  foldIcsLine,
  formatIcsUtc,
} from "../ics";
import type { MeetingSharePayload } from "../types";

function buildPayload(
  overrides: Partial<MeetingSharePayload["meeting"]> = {},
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
      startAtUtcIso: "2026-12-10T20:00:00.000Z",
      ...overrides,
    },
    branding: {
      organizationName: "Waypoint Financial Advisors",
      companyName: "Precision Optical",
      brandColor: "#1F3A60",
      secondaryColor: "#C9A961",
    },
    resources: [
      {
        id: "document:doc-1",
        kind: "document",
        title: "Open Enrollment Flyer",
        url: "https://portal.example/acme/api/documents/doc-1/view",
        ctaLabel: "View PDF",
      },
    ],
    portalUrl: "https://portal.example/acme",
    portalResourcesUrl: "https://portal.example/acme/news-events",
    icsPath: "/api/meetings/meeting-1/ics",
  };
}

describe("formatIcsUtc", () => {
  it("writes the compact UTC form clients expect", () => {
    expect(formatIcsUtc(new Date("2026-12-10T20:05:09.000Z"))).toBe(
      "20261210T200509Z",
    );
  });
});

describe("escapeIcsText", () => {
  it("escapes separators and newlines", () => {
    expect(escapeIcsText("a,b;c\\d\ne")).toBe("a\\,b\\;c\\\\d\\ne");
  });
});

describe("durationMinutesFromLabel", () => {
  it("parses hour/minute labels", () => {
    expect(durationMinutesFromLabel("30 minutes")).toBe(30);
    expect(durationMinutesFromLabel("1 hour")).toBe(60);
    expect(durationMinutesFromLabel("1 hour 30 minutes")).toBe(90);
  });

  it("defaults to an hour when the label is empty or unreadable", () => {
    expect(durationMinutesFromLabel("")).toBe(60);
    expect(durationMinutesFromLabel(null)).toBe(60);
    expect(durationMinutesFromLabel("soon")).toBe(60);
  });
});

describe("foldIcsLine", () => {
  it("leaves short lines alone", () => {
    expect(foldIcsLine("SUMMARY:Short")).toBe("SUMMARY:Short");
  });

  it("folds long lines and indents continuations", () => {
    const folded = foldIcsLine(`DESCRIPTION:${"x".repeat(200)}`);
    const lines = folded.split("\r\n");
    expect(lines.length).toBeGreaterThan(1);
    expect(lines[0].length).toBeLessThanOrEqual(75);
    for (const line of lines.slice(1)) {
      expect(line.startsWith(" ")).toBe(true);
      expect(line.length).toBeLessThanOrEqual(75);
    }
  });
});

describe("buildMeetingIcs", () => {
  it("emits one VEVENT with UTC start/end derived from the instant", () => {
    const ics = buildMeetingIcs(buildPayload(), {
      now: new Date("2026-11-01T12:00:00.000Z"),
    });

    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("UID:meeting-1@plantelligence");
    expect(ics).toContain("DTSTAMP:20261101T120000Z");
    expect(ics).toContain("DTSTART:20261210T200000Z");
    expect(ics).toContain("DTEND:20261210T203000Z");
    expect(ics).toContain("SUMMARY:2027 Open Enrollment Meeting");
    expect(ics).toContain("URL:https://teams.example/join/123");

    // Resource links travel in the description so the invitee keeps them. The
    // content line is folded at 75 octets, so unfold before asserting on it.
    const unfolded = ics.replace(/\r\n[ ]/g, "");
    expect(unfolded).toContain("Open Enrollment Flyer");
    expect(unfolded).toContain(
      "https://portal.example/acme/api/documents/doc-1/view",
    );
  });

  it("falls back to an all-day event when no instant can be derived", () => {
    const ics = buildMeetingIcs(
      buildPayload({ startAtUtcIso: undefined }),
      { now: new Date("2026-11-01T12:00:00.000Z") },
    );

    expect(ics).toContain("DTSTART;VALUE=DATE:20261210");
    expect(ics).toContain("DTEND;VALUE=DATE:20261211");
    expect(ics).not.toContain("DTSTART:2026");
  });

  it("escapes commas and newlines in user-authored text", () => {
    const ics = buildMeetingIcs(
      buildPayload({
        title: "Open Enrollment, Session 1",
        description: "Line one\nLine two; bring questions",
      }),
      { now: new Date("2026-11-01T12:00:00.000Z") },
    );

    const unfolded = ics.replace(/\r\n[ ]/g, "");
    expect(unfolded).toContain("SUMMARY:Open Enrollment\\, Session 1");
    expect(unfolded).toContain("Line one\\nLine two\\; bring questions");
  });

  it("keeps every content line within the 75-octet fold limit", () => {
    const ics = buildMeetingIcs(
      buildPayload({
        description: "A very long description ".repeat(20),
      }),
      { now: new Date("2026-11-01T12:00:00.000Z") },
    );

    for (const line of ics.split("\r\n")) {
      expect(line.length).toBeLessThanOrEqual(75);
    }
  });
});
