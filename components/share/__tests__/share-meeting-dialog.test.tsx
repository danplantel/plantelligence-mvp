import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }: any) => (open ? <div>{children}</div> : null),
  DialogContent: ({ children, ...props }: any) => <div {...props}>{children}</div>,
  DialogHeader: ({ children }: any) => <div>{children}</div>,
  DialogTitle: ({ children }: any) => <h2>{children}</h2>,
  DialogDescription: ({ children }: any) => <p>{children}</p>,
  DialogFooter: ({ children }: any) => <div>{children}</div>,
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

// The clipboard is exercised by its own unit test; this suite is about what the
// dialog renders and what it hands to the clipboard.
const clipboardMocks = vi.hoisted(() => ({
  copyRichTextToClipboard: vi.fn(),
  copyRichTextSynchronously: vi.fn(),
  copyPlainTextToClipboard: vi.fn(),
  copyTextToClipboard: vi.fn(),
}));

vi.mock("@/lib/share", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/share")>();
  return {
    ...actual,
    copyRichTextToClipboard: clipboardMocks.copyRichTextToClipboard,
    copyRichTextSynchronously: clipboardMocks.copyRichTextSynchronously,
    copyPlainTextToClipboard: clipboardMocks.copyPlainTextToClipboard,
    copyTextToClipboard: clipboardMocks.copyTextToClipboard,
  };
});

import { ShareMeetingDialog } from "../share-meeting-dialog";
import type { MeetingSharePayload } from "@/lib/share";

const payload: MeetingSharePayload = {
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
    {
      id: "video:vid-1",
      kind: "video",
      title: "Your 401(k) Retirement Plan",
      url: "https://portal.example/acme/retirement",
      ctaLabel: "Watch Video",
    },
    {
      id: "flyer:flyer-1",
      kind: "flyer",
      title: "2027 Benefits Flyer",
      url: "https://portal.example/acme/flyers/flyer-1",
      ctaLabel: "View Flyer",
    },
  ],
  contacts: [
    {
      id: "contact-1",
      name: "Dana Reyes",
      role: "HR Director",
      email: "dana@precision.example",
      isMain: true,
    },
    {
      id: "contact-2",
      name: "Sam Cole",
      role: "Benefits Admin",
      email: "sam@precision.example",
      isMain: false,
    },
  ],
  portalUrl: "https://portal.example/acme",
  portalResourcesUrl: "https://portal.example/acme/news-events",
  icsPath: "/api/meetings/meeting-1/ics",
};

const flyerPreviewPayload = {
  headline: "2027 Benefits Flyer",
  body: "Open enrollment details.",
  ctaText: "",
  bgColor: "#1F3A60",
  startDate: "2027-01-05",
  planName: "Precision Optical",
  flyerTemplate: "MeetingTemplate1",
};

const uploadedFile = {
  id: "org/acme/plans/acme/share/meeting-1/1700-enrollment-guide.pdf",
  name: "Enrollment Guide.pdf",
  url: "https://r2.example/signed-file",
  size: 2048,
};

/** Each upload gets its own key, like the route's timestamped names. */
let uploadSequence = 0;

const fetchMock = vi.fn(async (url?: string) => {
  if (typeof url === "string" && url.includes("/flyer-preview")) {
    return {
      ok: true,
      json: async () => ({ success: true, data: flyerPreviewPayload }),
    };
  }
  if (typeof url === "string" && url.includes("/share/attachments")) {
    uploadSequence += 1;
    return {
      ok: true,
      json: async () => ({
        success: true,
        file: { ...uploadedFile, id: `${uploadedFile.id}-${uploadSequence}` },
      }),
    };
  }
  return { ok: true, json: async () => ({ success: true, data: payload }) };
});

function renderDialog() {
  return render(
    <ShareMeetingDialog open onOpenChange={() => {}} meetingId="meeting-1" />,
  );
}

describe("ShareMeetingDialog", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    uploadSequence = 0;
    vi.mocked(toast.error).mockClear();
    vi.mocked(toast.success).mockClear();
    clipboardMocks.copyRichTextToClipboard.mockResolvedValue(true);
    clipboardMocks.copyRichTextSynchronously.mockReturnValue(true);
    clipboardMocks.copyPlainTextToClipboard.mockReturnValue(true);
    clipboardMocks.copyTextToClipboard.mockResolvedValue(true);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("hides the footer while the meeting is still loading", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise(() => {})),
    );
    // A unique meeting id keeps this unresolved SWR cache entry away from the
    // other tests, which all share `meeting-1`.
    render(
      <ShareMeetingDialog
        open
        onOpenChange={() => {}}
        meetingId="meeting-loading"
      />,
    );

    expect(screen.getByText("Preparing this meeting…")).toBeInTheDocument();
    expect(screen.queryByTestId("share-copy-primary")).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("share-open-outlook-web"),
    ).not.toBeInTheDocument();
  });

  it("loads the meeting with no resources included by default", async () => {
    renderDialog();

    expect(
      await screen.findByText("2027 Open Enrollment Meeting"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("share-copy-primary")).toHaveTextContent(
      "Copy email",
    );

    const flyer = screen.getByTestId(
      "share-resource-flyer:flyer-1",
    ) as HTMLElement;
    expect(flyer).toHaveAttribute("data-state", "unchecked");
    // The section has no select-all control.
    expect(screen.queryByText("Select all")).not.toBeInTheDocument();
    expect(screen.queryByText("Clear all")).not.toBeInTheDocument();

    const preview = screen.getByTestId("share-preview") as HTMLIFrameElement;
    expect(preview.srcdoc).not.toContain("Open Enrollment Flyer");
    expect(preview.srcdoc).not.toContain("Your 401(k) Retirement Plan");
    expect(preview.srcdoc).not.toContain("2027 Benefits Flyer");

    // The checklist opens on Flyers (the first tab), so the other rows are hidden.
    expect(
      screen.queryByTestId("share-resource-document:doc-1"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("share-resource-video:vid-1"),
    ).not.toBeInTheDocument();
  });

  it("leads with Flyers and switches between the resource segments", async () => {
    const user = userEvent.setup();
    renderDialog();

    await screen.findByText("2027 Open Enrollment Meeting");
    expect(
      screen.getByTestId("share-resource-flyer:flyer-1"),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("share-resource-document:doc-1"),
    ).not.toBeInTheDocument();

    await user.click(screen.getByTestId("share-resource-tab-document"));
    // Files is an uploader now — the plan's benefit documents are not listed.
    expect(screen.getByTestId("share-upload-button")).toHaveTextContent(
      /upload file/i,
    );
    expect(
      screen.queryByTestId("share-resource-document:doc-1"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("share-resource-flyer:flyer-1"),
    ).not.toBeInTheDocument();

    await user.click(screen.getByTestId("share-resource-tab-video"));
    // Videos is an uploader too — the plan's own videos are not listed.
    expect(screen.getByTestId("share-upload-button")).toHaveTextContent(
      /upload video/i,
    );
    expect(
      screen.queryByTestId("share-resource-video:vid-1"),
    ).not.toBeInTheDocument();

    await user.click(screen.getByTestId("share-resource-tab-flyer"));
    const flyer = screen.getByTestId("share-resource-flyer:flyer-1");
    // Nothing is pre-selected in any segment.
    expect(flyer).toHaveAttribute("data-state", "unchecked");

    await user.click(flyer);
    const preview = screen.getByTestId("share-preview") as HTMLIFrameElement;
    expect(preview.srcdoc).toContain("2027 Benefits Flyer");
  });

  it("uploads a file to share instead of listing the plan's documents", async () => {
    const user = userEvent.setup();
    renderDialog();

    await screen.findByText("2027 Open Enrollment Meeting");
    await user.click(screen.getByTestId("share-resource-tab-document"));

    const input = screen.getByTestId("share-upload-input") as HTMLInputElement;
    await user.upload(
      input,
      new File(["hello"], "Enrollment Guide.pdf", {
        type: "application/pdf",
      }),
    );

    // The upload is listed, ticked, and lands in the email with its link.
    expect(await screen.findByText("Enrollment Guide.pdf")).toBeInTheDocument();
    expect(screen.getByTestId(/^share-resource-upload:/)).toHaveAttribute(
      "data-state",
      "checked",
    );

    const preview = screen.getByTestId("share-preview") as HTMLIFrameElement;
    await waitFor(() =>
      expect(preview.srcdoc).toContain("Enrollment Guide.pdf"),
    );
    expect(preview.srcdoc).toContain(uploadedFile.url);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/meetings/meeting-1/share/attachments",
      expect.objectContaining({ method: "POST" }),
    );

    // Removing the file takes it back out of the email.
    await user.click(screen.getByTestId(/^share-upload-remove-/));
    expect(screen.queryByText("Enrollment Guide.pdf")).not.toBeInTheDocument();
    expect(preview.srcdoc).not.toContain("Enrollment Guide.pdf");
  });

  it("uploads a video in the Videos segment", async () => {
    const user = userEvent.setup();
    renderDialog();

    await screen.findByText("2027 Open Enrollment Meeting");
    await user.click(screen.getByTestId("share-resource-tab-video"));

    const input = screen.getByTestId("share-upload-input") as HTMLInputElement;
    await user.upload(
      input,
      new File(["video"], "Kickoff.mp4", { type: "video/mp4" }),
    );

    expect(await screen.findByText("Enrollment Guide.pdf")).toBeInTheDocument();
    const preview = screen.getByTestId("share-preview") as HTMLIFrameElement;
    await waitFor(() =>
      expect(preview.srcdoc).toContain("Enrollment Guide.pdf"),
    );
    // The upload is linked and ticked straight away, like a file upload.
    expect(preview.srcdoc).toContain(uploadedFile.url);
    expect(screen.getByTestId(/^share-resource-upload:/)).toHaveAttribute(
      "data-state",
      "checked",
    );
  });

  it("caps one email at five resources across segments", async () => {
    const user = userEvent.setup();
    renderDialog();

    await screen.findByText("2027 Open Enrollment Meeting");
    await user.click(screen.getByTestId("share-resource-tab-document"));

    const input = screen.getByTestId("share-upload-input") as HTMLInputElement;
    for (let index = 0; index < 5; index += 1) {
      await user.upload(
        input,
        new File([`file-${index}`], `File ${index}.pdf`, {
          type: "application/pdf",
        }),
      );
      await waitFor(() =>
        expect(screen.getAllByTestId(/^share-resource-upload:/)).toHaveLength(
          index + 1,
        ),
      );
    }
    expect(screen.getByTestId("share-resource-count")).toHaveTextContent(
      "5 of 5 selected",
    );

    // A sixth resource is refused — neither an upload nor a tick gets in.
    const callsBefore = fetchMock.mock.calls.length;
    await user.upload(
      input,
      new File(["x"], "Too many.pdf", { type: "application/pdf" }),
    );
    expect(fetchMock.mock.calls.length).toBe(callsBefore);
    expect(toast.error).toHaveBeenCalled();

    await user.click(screen.getByTestId("share-resource-tab-flyer"));
    await user.click(screen.getByTestId("share-resource-flyer:flyer-1"));
    expect(screen.getByTestId("share-resource-flyer:flyer-1")).toHaveAttribute(
      "data-state",
      "unchecked",
    );
  });

  it("previews a flyer from the resource list", async () => {
    const user = userEvent.setup();
    renderDialog();

    await screen.findByText("2027 Open Enrollment Meeting");
    await user.click(
      screen.getByTestId("share-resource-preview-flyer:flyer-1"),
    );

    expect(await screen.findByTestId("share-flyer-preview")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/marketing/assets/flyer-1/flyer-preview",
      expect.objectContaining({ credentials: "same-origin" }),
    );
  });

  it("has no format chooser and always copies the branded email", async () => {
    renderDialog();

    await screen.findByText("2027 Open Enrollment Meeting");

    expect(screen.queryByTestId("share-format-email")).not.toBeInTheDocument();
    expect(screen.queryByTestId("share-format-plain")).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("share-format-calendar"),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("share-copy-primary")).toHaveTextContent(
      "Copy email",
    );
  });

  it("hands formatted HTML and its plain-text twin to the clipboard", async () => {
    const user = userEvent.setup();
    renderDialog();

    await screen.findByText("2027 Open Enrollment Meeting");
    // Include one resource so the copy carries a link.
    await user.click(screen.getByTestId("share-resource-flyer:flyer-1"));
    await user.click(screen.getByTestId("share-copy-primary"));

    await waitFor(() =>
      expect(clipboardMocks.copyRichTextToClipboard).toHaveBeenCalledTimes(1),
    );
    const [content] = clipboardMocks.copyRichTextToClipboard.mock.calls[0] as [
      { html: string; text: string },
    ];
    expect(content.html).toContain("2027 Benefits Flyer");
    expect(content.html).toContain("<!DOCTYPE html>");
    // The "view all resources" link is gone; the flyer heading carries the list.
    expect(content.text).not.toContain("View all meeting resources");
    expect(content.html).toContain(">Flyers</p>");

    await waitFor(() =>
      expect(screen.getByTestId("share-copy-primary")).toHaveTextContent(
        "Copied",
      ),
    );
  });

  it("adds a ticked flyer to the preview and leaves the rest out", async () => {
    const user = userEvent.setup();
    renderDialog();

    await screen.findByText("2027 Open Enrollment Meeting");

    const preview = screen.getByTestId("share-preview") as HTMLIFrameElement;
    expect(preview.srcdoc).not.toContain("2027 Benefits Flyer");

    await user.click(screen.getByTestId("share-resource-flyer:flyer-1"));
    expect(preview.srcdoc).toContain("2027 Benefits Flyer");
    // The plan's own documents and videos are uploader-only now, so neither is
    // ever drawn into the email.
    expect(preview.srcdoc).not.toContain("Your 401(k) Retirement Plan");
    expect(preview.srcdoc).not.toContain("Open Enrollment Flyer");
  });

  it("ticks the plan's main contact by default", async () => {
    const user = userEvent.setup();
    renderDialog();

    await screen.findByText("2027 Open Enrollment Meeting");

    const main = screen.getByTestId("share-contact-contact-1");
    const second = screen.getByTestId("share-contact-contact-2");
    // Every row keeps an avatar slot — a monogram when there is no headshot.
    expect(
      screen.getByTestId("share-contact-avatar-contact-1"),
    ).toBeInTheDocument();
    expect(main).toHaveAttribute("data-state", "checked");
    expect(second).toHaveAttribute("data-state", "unchecked");
    expect(screen.getByTestId("share-recipient-count")).toHaveTextContent(
      "1 recipient",
    );

    await user.click(main);
    expect(main).toHaveAttribute("data-state", "unchecked");
    expect(screen.getByTestId("share-recipient-count")).toHaveTextContent(
      "0 recipients",
    );

    await user.click(second);
    expect(second).toHaveAttribute("data-state", "checked");
    expect(screen.getByTestId("share-recipient-count")).toHaveTextContent(
      "1 recipient",
    );
  });

  it("adds the ticked contacts to the count and the compose links", async () => {
    const user = userEvent.setup();
    renderDialog();

    await screen.findByText("2027 Open Enrollment Meeting");
    await user.click(screen.getByTestId("share-contact-contact-2"));
    expect(screen.getByTestId("share-recipient-count")).toHaveTextContent(
      "2 recipients",
    );

    // The field says how multiple addresses are separated, both beside the
    // label and in the placeholder.
    expect(
      screen.getByText(/separate each address with a comma/i),
    ).toBeInTheDocument();
    expect(screen.getByTestId("share-recipients")).toHaveAttribute(
      "placeholder",
      "client@company.com, hr@company.com",
    );

    // Comma-separated entries become separate recipients.
    await user.type(
      screen.getByTestId("share-recipients"),
      "a@example.com, b@example.com",
    );
    expect(screen.getByTestId("share-recipient-count")).toHaveTextContent(
      "4 recipients",
    );

    const href =
      screen.getByTestId("share-open-outlook-web").getAttribute("href") ?? "";
    expect(href).toContain("dana%40precision.example");
    expect(href).toContain("sam%40precision.example");
    expect(href).toContain("a%40example.com");
    expect(href).toContain("b%40example.com");
    expect(screen.queryByTestId("share-send")).not.toBeInTheDocument();
  });

  it("offers one Gmail action and an Outlook web draft in the footer", async () => {
    const user = userEvent.setup();
    renderDialog();

    await screen.findByText("2027 Open Enrollment Meeting");
    await user.type(
      screen.getByTestId("share-recipients"),
      "client@example.com",
    );

    // The old help text, mailto link and duplicate Gmail compose link are gone.
    expect(screen.queryByText(/Connect a mailbox once/)).not.toBeInTheDocument();
    expect(screen.queryByTestId("share-open-outlook")).not.toBeInTheDocument();
    expect(screen.queryByTestId("share-open-gmail")).not.toBeInTheDocument();
    // Gmail is now a single mailbox action: connect once, then create the draft.
    const gmail = screen.getByTestId("share-connect-google");
    expect(gmail).toBeInTheDocument();
    // The connect hand-off leaves the app for the provider's consent screen, so it
    // opens in a new tab instead of navigating this one away.
    expect(gmail).toHaveAttribute("target", "_blank");
    expect(gmail).toHaveAttribute("rel", "noopener noreferrer");
    // Both mailboxes are offered — the Outlook action must not disappear.
    expect(screen.getByTestId("share-connect-microsoft")).toBeInTheDocument();

    const web = screen.getByTestId("share-open-outlook-web");
    const webHref = web.getAttribute("href") ?? "";
    expect(webHref).toContain("outlook.office.com/mail/deeplink/compose");
    // The default-ticked main contact leads the To list.
    expect(webHref).toContain(
      "to=dana%40precision.example%2Cclient%40example.com",
    );
    // Outlook Web encodes the subject with `+` for spaces.
    expect(webHref).toContain("subject=2027+Open+Enrollment+Meeting");
    // A compact text summary rides in the link, so the draft is never empty.
    expect(decodeURIComponent(webHref)).toContain(
      "https://portal.example/acme/news-events",
    );
  });

  it("copies the formatted email synchronously when a compose action is used", async () => {
    const user = userEvent.setup();
    renderDialog();

    await screen.findByText("2027 Open Enrollment Meeting");
    await user.click(screen.getByTestId("share-resource-flyer:flyer-1"));
    await user.click(screen.getByTestId("share-open-outlook-web"));

    await waitFor(() =>
      expect(clipboardMocks.copyRichTextSynchronously).toHaveBeenCalledTimes(1),
    );
    const [content] = clipboardMocks.copyRichTextSynchronously.mock.calls[0] as [
      { html: string; text: string },
    ];
    expect(content.html).toContain("<!DOCTYPE html>");
    expect(content.text).toContain("2027 Benefits Flyer");
  });

});
