import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

/**
 * /api/gemini/suggest-name — the inline PDF and Gemini's 413.
 *
 * Gemini answers 413 (Request Entity Too Large) when a request passes its
 * inline-data budget (~20 MB), and base64 is 4/3 of the file, so a large SPD
 * sent as `inline_data` is refused before the model reads a byte. The route
 * must therefore (a) never attach a PDF past the ceiling and (b) still name the
 * document when a request is refused for size.
 */

vi.hoisted(() => {
  // Captured at module load by the route.
  process.env.GEMINI_API_KEY = "test-key";
});

import { POST } from "../route";
import { MAX_INLINE_PDF_BASE64_CHARS } from "@/lib/documents/document-limits";

function request(body: Record<string, unknown>) {
  return { json: async () => body } as unknown as NextRequest;
}

/** Gemini's answer: one candidate whose text is the structured JSON payload. */
function geminiAnswer(title = "Summary Plan Description") {
  const text = JSON.stringify({
    display_title: title,
    description: "What the plan covers.",
    canonical_document_type: "Summary Plan Description",
    display_document_type: "Summary Plan Description",
    language: "en",
    confidence: 0.92,
    needs_review: false,
    publish_status: "ready",
  });
  return {
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }),
  } as unknown as Response;
}

function geminiTooLarge() {
  return {
    ok: false,
    status: 413,
    text: async () =>
      JSON.stringify({
        error: { code: 413, message: "Request Entity Too Large" },
      }),
  } as unknown as Response;
}

function dataUrl(base64Chars: number) {
  return `data:application/pdf;base64,${"A".repeat(base64Chars)}`;
}

function sentBody(fetchMock: ReturnType<typeof vi.fn>, call: number) {
  return JSON.parse(String(fetchMock.mock.calls[call][1].body)) as {
    contents: Array<{ parts: Array<Record<string, any>> }>;
  };
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn(async () => geminiAnswer());
  vi.stubGlobal("fetch", fetchMock);
});

describe("POST /api/gemini/suggest-name — inline PDF size", () => {
  it("attaches a small PDF as inline_data", async () => {
    const res = await POST(
      request({
        originalFileName: "spd.pdf",
        selectedCategory: "Retirement",
        pdfText: "Summary plan description text",
        pdfBase64: dataUrl(2048),
      }),
    );

    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const parts = sentBody(fetchMock, 0).contents[0].parts;
    expect(parts).toHaveLength(2);
    expect(parts[1].inline_data.mime_type).toBe("application/pdf");
    expect(parts[1].inline_data.data).toHaveLength(2048);
  });

  it("leaves a PDF past the ceiling out of the request entirely", async () => {
    const res = await POST(
      request({
        originalFileName: "G38410 Precision Optical EB 061124.pdf",
        selectedCategory: "Retirement",
        pdfText: "Summary plan description text",
        pdfBase64: dataUrl(MAX_INLINE_PDF_BASE64_CHARS + 1),
      }),
    );

    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const parts = sentBody(fetchMock, 0).contents[0].parts;
    // Only the prompt: no inline part, so the request cannot be refused for size.
    expect(parts).toHaveLength(1);
    expect(parts[0].inline_data).toBeUndefined();
    expect(parts[0].text).toContain("G38410 Precision Optical EB 061124.pdf");
  });

  it("retries without the PDF when Gemini answers 413, and still names the document", async () => {
    fetchMock.mockResolvedValueOnce(geminiTooLarge());
    fetchMock.mockResolvedValueOnce(geminiAnswer("Summary Plan Description"));

    const res = await POST(
      request({
        originalFileName: "spd-2026.pdf",
        selectedCategory: "Retirement",
        pdfText: "Summary plan description text",
        pdfBase64: dataUrl(2048),
      }),
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    // The first attempt carried the PDF, the retry did not.
    expect(sentBody(fetchMock, 0).contents[0].parts).toHaveLength(2);
    const retryParts = sentBody(fetchMock, 1).contents[0].parts;
    expect(retryParts).toHaveLength(1);
    expect(retryParts[0].inline_data).toBeUndefined();

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.display_title).toMatch(/Summary Plan Description/i);
  });

  it("reports a 413 when the request had no PDF to drop", async () => {
    fetchMock.mockResolvedValue(geminiTooLarge());

    const res = await POST(
      request({
        originalFileName: "spd.pdf",
        selectedCategory: "Retirement",
        pdfText: "Summary plan description text",
      }),
    );

    // Nothing left to retry without — the failure is surfaced, not hidden.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(413);
  });
});
