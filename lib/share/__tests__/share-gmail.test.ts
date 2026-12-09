import { describe, expect, it } from "vitest";

import { buildGmailComposeUrl } from "../gmail";

describe("buildGmailComposeUrl", () => {
  it("targets Gmail compose with recipients, subject and body", () => {
    const url = buildGmailComposeUrl({
      to: ["client@example.com", "second@example.com"],
      subject: "2027 Open Enrollment Meeting",
      body: "Line one\nLine two",
    });

    expect(url.startsWith("https://mail.google.com/mail/?")).toBe(true);
    expect(url).toContain("view=cm");
    expect(url).toContain("fs=1");
    expect(url).toContain("to=client%40example.com%2Csecond%40example.com");

    const decoded = decodeURIComponent(url);
    expect(decoded).toContain("su=2027 Open Enrollment Meeting");
    expect(decoded).toContain("body=Line one\r\nLine two");
  });

  it("encodes spaces as %20 rather than +", () => {
    const url = buildGmailComposeUrl({
      to: [],
      subject: "Open Enrollment",
      body: "Hello there",
    });
    expect(url).not.toContain("+");
    expect(url).toContain("%20");
  });

  it("omits the to parameter when there are no recipients", () => {
    const url = buildGmailComposeUrl({ to: [], subject: "Hi", body: "Body" });
    expect(url).not.toContain("to=");
    expect(url).toContain("su=Hi");
  });

  it("omits an empty body so a paste is not appended to placeholder text", () => {
    const url = buildGmailComposeUrl({ to: [], subject: "Hi", body: "" });
    expect(url).not.toContain("body=");
  });

  it("ignores blank addresses", () => {
    const url = buildGmailComposeUrl({
      to: ["", "  ", "a@example.com"],
      subject: "Hi",
      body: "Body",
    });
    expect(url).toContain("to=a%40example.com");
  });
});
