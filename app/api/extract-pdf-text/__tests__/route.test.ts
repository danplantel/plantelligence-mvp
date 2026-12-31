import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

/**
 * POST /api/extract-pdf-text — the body limit, and the way around it.
 *
 * A 15 MB PDF is ~20 MB of base64, and the whole PDF was the request body: the
 * host refused it with 413 before this handler ran, so language/category
 * detection and AI naming got no text at all. A PDF that big is already in
 * storage when it is analysed, so it comes back as its R2 key and is read
 * server-side — with no body and no limit. The key is authorized exactly like
 * the R2 object proxy.
 */

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  isR2Configured: vi.fn(() => true),
  getObject: vi.fn(),
  resolveObjectAccess: vi.fn(),
  pdfParse: vi.fn(async (_buffer: Buffer) => ({ text: "Summary Plan Description" })),
}));

vi.mock("next-auth", () => ({ getServerSession: mocks.getSession }));
vi.mock("@/lib/auth-options", () => ({ authOptions: {} }));
vi.mock("@/lib/r2", () => ({
  isR2Configured: mocks.isR2Configured,
  getObjectFromR2: mocks.getObject,
}));
vi.mock("@/lib/teammates/access.server", () => ({
  resolveObjectAccess: mocks.resolveObjectAccess,
}));
vi.mock("pdf-parse", () => ({ default: mocks.pdfParse }));

import { POST } from "../route";

const KEY = "org/advisor-1/plans/plan-1/documents/retirement/123-spd-pdf";

function request(body: Record<string, unknown>) {
  return {
    json: async () => body,
  } as unknown as NextRequest;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getSession.mockResolvedValue({ user: { id: "advisor-1" } });
  mocks.isR2Configured.mockReturnValue(true);
  mocks.resolveObjectAccess.mockResolvedValue({ allowed: true });
  mocks.getObject.mockResolvedValue({
    body: new Uint8Array([37, 80, 68, 70]),
    contentType: "application/pdf",
  });
});

describe("POST /api/extract-pdf-text", () => {
  it("reads a stored PDF by its key and returns the extracted text", async () => {
    const res = await POST(request({ storageKey: KEY }));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ text: "Summary Plan Description" });
    expect(mocks.resolveObjectAccess).toHaveBeenCalledWith({
      userId: "advisor-1",
      key: KEY,
    });
    expect(mocks.getObject).toHaveBeenCalledWith(KEY);
    // The parsed bytes are the stored object's, not a request body.
    expect(mocks.pdfParse.mock.calls[0][0]).toEqual(
      Buffer.from(new Uint8Array([37, 80, 68, 70])),
    );
  });

  it("refuses a stored PDF for a caller with no session", async () => {
    mocks.getSession.mockResolvedValue(null);

    const res = await POST(request({ storageKey: KEY }));

    expect(res.status).toBe(401);
    expect(mocks.getObject).not.toHaveBeenCalled();
  });

  it("refuses a key the caller may not read", async () => {
    mocks.resolveObjectAccess.mockResolvedValue({
      allowed: false,
      reason: "not_owned",
    });

    const res = await POST(request({ storageKey: KEY }));

    expect(res.status).toBe(403);
    expect(mocks.getObject).not.toHaveBeenCalled();
  });

  it("reports a missing object", async () => {
    mocks.getObject.mockResolvedValue(null);

    const res = await POST(request({ storageKey: KEY }));

    expect(res.status).toBe(404);
  });

  it("still extracts an inline PDF, with no session needed", async () => {
    mocks.getSession.mockResolvedValue(null);

    const res = await POST(
      request({ fileBase64: `data:application/pdf;base64,${"a".repeat(120)}` }),
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ text: "Summary Plan Description" });
    expect(mocks.resolveObjectAccess).not.toHaveBeenCalled();
  });

  it("asks for either an inline PDF or a storage key", async () => {
    const res = await POST(request({}));

    expect(res.status).toBe(400);
    expect(mocks.pdfParse).not.toHaveBeenCalled();
  });
});
