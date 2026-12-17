import { describe, expect, it } from "vitest";

import { getFlyerCategoryDisclaimer } from "@/lib/disclaimer-constants";
import { buildFlyerPreviewProps } from "@/lib/marketing/flyer-asset-preview";

const asset = {
  headline: "Open Enrollment starts soon",
  body: "Review your benefits before the deadline.",
  bgColor: "#1F3A60",
  startDate: "2026-11-01",
  data: {
    flyerTemplate: "MeetingTemplate2",
    flyerSubtitle: "Virtual session",
    flyerCategory: "Retirement",
    flyerLanguage: "es",
    flyerQrUrl: "https://hub.example/acme",
    flyerQrDataUrl: "data:image/png;base64,qr",
    meetingTime: "10:00 AM",
    meetingLocation: "Teams",
    flyerImagePosition: { x: 40, y: 60 },
    flyerImageWidth: 800,
    flyerImageHeight: 600,
    additionalLogos: ["org/a.png", "", "org/b.png", "org/c.png", "org/d.png"],
    meetingSessions: [{ id: "m1", label: "SESSION 1" }],
    contactPhone: "",
    contactEmail: "advisor@example.com",
  },
};

describe("buildFlyerPreviewProps", () => {
  it("maps the saved asset and data blob onto template props", () => {
    const props = buildFlyerPreviewProps(asset, {
      planName: "Precision Optical",
      planLogo: "org/plan.png",
      organizationLogo: "org/advisor.png",
    });

    expect(props).toMatchObject({
      headline: "Open Enrollment starts soon",
      body: "Review your benefits before the deadline.",
      ctaText: "",
      bgColor: "#1F3A60",
      startDate: "2026-11-01",
      planName: "Precision Optical",
      planLogo: "org/plan.png",
      organizationLogo: "org/advisor.png",
      flyerTemplate: "MeetingTemplate2",
      flyerSubtitle: "Virtual session",
      flyerLanguage: "es",
      meetingTime: "10:00 AM",
      meetingLocation: "Teams",
      flyerQrUrl: "https://hub.example/acme",
      flyerQrDataUrl: "data:image/png;base64,qr",
      flyerImagePosition: { x: 40, y: 60 },
      flyerImageWidth: 800,
      flyerImageHeight: 600,
      contactPhone: "",
      contactEmail: "advisor@example.com",
      benefitsCategory: "Retirement",
    });
    // At most three extra logos, blanks dropped.
    expect(props.additionalLogos).toEqual(["org/a.png", "org/b.png", "org/c.png"]);
    expect(props.meetingSessions).toEqual([{ id: "m1", label: "SESSION 1" }]);
  });

  it("falls back to sensible defaults for a sparse asset", () => {
    const props = buildFlyerPreviewProps({ headline: "Hello" });
    expect(props.flyerTemplate).toBe("MeetingTemplate1");
    expect(props.bgColor).toBe("#23919c");
    expect(props.flyerLanguage).toBe("en");
    expect(props.flyerImagePosition).toEqual({ x: 50, y: 50 });
    expect(props.planLogo).toBeUndefined();
    expect(props.organizationLogo).toBeUndefined();
    expect(props.additionalLogos).toEqual([]);
    expect(props.meetingSessions).toEqual([]);
    expect(props.startDate).toBe("");
  });

  it("keeps a custom disclaimer but replaces the legacy generic sentence", () => {
    const custom = buildFlyerPreviewProps({
      data: {
        flyerCategory: "Retirement",
        disclaimerText: "Custom compliance copy for this plan.",
      },
    });
    expect(custom.disclaimerText).toBe("Custom compliance copy for this plan.");

    const legacy = buildFlyerPreviewProps({
      data: {
        flyerCategory: "Retirement",
        disclaimerText:
          "Securities and advisory services offered through Example LLC.",
      },
    });
    expect(legacy.disclaimerText).toBe(
      getFlyerCategoryDisclaimer("Retirement") ||
        "Securities and advisory services offered through Example LLC.",
    );
  });

  it("maps the saved QR link visibility toggle", () => {
    expect(
      buildFlyerPreviewProps({ data: { flyerShowQrLink: false } }).showQrLink,
    ).toBe(false);
    expect(
      buildFlyerPreviewProps({ data: { flyerShowQrLink: true } }).showQrLink,
    ).toBe(true);
    expect(buildFlyerPreviewProps({ data: {} }).showQrLink).toBeUndefined();
  });

  it("maps the saved QR footer scan text", () => {
    expect(
      buildFlyerPreviewProps({ data: { flyerScanText: "Tap to enroll" } })
        .scanText,
    ).toBe("Tap to enroll");
    expect(buildFlyerPreviewProps({ data: {} }).scanText).toBeUndefined();
  });

  it("ignores malformed data instead of throwing", () => {
    const props = buildFlyerPreviewProps({
      headline: "Hi",
      data: "not-an-object" as unknown,
    });
    expect(props.flyerTemplate).toBe("MeetingTemplate1");
    expect(props.meetingSessions).toEqual([]);
  });
});
