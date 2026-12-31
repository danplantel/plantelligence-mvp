import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The client half of Gemini naming: a PDF that is too large to ride inline is
 * simply not sent, so the request stays under both the app route's body limit
 * and Gemini's inline budget (which answers 413) and the naming pass still runs
 * off the extracted text.
 */

import { suggestDocumentName } from "@/lib/gemini-suggest-doc-name";
import { MAX_INLINE_PDF_BASE64_CHARS } from "@/lib/documents/document-limits";

const ANSWER = {
  display_title: "Summary Plan Description",
  description: "What the plan covers.",
  canonical_document_type: "Summary Plan Description",
  display_document_type: "Summary Plan Description",
  uses_custom_document_type: false,
  selected_category: "Retirement",
  detected_category: "Retirement",
  subcategory: "",
  provider: null,
  plan_option: null,
  document_year: null,
  language: "en",
  document_completion_status: "informational",
  is_combined_document: false,
  combined_document_types: [],
  category_mismatch: false,
  contains_potential_personal_information: false,
  publish_status: "ready",
  confidence: 0.9,
  needs_review: false,
  review_reason: null,
};

let fetchMock: ReturnType<typeof vi.fn>;

function okResponse(data: unknown = ANSWER, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  } as unknown as Response;
}

function sentBody(call = 0) {
  return JSON.parse(String(fetchMock.mock.calls[call][1].body)) as Record<
    string,
    unknown
  >;
}

function dataUrl(base64Chars: number) {
  return `data:application/pdf;base64,${"A".repeat(base64Chars)}`;
}

beforeEach(() => {
  fetchMock = vi.fn(async () => okResponse());
  vi.stubGlobal("fetch", fetchMock);
});

describe("suggestDocumentName — inline PDF size", () => {
  it("sends a small PDF inline", async () => {
    const result = await suggestDocumentName(
      "Summary plan description text",
      "spd.pdf",
      "Retirement",
      dataUrl(4096),
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(sentBody().pdfBase64)).toHaveLength(4096 + "data:application/pdf;base64,".length);
    expect(result.display_title).toBe("Summary Plan Description");
  });

  it("drops a PDF that is past the inline ceiling instead of provoking a 413", async () => {
    await suggestDocumentName(
      "Summary plan description text for a very large document",
      "G38410 Precision Optical EB 061124.pdf",
      "Retirement",
      dataUrl(MAX_INLINE_PDF_BASE64_CHARS + 1),
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = sentBody();
    expect(body.pdfBase64).toBeUndefined();
    // The request still carries what naming can use: the name and the text.
    expect(body.originalFileName).toBe("G38410 Precision Optical EB 061124.pdf");
    expect(String(body.pdfText)).toMatch(/Summary plan description text/);
  });

  it("falls back to an empty result when the route answers 413", async () => {
    fetchMock.mockResolvedValue(okResponse({ error: "Gemini error 413: too large" }, 413));

    const result = await suggestDocumentName(
      "Summary plan description text",
      "spd.pdf",
      "Retirement",
      dataUrl(4096),
    );

    // The uploader keeps the file name — no exception, no half-built title.
    expect(result.display_title).toBe("");
    expect(result.selected_category).toBe("Retirement");
  });
});
