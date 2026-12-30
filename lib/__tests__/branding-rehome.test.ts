import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Adopting a branding image the plan does not own, and releasing one the advisor
 * no longer wants — the pair that stops a borrowed hero from dangling.
 */

const r2 = vi.hoisted(() => ({
  buildBrandingKey: vi.fn(
    ({
      orgId,
      planId,
      slot,
      fileName,
      uniqueId,
    }: {
      orgId: string;
      planId: string;
      slot: string;
      fileName: string;
      uniqueId?: string | number;
    }) => `org/${orgId}/plans/${planId}/branding/${slot}/${uniqueId ?? "ts"}-${fileName}`,
  ),
  getObjectFromR2: vi.fn(async () => ({
    body: new Uint8Array([1, 2, 3]),
    contentType: "image/jpeg",
  })),
  isR2Configured: vi.fn(() => true),
  putObjectBuffer: vi.fn(async () => true),
}));

vi.mock("@/lib/r2", () => r2);

const prisma = vi.hoisted(() => ({
  benefit: { count: vi.fn(async () => 0) },
  client: { count: vi.fn(async () => 0) },
  user: { count: vi.fn(async () => 0) },
  newClientCompanyBasics: { count: vi.fn(async () => 0) },
}));

vi.mock("@/lib/prisma", () => ({ default: prisma }));

import {
  adoptBrandingKeyIntoPlan,
  clearAdoptedBrandingCopies,
  isPlanScopedBrandingKey,
} from "../branding-rehome.server";
import { isBrandingObjectReferenced } from "../branding-object-references.server";

const ADVISOR_BG =
  "org/advisor-1/uploads/advisor/background/1700000000-cover.jpg";
const PLAN_ID = "plan-1";

beforeEach(() => {
  clearAdoptedBrandingCopies();
  r2.getObjectFromR2.mockClear();
  r2.putObjectBuffer.mockClear();
  r2.buildBrandingKey.mockClear();
  r2.isR2Configured.mockReturnValue(true);
  for (const model of [
    prisma.benefit.count,
    prisma.client.count,
    prisma.user.count,
    prisma.newClientCompanyBasics.count,
  ]) {
    model.mockClear();
    model.mockResolvedValue(0);
  }
});

describe("isPlanScopedBrandingKey", () => {
  it("recognises the plan's own branding folder", () => {
    expect(
      isPlanScopedBrandingKey(
        `org/advisor-1/plans/${PLAN_ID}/branding/background/1700-hero.jpg`,
        PLAN_ID,
      ),
    ).toBe(true);
  });

  it("does not mistake another plan or the advisor folder for it", () => {
    expect(
      isPlanScopedBrandingKey(
        "org/advisor-1/plans/other/branding/background/1700-hero.jpg",
        PLAN_ID,
      ),
    ).toBe(false);
    expect(isPlanScopedBrandingKey(ADVISOR_BG, PLAN_ID)).toBe(false);
  });
});

describe("adoptBrandingKeyIntoPlan", () => {
  it("leaves a key the plan already owns alone, with no R2 traffic", async () => {
    const own = `org/advisor-1/plans/${PLAN_ID}/branding/background/1700-hero.jpg`;

    await expect(
      adoptBrandingKeyIntoPlan({ source: own, planId: PLAN_ID, slot: "background" }),
    ).resolves.toBe(own);
    expect(r2.getObjectFromR2).not.toHaveBeenCalled();
    expect(r2.putObjectBuffer).not.toHaveBeenCalled();
  });

  it("passes data URLs, http URLs and empty values straight through", async () => {
    const dataUrl = "data:image/png;base64,AAAA";
    await expect(
      adoptBrandingKeyIntoPlan({ source: dataUrl, planId: PLAN_ID, slot: "background" }),
    ).resolves.toBe(dataUrl);
    await expect(
      adoptBrandingKeyIntoPlan({
        source: "https://cdn.test/hero.jpg",
        planId: PLAN_ID,
        slot: "background",
      }),
    ).resolves.toBe("https://cdn.test/hero.jpg");
    await expect(
      adoptBrandingKeyIntoPlan({ source: null, planId: PLAN_ID, slot: "background" }),
    ).resolves.toBeNull();
    expect(r2.getObjectFromR2).not.toHaveBeenCalled();
  });

  it("copies the advisor's shared background into the plan and returns the copy's key", async () => {
    const copied = await adoptBrandingKeyIntoPlan({
      source: ADVISOR_BG,
      planId: PLAN_ID,
      slot: "background",
      fileName: "hero.jpg",
    });

    expect(r2.getObjectFromR2).toHaveBeenCalledWith(ADVISOR_BG);
    // Same org as the source, so whoever could read the inherited image can
    // still read the plan's copy.
    expect(copied).toMatch(
      new RegExp(`^org/advisor-1/plans/${PLAN_ID}/branding/background/adopted-`),
    );
    expect(copied).toContain("hero.jpg");
    expect(r2.putObjectBuffer).toHaveBeenCalledWith({
      key: copied,
      body: expect.anything(),
      contentType: "image/jpeg",
    });
  });

  it("copies once per source, so repeated autosaves reuse the same object", async () => {
    const first = await adoptBrandingKeyIntoPlan({
      source: ADVISOR_BG,
      planId: PLAN_ID,
      slot: "background",
    });
    const second = await adoptBrandingKeyIntoPlan({
      source: ADVISOR_BG,
      planId: PLAN_ID,
      slot: "background",
    });

    expect(second).toBe(first);
    expect(r2.getObjectFromR2).toHaveBeenCalledTimes(1);
    expect(r2.putObjectBuffer).toHaveBeenCalledTimes(1);
  });

  it("keeps the original reference when the source object is gone", async () => {
    r2.getObjectFromR2.mockResolvedValueOnce(null as never);

    await expect(
      adoptBrandingKeyIntoPlan({ source: ADVISOR_BG, planId: PLAN_ID, slot: "background" }),
    ).resolves.toBe(ADVISOR_BG);
    expect(r2.putObjectBuffer).not.toHaveBeenCalled();
  });

  it("keeps the original reference when the copy cannot be stored", async () => {
    r2.putObjectBuffer.mockResolvedValueOnce(false);

    await expect(
      adoptBrandingKeyIntoPlan({ source: ADVISOR_BG, planId: PLAN_ID, slot: "background" }),
    ).resolves.toBe(ADVISOR_BG);
  });

  it("does nothing when R2 is not configured", async () => {
    r2.isR2Configured.mockReturnValue(false);

    await expect(
      adoptBrandingKeyIntoPlan({ source: ADVISOR_BG, planId: PLAN_ID, slot: "background" }),
    ).resolves.toBe(ADVISOR_BG);
    expect(r2.getObjectFromR2).not.toHaveBeenCalled();
  });
});

describe("isBrandingObjectReferenced", () => {
  it("reports an object nothing points at as unreferenced", async () => {
    await expect(isBrandingObjectReferenced(ADVISOR_BG)).resolves.toBe(false);
    expect(prisma.benefit.count).toHaveBeenCalled();
    expect(prisma.client.count).toHaveBeenCalled();
    expect(prisma.user.count).toHaveBeenCalled();
    expect(prisma.newClientCompanyBasics.count).toHaveBeenCalled();
  });

  it("reports a benefit still showing it as referenced", async () => {
    prisma.benefit.count.mockResolvedValueOnce(2);

    await expect(isBrandingObjectReferenced(ADVISOR_BG)).resolves.toBe(true);
  });

  it("reports a plan or a wizard draft still holding it as referenced", async () => {
    prisma.client.count.mockResolvedValueOnce(1);
    await expect(isBrandingObjectReferenced(ADVISOR_BG)).resolves.toBe(true);

    prisma.client.count.mockResolvedValueOnce(0);
    prisma.newClientCompanyBasics.count.mockResolvedValueOnce(1);
    await expect(isBrandingObjectReferenced(ADVISOR_BG)).resolves.toBe(true);
  });

  it("treats a failed check as referenced, so nothing is deleted on a guess", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    prisma.benefit.count.mockRejectedValueOnce(new Error("db down"));

    await expect(isBrandingObjectReferenced(ADVISOR_BG)).resolves.toBe(true);
    warn.mockRestore();
  });

  it("ignores an empty key", async () => {
    await expect(isBrandingObjectReferenced("   ")).resolves.toBe(false);
    expect(prisma.benefit.count).not.toHaveBeenCalled();
  });
});
