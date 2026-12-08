import { NextRequest, NextResponse } from "next/server";

import { planIdOrSlug } from "@/lib/plan-lookup";
import prisma from "@/lib/prisma";
import { getPresignedReadUrl, isR2Configured } from "@/lib/r2";

export const dynamic = "force-dynamic";

/**
 * GET /{plan-slug}/flyers/{flyerId}
 *
 * The public link a shared meeting email points at for a marketing flyer.
 *
 * Flyer files normally live behind the session-authenticated
 * `/api/marketing/flyers/[id]/file` route, which recipients of an email do not
 * have. This path keeps the link on the plan's own portal, scopes the flyer to
 * THAT plan (so an id from another plan 404s), and forwards to a short-lived,
 * inline R2 URL — the browser renders the PDF (or PNG preview) directly.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: { id: string; flyerId: string } },
) {
  const slug = (params.id || "").trim();
  const flyerId = (params.flyerId || "").trim();

  if (!slug || !flyerId) {
    return NextResponse.redirect(new URL("/", request.url), 302);
  }

  const client = await prisma.client.findFirst({
    where: planIdOrSlug(slug),
    select: { id: true },
  });

  // An unknown plan is a portal not-found, not an API error.
  if (!client) {
    return NextResponse.redirect(
      new URL(`/${encodeURIComponent(slug)}/not-found`, request.url),
      302,
    );
  }

  const flyer = await prisma.marketingFlyer.findFirst({
    where: { id: flyerId, clientId: client.id },
    select: {
      id: true,
      archivedAt: true,
      pdfStorageKey: true,
      pngStorageKey: true,
    },
  });
  if (!flyer || flyer.archivedAt != null) {
    return NextResponse.json({ error: "Flyer not found" }, { status: 404 });
  }

  const pdfKey = (flyer.pdfStorageKey || "").trim();
  const pngKey = (flyer.pngStorageKey || "").trim();
  const key = pdfKey || pngKey;
  if (!key) {
    return NextResponse.json({ error: "Flyer not found" }, { status: 404 });
  }
  if (!isR2Configured()) {
    return NextResponse.json(
      { error: "Flyer storage is not configured" },
      { status: 503 },
    );
  }

  const contentType = pdfKey ? "application/pdf" : "image/png";
  const extension = pdfKey ? "pdf" : "png";
  const url = await getPresignedReadUrl({
    key,
    expiresInSeconds: 60 * 60,
    responseContentDisposition: `inline; filename="flyer-${flyer.id}.${extension}"`,
    responseContentType: contentType,
  });
  if (!url) {
    return NextResponse.json(
      { error: "Could not prepare the flyer" },
      { status: 503 },
    );
  }

  return NextResponse.redirect(url, 302);
}
