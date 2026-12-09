import { NextRequest, NextResponse } from "next/server";

import { planIdOrSlug } from "@/lib/plan-lookup";
import prisma from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * GET /{plan-slug}/resources/{documentId}
 *
 * A clean, branded link for the documents a shared meeting email points at.
 *
 * The email used to carry `/api/documents/…/view?clientSlug=…`, which reads like
 * a tracking/redirect URL to both recipients and spam filters. This path looks
 * like part of the plan's portal, scopes the document to THAT plan (the API
 * viewer only checks the advisor), and then forwards to the existing viewer so
 * nothing about document delivery changes.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: { id: string; documentId: string } },
) {
  const slug = (params.id || "").trim();
  const documentId = (params.documentId || "").trim();

  if (!slug || !documentId) {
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

  const document = await prisma.document.findFirst({
    where: { id: documentId, clientId: client.id },
    select: { id: true, archivedAt: true },
  });
  if (!document || document.archivedAt != null) {
    return NextResponse.json({ error: "Document not found" }, { status: 404 });
  }

  const target = new URL(`/api/documents/${document.id}/view`, request.url);
  target.searchParams.set("clientSlug", slug);
  return NextResponse.redirect(target, 302);
}
