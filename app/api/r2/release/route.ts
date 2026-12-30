import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { deleteObjectFromR2, isR2Configured } from "@/lib/r2";
import { isBrandingObjectReferenced } from "@/lib/branding-object-references.server";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * POST /api/r2/release
 * Body: { key: string }
 *
 * Delete an advisor-owned branding object that is no longer WANTED, but only if
 * nothing else still points at it.
 *
 * Settings → Branding calls this when the advisor clears their brand background
 * or logo. The same key can have been adopted by plans and benefits (the benefit
 * editor seeds the Hero Banner Image from the advisor's background), and those
 * rows keep the key — so a blind delete leaves every one of them rendering a
 * broken image. A referenced object is left in place and reported back:
 * `{ released: false, referenced: true }`.
 */
export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!isR2Configured()) {
      // Nothing is stored in R2, so there is nothing to release.
      return NextResponse.json(
        { success: true, released: false, referenced: false },
        { status: 503 },
      );
    }

    const body = await request.json().catch(() => ({}));
    const key = typeof body.key === "string" ? body.key.trim() : "";
    if (!key) {
      return NextResponse.json(
        { error: "Missing key in request body" },
        { status: 400 },
      );
    }

    const expectedPrefix = `org/${session.user.id}/`;
    if (!key.startsWith(expectedPrefix)) {
      return NextResponse.json(
        { error: "Access denied to this object" },
        { status: 403 },
      );
    }

    if (await isBrandingObjectReferenced(key)) {
      return NextResponse.json({
        success: true,
        released: false,
        referenced: true,
      });
    }

    const ok = await deleteObjectFromR2(key);
    if (!ok) {
      return NextResponse.json(
        { error: "Failed to delete object" },
        { status: 500 },
      );
    }

    return NextResponse.json({
      success: true,
      released: true,
      referenced: false,
    });
  } catch (error) {
    console.error("[R2 release]", error);
    return NextResponse.json(
      { error: "Failed to release object" },
      { status: 500 },
    );
  }
}
