import { describe, expect, it } from "vitest";

import { buildMailtoUrl, buildOutlookWebComposeUrl } from "../outlook";

describe("buildMailtoUrl", () => {
  it("opens a compose window with recipients, subject and body", () => {
    const url = buildMailtoUrl({
      to: ["client@example.com", "second@example.com"],
      subject: "2027 Open Enrollment Meeting",
      body: "Line one\nLine two",
    });

    expect(url.startsWith("mailto:client%40example.com,second%40example.com?")).toBe(
      true,
    );
    const decoded = decodeURIComponent(url);
    expect(decoded).toContain("subject=2027 Open Enrollment Meeting");
    expect(decoded).toContain("body=Line one\r\nLine two");
  });

  it("encodes spaces as %20, not +, which mail clients would show literally", () => {
    const url = buildMailtoUrl({
      to: [],
      subject: "Open Enrollment",
      body: "Hello there",
    });
    expect(url).not.toContain("+");
    expect(url).toContain("%20");
  });

  it("still opens compose with no recipients", () => {
    const url = buildMailtoUrl({ to: [], subject: "Hi", body: "Body" });
    expect(url.startsWith("mailto:?")).toBe(true);
  });

  it("ignores blank addresses", () => {
    const url = buildMailtoUrl({
      to: ["", "  ", "a@example.com"],
      subject: "Hi",
      body: "Body",
    });
    expect(url.startsWith("mailto:a%40example.com?")).toBe(true);
  });
});

describe("buildOutlookWebComposeUrl", () => {
  it("targets the Outlook Web compose deep link", () => {
    const url = buildOutlookWebComposeUrl({
      to: ["client@example.com"],
      subject: "Meeting",
      body: "Body",
    });

    expect(url.startsWith("https://outlook.office.com/mail/deeplink/compose?")).toBe(
      true,
    );
    expect(url).toContain("to=client%40example.com");
    expect(url).toContain("subject=Meeting");
  });

  it("omits the to parameter when there are no recipients", () => {
    const url = buildOutlookWebComposeUrl({ to: [], subject: "Meeting", body: "Body" });
    expect(url).not.toContain("to=");
  });
});

describe("empty compose bodies", () => {
  it("omits the body parameter entirely, so a paste is not appended to text", () => {
    const mailto = buildMailtoUrl({ to: [], subject: "Hi", body: "" });
    expect(mailto).not.toContain("body=");

    const web = buildOutlookWebComposeUrl({ to: [], subject: "Hi", body: "" });
    expect(web).not.toContain("body=");
  });
});
