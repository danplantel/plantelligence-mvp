import { NextRequest, NextResponse } from "next/server";

import { getOrgSession } from "@/lib/organization-session";
import { loadPlanPortalContacts } from "@/lib/plan-portal-contacts.server";
import { resolvePlanAccess } from "@/lib/teammates/access.server";

export const dynamic = "force-dynamic";

/**
 * GET /api/clients/[id]/portal-contacts
 *
 * The plan's contacts in the order the public hub renders them — the FIRST entry
 * is the Main Contact. Dashboard surfaces that need to name or pre-select that
 * person (Share Meeting's default recipient, Edit Client → Key Contacts) read this
 * instead of re-deriving an answer from the stored `keyContacts` blob, so they
 * cannot disagree with My Benefits Team.
 *
 * Authorized like the plan screens it serves: anyone with view access to the
 * plan's benefits.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } },
) {
  try {
    const session = await getOrgSession();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const planId = (params.id || "").trim();
    if (!planId) {
      return NextResponse.json({ error: "Missing plan id" }, { status: 400 });
    }

    const access = await resolvePlanAccess({
      userId: session.userId,
      clientIdOrSlug: planId,
      permission: "create_benefits",
      level: "view",
    });
    if (!access.allowed) {
      return NextResponse.json(
        { error: access.message, code: access.reason },
        { status: access.reason === "plan_not_found" ? 404 : 403 },
      );
    }

    const contacts = await loadPlanPortalContacts(access.clientId);

    return NextResponse.json({
      success: true,
      contacts: contacts.map((contact) => {
        const firstName =
          typeof contact.firstName === "string" ? contact.firstName : "";
        const lastName =
          typeof contact.lastName === "string" ? contact.lastName : "";
        const name =
          typeof contact.name === "string" && contact.name.trim()
            ? contact.name
            : [firstName, lastName].filter(Boolean).join(" ").trim();
        const title =
          typeof contact.title === "string" && contact.title.trim()
            ? contact.title
            : typeof contact.role === "string"
            ? contact.role
            : "";
        return {
          id: contact.id === undefined || contact.id === null ? "" : String(contact.id),
          name: name || (typeof contact.email === "string" ? contact.email : ""),
          email: typeof contact.email === "string" ? contact.email : "",
          role: title,
          headshot:
            typeof contact.headshot === "string" ? contact.headshot : "",
        };
      }),
    });
  } catch (error) {
    console.error("[GET /api/clients/[id]/portal-contacts]", error);
    return NextResponse.json(
      { error: "Failed to load the plan contacts" },
      { status: 500 },
    );
  }
}
