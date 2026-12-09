import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth-options";
import {
  getMailboxProvider,
  isMailboxProviderConfigured,
} from "@/lib/mailbox/providers";
import { listMailboxConnections } from "@/lib/mailbox/store.server";

export const dynamic = "force-dynamic";

/** GET /api/mailbox/status — which mailboxes this advisor has connected. */
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const connections = await listMailboxConnections(session.user.id);
  return NextResponse.json({
    connections,
    configured: {
      google: isMailboxProviderConfigured(getMailboxProvider("google")),
      microsoft: isMailboxProviderConfigured(getMailboxProvider("microsoft")),
    },
  });
}
