import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth-options";
import { createMailboxDraft } from "@/lib/mailbox/drafts.server";
import { getMailboxProvider } from "@/lib/mailbox/providers";
import { getMailboxAccessToken } from "@/lib/mailbox/store.server";
import { buildShareContent } from "@/lib/share/content";
import { loadMeetingSharePayload } from "@/lib/share/meeting-share.server";
import { parseRecipients } from "@/lib/share/recipients";
import type { ShareChannel, ShareResource } from "@/lib/share/types";

export const dynamic = "force-dynamic";

const CHANNELS = new Set<ShareChannel>(["email", "plain", "calendar"]);

/** One email carries at most this many resources, counted across segments. */
const MAX_RESOURCES = 5;

/**
 * POST /api/meetings/[id]/share/draft
 *
 * Creates a draft in the advisor's own Gmail or Microsoft 365 mailbox WITH the
 * branded HTML body. A compose deep link cannot carry HTML; this is the API the
 * deep link cannot provide (Gmail `drafts.create`, Graph `POST /me/messages`).
 *
 * Body: { provider: "google"|"microsoft", recipients?, channel?, resourceIds?, files? }
 *
 * `files` carries the uploads made in the Share dialog's Files segment. Those
 * bytes live only in the browser (the dialog uploads them to R2 and holds the
 * presigned links), so the client has to send them along; they are merged into
 * the payload's resources exactly as the dialog's preview merged them.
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
          files?: unknown;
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
      ? rawResourceIds
          .filter((id): id is string => typeof id === "string")
          // The email carries a limited number of resources, counted across
          // every segment — the dialog enforces it, this is the backstop.
          .slice(0, MAX_RESOURCES)
      : undefined;

    // Only an absolute http(s) link is accepted: the value ends up in an anchor
    // in the email, and a relative or `javascript:` URL must never get that far.
    const rawFiles = body?.files;
    const uploadedResources: ShareResource[] = (
      Array.isArray(rawFiles) ? (rawFiles as unknown[]) : []
    )
      .filter(
        (row): row is { name: string; url: string; kind?: unknown } =>
          !!row &&
          typeof row === "object" &&
          typeof (row as { name?: unknown }).name === "string" &&
          typeof (row as { url?: unknown }).url === "string" &&
          /^https?:\/\//i.test((row as { url: string }).url),
      )
      .slice(0, MAX_RESOURCES)
      .map((row, index) => {
        // Files and Videos are both uploaders, so the kind rides along.
        const kind = row.kind === "video" ? "video" : "document";
        return {
          id: `upload:${index}`,
          kind,
          title: row.name.trim() || `File ${index + 1}`,
          url: row.url,
          ctaLabel: kind === "video" ? "Watch video" : "View file",
        };
      });

    const content = buildShareContent(
      {
        ...loader.payload,
        // The Files segment is an uploader, so the plan's benefit documents are
        // not part of a share any more.
        resources: [
          ...loader.payload.resources.filter(
            (resource) => resource.kind !== "document",
          ),
          ...uploadedResources,
        ],
      },
      { channel, resourceIds },
    );

    const draft = await createMailboxDraft(provider.id, connection.accessToken, {
      from: connection.email,
      to: parsed.recipients,
      subject: content.subject,
      // Plain text must not carry an HTML part at all.
      ...(channel === "plain" ? {} : { html: content.html }),
      text: content.text,
      // Gmail's deep link addresses the mailbox by name, so the draft opens in
      // THIS account rather than whichever Google account is signed in first.
      mailboxEmail: connection.email,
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
