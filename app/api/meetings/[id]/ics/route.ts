import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth-options";
import { buildMeetingIcs } from "@/lib/share/ics";
import { loadMeetingSharePayload } from "@/lib/share/meeting-share.server";

export const dynamic = "force-dynamic";

function icsFileName(title: string): string {
  const slug = (title || "meeting")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${slug || "meeting"}.ics`;
}

/**
 * GET /api/meetings/[id]/ics
 *
 * Downloads the meeting as an ICS file ("Add to Calendar"). Session-authenticated:
 * the advisor downloads it as themselves, then invites attendees through Outlook.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } },
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const result = await loadMeetingSharePayload({
      meetingId: params.id,
      userId: session.user.id,
      headers: request.headers,
      fallbackOrigin: new URL(request.url).origin,
    });

    if (!result.ok) {
      return NextResponse.json(
        { error: result.status === 404 ? "Meeting not found" : "Unauthorized" },
        { status: result.status },
      );
    }

    const ics = buildMeetingIcs(result.payload);

    return new NextResponse(ics, {
      status: 200,
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": `attachment; filename="${icsFileName(
          result.payload.meeting.title,
        )}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    console.error("[GET /api/meetings/[id]/ics]", error);
    return NextResponse.json(
      { error: "Failed to build calendar file" },
      { status: 500 },
    );
  }
}
