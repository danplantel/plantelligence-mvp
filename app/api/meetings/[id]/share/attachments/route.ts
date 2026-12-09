export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";

import { getOrgSession } from "@/lib/organization-session";
import prisma from "@/lib/prisma";
import { getPresignedReadUrl, isR2Configured, putObjectBuffer } from "@/lib/r2";
import { resolvePlanAccess } from "@/lib/teammates/access.server";

/** Same ceiling the comment attachments use — one number for advisor uploads. */
const MAX_BYTES = 15 * 1024 * 1024;

/**
 * How long the emailed link stays valid. SigV4 caps presigned GETs at seven days,
 * and a meeting invitation is read within that window; the file itself stays in
 * the bucket, so a re-share can mint a fresh link.
 */
const LINK_TTL_SECONDS = 60 * 60 * 24 * 7;

/**
 * POST /api/meetings/[id]/share/attachments
 *
 * Uploads ONE file for a meeting share and returns a link the email can carry.
 *
 * The Files segment of the Share dialog used to list the plan's benefit
 * documents; it is an uploader now, so the file has to be stored somewhere that
 * a recipient — who has no Plantelligence session — can open. The bytes go
 * through this route (server-side PutObject, so no bucket CORS is involved) and
 * the response carries a presigned GET URL, which needs no authentication at the
 * other end.
 *
 * Authorization is the same `meetings` view the share payload itself requires, so
 * an advisor who can open the dialog is the only one who can add to it.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } },
) {
  try {
    const session = await getOrgSession();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!isR2Configured()) {
      return NextResponse.json(
        { error: "File storage is not configured" },
        { status: 503 },
      );
    }

    // Refuse an obviously oversized body before buffering it. Multipart framing
    // adds a little overhead, hence the slack; the real byte length is checked
    // below.
    const declared = Number(request.headers.get("content-length") ?? "0");
    if (declared > MAX_BYTES + 64 * 1024) {
      return NextResponse.json(
        { error: "File is too large (max 15 MB)" },
        { status: 400 },
      );
    }

    const form = await request.formData().catch(() => null);
    const uploaded = form?.get("file");
    // Duck-typed rather than `instanceof File`: the check only needs "a blob with
    // a size", and the global is not guaranteed in every runtime.
    const isFile =
      !!uploaded &&
      typeof (uploaded as Blob).arrayBuffer === "function" &&
      typeof (uploaded as Blob).size === "number";
    if (!isFile) {
      return NextResponse.json({ error: "A file is required" }, { status: 400 });
    }

    const blob = uploaded as Blob & { name?: string };
    const name = String(blob.name ?? "").trim() || "file";
    const contentType = blob.type || "application/octet-stream";
    if (!(blob.size > 0) || blob.size > MAX_BYTES) {
      return NextResponse.json(
        { error: "File is too large (max 15 MB)" },
        { status: 400 },
      );
    }

    const meeting = await prisma.meeting.findUnique({
      where: { id: params.id },
      select: {
        id: true,
        clientRecord: { select: { id: true, userId: true } },
      },
    });
    const client = meeting?.clientRecord;
    if (!meeting || !client) {
      return NextResponse.json({ error: "Meeting not found" }, { status: 404 });
    }

    const access = await resolvePlanAccess({
      userId: session.userId,
      clientIdOrSlug: client.id,
      permission: "meetings",
      level: "view",
    });
    // A denial is reported as 404, matching the share route: never confirm that
    // an unassigned meeting exists.
    if (!access.allowed) {
      return NextResponse.json({ error: "Meeting not found" }, { status: 404 });
    }

    const safeName =
      name.replace(/[^\w.\-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 120) ||
      "file";
    // The plan owner's user id is the org segment, matching every other R2 key in
    // the app.
    const key = `org/${client.userId}/plans/${client.id}/share/${meeting.id}/${Date.now()}-${safeName}`;

    const stored = await putObjectBuffer({
      key,
      body: new Uint8Array(await blob.arrayBuffer()),
      contentType,
    });
    if (!stored) {
      return NextResponse.json(
        { error: "Could not store the file" },
        { status: 500 },
      );
    }

    const url = await getPresignedReadUrl({
      key,
      expiresInSeconds: LINK_TTL_SECONDS,
      // Open a PDF in the browser rather than downloading it, and keep the
      // recipient's filename readable.
      responseContentDisposition: `inline; filename="${safeName}"`,
      responseContentType: contentType,
    });
    if (!url) {
      return NextResponse.json(
        { error: "Could not prepare the link" },
        { status: 500 },
      );
    }

    return NextResponse.json({
      success: true,
      file: { id: key, name, size: blob.size, url },
    });
  } catch (error) {
    console.error("[POST /api/meetings/[id]/share/attachments]", error);
    return NextResponse.json(
      { error: "Failed to upload the file" },
      { status: 500 },
    );
  }
}
