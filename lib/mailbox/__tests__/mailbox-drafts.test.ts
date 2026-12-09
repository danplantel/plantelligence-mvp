import { describe, expect, it } from "vitest";

import {
  buildGraphMessage,
  buildMimeMessage,
  gmailDraftOpenUrl,
  toGmailRaw,
} from "../drafts.server";

const message = {
  from: "advisor@example.com",
  to: ["client@example.com", "second@example.com"],
  subject: "Open Enrollment — Team Seat LLC",
  html: "<p>Designed <strong>email</strong></p>",
  text: "Designed email",
};

describe("buildMimeMessage", () => {
  it("writes headers, an encoded subject and a multipart alternative", () => {
    const mime = buildMimeMessage(message);

    expect(mime).toContain("From: advisor@example.com");
    expect(mime).toContain("To: client@example.com, second@example.com");
    expect(mime).toContain("Subject: =?UTF-8?B?");
    expect(mime).toContain("multipart/alternative");
    expect(mime).toContain("text/plain");
    expect(mime).toContain("text/html");
    expect(mime).toContain(Buffer.from(message.text).toString("base64"));
    expect(mime).toContain(Buffer.from(message.html).toString("base64"));
  });

  it("writes a plain-text-only message when there is no HTML part", () => {
    const mime = buildMimeMessage({ ...message, html: undefined });

    expect(mime).toContain('Content-Type: text/plain; charset="UTF-8"');
    expect(mime).not.toContain("multipart/alternative");
  });

  it("produces base64url for the Gmail raw field", () => {
    const raw = toGmailRaw(message);
    expect(raw).not.toMatch(/[+/=]/);
    expect(Buffer.from(raw, "base64url").toString("utf8")).toContain(
      "multipart/alternative",
    );
  });
});

describe("gmailDraftOpenUrl", () => {
  it("opens the draft's thread in the connected account", () => {
    expect(
      gmailDraftOpenUrl({
        threadId: "18c1f2a3b4c5d6e7",
        mailboxEmail: "advisor@example.com",
      }),
    ).toBe(
      "https://mail.google.com/mail/?authuser=advisor%40example.com#drafts/18c1f2a3b4c5d6e7",
    );
  });

  it("never routes through ?compose=, which opens a blank new message", () => {
    const url = gmailDraftOpenUrl({
      threadId: "18c1f2a3b4c5d6e7",
      mailboxEmail: "advisor@example.com",
    });
    expect(url).not.toContain("compose=");
  });

  it("never puts the address in the path, which trips Gmail's temporary 404", () => {
    const url = gmailDraftOpenUrl({
      threadId: "t1",
      mailboxEmail: "advisor@example.com",
    });
    expect(url).not.toContain("/mail/u/advisor");
    expect(url).toContain("?authuser=");
  });

  it("escapes an address that needs it", () => {
    expect(
      gmailDraftOpenUrl({
        threadId: "t1",
        mailboxEmail: "first.last+benefits@example.com",
      }),
    ).toBe(
      "https://mail.google.com/mail/?authuser=first.last%2Bbenefits%40example.com#drafts/t1",
    );
  });

  it("falls back to the first signed-in account when the address is unknown", () => {
    expect(gmailDraftOpenUrl({ threadId: "t1" })).toBe(
      "https://mail.google.com/mail/u/0/#drafts/t1",
    );
  });

  it("stops at the drafts list when there is no thread id", () => {
    expect(gmailDraftOpenUrl({ mailboxEmail: "advisor@example.com" })).toBe(
      "https://mail.google.com/mail/?authuser=advisor%40example.com#drafts",
    );
    expect(gmailDraftOpenUrl({})).toBe(
      "https://mail.google.com/mail/u/0/#drafts",
    );
  });
});

describe("buildGraphMessage", () => {
  it("maps recipients and the HTML body to the Graph shape", () => {
    const graph = buildGraphMessage(message) as {
      subject: string;
      body: { contentType: string; content: string };
      toRecipients: { emailAddress: { address: string } }[];
    };

    expect(graph.subject).toBe(message.subject);
    expect(graph.body.contentType).toBe("HTML");
    expect(graph.body.content).toBe(message.html);
    expect(graph.toRecipients).toEqual([
      { emailAddress: { address: "client@example.com" } },
      { emailAddress: { address: "second@example.com" } },
    ]);
  });

  it("uses the Text content type when there is no HTML body", () => {
    const graph = buildGraphMessage({ ...message, html: undefined }) as {
      body: { contentType: string; content: string };
    };
    expect(graph.body.contentType).toBe("Text");
    expect(graph.body.content).toBe(message.text);
  });
});
