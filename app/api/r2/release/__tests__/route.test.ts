import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * POST /api/r2/release — the guard that stops Settings from deleting an advisor
 * background a plan or benefit is still showing (it is seeded as the Hero Banner
 * Image default, so those rows keep the key).
 */

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  isR2Configured: vi.fn(() => true),
  deleteObjectFromR2: vi.fn(async () => true),
  isBrandingObjectReferenced: vi.fn(async () => false),
}));

vi.mock("next-auth", () => ({ getServerSession: mocks.getSession }));
vi.mock("@/lib/auth-options", () => ({ authOptions: {} }));
vi.mock("@/lib/r2", () => ({
  isR2Configured: mocks.isR2Configured,
  deleteObjectFromR2: mocks.deleteObjectFromR2,
}));
vi.mock("@/lib/branding-object-references.server", () => ({
  isBrandingObjectReferenced: mocks.isBrandingObjectReferenced,
}));

import { POST } from "../route";

const KEY = "org/advisor-1/uploads/advisor/background/1700-cover.jpg";

function releaseRequest(body: unknown) {
  return new NextRequest(new URL("/api/r2/release", "http://localhost"), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getSession.mockResolvedValue({ user: { id: "advisor-1" } });
  mocks.isR2Configured.mockReturnValue(true);
  mocks.deleteObjectFromR2.mockResolvedValue(true);
  mocks.isBrandingObjectReferenced.mockResolvedValue(false);
});

describe("POST /api/r2/release", () => {
  it("returns 401 without a session", async () => {
    mocks.getSession.mockResolvedValue(null);

    const res = await POST(releaseRequest({ key: KEY }));

    expect(res.status).toBe(401);
    expect(mocks.deleteObjectFromR2).not.toHaveBeenCalled();
  });

  it("rejects a missing key", async () => {
    const res = await POST(releaseRequest({}));

    expect(res.status).toBe(400);
    expect(mocks.deleteObjectFromR2).not.toHaveBeenCalled();
  });

  it("refuses a key outside the caller's org", async () => {
    const res = await POST(
      releaseRequest({ key: "org/someone-else/plans/p/branding/logo/x.png" }),
    );

    expect(res.status).toBe(403);
    expect(mocks.deleteObjectFromR2).not.toHaveBeenCalled();
  });

  it("keeps an object a plan or benefit still points at", async () => {
    mocks.isBrandingObjectReferenced.mockResolvedValue(true);

    const res = await POST(releaseRequest({ key: KEY }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toMatchObject({ released: false, referenced: true });
    expect(mocks.deleteObjectFromR2).not.toHaveBeenCalled();
  });

  it("deletes an object nothing references", async () => {
    const res = await POST(releaseRequest({ key: KEY }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toMatchObject({ released: true, referenced: false });
    expect(mocks.isBrandingObjectReferenced).toHaveBeenCalledWith(KEY);
    expect(mocks.deleteObjectFromR2).toHaveBeenCalledWith(KEY);
  });

  it("reports a failed delete", async () => {
    mocks.deleteObjectFromR2.mockResolvedValue(false);

    const res = await POST(releaseRequest({ key: KEY }));

    expect(res.status).toBe(500);
  });

  it("reports nothing to release when R2 is off", async () => {
    mocks.isR2Configured.mockReturnValue(false);

    const res = await POST(releaseRequest({ key: KEY }));
    const body = await res.json();

    expect(res.status).toBe(503);
    expect(body).toMatchObject({ released: false });
    expect(mocks.deleteObjectFromR2).not.toHaveBeenCalled();
  });
});
