import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

/**
 * POST /api/r2/upload-chunked — the only way a large document gets into the bucket
 * in production.
 *
 * A single request is refused by the platform above ~4.5 MB, and a direct PUT to
 * the bucket is cross-origin and refused by its CORS policy — so an 11 MB SPD had
 * nowhere to go, `uploadFileToR2` failed, the uploader kept base64 and the save
 * that followed died with a 413. This route takes 3 MB slices same-origin and
 * assembles them server-side.
 */

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  getAuthorizedClient: vi.fn(),
  put: vi.fn(async (_params: { key: string; body: Uint8Array }) => true),
  get: vi.fn(),
  del: vi.fn(async (_key: string) => true),
  store: new Map<string, Uint8Array>(),
}));

vi.mock("next-auth", () => ({ getServerSession: mocks.getSession }));
vi.mock("@/lib/auth-options", () => ({ authOptions: {} }));
vi.mock("@/lib/teammates/plan-guard.server", () => ({
  getAuthorizedClient: mocks.getAuthorizedClient,
}));
vi.mock("@/lib/r2", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/r2")>();
  return {
    ...actual,
    isR2Configured: () => true,
    putObjectBuffer: async (params: { key: string; body: Uint8Array }) => {
      mocks.store.set(params.key, params.body);
      return mocks.put(params);
    },
    getObjectFromR2: async (key: string) => {
      const body = mocks.store.get(key);
      return body ? { body, contentType: "application/octet-stream" } : null;
    },
    deleteObjectFromR2: async (key: string) => {
      mocks.store.delete(key);
      return mocks.del(key);
    },
  };
});

import { POST } from "../route";

function jsonRequest(body: unknown) {
  return {
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => body,
  } as unknown as NextRequest;
}

function partRequest(fields: Record<string, string>, bytes: Uint8Array) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  // Copy into a plain ArrayBuffer so the Blob is built from a definite buffer,
  // not a view over the caller's (possibly shared) memory.
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  form.append("file", new Blob([copy.buffer]), "part.bin");
  return {
    headers: new Headers({ "content-type": "multipart/form-data; boundary=x" }),
    formData: async () => form,
  } as unknown as NextRequest;
}

const PDF_SIZE = 11_626_673; // the SPD that failed in production

beforeEach(() => {
  mocks.store.clear();
  mocks.put.mockClear();
  mocks.del.mockClear();
  mocks.getSession.mockResolvedValue({ user: { id: "advisor-1" } });
  mocks.getAuthorizedClient.mockResolvedValue({ id: "plan-1", userId: "advisor-1" });
});

describe("POST /api/r2/upload-chunked", () => {
  it("stores a 12 MB PDF in slices and assembles it at the document key", async () => {
    const init = await POST(
      jsonRequest({
        action: "init",
        purpose: "document",
        clientId: "plan-1",
        category: "Retirement",
        fileName: "G38410 Precision Optical EB 061124.pdf",
        totalBytes: PDF_SIZE,
      }),
    );
    expect(init.status).toBe(200);
    const initBody = await init.json();
    const { uploadId } = initBody;
    expect(uploadId).toMatch(/^[0-9a-f-]{36}$/i);
    // The final key is minted at `complete` (it carries a timestamp), so init
    // must not advertise one the assembly would then not use.
    expect(initBody.key).toBeUndefined();

    const parts = [
      new Uint8Array([1, 1, 1]),
      new Uint8Array([2, 2, 2]),
      new Uint8Array([3]),
    ];
    for (let index = 0; index < parts.length; index++) {
      const part = await POST(
        partRequest({ action: "part", uploadId, index: String(index) }, parts[index]),
      );
      expect(part.status).toBe(200);
    }

    // Each slice landed in the caller's own scratch space, never on the final key.
    expect([...mocks.store.keys()].sort()).toEqual([
      `org/advisor-1/uploads/chunks/${uploadId}/0`,
      `org/advisor-1/uploads/chunks/${uploadId}/1`,
      `org/advisor-1/uploads/chunks/${uploadId}/2`,
    ]);

    const complete = await POST(
      jsonRequest({
        action: "complete",
        uploadId,
        totalChunks: parts.length,
        purpose: "document",
        clientId: "plan-1",
        category: "Retirement",
        fileName: "G38410 Precision Optical EB 061124.pdf",
        contentType: "application/pdf",
      }),
    );
    expect(complete.status).toBe(200);
    const { key } = await complete.json();
    expect(key).toMatch(
      /^org\/advisor-1\/plans\/plan-1\/documents\/retirement\/\d+-G38410-Precision-Optical-EB-061124-pdf$/,
    );

    // The assembled object is the slices, in order…
    const assembled = mocks.store.get(key);
    expect(Array.from(assembled ?? [])).toEqual([1, 1, 1, 2, 2, 2, 3]);
    // …and the scratch objects are gone.
    expect(
      [...mocks.store.keys()].filter((k) => k.includes("/uploads/chunks/")),
    ).toEqual([]);
  });

  it("refuses to assemble a batch that is missing a slice", async () => {
    const init = await POST(
      jsonRequest({
        action: "init",
        purpose: "document",
        clientId: "plan-1",
        fileName: "SPD.pdf",
        totalBytes: PDF_SIZE,
      }),
    );
    const { uploadId } = await init.json();

    // Only the first of three slices arrives.
    await POST(partRequest({ action: "part", uploadId, index: "0" }, new Uint8Array([9])));

    const complete = await POST(
      jsonRequest({
        action: "complete",
        uploadId,
        totalChunks: 3,
        purpose: "document",
        clientId: "plan-1",
        fileName: "SPD.pdf",
        contentType: "application/pdf",
      }),
    );

    expect(complete.status).toBe(409);
    expect((await complete.json()).error).toContain("Missing upload part 2 of 3");
    // Nothing was written to a final key.
    expect([...mocks.store.keys()].every((k) => k.includes("/uploads/chunks/"))).toBe(true);
  });

  it("refuses a file past the 50 MB ceiling before any slice is sent", async () => {
    const res = await POST(
      jsonRequest({
        action: "init",
        purpose: "document",
        clientId: "plan-1",
        fileName: "huge.pdf",
        totalBytes: 51 * 1024 * 1024,
      }),
    );
    expect(res.status).toBe(413);
  });

  it("refuses a plan the caller is not on", async () => {
    mocks.getAuthorizedClient.mockResolvedValue(null);

    const res = await POST(
      jsonRequest({
        action: "init",
        purpose: "document",
        clientId: "plan-1",
        fileName: "SPD.pdf",
        totalBytes: PDF_SIZE,
      }),
    );

    expect(res.status).toBe(404);
  });

  it("keeps the scratch key inside the caller's own org", async () => {
    const res = await POST(
      partRequest(
        { action: "part", uploadId: "6f0f0a0e-4d8e-4a54-9a54-2f9e2f0a0e11", index: "0" },
        new Uint8Array([7]),
      ),
    );

    expect(res.status).toBe(200);
    expect([...mocks.store.keys()]).toEqual([
      "org/advisor-1/uploads/chunks/6f0f0a0e-4d8e-4a54-9a54-2f9e2f0a0e11/0",
    ]);
  });
});
