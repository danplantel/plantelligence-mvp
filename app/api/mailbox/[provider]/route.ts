import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth-options";
import { getMailboxProvider } from "@/lib/mailbox/providers";
import { deleteMailboxConnection } from "@/lib/mailbox/store.server";

export const dynamic = "force-dynamic";

/** DELETE /api/mailbox/[provider] — forget a stored mailbox connection. */
export async function DELETE(
  _request: NextRequest,
  { params }: { params: { provider: string } },
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const provider = getMailboxProvider(params.provider);
  if (!provider) {
    return NextResponse.json({ error: "Unknown provider" }, { status: 404 });
  }

  await deleteMailboxConnection(session.user.id, provider.id);
  return NextResponse.json({ success: true });
}
