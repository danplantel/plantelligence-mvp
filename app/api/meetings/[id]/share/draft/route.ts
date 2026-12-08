import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth-options";
import { createMailboxDraft } from "@/lib/mailbox/drafts.server";
import { getMailboxProvider } from "@/lib/mailbox/providers";
import { getMailboxAccessToken } from "@/lib/mailbox/store.server";
import { buildShareContent } from "@/lib/share/content";
import { loadMeetingSharePayload } from "@/lib/share/meeting-share.server";
import { parseRecipients } from "@/lib/share/recipients";
import type { ShareChannel } from "@/lib/share/types";

export const dynamic = "force-dynamic";

const CHANNELS = new Set<ShareChannel>(["email", "plain", "calendar"]);

/**
 * POST /api/meetings/[id]/share/draft
 *
 * Creates a draft in the advisor's own Gmail or Microsoft 365 mailbox WITH the
 * branded HTML body. A compose deep link cannot carry HTML; this is the API the
 * deep link cannot provide (Gmail `drafts.create`, Graph `POST /me/messages`).
 *
 * Body: { provider: "google"|"microsoft", recipients?, channel?, resourceIds? }
 */
export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } },
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = (await request.json().catch(() => null)) as
      | {
          provider?: unknown;
          recipients?: unknown;
          channel?: unknown;
          resourceIds?: unknown;
        }
      | null;

    const provider = getMailboxProvider(
      typeof body?.provider === "string" ? body.provider : "",
    );
    if (!provider) {
      return NextResponse.json(
        { error: "provider must be google or microsoft" },
        { status: 400 },
      );
    }

    const channel: ShareChannel =
      typeof body?.channel === "string" &&
      CHANNELS.has(body.channel as ShareChannel)
        ? (body.channel as ShareChannel)
        : "email";

    const parsed = parseRecipients(
      Array.isArray(body?.recipients)
        ? (body?.recipients as string[])
        : typeof body?.recipients === "string"
          ? body.recipients
          : "",
    );

    const loader = await loadMeetingSharePayload({
      meetingId: params.id,
      userId: session.user.id,
      headers: request.headers,
      fallbackOrigin: new URL(request.url).origin,
    });
    if (!loader.ok) {
      return NextResponse.json(
        { error: loader.status === 404 ? "Meeting not found" : "Unauthorized" },
        { status: loader.status },
      );
    }

    const connection = await getMailboxAccessToken(
      session.user.id,
      provider.id,
    );
    if (!connection) {
      return NextResponse.json(
        {
          error: `Connect ${provider.label} to create branded drafts.`,
          code: "mailbox_not_connected",
          provider: provider.id,
        },
        { status: 409 },
      );
    }

    const rawResourceIds = body?.resourceIds;
    const resourceIds = Array.isArray(rawResourceIds)
      ? rawResourceIds.filter((id): id is string => typeof id === "string")
      : undefined;

    const content = buildShareContent(loader.payload, {
      channel,
      resourceIds,
    });

    const draft = await createMailboxDraft(provider.id, connection.accessToken, {
      from: connection.email,
      to: parsed.recipients,
      subject: content.subject,
      // Plain text must not carry an HTML part at all.
      ...(channel === "plain" ? {} : { html: content.html }),
      text: content.text,
    });

    if (!draft) {
      return NextResponse.json(
        { error: "The mail provider refused to create the draft." },
        { status: 502 },
      );
    }

    return NextResponse.json({ success: true, ...draft });
  } catch (error) {
    console.error("[POST /api/meetings/[id]/share/draft]", error);
    return NextResponse.json(
      { error: "Failed to create the mailbox draft" },
      { status: 500 },
    );
  }
}
