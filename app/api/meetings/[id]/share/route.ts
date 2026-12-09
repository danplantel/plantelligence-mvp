import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth-options";
import { loadMeetingSharePayload } from "@/lib/share/meeting-share.server";

export const dynamic = "force-dynamic";

/**
 * GET /api/meetings/[id]/share
 *
 * The data the "Share Meeting & Resources" dialog renders: meeting summary, plan
 * branding, and the plan's publicly-openable resources. Formatting (HTML, text,
 * ICS) happens in `lib/share`, so this route only resolves and authorizes data.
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

    return NextResponse.json({ success: true, data: result.payload });
  } catch (error) {
    console.error("[GET /api/meetings/[id]/share]", error);
    return NextResponse.json(
      { error: "Failed to prepare meeting share" },
      { status: 500 },
    );
  }
}
