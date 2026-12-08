import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth-options";
import { buildFlyerPreviewProps } from "@/lib/marketing/flyer-asset-preview";
import prisma from "@/lib/prisma";
import { resolvePlanAccess } from "@/lib/teammates/access.server";

export const dynamic = "force-dynamic";

/**
 * GET /api/marketing/assets/[id]/flyer-preview
 *
 * The template props for one saved flyer, so the Share dialog can render the
 * exact design the advisor created without re-fetching the whole marketing
 * library (whose `data` blobs carry base64 images).
 *
 * Authorized like every other marketing read: `marketing: view` on the plan.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: { id: string } },
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id;
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const assetId = (params.id || "").trim();
    if (!assetId) {
      return NextResponse.json({ error: "Missing id" }, { status: 400 });
    }

    const asset = await prisma.marketingAsset.findFirst({
      where: { id: assetId, type: "flyer" },
      select: {
        clientId: true,
        headline: true,
        body: true,
        bgColor: true,
        startDate: true,
        data: true,
      },
    });
    if (!asset) {
      return NextResponse.json({ error: "Flyer not found" }, { status: 404 });
    }

    const access = await resolvePlanAccess({
      userId,
      clientIdOrSlug: asset.clientId,
      permission: "marketing",
      level: "view",
    });
    if (!access.allowed) {
      return NextResponse.json({ error: "Flyer not found" }, { status: 404 });
    }

    const plan = await prisma.client.findUnique({
      where: { id: asset.clientId },
      select: { companyName: true, companyLogo: true, userId: true },
    });
    const owner = plan
      ? await prisma.user.findUnique({
          where: { id: plan.userId },
          select: { advisorLogoUrl: true, advisorLogo: true },
        })
      : null;

    return NextResponse.json({
      success: true,
      data: buildFlyerPreviewProps(asset, {
        planName: plan?.companyName ?? "",
        planLogo: plan?.companyLogo ?? "",
        organizationLogo: owner?.advisorLogoUrl || owner?.advisorLogo || "",
      }),
    });
  } catch (error) {
    console.error("[GET /api/marketing/assets/[id]/flyer-preview]", error);
    return NextResponse.json(
      { error: "Failed to load the flyer preview" },
      { status: 500 },
    );
  }
}
