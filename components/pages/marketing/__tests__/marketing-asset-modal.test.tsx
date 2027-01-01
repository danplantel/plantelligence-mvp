import React from "react";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  toast: vi.fn(),
  fetch: vi.fn(),
  push: vi.fn(),
  downloadFlyerPdf: vi.fn(),
  meetings: [] as any[],
  flyers: [] as any[],
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
}));

vi.mock("swr", () => ({
  default: (key: string | null) => {
    if (!key) return { data: undefined };
    if (key.startsWith("/api/meetings")) return { data: { data: mocks.meetings } };
    if (key.startsWith("/api/clients/")) {
      return { data: { data: { brandColor: "#111111", secondaryColor: "#222222" } } };
    }
    if (key === "/api/profile") {
      return { data: { advisorLogoUrl: null, advisorLogo: null } };
    }
    if (key.startsWith("/api/marketing/assets")) {
      return { data: { data: mocks.flyers } };
    }
    return { data: undefined };
  },
}));

vi.mock("@/components/ui/use-toast", () => ({
  useToast: () => ({ toast: mocks.toast }),
}));

vi.mock("@/hooks/useBrandingImageUrl", () => ({
  useBrandingImageUrl: () => ({ url: null }),
}));

vi.mock("@/lib/marketing/flyer-pdf", () => ({
  downloadFlyerPdf: mocks.downloadFlyerPdf,
}));

vi.mock("../flyer-image-position-editor", () => ({
  FlyerImagePositionEditor: () => <div data-testid="image-position-editor" />,
}));

vi.mock("../flyer-templates", () => ({
  // Reports the help-line flag (and the flyer's language) so the tests can see
  // what the editor hands the preview; the real footer treatment is pinned by
  // flyer-templates.test.tsx.
  FlyerPreview: ({
    showHelpLine,
    showQrLink,
    scanText,
    flyerLanguage,
    bgColor,
    accentColor,
    headlineColor,
    subtitleColor,
    bodyColor,
    contactPhone,
    contactEmail,
    className,
  }: any) => (
    <div
      data-testid="flyer-preview"
      className={className}
      data-language={flyerLanguage}
      data-bg={bgColor}
      data-accent={accentColor}
      data-headline-color={headlineColor === false ? "false" : "true"}
      data-subtitle-color={subtitleColor === false ? "false" : "true"}
      data-body-color={bodyColor === false ? "false" : "true"}
      data-show-qr-link={showQrLink === false ? "false" : "true"}
      data-scan-text={scanText}
      data-contact-phone={contactPhone}
      data-contact-email={contactEmail}
    >
      {showHelpLine
        ? flyerLanguage === "es"
          ? "Listen in English"
          : "Ayuda en español"
        : null}
      {[
        "headline",
        "subtitle",
        "body",
        "contactPhone",
        "contactEmail",
        "scanText",
        "qrLink",
        "headerImage",
        "headerLogos",
        "disclaimer",
      ].map((field) => (
        <span
          key={field}
          data-flyer-field={field}
          data-testid={`flyer-hotspot-${field}`}
        />
      ))}
    </div>
  ),
  TemplateThumbnail: () => <div data-testid="template-thumbnail" />,
  TopicalTemplate2: () => <div />,
  TopicalTemplate3: () => <div />,
  TopicalTemplate4: () => <div />,
  TopicalTemplate5: () => <div />,
  TopicalTemplate1: () => <div />,
  MeetingTemplate1: () => <div />,
  MeetingTemplate2: () => <div />,
  FLYER_TEMPLATE_BENEFITS_CATEGORY: {
    MeetingTemplate1: "Retirement",
    MeetingTemplate2: "Retirement",
    TopicalTemplate2: "Retirement",
    TopicalTemplate3: "Group Health",
    TopicalTemplate4: "Group Life",
    TopicalTemplate5: "Retirement",
    TopicalTemplate1: "Retirement",
  },
  FLYER_TEMPLATE_CHAR_LIMITS: {
    TopicalTemplate1: { headline: 30, subtitle: 30, body: 125, disclaimer: 425 },
    TopicalTemplate5: { body: 125 },
    MeetingTemplate1: { headline: 60, subtitle: 60, body: 200, disclaimer: 425 },
    MeetingTemplate2: { headline: 44, subtitle: 38, body: 180, disclaimer: 425 },
    MeetingTemplate3: { headline: 48, subtitle: 38, body: 150, disclaimer: 425 },
  },
  FLYER_TEMPLATES_WITH_HELP_LINE: [
    "TopicalTemplate1",
    "TopicalTemplate2",
    "TopicalTemplate3",
    "TopicalTemplate4",
    "TopicalTemplate5",
    "MeetingTemplate1",
    "MeetingTemplate2",
    "MeetingTemplate3",
  ],
  FLYER_TEMPLATES_WITH_HEADER_LOGOS: [
    "TopicalTemplate1",
    "MeetingTemplate2",
    "MeetingTemplate3",
  ],
  FLYER_TEMPLATES_WITH_HEADLINE_COLOR: [
    "TopicalTemplate1",
    "TopicalTemplate5",
    "MeetingTemplate2",
    "MeetingTemplate3",
  ],
  // Mirrors the real helpers: formatting markers (`**`, `*…*`, `{#hex}…{/}`, a
  // bullet's leading `-`) are not counted as content.
  flyerTextLength: (text: string) =>
    text
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/_([^_]+)_/g, "$1")
      .replace(/\{#[0-9a-fA-F]{6}\}|\{\/\}/g, "")
      .replace(/^-\s+/gm, "")
      .replace(/\n/g, "").length,
  clampFlyerText: (text: string, max: number) => text.slice(0, max),
  toggleFlyerMarker: (value: string, start: number, end: number, marker: string) => {
    const before = value.slice(0, start);
    const selected = value.slice(start, end);
    const after = value.slice(end);
    if (
      selected.length >= marker.length * 2 &&
      selected.startsWith(marker) &&
      selected.endsWith(marker)
    ) {
      const inner = selected.slice(marker.length, selected.length - marker.length);
      return { value: before + inner + after, start, end: start + inner.length };
    }
    if (start === end) {
      return {
        value: before + marker + marker + after,
        start: start + marker.length,
        end: start + marker.length,
      };
    }
    return {
      value: before + marker + selected + marker + after,
      start: start + marker.length,
      end: end + marker.length,
    };
  },
  toggleFlyerBullets: (value: string, start: number, end: number) => {
    const lineStart = value.lastIndexOf("\n", start - 1) + 1;
    const rawEnd = value.indexOf("\n", end);
    const lineEnd = rawEnd === -1 ? value.length : rawEnd;
    const lines = value.slice(lineStart, lineEnd).split("\n");
    const allBulleted = lines.every((line) => line.trim() === "" || /^(\s*)-\s/.test(line));
    const nextLines = lines.map((line) => {
      if (line.trim() === "") return line;
      if (allBulleted) return line.replace(/^(\s*)-\s/, "$1");
      return /^(\s*)-\s/.test(line) ? line : `- ${line}`;
    });
    const nextBlock = nextLines.join("\n");
    return {
      value: value.slice(0, lineStart) + nextBlock + value.slice(lineEnd),
      start: lineStart,
      end: lineStart + nextBlock.length,
    };
  },
}));

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }: any) =>
    open ? <div role="dialog">{children}</div> : null,
  DialogContent: ({ children }: any) => <div>{children}</div>,
  DialogTitle: ({ children }: any) => <h2>{children}</h2>,
  DialogClose: ({ children }: any) => <>{children}</>,
}));

vi.mock("@/components/ui/select", () => ({
  Select: ({ value, onValueChange, children }: any) => (
    <select
      aria-label="select"
      value={value ?? ""}
      onChange={(event) => onValueChange?.(event.target.value)}
    >
      {children}
    </select>
  ),
  SelectTrigger: () => null,
  SelectContent: ({ children }: any) => <>{children}</>,
  SelectItem: ({ value, children }: any) => (
    <option value={value}>{children}</option>
  ),
  SelectValue: () => null,
}));

vi.mock("@/components/ui/checkbox", () => ({
  Checkbox: ({ checked, onCheckedChange }: any) => (
    <input
      type="checkbox"
      checked={!!checked}
      onChange={() => onCheckedChange?.(!checked)}
    />
  ),
}));

vi.mock("@/components/ui/modalGallery", () => ({
  ModalGallery: ({ open, onOpenChange, onSelect, images }: any) =>
    open ? (
      <div
        data-testid="flyer-image-gallery"
        data-count={images?.length ?? 0}
        data-first-src={images?.[0]?.src ?? ""}
      >
        <button
          type="button"
          onClick={() => {
            onSelect?.(images?.[0]?.src ?? "");
            onOpenChange?.(false);
          }}
        >
          Pick first library image
        </button>
      </div>
    ) : null,
}));

import MarketingAssetModal from "../marketing-asset-modal";
import homepageBackgrounds from "@/data/gallery-homepage-backgrounds.json";
import { todayScheduleDayKey } from "@/lib/date";

const editingNotice = {
  id: "notice-1",
  type: "portal-notice",
  status: "Draft",
  headline: "Open Enrollment",
  body: "Body",
  startDate: "2026-01-01",
  endDate: "2026-02-01",
  createdAt: "2026-01-01T00:00:00Z",
  data: {
    noticeType: "text",
    ctaText: "",
    ctaUrl: "",
    buttonColor: "#ffffff",
  },
};

function renderModal(overrides: Record<string, unknown> = {}) {
  const onOpenChange = vi.fn();
  const onSave = vi.fn();
  const onEditFromPreview = vi.fn();
  render(
    <MarketingAssetModal
      open
      onOpenChange={onOpenChange}
      assetType="flyer"
      planName="Acme"
      planId="plan-1"
      onSave={onSave}
      onEditFromPreview={onEditFromPreview}
      {...overrides}
    />,
  );
  return { onOpenChange, onSave, onEditFromPreview };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.meetings = [];
  mocks.flyers = [];
  mocks.fetch.mockResolvedValue({
    ok: true,
    json: async () => ({ success: true }),
  });
  vi.stubGlobal("fetch", mocks.fetch);
});

describe("MarketingAssetModal", () => {
  it("renders nothing when closed", () => {
    renderModal({ open: false });

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("starts a flyer at the meeting/topical choice", () => {
    renderModal();

    expect(screen.getByText("Meeting Based")).toBeInTheDocument();
    expect(screen.getByText("Topical Flyer")).toBeInTheDocument();
    // No PDF, status, or save until the flyer is designed (final step).
    expect(screen.queryByText("Download PDF")).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Save Flyer/ })).not.toBeInTheDocument();
  });

  it("advances a meeting flyer to the meeting selection step", async () => {
    const user = userEvent.setup();
    renderModal();

    await user.click(screen.getByText("Meeting Based"));

    // Meeting flyers skip the benefit-category step: step 2 is meetings.
    expect(screen.getByText("Select meeting(s)")).toBeInTheDocument();
    expect(screen.queryByText("Select a benefit category")).not.toBeInTheDocument();
  });

  it("pre-selects the meeting a Meetings card started the flyer from", async () => {
    const cardMeeting = {
      id: "m-1",
      meeting: "Open Enrollment Session",
      meetingType: "Open Enrollment",
      client: "Acme",
      clientId: "plan-1",
      date: "2999-01-01",
      time: "10:00",
      duration: "1 hour",
      format: "Virtual",
      attendees: 0,
      status: "Upcoming",
      benefitsCategory: "Retirement",
    };
    mocks.meetings = [cardMeeting];
    const user = userEvent.setup();
    renderModal({ initialMeeting: cardMeeting });

    await user.click(screen.getByText("Meeting Based"));

    const meetingButton = screen
      .getByText("Open Enrollment Session")
      .closest("button") as HTMLElement;
    expect(meetingButton).toHaveTextContent("✓");
    // A pre-selected meeting unlocks the next step straight away.
    expect(screen.getByRole("button", { name: "Next" })).toBeEnabled();
  });

  it("pre-selects the meeting's benefit category for a Topical flyer", async () => {
    const cardMeeting = {
      id: "m-2",
      meeting: "Group Health Session",
      meetingType: "Understanding Your Benefits",
      client: "Acme",
      clientId: "plan-1",
      date: "2999-02-01",
      time: "14:00",
      duration: "1 hour",
      format: "In-Person",
      attendees: 0,
      status: "Upcoming",
      benefitsCategory: "Group Health",
    };
    mocks.meetings = [cardMeeting];
    const user = userEvent.setup();
    renderModal({ initialMeeting: cardMeeting });

    await user.click(screen.getByText("Topical Flyer"));

    expect(screen.getByText("Select a benefit category")).toBeInTheDocument();
    expect(screen.getByRole("combobox")).toHaveValue("Group Health");
  });

  it("maps a Custom-hub meeting category to Other for a Topical flyer", async () => {
    const cardMeeting = {
      id: "m-3",
      meeting: "Custom Benefit Session",
      meetingType: "Understanding Your Benefits",
      client: "Acme",
      clientId: "plan-1",
      date: "2999-03-01",
      time: "09:00",
      duration: "1 hour",
      format: "Virtual",
      attendees: 0,
      status: "Upcoming",
      benefitsCategory: "Custom",
    };
    mocks.meetings = [cardMeeting];
    const user = userEvent.setup();
    renderModal({ initialMeeting: cardMeeting });

    await user.click(screen.getByText("Topical Flyer"));

    expect(screen.getByRole("combobox")).toHaveValue("Other");
  });

  it("does not pre-select a past meeting a Meetings card handed over", async () => {
    const pastMeeting = {
      id: "m-past",
      meeting: "Past Session",
      meetingType: "Open Enrollment",
      client: "Acme",
      clientId: "plan-1",
      date: "2000-01-01",
      time: "10:00",
      duration: "1 hour",
      format: "Virtual",
      attendees: 0,
      status: "Completed",
      benefitsCategory: "Retirement",
    };
    mocks.meetings = [pastMeeting];
    const user = userEvent.setup();
    renderModal({ initialMeeting: pastMeeting });

    await user.click(screen.getByText("Meeting Based"));

    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
  });

  it("offers the meeting's existing flyers before the stepper flow", async () => {
    const cardMeeting = {
      id: "m-1",
      meeting: "Open Enrollment Session",
      meetingType: "Open Enrollment",
      client: "Acme",
      clientId: "plan-1",
      date: "2999-01-01",
      time: "10:00",
      duration: "1 hour",
      format: "Virtual",
      attendees: 0,
      status: "Upcoming",
      benefitsCategory: "Retirement",
    };
    mocks.meetings = [cardMeeting];
    mocks.flyers = [
      {
        id: "flyer-1",
        type: "flyer",
        status: "Draft",
        headline: "Existing Flyer",
        createdAt: "2026-01-02T00:00:00Z",
        data: { meetingIds: ["m-1"] },
      },
      {
        id: "flyer-other",
        type: "flyer",
        status: "Draft",
        headline: "Other Meeting Flyer",
        data: { meetingIds: ["m-2"] },
      },
    ];
    const onViewMeetingFlyer = vi.fn();
    const onEditMeetingFlyer = vi.fn();
    const user = userEvent.setup();
    renderModal({
      initialMeeting: cardMeeting,
      onViewMeetingFlyer,
      onEditMeetingFlyer,
    });

    expect(
      await screen.findByTestId("meeting-flyer-chooser"),
    ).toBeInTheDocument();
    // Before the flow: no stepper row and no "What kind of flyer?" choice yet.
    expect(screen.queryByTestId("flyer-stepper-row")).not.toBeInTheDocument();
    expect(screen.queryByText("What kind of flyer?")).not.toBeInTheDocument();
    // Only flyers that feature this meeting are listed.
    expect(screen.getByText("Existing Flyer")).toBeInTheDocument();
    expect(screen.queryByText("Other Meeting Flyer")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "View" }));
    expect(onViewMeetingFlyer).toHaveBeenCalledWith(mocks.flyers[0]);
    await user.click(screen.getByRole("button", { name: "Edit" }));
    expect(onEditMeetingFlyer).toHaveBeenCalledWith(mocks.flyers[0]);
  });

  it("starts a new flyer from the chooser with the meeting still pre-selected", async () => {
    const cardMeeting = {
      id: "m-1",
      meeting: "Open Enrollment Session",
      meetingType: "Open Enrollment",
      client: "Acme",
      clientId: "plan-1",
      date: "2999-01-01",
      time: "10:00",
      duration: "1 hour",
      format: "Virtual",
      attendees: 0,
      status: "Upcoming",
      benefitsCategory: "Retirement",
    };
    mocks.meetings = [cardMeeting];
    mocks.flyers = [
      {
        id: "flyer-1",
        type: "flyer",
        status: "Draft",
        headline: "Existing Flyer",
        data: { meetingIds: ["m-1"] },
      },
    ];
    const user = userEvent.setup();
    renderModal({
      initialMeeting: cardMeeting,
      onViewMeetingFlyer: vi.fn(),
      onEditMeetingFlyer: vi.fn(),
    });
    await screen.findByTestId("meeting-flyer-chooser");

    await user.click(
      screen.getByRole("button", { name: "Create a New Flyer" }),
    );

    expect(
      screen.queryByTestId("meeting-flyer-chooser"),
    ).not.toBeInTheDocument();
    const stepper = screen.getByTestId("flyer-stepper-row");
    expect(stepper).toBeInTheDocument();
    expect(screen.getByText("What kind of flyer?")).toBeInTheDocument();

    // Step 1 keeps a Back button to the meeting's saved flyers.
    await user.click(within(stepper).getByRole("button", { name: "Back" }));
    expect(
      await screen.findByTestId("meeting-flyer-chooser"),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("flyer-stepper-row")).not.toBeInTheDocument();

    // Creating again still pre-selects the meeting once Meeting Based is picked.
    await user.click(
      screen.getByRole("button", { name: "Create a New Flyer" }),
    );
    await user.click(screen.getByText("Meeting Based"));
    expect(
      screen.getByText("Open Enrollment Session").closest("button"),
    ).toHaveTextContent("✓");
  });

  it("skips the chooser when the meeting has no saved flyers", () => {
    const cardMeeting = {
      id: "m-1",
      meeting: "Open Enrollment Session",
      meetingType: "Open Enrollment",
      client: "Acme",
      clientId: "plan-1",
      date: "2999-01-01",
      time: "10:00",
      duration: "1 hour",
      format: "Virtual",
      attendees: 0,
      status: "Upcoming",
      benefitsCategory: "Retirement",
    };
    mocks.meetings = [cardMeeting];
    // A flyer for another meeting must not trigger the chooser.
    mocks.flyers = [
      {
        id: "flyer-other",
        type: "flyer",
        status: "Draft",
        headline: "Other Meeting Flyer",
        data: { meetingIds: ["m-2"] },
      },
    ];
    renderModal({
      initialMeeting: cardMeeting,
      onViewMeetingFlyer: vi.fn(),
      onEditMeetingFlyer: vi.fn(),
    });

    expect(screen.getByText("What kind of flyer?")).toBeInTheDocument();
    expect(
      screen.queryByTestId("meeting-flyer-chooser"),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("flyer-stepper-row")).toBeInTheDocument();
  });

  it("only offers meetings that have not happened yet", async () => {
    mocks.meetings = [
      {
        id: "past-1",
        meeting: "Past Session",
        meetingType: "Open Enrollment",
        client: "Acme",
        date: "2000-01-01",
        time: "10:00",
        duration: "1 hour",
        format: "Virtual",
        attendees: 0,
        status: "Completed",
      },
      {
        id: "next-1",
        meeting: "Future Session",
        meetingType: "Open Enrollment",
        client: "Acme",
        date: "2999-01-01",
        time: "10:00",
        duration: "1 hour",
        format: "Virtual",
        attendees: 0,
        status: "Upcoming",
      },
    ];
    const user = userEvent.setup();
    renderModal();

    await user.click(screen.getByText("Meeting Based"));

    expect(screen.getByText("Future Session")).toBeInTheDocument();
    expect(screen.queryByText("Past Session")).not.toBeInTheDocument();
  });

  it("prints an in-person meeting's address on its card", async () => {
    mocks.meetings = [
      {
        id: "in-person-street",
        meeting: "Lunch & Learn",
        meetingType: "Open Enrollment",
        client: "Acme",
        date: "2999-01-01",
        time: "10:00",
        duration: "1 hour",
        format: "In-Person",
        // The autocomplete never filled these, so only the street exists — the
        // card used to print nothing at all for the place.
        address: "400 Market Street",
        city: "",
        state: "",
        attendees: 0,
        status: "Upcoming",
      },
      {
        id: "in-person-region",
        meeting: "Room Session",
        meetingType: "Open Enrollment",
        client: "Acme",
        date: "2999-01-02",
        time: "10:00",
        duration: "1 hour",
        format: "In-Person",
        address: "1 Main Street",
        city: "Austin",
        state: "TX",
        attendees: 0,
        status: "Upcoming",
      },
    ];
    const user = userEvent.setup();
    renderModal();

    await user.click(screen.getByText("Meeting Based"));

    const streetCard = screen
      .getByText("Lunch & Learn")
      .closest("button") as HTMLElement;
    expect(streetCard).toHaveTextContent("400 Market Street");

    // The whole address prints: nothing on the line ellipsizes it.
    const placeLine = screen.getByTitle("400 Market Street");
    expect(placeLine.querySelector(".truncate")).toBeNull();
    expect(placeLine.querySelector(".break-words")).not.toBeNull();
    expect(placeLine).toHaveTextContent("400 Market Street");
    // A recorded city/state pair still wins — the shorter, more readable line.
    const regionCard = screen
      .getByText("Room Session")
      .closest("button") as HTMLElement;
    expect(regionCard).toHaveTextContent("Austin, TX");

    // The flyer itself prints the street too, not "In-Person": the summary card
    // on the editor step carries the same composed place line.
    await user.click(screen.getByText("Lunch & Learn"));
    expect(screen.getByText("1/4 selected")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Select a template")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(
      screen.getByText("Fine-tune the content for your flyer below."),
    ).toBeInTheDocument();

    expect(screen.getAllByText("400 Market Street").length).toBeGreaterThan(0);
    expect(screen.queryByText("In-Person")).not.toBeInTheDocument();
  });

  it("explains when every meeting is already past", async () => {
    mocks.meetings = [
      {
        id: "past-1",
        meeting: "Past Session",
        meetingType: "Open Enrollment",
        client: "Acme",
        date: "2000-01-01",
        time: "10:00",
        duration: "1 hour",
        format: "Virtual",
        attendees: 0,
        status: "Upcoming",
      },
    ];
    const user = userEvent.setup();
    renderModal();

    await user.click(screen.getByText("Meeting Based"));

    expect(
      screen.getByText("No upcoming meetings for this plan"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Past Session")).not.toBeInTheDocument();
  });

  it("tells the advisor the meeting picker caps at four", async () => {
    mocks.meetings = Array.from({ length: 5 }, (_, i) => ({
      id: `m-${i + 1}`,
      meeting: `Session ${i + 1}`,
      meetingType: "Open Enrollment",
      client: "Acme",
      date: "2999-01-01",
      time: "10:00",
      duration: "1 hour",
      format: "Virtual",
      attendees: 0,
      status: "Upcoming",
    }));
    const user = userEvent.setup();
    renderModal();

    await user.click(screen.getByText("Meeting Based"));
    expect(screen.getByText(/Choose up to 4 sessions on one date/)).toBeInTheDocument();

    for (const n of [1, 2, 3, 4]) {
      await user.click(screen.getByText(`Session ${n}`));
    }

    expect(screen.getByText("4/4 selected")).toBeInTheDocument();
    expect(screen.getByText("Session 5").closest("button")).toBeDisabled();
  });

  it("keeps a meeting flyer on one date by disabling other days", async () => {
    mocks.meetings = [
      {
        id: "m-1",
        meeting: "Morning Session",
        meetingType: "Open Enrollment",
        client: "Acme",
        date: "2999-01-01",
        time: "09:00",
        duration: "1 hour",
        format: "Virtual",
        attendees: 0,
        status: "Upcoming",
      },
      {
        id: "m-2",
        meeting: "Afternoon Session",
        meetingType: "Open Enrollment",
        client: "Acme",
        date: "2999-01-01",
        time: "14:00",
        duration: "1 hour",
        format: "Virtual",
        attendees: 0,
        status: "Upcoming",
      },
      {
        id: "m-3",
        meeting: "Next Day Session",
        meetingType: "Open Enrollment",
        client: "Acme",
        date: "2999-01-02",
        time: "10:00",
        duration: "1 hour",
        format: "Virtual",
        attendees: 0,
        status: "Upcoming",
      },
    ];
    const user = userEvent.setup();
    renderModal();

    await user.click(screen.getByText("Meeting Based"));
    await user.click(screen.getByText("Morning Session"));

    // A session on the same day joins the flyer…
    await user.click(screen.getByText("Afternoon Session"));
    expect(screen.getByText("2/4 selected")).toBeInTheDocument();

    // …another day cannot: disabled, with the reason spelled out on the row.
    expect(screen.getByText("Next Day Session").closest("button")).toBeDisabled();
    expect(screen.getByText(/Different date — this flyer is dated/)).toBeInTheDocument();
  });

  it("keeps the meeting template step's Back and Next in the stepper row", async () => {
    mocks.meetings = [
      {
        id: "m-1",
        meeting: "Future Session",
        meetingType: "Open Enrollment",
        client: "Acme",
        date: "2999-01-01",
        time: "10:00",
        duration: "1 hour",
        format: "Virtual",
        attendees: 0,
        status: "Upcoming",
      },
    ];
    const user = userEvent.setup();
    renderModal();

    await user.click(screen.getByText("Meeting Based"));
    await user.click(screen.getByText("Future Session"));
    await user.click(screen.getByRole("button", { name: "Next" }));

    expect(screen.getByText("Select a template")).toBeInTheDocument();
    const stepperRow = screen.getByTestId("flyer-stepper-row");
    expect(
      within(stepperRow).getByRole("button", { name: "Back" }),
    ).toBeInTheDocument();
    expect(
      within(stepperRow).getByRole("button", { name: "Next" }),
    ).toBeInTheDocument();
    // Still before Step 4: no status select or save action in the footer.
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Save Flyer/ })).not.toBeInTheDocument();
  });

  it("keeps the topical category step's Back and Next in the stepper row", async () => {
    const user = userEvent.setup();
    renderModal();

    await user.click(screen.getByText("Topical Flyer"));

    expect(screen.getByText("Select a benefit category")).toBeInTheDocument();
    const stepperRow = screen.getByTestId("flyer-stepper-row");
    // One pair, and it lives in the fixed header — the form pane repeats neither.
    expect(screen.getAllByRole("button", { name: "Back" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Next" })).toHaveLength(1);
    expect(stepperRow).toContainElement(
      within(stepperRow).getByRole("button", { name: "Back" }),
    );

    await user.click(within(stepperRow).getByRole("button", { name: "Next" }));
    expect(screen.getByText("Choose a flyer topic")).toBeInTheDocument();

    await user.click(within(stepperRow).getByRole("button", { name: "Back" }));
    expect(screen.getByText("Select a benefit category")).toBeInTheDocument();
  });

  it("keeps one Back in the fixed stepper header at the meeting editor step", async () => {
    mocks.meetings = [
      {
        id: "m-1",
        meeting: "Future Session",
        meetingType: "Open Enrollment",
        client: "Acme",
        date: "2999-01-01",
        time: "10:00",
        duration: "1 hour",
        format: "Virtual",
        attendees: 0,
        status: "Upcoming",
      },
    ];
    const user = userEvent.setup();
    renderModal();

    await user.click(screen.getByText("Meeting Based"));
    await user.click(screen.getByText("Future Session"));
    await user.click(screen.getByRole("button", { name: "Next" }));
    // Step 3: choose a design, then advance to the editor.
    await user.click(screen.getAllByText("Open Enrollment Meeting")[0]);
    await user.click(
      within(screen.getByTestId("flyer-stepper-row")).getByRole("button", { name: "Next" }),
    );

    expect(
      screen.getByText("Fine-tune the content for your flyer below."),
    ).toBeInTheDocument();

    const stepperRow = screen.getByTestId("flyer-stepper-row");
    // The header sits outside the scrolling pane, so it never scrolls away.
    expect(stepperRow.closest(".overflow-y-auto")).toBeNull();
    // Meeting flyers cap their copy (and so show counters per template).
    expect(screen.getByText(/\/44$/)).toBeInTheDocument();
    // The footer phone is prefilled and formatted as it is typed.
    expect(screen.getByDisplayValue("(877) 757-3263")).toBeInTheDocument();
    // One Back button for the whole step, and it lives in that header.
    const backButtons = screen.getAllByRole("button", { name: "Back" });
    expect(backButtons).toHaveLength(1);
    expect(stepperRow).toContainElement(backButtons[0]);

    await user.click(backButtons[0]);
    expect(screen.getByText("Select a template")).toBeInTheDocument();
  });

  it("hides the subtitle field for a template that has no subtitle slot", () => {
    renderModal({
      initialFlyerStep: 3,
      editingAsset: {
        id: "flyer-4",
        type: "flyer",
        status: "Draft",
        createdAt: "2026-01-01T00:00:00Z",
        headline: "Open Enrollment",
        body: "Body",
        data: {
          flyerTemplate: "MeetingTemplate3",
          flyerCategory: "Retirement",
          flyerSubtitle: "",
          disclaimerText: "Disclosure",
        },
      },
    });

    // MeetingTemplate3 prints no subtitle, so the field is not offered at all.
    expect(document.querySelector("#subtitle")).toBeNull();
    expect(document.querySelector("#headline")).not.toBeNull();
  });

  it("hides the subtitle field for the Benefits Hub template", () => {
    renderModal({
      initialFlyerStep: 3,
      editingAsset: {
        id: "flyer-5",
        type: "flyer",
        status: "Draft",
        createdAt: "2026-01-01T00:00:00Z",
        headline: "All Your Benefits",
        body: "Body",
        data: {
          flyerTemplate: "TopicalTemplate5",
          flyerCategory: "Retirement",
          flyerSubtitle: "",
          disclaimerText: "Disclosure",
        },
      },
    });

    // TopicalTemplate5 prints no subtitle, so the field is not offered at all.
    expect(document.querySelector("#subtitle")).toBeNull();
    expect(document.querySelector("#headline")).not.toBeNull();
  });

  it("caps the Benefits Hub body at 125 characters", () => {
    renderModal({
      initialFlyerStep: 3,
      editingAsset: {
        id: "flyer-5b",
        type: "flyer",
        status: "Draft",
        createdAt: "2026-01-01T00:00:00Z",
        headline: "All Your Benefits",
        body: "Body",
        data: {
          flyerTemplate: "TopicalTemplate5",
          flyerCategory: "Retirement",
          flyerSubtitle: "",
          disclaimerText: "Disclosure",
        },
      },
    });

    expect(screen.getByText("4/125")).toBeInTheDocument();
  });

  it("offers a footer email alongside the phone — either, both, or neither", async () => {
    renderModal({
      initialFlyerStep: 3,
      editingAsset: {
        id: "flyer-contact",
        type: "flyer",
        status: "Draft",
        createdAt: "2026-01-01T00:00:00Z",
        headline: "Open Enrollment",
        body: "Body",
        data: {
          flyerTemplate: "TopicalTemplate1",
          flyerCategory: "Retirement",
          flyerSubtitle: "Subtitle",
          disclaimerText: "Disclosure",
          contactPhone: "8777573263",
          contactEmail: "",
        },
      },
    });

    const email = document.querySelector("#flyerContactEmail") as HTMLInputElement;
    expect(email).not.toBeNull();
    expect(screen.getByDisplayValue("(877) 757-3263")).toBeInTheDocument();

    // Typing an email sends both channels to the live preview (the preview
    // shows a brief skeleton while a flyer step first loads).
    fireEvent.change(email, { target: { value: "advisor@example.com" } });
    await waitFor(() =>
      expect(screen.getByTestId("flyer-preview")).toHaveAttribute(
        "data-contact-email",
        "advisor@example.com",
      ),
    );
    expect(screen.getByTestId("flyer-preview")).toHaveAttribute(
      "data-contact-phone",
      "8777573263",
    );

    // Clearing the phone leaves the email on its own.
    fireEvent.change(document.querySelector("#flyerContactPhone")!, {
      target: { value: "" },
    });
    expect(screen.getByTestId("flyer-preview")).toHaveAttribute(
      "data-contact-phone",
      "",
    );
    expect(screen.getByTestId("flyer-preview")).toHaveAttribute(
      "data-contact-email",
      "advisor@example.com",
    );
  });

  it("caps the footer email at the footer's maximum length", () => {
    renderModal({ initialFlyerStep: 3 });

    const email = document.querySelector(
      "#flyerContactEmail",
    ) as HTMLInputElement;
    expect(email).not.toBeNull();
    expect(email).toHaveAttribute("maxlength", "40");

    fireEvent.change(email, {
      target: { value: `${"a".repeat(60)}@example.com` },
    });

    expect(email.value).toHaveLength(40);
    expect(screen.getByText("40/40")).toBeInTheDocument();
  });

  it("lets the advisor hide the QR code link from the footer", async () => {
    renderModal({ initialFlyerStep: 3 });

    const toggle = screen.getByRole("checkbox", {
      name: /show qr code link on the footer/i,
    });
    expect(toggle).toBeChecked();

    await waitFor(
      () =>
        expect(screen.getByTestId("flyer-preview")).toHaveAttribute(
          "data-show-qr-link",
          "true",
        ),
      { timeout: 2_000 },
    );

    fireEvent.click(toggle);
    expect(toggle).not.toBeChecked();
    expect(screen.getByTestId("flyer-preview")).toHaveAttribute(
      "data-show-qr-link",
      "false",
    );
  });

  it("restores a saved hidden QR link setting", async () => {
    renderModal({
      initialFlyerStep: 3,
      editingAsset: {
        id: "flyer-qr-hidden",
        type: "flyer",
        status: "Draft",
        createdAt: "2026-01-01T00:00:00Z",
        headline: "Open Enrollment",
        body: "Body",
        data: {
          flyerTemplate: "TopicalTemplate1",
          flyerCategory: "Retirement",
          flyerSubtitle: "Subtitle",
          disclaimerText: "Disclosure",
          flyerShowQrLink: false,
        },
      },
    });

    expect(
      screen.getByRole("checkbox", {
        name: /show qr code link on the footer/i,
      }),
    ).not.toBeChecked();
    await waitFor(
      () =>
        expect(screen.getByTestId("flyer-preview")).toHaveAttribute(
          "data-show-qr-link",
          "false",
        ),
      { timeout: 2_000 },
    );
  });

  it("defaults the QR footer scan text to Scan to save your seat and previews edits", async () => {
    renderModal({ initialFlyerStep: 3 });

    const input = screen.getByLabelText("Footer scan text") as HTMLInputElement;
    expect(input.value).toBe("Scan to save your seat");
    expect(input).toHaveAttribute("maxLength", "80");
    expect(screen.getByText("22/80")).toBeInTheDocument();

    await waitFor(
      () =>
        expect(screen.getByTestId("flyer-preview")).toHaveAttribute(
          "data-scan-text",
          "Scan to save your seat",
        ),
      { timeout: 2_000 },
    );

    fireEvent.change(input, { target: { value: "Tap to enroll today" } });
    expect(screen.getByTestId("flyer-preview")).toHaveAttribute(
      "data-scan-text",
      "Tap to enroll today",
    );

    fireEvent.change(input, { target: { value: "x".repeat(120) } });
    expect(input.value).toHaveLength(80);
  });

  it("restores a saved footer scan text", async () => {
    renderModal({
      initialFlyerStep: 3,
      editingAsset: {
        id: "flyer-scan-text",
        type: "flyer",
        status: "Draft",
        createdAt: "2026-01-01T00:00:00Z",
        headline: "Open Enrollment",
        body: "Body",
        data: {
          flyerTemplate: "TopicalTemplate1",
          flyerCategory: "Retirement",
          flyerSubtitle: "Subtitle",
          disclaimerText: "Disclosure",
          flyerScanText: "Scan to book",
        },
      },
    });

    expect(
      (screen.getByLabelText("Footer scan text") as HTMLInputElement).value,
    ).toBe("Scan to book");
    await waitFor(
      () =>
        expect(screen.getByTestId("flyer-preview")).toHaveAttribute(
          "data-scan-text",
          "Scan to book",
        ),
      { timeout: 2_000 },
    );
  });

  it("offers the Benefits Hub template in the topical picker", async () => {
    const user = userEvent.setup();
    renderModal();

    await user.click(screen.getByText("Topical Flyer"));
    await user.click(
      within(screen.getByTestId("flyer-stepper-row")).getByRole("button", { name: "Next" }),
    );

    expect(screen.getByText("Choose a flyer topic")).toBeInTheDocument();
    expect(screen.getByText("Benefits Hub Overview")).toBeInTheDocument();
  });

  it("offers the Default Image Library for the custom header image", async () => {
    const user = userEvent.setup();
    renderModal({
      initialFlyerStep: 3,
      editingAsset: {
        id: "flyer-gallery",
        type: "flyer",
        status: "Draft",
        createdAt: "2026-01-01T00:00:00Z",
        headline: "Open Enrollment",
        body: "Body",
        data: {
          flyerTemplate: "TopicalTemplate1",
          flyerCategory: "Retirement",
          flyerSubtitle: "Subtitle",
          disclaimerText: "Disclosure",
        },
      },
    });

    await user.click(
      screen.getByRole("button", { name: "Default image library" }),
    );

    const gallery = screen.getByTestId("flyer-image-gallery");
    // The same curated homepage set Create Client's Hero Banner Image offers.
    expect(gallery).toHaveAttribute(
      "data-count",
      String(homepageBackgrounds.length),
    );
    expect(gallery).toHaveAttribute(
      "data-first-src",
      homepageBackgrounds[0].src,
    );

    await user.click(
      screen.getByRole("button", { name: "Pick first library image" }),
    );

    // The picked image becomes the custom header image (and its preview).
    expect(screen.getByAltText("Custom flyer header")).toHaveAttribute(
      "src",
      homepageBackgrounds[0].src,
    );
    expect(screen.queryByTestId("flyer-image-gallery")).toBeNull();
  });

  it("focuses the matching Step 4 field when a flyer region is clicked", async () => {
    renderModal({
      initialFlyerStep: 3,
      editingAsset: {
        id: "flyer-editable",
        type: "flyer",
        status: "Draft",
        createdAt: "2026-01-01T00:00:00Z",
        headline: "Open Enrollment",
        body: "Body",
        data: {
          flyerTemplate: "TopicalTemplate1",
          flyerCategory: "Retirement",
          flyerSubtitle: "Subtitle",
          disclaimerText: "Disclosure",
          contactPhone: "8777573263",
          contactEmail: "advisor@example.com",
        },
      },
    });

    // Step 4's preview waits out its brief loading skeleton.
    await waitFor(() =>
      expect(screen.getByTestId("flyer-preview")).toBeInTheDocument(),
    );

    const cases: [string, string][] = [
      ["headline", "headline"],
      ["subtitle", "subtitle"],
      ["body", "body"],
      ["contactPhone", "flyerContactPhone"],
      ["contactEmail", "flyerContactEmail"],
      ["scanText", "flyerScanText"],
      ["qrLink", "flyerQrUrl"],
      ["headerImage", "flyer-image"],
      ["headerLogos", "flyer-header-logos"],
      ["disclaimer", "disclaimer"],
    ];
    for (const [region, fieldId] of cases) {
      fireEvent.click(screen.getByTestId(`flyer-hotspot-${region}`));
      const target = document.getElementById(fieldId);
      expect(target, fieldId).not.toBeNull();
      // A section without its own input (custom header image) focuses a child control.
      expect(
        target === document.activeElement || target!.contains(document.activeElement),
        fieldId,
      ).toBe(true);
    }
  });

  it("shows the blue Edit pencil on hover and focuses the field from it", async () => {
    renderModal({
      initialFlyerStep: 3,
      editingAsset: {
        id: "flyer-blue-button",
        type: "flyer",
        status: "Draft",
        createdAt: "2026-01-01T00:00:00Z",
        headline: "Open Enrollment",
        body: "Body",
        data: {
          flyerTemplate: "TopicalTemplate1",
          flyerCategory: "Retirement",
          flyerSubtitle: "Subtitle",
          disclaimerText: "Disclosure",
          contactPhone: "8777573263",
          contactEmail: "advisor@example.com",
        },
      },
    });

    await waitFor(() =>
      expect(screen.getByTestId("flyer-preview")).toBeInTheDocument(),
    );

    const cases: [string, string, string][] = [
      ["headline", "headline", "Edit headline"],
      ["subtitle", "subtitle", "Edit subtitle"],
      ["body", "body", "Edit body"],
      ["contactPhone", "flyerContactPhone", "Edit phone number"],
      ["contactEmail", "flyerContactEmail", "Edit email address"],
      ["scanText", "flyerScanText", "Edit scan text"],
      ["qrLink", "flyerQrUrl", "Edit QR code link"],
      ["headerImage", "flyer-image", "Edit header image"],
      ["headerLogos", "flyer-header-logos", "Edit header logos"],
      ["disclaimer", "disclaimer", "Edit disclosure"],
    ];
    for (const [region, fieldId, label] of cases) {
      fireEvent.mouseOver(screen.getByTestId(`flyer-hotspot-${region}`));
      const pencil = screen.getByRole("button", { name: label });
      expect(pencil.className).toContain("bg-blue-500");

      fireEvent.click(pencil);
      const target = document.getElementById(fieldId);
      expect(target, fieldId).not.toBeNull();
      expect(
        target === document.activeElement || target!.contains(document.activeElement),
        fieldId,
      ).toBe(true);

      fireEvent.mouseLeave(screen.getByTestId("flyer-preview-frame"));
      expect(screen.queryByRole("button", { name: label })).toBeNull();
    }
  });

  it("exits Full view to focus the field behind a clicked flyer region", async () => {
    const user = userEvent.setup();
    renderModal({
      initialFlyerStep: 3,
      editingAsset: {
        id: "flyer-editable-full",
        type: "flyer",
        status: "Draft",
        createdAt: "2026-01-01T00:00:00Z",
        headline: "Open Enrollment",
        body: "Body",
        data: {
          flyerTemplate: "TopicalTemplate1",
          flyerCategory: "Retirement",
          flyerSubtitle: "Subtitle",
          disclaimerText: "Disclosure",
        },
      },
    });

    await waitFor(() =>
      expect(screen.getByTestId("flyer-preview")).toBeInTheDocument(),
    );
    await user.click(screen.getByRole("button", { name: "Full view" }));
    expect(document.getElementById("headline")).toBeNull();

    fireEvent.click(screen.getByTestId("flyer-hotspot-headline"));

    await waitFor(() => {
      expect(document.getElementById("headline")).not.toBeNull();
      expect(document.getElementById("headline")).toHaveFocus();
    });
  });

  it("places the flyer theme right before the headline field", () => {
    renderModal({
      initialFlyerStep: 3,
      editingAsset: {
        id: "flyer-6",
        type: "flyer",
        status: "Draft",
        createdAt: "2026-01-01T00:00:00Z",
        headline: "Open Enrollment",
        body: "Body",
        data: {
          flyerTemplate: "TopicalTemplate3",
          flyerCategory: "Retirement",
          disclaimerText: "Disclosure",
        },
      },
    });

    const theme = screen.getByRole("radiogroup", { name: "Flyer theme" });
    const imageLabel = screen.getByText(/Custom header image/, {
      selector: "label",
    });
    const headlineLabel = document.querySelector('label[for="headline"]')!;
    // Theme now sits after the image upload and immediately before Headline.
    expect(
      imageLabel.compareDocumentPosition(theme) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      theme.compareDocumentPosition(headlineLabel) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("offers additional header logos above the custom header image", () => {
    renderModal({
      initialFlyerStep: 3,
      editingAsset: {
        id: "flyer-7",
        type: "flyer",
        status: "Draft",
        createdAt: "2026-01-01T00:00:00Z",
        headline: "Open Enrollment",
        body: "Body",
        data: {
          flyerTemplate: "MeetingTemplate2",
          flyerCategory: "Retirement",
          disclaimerText: "Disclosure",
        },
      },
    });

    const logos = screen.getByText(/Additional header logos/, { selector: "label" });
    const imageLabel = screen.getByText(/Custom header image/, { selector: "label" });
    // The band's logos are chosen before its artwork.
    expect(
      logos.compareDocumentPosition(imageLabel) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it.each([
    "TopicalTemplate1",
    "MeetingTemplate2",
    "MeetingTemplate3",
  ])("offers the logo band section on %s", (flyerTemplate) => {
    renderModal({
      initialFlyerStep: 3,
      editingAsset: {
        id: `flyer-${flyerTemplate}`,
        type: "flyer",
        status: "Draft",
        createdAt: "2026-01-01T00:00:00Z",
        headline: "Open Enrollment",
        body: "Body",
        data: {
          flyerTemplate,
          flyerCategory: "Retirement",
          disclaimerText: "Disclosure",
        },
      },
    });

    expect(
      screen.getByText(/Additional header logos/, { selector: "label" }),
    ).toBeInTheDocument();
  });

  it("hides the logo band section on a template without one", () => {
    renderModal({
      initialFlyerStep: 3,
      editingAsset: {
        id: "flyer-8",
        type: "flyer",
        status: "Draft",
        createdAt: "2026-01-01T00:00:00Z",
        headline: "Open Enrollment",
        body: "Body",
        data: {
          flyerTemplate: "TopicalTemplate2",
          flyerCategory: "Retirement",
          disclaimerText: "Disclosure",
        },
      },
    });

    expect(
      screen.queryByText(/Additional header logos/, { selector: "label" }),
    ).not.toBeInTheDocument();
  });

  it("keeps the subtitle field for a template that prints one", () => {
    renderModal({
      initialFlyerStep: 3,
      editingAsset: {
        id: "flyer-5",
        type: "flyer",
        status: "Draft",
        createdAt: "2026-01-01T00:00:00Z",
        headline: "Open Enrollment",
        body: "Body",
        data: {
          flyerTemplate: "MeetingTemplate2",
          flyerCategory: "Retirement",
          flyerSubtitle: "Join us for this important session",
          disclaimerText: "Disclosure",
        },
      },
    });

    expect(document.querySelector("#subtitle")).not.toBeNull();
  });

  it("defaults a meeting flyer's headline to the label the flyer prints", async () => {
    mocks.meetings = [
      {
        id: "m-1",
        meeting: "Open Enrollment",
        meetingType: "Open Enrollment",
        client: "Acme",
        date: "2999-01-01",
        time: "10:00",
        duration: "1 hour",
        format: "Virtual",
        attendees: 0,
        status: "Upcoming",
      },
    ];
    const user = userEvent.setup();
    renderModal();

    await user.click(screen.getByText("Meeting Based"));
    await user.click(screen.getByText("Open Enrollment"));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getAllByText("Open Enrollment Meeting")[0]);
    await user.click(
      within(screen.getByTestId("flyer-stepper-row")).getByRole("button", { name: "Next" }),
    );

    // The input reads the way the flyer prints it ("Join Us for Open Enrollment");
    // the template strips its own prefix so it never doubles.
    expect(document.querySelector("#headline")).toHaveTextContent(
      "Join Us for Open Enrollment",
    );
  });

  it("prints the Spanish default headline once the flyer switches language", async () => {
    mocks.meetings = [
      {
        id: "m-1",
        meeting: "Open Enrollment",
        meetingType: "Open Enrollment",
        client: "Acme",
        date: "2999-01-01",
        time: "10:00",
        duration: "1 hour",
        format: "Virtual",
        attendees: 0,
        status: "Upcoming",
      },
    ];
    const user = userEvent.setup();
    renderModal();

    await user.click(screen.getByText("Meeting Based"));
    await user.click(screen.getByText("Open Enrollment"));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getAllByText("Open Enrollment Meeting")[0]);
    await user.click(
      within(screen.getByTestId("flyer-stepper-row")).getByRole("button", { name: "Next" }),
    );

    const headlineInput = document.querySelector("#headline") as HTMLElement;
    expect(headlineInput).toHaveTextContent("Join Us for Open Enrollment");

    // The untouched sample follows the flyer's language, in both directions.
    await user.click(screen.getByRole("button", { name: "Español" }));
    expect(headlineInput).toHaveTextContent("Acompáñenos a Inscripción Abierta");

    await user.click(screen.getByRole("button", { name: "English" }));
    expect(headlineInput).toHaveTextContent("Join Us for Open Enrollment");
  });

  it("keeps a headline the advisor typed when the language changes", async () => {
    mocks.meetings = [
      {
        id: "m-1",
        meeting: "Open Enrollment",
        meetingType: "Open Enrollment",
        client: "Acme",
        date: "2999-01-01",
        time: "10:00",
        duration: "1 hour",
        format: "Virtual",
        attendees: 0,
        status: "Upcoming",
      },
    ];
    const user = userEvent.setup();
    renderModal();

    await user.click(screen.getByText("Meeting Based"));
    await user.click(screen.getByText("Open Enrollment"));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getAllByText("Open Enrollment Meeting")[0]);
    await user.click(
      within(screen.getByTestId("flyer-stepper-row")).getByRole("button", { name: "Next" }),
    );

    const headlineInput = document.querySelector("#headline") as HTMLElement;
    headlineInput.textContent = "Plan Update";
    fireEvent.input(headlineInput);

    await user.click(screen.getByRole("button", { name: "Español" }));
    expect(headlineInput).toHaveTextContent("Plan Update");
  });

  it("hides the footer status and save until the topical editor step", async () => {
    const user = userEvent.setup();
    renderModal();

    await user.click(screen.getByText("Topical Flyer"));
    await user.click(screen.getByText("Next"));

    // Step 3: the flyer-topic grid.
    expect(screen.getByText("Choose a flyer topic")).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Save Flyer/ })).not.toBeInTheDocument();

    await user.click(screen.getByText("All Your Benefits, One Place"));

    // Step 4: the editor restores the footer actions.
    expect(screen.getByDisplayValue("Draft")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Save Flyer/ })).toBeInTheDocument();
  });

  it("jumps directly to the flyer editor with initialFlyerStep", () => {
    renderModal({ initialFlyerStep: 3 });

    expect(
      screen.getByText("Fine-tune the content for your flyer below."),
    ).toBeInTheDocument();
    expect(screen.getByText("Download PDF")).toBeInTheDocument();
    // Step 4 keeps the status select and save action.
    expect(screen.getByDisplayValue("Draft")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Save Flyer/ })).toBeInTheDocument();
  });

  it("starts the Language row at the left edge of the editor step", () => {
    renderModal({ initialFlyerStep: 3 });

    // The label leads the row and the toggle follows it — the step's other
    // fields all start at the left edge, so this must too.
    const label = screen.getByText("Language:");
    const row = label.parentElement!.parentElement as HTMLElement;
    expect(row).toHaveClass("justify-between");
    expect(row).not.toHaveClass("justify-end");
    expect(within(row).getByRole("button", { name: "English" })).toBeInTheDocument();
    expect(within(row).getByRole("button", { name: "Español" })).toBeInTheDocument();
  });

  it("offers the Spanish help line now that every flyer ends in QRFooter", () => {
    // MeetingTemplate1 is the default here; it used to end in the compact footer.
    renderModal({ initialFlyerStep: 3 });

    expect(screen.getByLabelText("Add Spanish help line")).toBeInTheDocument();
  });

  it("offers the plan's four flyer themes and repaints the preview", async () => {
    const user = userEvent.setup();
    renderModal({ initialFlyerStep: 3 });

    expect(
      screen.getByRole("radiogroup", { name: "Flyer theme" }),
    ).toBeInTheDocument();
    for (const label of ["Primary", "Secondary", "Light", "Dark"]) {
      expect(screen.getByRole("radio", { name: label })).toBeInTheDocument();
    }

    // A new flyer starts on Dark, and the preview is behind its image skeleton.
    expect(screen.getByRole("radio", { name: "Dark" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await waitFor(
      () =>
        expect(screen.getByTestId("flyer-preview")).toHaveAttribute(
          "data-bg",
          "#111111",
        ),
      { timeout: 2_000 },
    );

    await user.click(screen.getByRole("radio", { name: "Light" }));

    expect(screen.getByRole("radio", { name: "Light" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByRole("radio", { name: "Dark" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    // The theme is the colour every band on the flyer wears.
    expect(screen.getByTestId("flyer-preview")).toHaveAttribute(
      "data-bg",
      "#f3f3f3",
    );
    // Light and Dark leave the template's own gold in place.
    expect(screen.getByTestId("flyer-preview")).not.toHaveAttribute(
      "data-accent",
    );
  });

  it("recolours the headline accents with a brand theme", async () => {
    const user = userEvent.setup();
    renderModal({ initialFlyerStep: 3 });

    await user.click(screen.getByRole("radio", { name: "Primary" }));
    await waitFor(
      () =>
        expect(screen.getByTestId("flyer-preview")).toHaveAttribute(
          "data-accent",
        ),
      { timeout: 2_000 },
    );
    const primaryAccent = screen
      .getByTestId("flyer-preview")
      .getAttribute("data-accent");

    // Secondary is a different colour, so the two brand themes are distinct.
    await user.click(screen.getByRole("radio", { name: "Secondary" }));
    await waitFor(
      () =>
        expect(
          screen.getByTestId("flyer-preview").getAttribute("data-accent"),
        ).not.toBe(primaryAccent),
      { timeout: 2_000 },
    );
  });

  it("offers a Color button under the headline that cues the theme colour inside the input", async () => {
    const user = userEvent.setup();
    renderModal({
      initialFlyerStep: 3,
      editingAsset: {
        id: "flyer-color",
        type: "flyer",
        status: "Draft",
        createdAt: "2026-01-01T00:00:00Z",
        headline: "All Your Benefits.\nOne Place.",
        body: "Body",
        data: {
          flyerTemplate: "TopicalTemplate1",
          flyerCategory: "Retirement",
          flyerSubtitle: "Subtitle",
          disclaimerText: "Disclosure",
        },
      },
    });

    const button = screen.getByRole("button", { name: "Color headline" });
    expect(button).toHaveAttribute("aria-pressed", "true");
    await waitFor(
      () =>
        expect(screen.getByTestId("flyer-preview")).toHaveAttribute(
          "data-headline-color",
          "true",
        ),
      { timeout: 2_000 },
    );

    // Dark (the opening theme) keeps TopicalTemplate1's own gold — the field
    // paints the closing line in that actual colour.
    const accentRun = () =>
      document
        .getElementById("headline")!
        .querySelector('[data-headline-color="accent"]');
    expect(accentRun()).toHaveTextContent("One Place.");
    expect(accentRun()).toHaveStyle({ color: "#ce8c2b" });
    expect(screen.getByTestId("headline-accent-swatch")).toHaveStyle({
      backgroundColor: "#ce8c2b",
    });

    // A brand theme moves the cue and the button's swatch to the plan's accent.
    await user.click(screen.getByRole("radio", { name: "Primary" }));
    expect(accentRun()).toHaveStyle({ color: "#111111" });
    expect(screen.getByTestId("headline-accent-swatch")).toHaveStyle({
      backgroundColor: "#111111",
    });

    // Switching Color off removes the cue and tells the template to print plain ink.
    await user.click(button);
    expect(button).toHaveAttribute("aria-pressed", "false");
    expect(accentRun()).toBeNull();
    expect(screen.getByTestId("flyer-preview")).toHaveAttribute(
      "data-headline-color",
      "false",
    );
  });

  it("opens TopicalTemplate1 with Color on and keeps a typed headline across theme changes", async () => {
    const user = userEvent.setup();
    renderModal();

    await user.click(screen.getByText("Topical Flyer"));
    await user.click(screen.getByText("Next"));
    await user.click(screen.getByText("All Your Benefits, One Place"));

    const button = screen.getByRole("button", { name: "Color headline" });
    expect(button).toHaveAttribute("aria-pressed", "true");

    const input = document.getElementById("headline") as HTMLElement;
    input.textContent = "Your benefits, one place";
    fireEvent.input(input);
    await user.click(button);
    expect(button).toHaveAttribute("aria-pressed", "false");

    await user.click(screen.getByRole("radio", { name: "Light" }));

    // The template-defaults effect must not re-seed (and reset) the copy when
    // only the Flyer theme changes.
    expect(input).toHaveTextContent("Your benefits, one place");
    expect(screen.getByRole("button", { name: "Color headline" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("colors the highlighted headline text instead of the designed portion", async () => {
    const user = userEvent.setup();
    renderModal();

    await user.click(screen.getByText("Topical Flyer"));
    await user.click(screen.getByText("Next"));
    await user.click(screen.getByText("All Your Benefits, One Place"));

    const field = document.getElementById("headline") as HTMLElement;
    const button = screen.getByRole("button", { name: "Color headline" });
    expect(field.querySelector('[data-headline-color="accent"]')).toHaveTextContent(
      "One Place.",
    );

    // No selection: Color switches the whole-headline cue off.
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-pressed", "false");
    expect(field.querySelector('[data-headline-color="accent"]')).toBeNull();

    // Highlight "All Your Benefits." and color exactly that selection.
    const textNode = field.querySelector("span")!.firstChild!;
    const range = document.createRange();
    range.setStart(textNode, 0);
    range.setEnd(textNode, "All Your Benefits.".length);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    fireEvent.click(button);

    expect(button).toHaveAttribute("aria-pressed", "true");
    expect(
      field.querySelector('[data-headline-color="accent"]'),
    ).toHaveTextContent("All Your Benefits.");
    expect(field.textContent).toBe("All Your Benefits. One Place.");
    await waitFor(
      () =>
        expect(screen.getByTestId("flyer-preview")).toHaveAttribute(
          "data-headline-color",
          "true",
        ),
      { timeout: 2_000 },
    );
  });

  it("uncolors the default colored portion when it is highlighted", async () => {
    const user = userEvent.setup();
    renderModal();

    await user.click(screen.getByText("Topical Flyer"));
    await user.click(screen.getByText("Next"));
    await user.click(screen.getByText("All Your Benefits, One Place"));

    const field = document.getElementById("headline") as HTMLElement;
    const button = screen.getByRole("button", { name: "Color headline" });
    const accentSpan = field.querySelector('[data-headline-color="accent"]')!;
    expect(accentSpan).toHaveTextContent("One Place.");

    // Highlight the designed colored portion and press Color: it becomes
    // plain instead of being wrapped in another accent marker.
    const textNode = accentSpan.firstChild!;
    const range = document.createRange();
    range.setStart(textNode, 0);
    range.setEnd(textNode, "One Place.".length);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    fireEvent.click(button);

    expect(button).toHaveAttribute("aria-pressed", "false");
    expect(field.querySelector('[data-headline-color="accent"]')).toBeNull();
    expect(field.textContent).toBe("All Your Benefits. One Place.");
    await waitFor(
      () =>
        expect(screen.getByTestId("flyer-preview")).toHaveAttribute(
          "data-headline-color",
          "false",
        ),
      { timeout: 2_000 },
    );
  });

  it("offers Color controls for Headline, Subtitle and Body on every flyer template", () => {
    renderModal({ initialFlyerStep: 3 });

    expect(
      screen.getByRole("button", { name: "Color headline" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Color subtitle" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Color body text" }),
    ).toBeInTheDocument();
  });

  it("toggles the subtitle and body Color flags into the live preview", async () => {
    renderModal({
      initialFlyerStep: 3,
      editingAsset: {
        id: "flyer-subtitle-body-color",
        type: "flyer",
        status: "Draft",
        createdAt: "2026-01-01T00:00:00Z",
        headline: "All Your Benefits.\nOne Place.",
        body: "Body",
        flyerSubtitle: "Subtitle",
        data: {
          flyerTemplate: "TopicalTemplate1",
          flyerCategory: "Retirement",
          flyerSubtitle: "Subtitle",
          disclaimerText: "Disclosure",
        },
      },
    });

    const subtitleButton = screen.getByRole("button", { name: "Color subtitle" });
    const bodyButton = screen.getByRole("button", { name: "Color body text" });
    expect(subtitleButton).toHaveAttribute("aria-pressed", "true");
    // Body Text has no designed colored portion, so its Color button starts off.
    expect(bodyButton).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(subtitleButton);
    expect(subtitleButton).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(bodyButton);
    expect(bodyButton).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(bodyButton);
    expect(bodyButton).toHaveAttribute("aria-pressed", "false");

    await waitFor(
      () => {
        const preview = screen.getByTestId("flyer-preview");
        expect(preview).toHaveAttribute("data-subtitle-color", "false");
        expect(preview).toHaveAttribute("data-body-color", "false");
      },
      { timeout: 2_000 },
    );
  });

  it("offers a Custom theme with its own colour picker", async () => {
    const user = userEvent.setup();
    renderModal({ initialFlyerStep: 3 });

    const custom = screen.getByRole("radio", { name: "Custom" });
    expect(custom).toHaveAttribute("aria-checked", "false");
    // The picker only appears once Custom is the selected theme.
    expect(
      screen.queryByLabelText("Custom theme colour"),
    ).not.toBeInTheDocument();

    await user.click(custom);
    expect(custom).toHaveAttribute("aria-checked", "true");
    const picker = screen.getByLabelText("Custom theme colour");

    // Any hex drives the band colour and the headline accent.
    fireEvent.change(picker, { target: { value: "#7c3aed" } });

    await waitFor(
      () =>
        expect(screen.getByTestId("flyer-preview")).toHaveAttribute(
          "data-bg",
          "#7c3aed",
        ),
      { timeout: 2_000 },
    );
    expect(screen.getByTestId("flyer-preview")).toHaveAttribute(
      "data-accent",
      "#7c3aed",
    );
  });

  it("offers English help instead once the flyer is set to Spanish", async () => {
    const user = userEvent.setup();
    renderModal({
      initialFlyerStep: 3,
      editingAsset: {
        id: "flyer-3",
        type: "flyer",
        status: "Draft",
        createdAt: "2026-01-01T00:00:00Z",
        headline: "Headline",
        body: "Body",
        data: {
          flyerTemplate: "MeetingTemplate2",
          flyerCategory: "Retirement",
          flyerSubtitle: "Subtitle",
          disclaimerText: "Disclosure",
        },
      },
    });

    // The language toggle flips which language the badge offers.
    await user.click(screen.getByRole("button", { name: "Español" }));

    expect(
      screen.queryByLabelText("Add Spanish help line"),
    ).not.toBeInTheDocument();
    const toggle = screen.getByLabelText("Add English help line");
    await user.click(toggle);

    expect(toggle).toBeChecked();
    await waitFor(
      () => expect(screen.getByText("Listen in English")).toBeInTheDocument(),
      { timeout: 2_000 },
    );
  });

  it("prints Ayuda en español in the footer once the help line is ticked", async () => {
    const user = userEvent.setup();
    renderModal({
      initialFlyerStep: 3,
      editingAsset: {
        id: "flyer-2",
        type: "flyer",
        status: "Draft",
        createdAt: "2026-01-01T00:00:00Z",
        headline: "Headline",
        body: "Body",
        data: {
          flyerTemplate: "MeetingTemplate2",
          flyerCategory: "Retirement",
          flyerSubtitle: "Subtitle",
          disclaimerText: "Disclosure",
        },
      },
    });

    const toggle = screen.getByLabelText("Add Spanish help line");
    expect(toggle).not.toBeChecked();
    // The preview starts behind a short image-loading skeleton.
    await waitFor(
      () => expect(screen.queryByText("Ayuda en español")).not.toBeInTheDocument(),
      { timeout: 2_000 },
    );

    await user.click(toggle);

    expect(toggle).toBeChecked();
    await waitFor(
      () => expect(screen.getByText("Ayuda en español")).toBeInTheDocument(),
      { timeout: 2_000 },
    );
  });

  it("renders preview-only flyers without form actions", () => {
    renderModal({
      previewOnly: true,
      editingAsset: {
        id: "flyer-1",
        type: "flyer",
        status: "Published",
        createdAt: "2026-01-01T00:00:00Z",
        headline: "Headline",
        body: "Body",
        data: {
          flyerTemplate: "MeetingTemplate1",
          flyerCategory: "Retirement",
          flyerSubtitle: "Subtitle",
          flyerQrUrl: "https://hub.example",
          disclaimerText: "Disclosure",
        },
      },
    });

    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Save Flyer/ })).not.toBeInTheDocument();
  });

  it("asks a portal notice to pick an element", () => {
    renderModal({ assetType: "portal-notice" });

    expect(screen.getByText("Portal Notice Element")).toBeInTheDocument();
    expect(screen.getByText("Top Banner")).toBeInTheDocument();
    expect(screen.getByText("Pop-Up")).toBeInTheDocument();
    expect(screen.getByText("News & Event Post")).toBeInTheDocument();
  });

  it("skips the picker with initialPortalElement", () => {
    renderModal({
      assetType: "portal-notice",
      initialPortalElement: "top-banner",
    });

    // The picker slide stays mounted; selecting an element slides it off-screen.
    const slider = screen
      .getByText("Portal Notice Element")
      .closest('[style*="translateX"]');
    expect(slider).toHaveStyle({ transform: "translateX(-100%)" });
    expect(screen.getByRole("button", { name: /Save Portal Notice/ })).toBeInTheDocument();
  });

  it("writes the active notice type in white on the accent-blue fill", async () => {
    const user = userEvent.setup();
    renderModal({
      assetType: "portal-notice",
      initialPortalElement: "top-banner",
    });

    // Text Banner is the default, so it is the one wearing the fill; dark mode
    // swaps that fill to accent-blue and the label must stay white on it.
    const textBanner = screen.getByRole("button", { name: "Text Banner" });
    expect(textBanner.className).toContain("text-white");
    expect(textBanner.className).not.toContain("dark:text-gray-900");
    expect(
      screen.getByRole("button", { name: "Countdown Banner" }).className,
    ).not.toContain("text-white");

    await user.click(
      screen.getByRole("button", { name: "Countdown Banner" }),
    );

    const active = screen.getByRole("button", { name: "Countdown Banner" });
    expect(active.className).toContain("dark:bg-accent-blue");
    expect(active.className).toContain("dark:text-white");
    expect(active.className).not.toContain("dark:text-gray-900");
  });

  it("ticks Today on the Start date and fills it with the app's day", async () => {
    const user = userEvent.setup();
    renderModal({
      assetType: "portal-notice",
      initialPortalElement: "top-banner",
    });

    const startDate = document.getElementById("startDate") as HTMLInputElement;
    const todayTick = screen.getByRole("checkbox", {
      name: "Today",
    }) as HTMLInputElement;

    // Nothing chosen yet, so the tick is clear.
    expect(startDate.value).toBe("");
    expect(todayTick.checked).toBe(false);

    await user.click(todayTick);

    // One click writes the scheduling day — the same key the rest of the app
    // validates a notice's window against.
    expect(startDate.value).toBe(todayScheduleDayKey());
    expect(todayTick.checked).toBe(true);

    // It states a fact about the field, so unticking it clears the date again.
    await user.click(todayTick);
    expect(startDate.value).toBe("");
    expect(todayTick.checked).toBe(false);
  });

  it.each(["pop-up", "news-post"] as const)(
    "offers the Today tick on a %s too",
    (element) => {
      renderModal({
        assetType: "portal-notice",
        initialPortalElement: element,
      });

      expect(
        screen.getByRole("checkbox", { name: "Today" }),
      ).toBeInTheDocument();
      expect(document.getElementById("startDate")).toBeInTheDocument();
    },
  );

  it("targets the Countdown Banner at the End date the advisor already picked", async () => {
    const user = userEvent.setup();
    renderModal({
      assetType: "portal-notice",
      initialPortalElement: "top-banner",
    });

    fireEvent.change(document.getElementById("endDate")!, {
      target: { value: "2026-06-30" },
    });
    await user.click(screen.getByRole("button", { name: "Countdown Banner" }));

    // The target is the banner's own last day at 23:59 — the moment the countdown
    // should reach zero, rather than a second date the advisor had to type again.
    const target = screen.getByLabelText("Select countdown date and time");
    expect(target).toHaveValue("Jun 30, 2026 11:59 PM");
  });

  it("follows a later change of the End date until a time is picked by hand", async () => {
    const user = userEvent.setup();
    renderModal({
      assetType: "portal-notice",
      initialPortalElement: "top-banner",
    });

    const endDate = document.getElementById("endDate")!;
    fireEvent.change(endDate, { target: { value: "2026-06-30" } });
    await user.click(screen.getByRole("button", { name: "Countdown Banner" }));

    // Still the derived value, so moving the End date moves the target with it.
    fireEvent.change(endDate, { target: { value: "2026-07-15" } });
    expect(
      screen.getByLabelText("Select countdown date and time"),
    ).toHaveValue("Jul 15, 2026 11:59 PM");

    // A time the advisor chose themselves stands: the banner can stop its countdown
    // before the day it runs out.
    await user.click(screen.getByLabelText("Select countdown date and time"));
    fireEvent.change(document.querySelector('input[type="time"]')!, {
      target: { value: "09:30" },
    });
    await user.click(screen.getByRole("button", { name: "Ok" }));

    expect(
      screen.getByLabelText("Select countdown date and time"),
    ).toHaveValue("Jul 15, 2026 9:30 AM");

    fireEvent.change(endDate, { target: { value: "2026-08-01" } });
    expect(
      screen.getByLabelText("Select countdown date and time"),
    ).toHaveValue("Jul 15, 2026 9:30 AM");
  });

  it("caps flyer fields on their visible text, ignoring formatting markers", async () => {
    const user = userEvent.setup();
    renderModal();

    await user.click(screen.getByText("Topical Flyer"));
    await user.click(screen.getByText("Next"));
    await user.click(screen.getByText("All Your Benefits, One Place"));

    // The capped fields enforce the limit themselves so markers can never push
    // otherwise-valid copy out of the field.
    expect(document.getElementById("headline")?.getAttribute("maxlength")).toBeNull();
    expect(document.getElementById("subtitle")?.getAttribute("maxlength")).toBeNull();
    expect(document.getElementById("disclaimer")).toHaveAttribute("maxLength", "425");

    const body = document.getElementById("body") as HTMLDivElement;
    expect(body.getAttribute("contenteditable")).toBe("true");

    body.innerHTML = `<div><strong>${"a".repeat(29)}</strong></div>`;
    fireEvent.input(body);
    expect(screen.getByText("29/125")).toBeInTheDocument();

    // A bullet list is a marker, not content.
    body.innerHTML = `<ul><li>${"a".repeat(20)}</li></ul>`;
    fireEvent.input(body);
    expect(screen.getByText("20/125")).toBeInTheDocument();

    // Over the visible cap is refused outright and the editor is restored.
    body.innerHTML = `<div>${"b".repeat(126)}</div>`;
    fireEvent.input(body);
    expect(body.textContent).toContain("a".repeat(20));
    expect(screen.getByText("20/125")).toBeInTheDocument();
  });

  it("closes from Cancel", async () => {
    const user = userEvent.setup();
    const { onOpenChange } = renderModal();

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("asks before discarding unsaved edits", async () => {
    const user = userEvent.setup();
    const { onOpenChange } = renderModal({
      initialFlyerStep: 3,
      editingAsset: {
        id: "flyer-1",
        type: "flyer",
        status: "Draft",
        createdAt: "2026-01-01T00:00:00Z",
        headline: "Headline",
        body: "Body",
        data: {
          flyerTemplate: "MeetingTemplate1",
          flyerCategory: "Retirement",
          flyerSubtitle: "Subtitle",
          disclaimerText: "Disclosure",
        },
      },
    });
    // The dirty baseline is captured a tick after the seeding effects land.
    await new Promise((resolve) => setTimeout(resolve, 0));

    const headlineField = document.getElementById("headline")!;
    headlineField.textContent = "Edited headline";
    fireEvent.input(headlineField);
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.getByText("Discard unsaved changes?")).toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(
      screen.queryByText("Discard unsaved changes?"),
    ).not.toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("reports the first missing flyer field before saving", async () => {
    const user = userEvent.setup();
    renderModal({
      initialFlyerStep: 3,
      editingAsset: {
        id: "flyer-1",
        type: "flyer",
        status: "Draft",
        createdAt: "2026-01-01T00:00:00Z",
        headline: "Headline",
        body: "Body",
        data: {
          flyerTemplate: "MeetingTemplate1",
          flyerCategory: "Retirement",
          flyerSubtitle: "Subtitle",
          disclaimerText: "Disclosure",
        },
      },
    });

    await user.click(screen.getByRole("button", { name: /Update Flyer/ }));

    // Everything is present except the QR link.
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Validation error",
        description: "QR code link is required.",
      }),
    );
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("validates a top-banner headline", async () => {
    const user = userEvent.setup();
    renderModal({
      assetType: "portal-notice",
      initialPortalElement: "top-banner",
    });

    await user.click(screen.getByRole("button", { name: /Save Portal Notice/ }));

    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({
        description: "Headline is required for Top Banner.",
      }),
    );
  });

  it("updates an existing top banner", async () => {
    const user = userEvent.setup();
    const { onSave } = renderModal({
      assetType: "portal-notice",
      initialPortalElement: "top-banner",
      editingAsset: editingNotice,
    });

    await user.click(screen.getByRole("button", { name: /Update Portal Notice/ }));

    await waitFor(() =>
      expect(mocks.fetch).toHaveBeenCalledWith(
        "/api/marketing/assets/notice-1",
        expect.objectContaining({ method: "PATCH" }),
      ),
    );
    const call = mocks.fetch.mock.calls.find(
      ([url, init]) =>
        url === "/api/marketing/assets/notice-1" && init?.method === "PATCH",
    );
    const payload = JSON.parse((call![1] as any).body);
    expect(payload).toEqual(
      expect.objectContaining({
        headline: "Open Enrollment",
        startDate: "2026-01-01",
        endDate: "2026-02-01",
      }),
    );
    expect(onSave).toHaveBeenCalled();
  });

  it("hands the saved record to the caller so the list can skip the refetch", async () => {
    const savedRecord = {
      id: "notice-1",
      type: "portal-notice",
      status: "Published",
      headline: "Open Enrollment",
    };
    mocks.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, data: savedRecord }),
    });
    const user = userEvent.setup();
    const { onSave } = renderModal({
      assetType: "portal-notice",
      initialPortalElement: "top-banner",
      editingAsset: editingNotice,
    });

    await user.click(screen.getByRole("button", { name: /Update Portal Notice/ }));

    await waitFor(() => expect(onSave).toHaveBeenCalledWith(savedRecord));
  });

  it("reserves a background image another post of the plan already uses", async () => {
    // The plan's own list (drafts included) is what reserves the artwork — the
    // public endpoint only carries published posts.
    mocks.fetch.mockImplementation((url: string) =>
      Promise.resolve({
        ok: true,
        json: async () =>
          String(url) === "/api/marketing/assets?clientId=plan-1"
            ? {
                success: true,
                data: [
                  { id: "post-1", type: "news-post", data: { bgImage: "bg_01" } },
                ],
              }
            : { success: true },
      }),
    );

    renderModal({ assetType: "news-post" });

    const usedBadge = await screen.findByText("Used");
    expect(usedBadge.closest("button")).toBeDisabled();
  });

  it("keeps a post's own background image available while editing it", async () => {
    mocks.fetch.mockImplementation((url: string) =>
      Promise.resolve({
        ok: true,
        json: async () =>
          String(url) === "/api/marketing/assets?clientId=plan-1"
            ? {
                success: true,
                data: [
                  { id: "post-1", type: "news-post", data: { bgImage: "bg_01" } },
                ],
              }
            : { success: true },
      }),
    );

    renderModal({
      assetType: "news-post",
      editingAsset: {
        id: "post-1",
        type: "news-post",
        status: "Draft",
        headline: "Existing",
        body: "Body",
        createdAt: "2026-01-01T00:00:00Z",
        data: { bgImage: "bg_01", category: "Retirement" },
      },
    });

    await waitFor(() =>
      expect(mocks.fetch).toHaveBeenCalledWith(
        "/api/marketing/assets?clientId=plan-1",
      ),
    );
    // Its own artwork is not "used" and stays selected.
    expect(screen.queryByText("Used")).not.toBeInTheDocument();
  });

  it("re-reads the plan's posts when the form is opened again", async () => {
    mocks.fetch.mockImplementation((url: string) =>
      Promise.resolve({
        ok: true,
        json: async () =>
          String(url) === "/api/marketing/assets?clientId=plan-1"
            ? {
                success: true,
                data: [
                  { id: "post-1", type: "news-post", data: { bgImage: "bg_01" } },
                ],
              }
            : { success: true },
      }),
    );

    const modal = (open: boolean) => (
      <MarketingAssetModal
        open={open}
        onOpenChange={() => {}}
        assetType="news-post"
        planName="Acme"
        planId="plan-1"
      />
    );

    const { rerender } = render(modal(true));
    expect(await screen.findByText("Used")).toBeInTheDocument();

    // Closing empties the list (create-mode reset)…
    rerender(modal(false));
    await waitFor(() =>
      expect(screen.queryByText("Used")).not.toBeInTheDocument(),
    );

    // …so reopening HAS to read the plan's posts again, or every image would
    // look free even though another post already wears it.
    mocks.fetch.mockClear();
    rerender(modal(true));

    await waitFor(() =>
      expect(mocks.fetch).toHaveBeenCalledWith(
        "/api/marketing/assets?clientId=plan-1",
      ),
    );
    expect(await screen.findByText("Used")).toBeInTheDocument();
  });

  it("offers no button colour on a news post", () => {
    // The portal draws every news-post CTA as the same frosted-glass button, so a
    // per-post colour would never reach the page.
    renderModal({ assetType: "news-post" });

    expect(screen.queryByText("Button color")).not.toBeInTheDocument();
  });

  it("still offers a button colour on the other assets", () => {
    renderModal({ assetType: "portal-notice", initialPortalElement: "top-banner" });

    expect(screen.getByText("Button color")).toBeInTheDocument();
  });

  it("caps a top banner's headline tighter than a card's", () => {
    // A banner is one truncated line of portal chrome beside the CTA, so it gets
    // its own cap rather than the 80 a card headline may use.
    renderModal({
      assetType: "portal-notice",
      initialPortalElement: "top-banner",
    });

    expect(screen.getByLabelText(/Headline/)).toHaveAttribute("maxlength", "70");
  });

  it("caps the news post's headline, subtitle and button label", () => {
    renderModal({ assetType: "news-post" });

    expect(screen.getByLabelText(/Headline/)).toHaveAttribute(
      "maxlength",
      "80",
    );
    expect(screen.getByLabelText("Subtitle")).toHaveAttribute(
      "maxlength",
      "120",
    );
    expect(screen.getByLabelText("Button text")).toHaveAttribute(
      "maxlength",
      "32",
    );
  });

  it("opens a flyer in a Full view that folds the form away", async () => {
    const user = userEvent.setup();
    renderModal({
      initialFlyerStep: 3,
      editingAsset: {
        id: "flyer-9",
        type: "flyer",
        status: "Draft",
        createdAt: "2026-01-01T00:00:00Z",
        headline: "Open Enrollment",
        body: "Body",
        data: {
          flyerTemplate: "MeetingTemplate2",
          flyerCategory: "Retirement",
          disclaimerText: "Disclosure",
        },
      },
    });

    const fullView = screen.getByRole("button", { name: "Full view" });
    expect(fullView).toHaveAttribute("aria-pressed", "false");
    expect(document.querySelector("#headline")).not.toBeNull();

    await user.click(fullView);

    // The form column is gone; the flyer page owns the whole dialog.
    expect(document.querySelector("#headline")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Exit full view" }),
    ).toHaveAttribute("aria-pressed", "true");

    // Full view centres the flyer and enlarges it beyond the old 620px cap.
    const frame = await screen.findByTestId("flyer-preview-frame");
    expect(frame.className).toContain("mx-auto");
    expect(frame.className).toContain("w-[92vw]");
    expect(frame.className).toContain("max-w-[860px]");
    const preview = screen.getByTestId("flyer-preview");
    expect(preview.className).toContain("block");
    expect(preview.className).toContain("w-full");
    expect(preview.className).not.toContain("max-w-[620px]");

    await user.click(screen.getByRole("button", { name: "Exit full view" }));
    expect(document.querySelector("#headline")).not.toBeNull();
    expect(fullView).toHaveAttribute("aria-pressed", "false");
  });

  it("offers the flyer Full view only on the final step", async () => {
    const user = userEvent.setup();
    renderModal();

    // Step 1 (what kind of flyer) and the topical steps have no page to enlarge.
    expect(
      screen.queryByRole("button", { name: "Full view" }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByText("Topical Flyer"));
    expect(
      screen.queryByRole("button", { name: "Full view" }),
    ).not.toBeInTheDocument();

    await user.click(
      within(screen.getByTestId("flyer-stepper-row")).getByRole("button", { name: "Next" }),
    );
    expect(screen.getByText("Choose a flyer topic")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Full view" }),
    ).not.toBeInTheDocument();
  });

  it("hides the flyer Full view on a preview-only flyer", () => {
    renderModal({
      previewOnly: true,
      editingAsset: {
        id: "flyer-10",
        type: "flyer",
        status: "Published",
        createdAt: "2026-01-01T00:00:00Z",
        headline: "Open Enrollment",
        body: "Body",
        data: {
          flyerTemplate: "MeetingTemplate2",
          flyerCategory: "Retirement",
          disclaimerText: "Disclosure",
        },
      },
    });

    expect(
      screen.queryByRole("button", { name: "Full view" }),
    ).not.toBeInTheDocument();
  });

  it("centres and enlarges a preview-only flyer like the Full view", async () => {
    renderModal({
      previewOnly: true,
      editingAsset: {
        id: "flyer-10",
        type: "flyer",
        status: "Published",
        createdAt: "2026-01-01T00:00:00Z",
        headline: "Open Enrollment",
        body: "Body",
        data: {
          flyerTemplate: "MeetingTemplate2",
          flyerCategory: "Retirement",
          disclaimerText: "Disclosure",
        },
      },
    });

    const frame = await screen.findByTestId("flyer-preview-frame");
    expect(frame.className).toContain("mx-auto");
    expect(frame.className).toContain("w-[92vw]");
    expect(frame.className).toContain("max-w-[860px]");
    const preview = screen.getByTestId("flyer-preview");
    expect(preview.className).toContain("block");
    expect(preview.className).toContain("w-full");
  });

  it("shows bold, italic and bullet formatting in the body editor", async () => {
    const user = userEvent.setup();
    renderModal({
      initialFlyerStep: 3,
      editingAsset: {
        id: "flyer-11",
        type: "flyer",
        status: "Draft",
        createdAt: "2026-01-01T00:00:00Z",
        headline: "Open Enrollment",
        body: "Hello **world**\n_This_ line\n- First",
        data: {
          flyerTemplate: "TopicalTemplate1",
          flyerCategory: "Retirement",
          flyerSubtitle: "Subtitle",
          disclaimerText: "Disclosure",
        },
      },
    });

    const body = document.getElementById("body") as HTMLDivElement;
    // Real formatting in the editor, not raw markers.
    expect(body.querySelector("strong")?.textContent).toBe("world");
    expect(body.querySelector("em")?.textContent).toBe("This");
    expect(body.querySelector("li")?.textContent).toBe("First");
    expect(body.textContent).not.toContain("**");
    expect(body.textContent).not.toContain("_This_");
    expect(body.textContent).not.toContain("- First");

    // Editor edits serialize back to marker text for the limit counter.
    body.innerHTML = "<div>Hi <em>there</em></div>";
    fireEvent.input(body);
    expect(screen.getByText("8/125")).toBeInTheDocument();

    // The toolbar commands apply to the edit surface itself.
    const execCommand = vi.fn(() => {
      body.innerHTML = "<div>Hi <strong>there</strong></div>";
      body.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    });
    const doc = document as unknown as { execCommand?: unknown };
    doc.execCommand = execCommand;
    try {
      await user.click(screen.getByRole("button", { name: "Bold" }));
      expect(execCommand).toHaveBeenCalledWith("bold", false);
      expect(body.querySelector("strong")?.textContent).toBe("there");
    } finally {
      delete doc.execCommand;
    }
  });

  it("draws a news post in the portal's phone card on the mobile preview", async () => {
    const user = userEvent.setup();
    renderModal({ assetType: "news-post" });

    // The notice's run, so the date range has something to print.
    fireEvent.change(document.getElementById("startDate")!, {
      target: { value: "2026-01-05" },
    });
    fireEvent.change(document.getElementById("endDate")!, {
      target: { value: "2026-01-20" },
    });
    // A body long enough that a two-line clamp would cut it in half.
    const longBody =
      "Retirees should review their benefit elections before the window closes at the end of the month, then confirm every dependent record with the plan's benefits team so nothing is missed.";
    fireEvent.change(document.getElementById("np-body")!, {
      target: { value: longBody },
    });
    await user.click(screen.getByRole("button", { name: "Mobile" }));

    // The preview prints the editor's own headline placeholder.
    const headline = screen.getByText("Post Headline");
    // The phone's headline step, not the desktop card's `sm:text-xl`.
    expect(headline.className).toContain("text-lg");
    expect(headline.className).not.toContain("text-xl");

    // The portal's phone card gives the copy 80% of the width at `p-5`, so the dark
    // run of the gradient reaches further across (`from-30%` / `via-55%`).
    const column = headline.parentElement as HTMLElement;
    expect(column.className).toContain("p-5");
    expect(column.className).toContain("max-w-[80%]");
    expect(
      (column.previousElementSibling as HTMLElement).className,
    ).toContain("from-30%");
    expect(
      (column.previousElementSibling as HTMLElement).className,
    ).toContain("via-55%");

    // …and the run is printed under the subtitle, which the old mobile preview
    // never showed at all.
    expect(column.textContent).toMatch(/ - /);

    // It is a card on the portal's page, not a poster across the phone's edges:
    // the rounded card sits inside the page's `px-4` gutters, beneath the
    // "Announcements" heading the portal prints above it.
    const card = column.parentElement as HTMLElement;
    expect(card.className).toContain("rounded-xl");
    expect(card.className).toContain("min-h-[380px]");
    const page = card.parentElement as HTMLElement;
    expect(page.className).toContain("px-4");
    expect(page.textContent).toContain("Announcements");

    // The body prints whole: the card grows with the copy and the phone's page
    // scrolls, so a 300-character notice is never clipped at two lines.
    const bodyText = screen.getByText(longBody, { selector: "p" });
    expect(bodyText.className).toContain("text-lg");
    expect(bodyText.className).not.toContain("line-clamp");

    // It wears the plan's typography theme, exactly as `.portal-root` scopes it:
    // the headline is the theme's headline font, and the copy inherits the theme's
    // UI font instead of the dashboard's Red Hat default.
    const themed = page.parentElement as HTMLElement;
    expect(themed.style.getPropertyValue("--font-headline")).toContain(
      "Playfair",
    );
    expect(themed.style.fontFamily).toBe("var(--font-ui)");
    expect(headline.className).toContain("font-dm-serif");
    expect(bodyText.className).not.toContain("font-red-hat");
  });

  it("widens the desktop preview by folding the form away", async () => {
    const user = userEvent.setup();
    renderModal({ assetType: "news-post" });

    await user.click(screen.getByRole("button", { name: "Widen preview" }));

    // The form column is gone; the preview is now the whole modal.
    expect(screen.queryByLabelText(/Headline/)).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Shrink preview" }),
    ).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByRole("button", { name: "Shrink preview" }));

    expect(screen.getByLabelText(/Headline/)).toBeInTheDocument();
  });

  it("calls onEditFromPreview in preview mode", async () => {
    const user = userEvent.setup();
    const { onEditFromPreview } = renderModal({
      previewOnly: true,
      editingAsset: {
        id: "notice-1",
        type: "portal-notice",
        status: "Published",
        createdAt: "2026-01-01T00:00:00Z",
        headline: "Open",
        data: { noticeType: "text" },
      },
    });

    await user.click(screen.getByRole("button", { name: "Edit" }));

    expect(onEditFromPreview).toHaveBeenCalledTimes(1);
  });
});
