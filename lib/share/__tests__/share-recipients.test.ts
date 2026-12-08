import { describe, expect, it } from "vitest";

import { MAX_SHARE_RECIPIENTS, parseRecipients } from "../recipients";

describe("parseRecipients", () => {
  it("splits on commas, semicolons, spaces and newlines", () => {
    const parsed = parseRecipients(
      "a@example.com, b@example.com; c@example.com\nd@example.com e@example.com",
    );
    expect(parsed.recipients).toEqual([
      "a@example.com",
      "b@example.com",
      "c@example.com",
      "d@example.com",
      "e@example.com",
    ]);
    expect(parsed.invalid).toEqual([]);
    expect(parsed.truncated).toBe(false);
  });

  it("de-duplicates case-insensitively, keeping the first spelling", () => {
    const parsed = parseRecipients("Ada@Example.com, ada@example.com");
    expect(parsed.recipients).toEqual(["Ada@Example.com"]);
  });

  it("reports addresses it cannot use instead of dropping them silently", () => {
    const parsed = parseRecipients("good@example.com, not-an-email, @bad.com");
    expect(parsed.recipients).toEqual(["good@example.com"]);
    expect(parsed.invalid).toEqual(["not-an-email", "@bad.com"]);
  });

  it("accepts an array as well as a string", () => {
    expect(parseRecipients(["a@example.com", "b@example.com"]).recipients).toEqual(
      ["a@example.com", "b@example.com"],
    );
  });

  it("caps the list and flags truncation", () => {
    const many = Array.from(
      { length: MAX_SHARE_RECIPIENTS + 2 },
      (_, index) => `person${index}@example.com`,
    );
    const parsed = parseRecipients(many);

    expect(parsed.recipients).toHaveLength(MAX_SHARE_RECIPIENTS);
    expect(parsed.truncated).toBe(true);
  });

  it("returns nothing for blank input", () => {
    expect(parseRecipients("   ").recipients).toEqual([]);
    expect(parseRecipients(null).recipients).toEqual([]);
    expect(parseRecipients(undefined).recipients).toEqual([]);
  });
});
