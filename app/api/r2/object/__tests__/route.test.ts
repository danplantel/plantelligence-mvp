import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * GET /api/r2/object — the same-origin image proxy every `BrandingImage` and
 * `Headshot` loads an R2 key through.
 *
 * The case that matters here is the ORPHANED plan-scoped key. A company logo is
 * adopted from a plan at creation time (the New Client logo an advisor picked, and
 * every Company / Plan Sponsor contact seeded from it), so deleting that plan left
 * copies of the key pointing at `org/{advisorId}/plans/{gone}/branding/logo/…`.
 * Those resolved to `plan_not_found` and 403'd, so every Company / Plan Sponsor card
 * that carried one printed "Image unavailable" — on My Benefits Team, on the hubs'
 * "Have Questions?" band, and in the dashboard's contact and benefit previews — even
 * though the bytes were still in the bucket.
 */

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  isR2Configured: vi.fn(() => true),
  getObjectFromR2: vi.fn(async () => ({
    body: "bytes",
    contentType: "image/png",
  })),
  resolvePortalAdvisorId: vi.fn(async () => undefined),
  resolveCommentAttachmentAccess: vi.fn(async () => null),
  resolveDirectAttachmentAccess: vi.fn(async () => null),
  prisma: {
    client: { findFirst: vi.fn() },
    organization: { findUnique: vi.fn(), findFirst: vi.fn() },
    teammateProfile: { findFirst: vi.fn() },
    planAssignment: { findFirst: vi.fn() },
  },
}));

vi.mock("next-auth", () => ({ getServerSession: mocks.getSession }));
vi.mock("@/lib/auth-options", () => ({ authOptions: {} }));
vi.mock("@/lib/r2", () => ({
  isR2Configured: mocks.isR2Configured,
  getObjectFromR2: mocks.getObjectFromR2,
}));
vi.mock("@/lib/portal-access", () => ({
  resolvePortalAdvisorId: mocks.resolvePortalAdvisorId,
}));
vi.mock("@/lib/comments/comments.server", () => ({
  resolveCommentAttachmentAccess: mocks.resolveCommentAttachmentAccess,
}));
vi.mock("@/lib/messages/messages.server", () => ({
  resolveDirectAttachmentAccess: mocks.resolveDirectAttachmentAccess,
}));
vi.mock("@/lib/prisma", () => ({ default: mocks.prisma }));

import { GET } from "../route";

const PLAN_KEY = "org/advisor-1/plans/plan-1/branding/logo/acme.png";
const ORPHAN_KEY = "org/advisor-1/plans/gone-plan/branding/logo/acme.png";
const FOREIGN_ORPHAN_KEY = "org/other-advisor/plans/gone-plan/branding/logo/acme.png";

function objectRequest(key: string) {
  return new NextRequest(
    new URL(`/api/r2/object?key=${encodeURIComponent(key)}`, "http://localhost"),
    { method: "GET" },
  );
}

beforeEach(() => {
  mocks.getSession.mockResolvedValue({ user: { id: "advisor-1" } });
  mocks.isR2Configured.mockReturnValue(true);
  mocks.getObjectFromR2.mockResolvedValue({
    body: "bytes",
    contentType: "image/png",
  });
  mocks.prisma.client.findFirst.mockResolvedValue(null);
  mocks.prisma.organization.findUnique.mockResolvedValue(null);
  mocks.prisma.organization.findFirst.mockResolvedValue(null);
  mocks.prisma.teammateProfile.findFirst.mockResolvedValue(null);
  mocks.prisma.planAssignment.findFirst.mockResolvedValue(null);
});

describe("GET /api/r2/object", () => {
  it("serves a plan-scoped key for a plan the caller owns", async () => {
    mocks.prisma.client.findFirst.mockResolvedValue({
      id: "plan-1",
      userId: "advisor-1",
      organizationId: null,
    });

    const res = await GET(objectRequest(PLAN_KEY));

    expect(res.status).toBe(200);
    expect(mocks.getObjectFromR2).toHaveBeenCalledWith(PLAN_KEY);
  });

  it("serves a company logo whose plan no longer exists", async () => {
    // The regression: the key is plan-scoped, the plan is gone, but the logo is
    // still the caller's own organization's asset.
    mocks.prisma.client.findFirst.mockResolvedValue(null);

    const res = await GET(objectRequest(ORPHAN_KEY));

    expect(res.status).toBe(200);
    expect(mocks.getObjectFromR2).toHaveBeenCalledWith(ORPHAN_KEY);
  });

  it("still refuses another organization's orphaned key", async () => {
    mocks.prisma.client.findFirst.mockResolvedValue(null);

    const res = await GET(objectRequest(FOREIGN_ORPHAN_KEY));

    expect(res.status).toBe(403);
    expect(mocks.getObjectFromR2).not.toHaveBeenCalled();
  });

  it("still refuses a live plan the caller is not on", async () => {
    // An existing plan keeps its refusal — the org fallback must not soften an
    // assignment check.
    mocks.prisma.client.findFirst.mockResolvedValue({
      id: "plan-1",
      userId: "other-advisor",
      organizationId: null,
    });

    const res = await GET(objectRequest(PLAN_KEY));

    expect(res.status).toBe(403);
    expect(mocks.getObjectFromR2).not.toHaveBeenCalled();
    expect(mocks.prisma.organization.findFirst).not.toHaveBeenCalled();
  });
});
