import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * `uploadFileToR2` for a document the single-request relay cannot carry.
 *
 * A request over ~4.5 MB is refused by the platform with 413, and the bucket's
 * CORS policy refuses a direct browser PUT, so a 10 MB SPD reaches storage only
 * through the chunked route. These tests pin the client half of that contract:
 * one request per 3 MB slice, same-origin, in order, then a `complete` that
 * returns the key.
 */

vi.mock("@/lib/r2-read-verify", () => ({
  verifyR2ObjectReadableViaApp: vi.fn(async () => true),
}));

import { uploadFileToR2 } from "@/lib/upload-to-r2";

const CHUNK_BYTES = 3 * 1024 * 1024;
const UPLOAD_ID = "6f0f0a0e-4d8e-4a54-9a54-2f9e2f0a0e11";
const FINAL_KEY =
  "org/advisor-1/plans/plan-1/documents/retirement/1798740997204-big-pdf";

function jsonRes(data: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  } as unknown as Response;
}

function bigFile(bytes: number) {
  return new File([new Uint8Array(bytes)], "G38410 Precision Optical EB.pdf", {
    type: "application/pdf",
  });
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    const body = init?.body;
    if (typeof body === "string") {
      const payload = JSON.parse(body) as { action?: string };
      if (payload.action === "init") return jsonRes({ uploadId: UPLOAD_ID });
      if (payload.action === "complete") return jsonRes({ key: FINAL_KEY });
      return jsonRes({ ok: true });
    }
    return jsonRes({ ok: true });
  });
  vi.stubGlobal("fetch", fetchMock);
});

function calls() {
  return fetchMock.mock.calls.map(([url, init]) => ({
    url: String(url),
    init: init as RequestInit | undefined,
  }));
}

describe("uploadFileToR2 — large documents", () => {
  it("sends a 7 MB document in 3 MB slices and returns the assembled key", async () => {
    const file = bigFile(7 * 1024 * 1024);
    const progress: Array<[number, number]> = [];

    const key = await uploadFileToR2({
      file,
      purpose: "document",
      clientId: "plan-1",
      fileName: "G38410 Precision Optical EB.pdf",
      category: "Retirement",
      onProgress: (loaded, total) => progress.push([loaded, total]),
    });

    expect(key).toBe(FINAL_KEY);

    const all = calls();
    // Nothing went to the cross-origin presigned PUT — it cannot work here.
    expect(all.some((c) => c.url.includes("presign-upload"))).toBe(false);
    expect(all.every((c) => c.url === "/api/r2/upload-chunked")).toBe(true);

    const jsonActions = all
      .filter((c) => typeof c.init?.body === "string")
      .map((c) => JSON.parse(String(c.init?.body)) as Record<string, unknown>);
    expect(jsonActions[0]).toMatchObject({
      action: "init",
      purpose: "document",
      clientId: "plan-1",
      totalBytes: 7 * 1024 * 1024,
    });
    expect(jsonActions[1]).toMatchObject({
      action: "complete",
      uploadId: UPLOAD_ID,
      totalChunks: 3,
    });

    const forms = all
      .map((c) => c.init?.body)
      .filter((b): b is FormData => b instanceof FormData);
    expect(forms).toHaveLength(3);
    expect(forms.map((f) => f.get("index"))).toEqual(["0", "1", "2"]);
    expect(forms.map((f) => f.get("uploadId"))).toEqual([
      UPLOAD_ID,
      UPLOAD_ID,
      UPLOAD_ID,
    ]);
    expect(forms.map((f) => (f.get("file") as File).size)).toEqual([
      CHUNK_BYTES,
      CHUNK_BYTES,
      1024 * 1024,
    ]);

    // Progress covers the whole file exactly once, slice by slice.
    expect(progress).toEqual([
      [CHUNK_BYTES, 7 * 1024 * 1024],
      [2 * CHUNK_BYTES, 7 * 1024 * 1024],
      [7 * 1024 * 1024, 7 * 1024 * 1024],
    ]);
  });

  it("aborts the batch and reports failure when a slice is refused", async () => {
    const file = bigFile(7 * 1024 * 1024);
    let partCount = 0;
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
      const body = init?.body;
      if (typeof body === "string") {
        const payload = JSON.parse(body) as { action?: string };
        if (payload.action === "init") return jsonRes({ uploadId: UPLOAD_ID });
        return jsonRes({ ok: true });
      }
      partCount += 1;
      // The second slice is refused outright (a 4xx is final, never retried).
      if (partCount === 2) return jsonRes({ error: "Part too large" }, 413);
      return jsonRes({ ok: true });
    });

    const key = await uploadFileToR2({
      file,
      purpose: "document",
      clientId: "plan-1",
      fileName: "G38410 Precision Optical EB.pdf",
    });

    expect(key).toBeNull();
    // Slice 0 landed, slice 1 was refused once — a 4xx answer is not retried —
    // and the third slice was never sent.
    expect(partCount).toBe(2);
    const aborts = calls()
      .filter((c) => typeof c.init?.body === "string")
      .map((c) => JSON.parse(String(c.init?.body)) as Record<string, unknown>)
      .filter((b) => b.action === "abort");
    expect(aborts).toHaveLength(1);
    expect(aborts[0]).toMatchObject({ uploadId: UPLOAD_ID, totalChunks: 3 });
  });
});
