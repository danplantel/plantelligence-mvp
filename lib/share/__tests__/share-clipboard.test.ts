import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  copyPlainTextToClipboard,
  copyRichTextToClipboard,
  copyTextToClipboard,
} from "../clipboard";

class MockClipboardItem {
  items: Record<string, Blob>;
  constructor(items: Record<string, Blob>) {
    this.items = items;
  }
  get types() {
    return Object.keys(this.items);
  }
  getType(type: string) {
    return Promise.resolve(this.items[type]);
  }
}

describe("copyRichTextToClipboard", () => {
  const write = vi.fn().mockResolvedValue(undefined);

  beforeEach(() => {
    vi.stubGlobal("ClipboardItem", MockClipboardItem);
    Object.defineProperty(navigator, "clipboard", {
      value: { write, writeText: vi.fn() },
      configurable: true,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    write.mockClear();
    document.execCommand = undefined as unknown as typeof document.execCommand;
  });

  it("writes both text/html and text/plain in one clipboard item", async () => {
    const copied = await copyRichTextToClipboard({
      html: "<p>Hello</p>",
      text: "Hello",
    });

    expect(copied).toBe(true);
    expect(write).toHaveBeenCalledTimes(1);
    const [items] = write.mock.calls[0] as unknown as [MockClipboardItem[]];
    expect(items[0].types).toEqual(
      expect.arrayContaining(["text/html", "text/plain"]),
    );
  });

  it("unwraps a full document so the clipboard holds a body fragment", async () => {
    await copyRichTextToClipboard({
      html: "<!DOCTYPE html><html><body><p>Hello</p></body></html>",
      text: "Hello",
    });

    const [items] = write.mock.calls[0] as unknown as [MockClipboardItem[]];
    const html = await (await items[0].getType("text/html")).text();
    expect(html).toContain("<p>Hello</p>");
    expect(html).not.toContain("<!DOCTYPE");
  });

  it("falls back to execCommand when the async write is refused", async () => {
    write.mockRejectedValueOnce(new Error("denied"));
    document.execCommand = vi.fn(() => true);

    const copied = await copyRichTextToClipboard({
      html: "<p>Hello</p>",
      text: "Hello",
    });

    expect(copied).toBe(true);
    expect(document.execCommand).toHaveBeenCalledWith("copy");
  });

  it("reports failure instead of pretending the copy worked", async () => {
    Object.defineProperty(navigator, "clipboard", {
      value: undefined,
      configurable: true,
    });
    document.execCommand = vi.fn(() => false);

    await expect(
      copyRichTextToClipboard({ html: "<p>Hello</p>", text: "Hello" }),
    ).resolves.toBe(false);
  });

  it("refuses to copy nothing at all", async () => {
    await expect(
      copyRichTextToClipboard({ html: "", text: "" }),
    ).resolves.toBe(false);
    expect(write).not.toHaveBeenCalled();
  });
});

describe("copyTextToClipboard", () => {
  const writeText = vi.fn();

  beforeEach(() => {
    writeText.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText, write: vi.fn() },
      configurable: true,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.execCommand = undefined as unknown as typeof document.execCommand;
  });

  it("writes text/plain only", async () => {
    await expect(copyTextToClipboard("Hello there")).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith("Hello there");
  });

  it("falls back to a DOM copy when writeText is refused", async () => {
    writeText.mockRejectedValueOnce(new Error("denied"));
    document.execCommand = vi.fn(() => true);

    await expect(copyTextToClipboard("Hello there")).resolves.toBe(true);
    expect(document.execCommand).toHaveBeenCalledWith("copy");
  });

  it("refuses blank text", async () => {
    await expect(copyTextToClipboard("   ")).resolves.toBe(false);
    expect(writeText).not.toHaveBeenCalled();
  });
});

describe("copyPlainTextToClipboard", () => {
  afterEach(() => {
    document.execCommand = undefined as unknown as typeof document.execCommand;
  });

  it("copies trimmed text through the legacy path", () => {
    document.execCommand = vi.fn(() => true);

    expect(copyPlainTextToClipboard("  https://portal.example/acme  ")).toBe(
      true,
    );
    expect(document.execCommand).toHaveBeenCalledWith("copy");
  });

  it("returns false for blank input", () => {
    document.execCommand = vi.fn(() => true);

    expect(copyPlainTextToClipboard("   ")).toBe(false);
    expect(document.execCommand).not.toHaveBeenCalled();
  });
});
