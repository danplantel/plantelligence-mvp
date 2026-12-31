import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { listAccessiblePlanIds } from "@/lib/teammates/access.server";
import { getOrCreateOrganizationForUser } from "@/lib/organization";
import { mirrorPlanContactsSafely } from "@/lib/teammates/contact-mirror.server";

/**
 * How many people a plan's `keyContacts` JSON holds.
 *
 * The column stores either a bare array (the legacy shape) or
 * `{ contacts: [...], contactCardLayoutStyle }`. The View Plans table only ever
 * renders the number, and a contact's `headshot` is a base64 data URL, so the count
 * is derived here and the JSON itself is stripped from the `view=table` payload.
 */
function countKeyContacts(value: unknown): number {
  if (Array.isArray(value)) return value.length;
  if (value && typeof value === "object") {
    const contacts = (value as { contacts?: unknown }).contacts;
    if (Array.isArray(contacts)) return contacts.length;
  }
  return 0;
}

export async function GET(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search") || "";
    const status = searchParams.get("status") || "all";
    const type = searchParams.get("type") || "all";
    const page = parseInt(searchParams.get("page") || "1");
    const limit = parseInt(searchParams.get("limit") || "25");
    const sortColumn = searchParams.get("sortColumn") || "createdAt";
    const sortDirection = searchParams.get("sortDirection") || "desc";
    const skip = (page - 1) * limit;

    // Build where clause.
    //
    // T2: scope to the plans this caller may see — the ones they own PLUS the ones
    // they hold a teammate assignment for — instead of `userId` alone.
    //
    // This one route is the source for every plan picker in the app (Documents,
    // Marketing, Meetings, Videos, Webinars, Benefits Step 1, the clients
    // dashboard), so a collaborating teammate now sees exactly their assigned
    // plans and is structurally incapable of selecting an unassigned one. An
    // empty list correctly returns no plans.
    const accessiblePlanIds = await listAccessiblePlanIds(session.user.id);
    const where: any = {
      id: { in: accessiblePlanIds },
    };

    // Only filter by status if not "all".
    //
    // CASE-INSENSITIVE, because the filter value is lowercase ("active") while the
    // column stores the capitalized label ("Active", "Draft"). `where.status = "active"`
    // matched nothing at all, so the Active and Draft filters both emptied the table
    // even on an account with plans of that status.
    if (status !== "all") {
      where.status = { equals: status, mode: "insensitive" };
    }

    // Only filter by type if not "all" — same reasoning: compare without regard to
    // case so "client"/"Client" can never silently disagree.
    if (type !== "all") {
      where.type = { equals: type, mode: "insensitive" };
    }

    if (search) {
      where.companyName = {
        contains: search,
        mode: "insensitive"
      };
    }

    // Build orderBy clause
    let orderBy: any = {};
    if (sortColumn === "createdAt" || sortColumn === "updatedAt") {
      orderBy[sortColumn] = sortDirection;
    } else if (sortColumn === "companyName") {
      orderBy.companyName = sortDirection;
    } else if (sortColumn === "status") {
      // For status, we want Draft to always come first when sorting desc
      // This requires special handling - we'll sort by status normally
      // and the frontend can handle the Draft-first logic if needed
      orderBy.status = sortDirection;
    } else if (sortColumn === "type") {
      orderBy.type = sortDirection;
    } else {
      orderBy.createdAt = "desc"; // default
    }

    // `summary=1` returns only the picker contract (id / name / slug / status).
    //
    // The default select below ships `keyContacts` and the legacy
    // `employeePortalPreview` mirror for up to 500 plans, and both carry base64
    // images: measured at 8.3 MB / 6.6 s for a 7-plan account, of which 7.4 MB was a
    // single plan's `employeePortalPreview.benefits`. The pickers that call this route
    // (Browse Benefits, Create Benefits step 1, Documents, Marketing) read only
    // id/name/slug/status — all four map the response down to exactly those fields.
    const summary = searchParams.get("summary") === "1";

    // `view=table` is the projection the View Plans dashboard renders.
    //
    // The dashboard needs a row's identity, its branding swatch, status/type, the
    // timestamps, the wizard step and the contact count — nothing else. It must not
    // pull `employeePortalPreview` (7.4 MB for a single plan in the measurement
    // above) or the four legacy brand-image columns, because drawing a table row is
    // not worth several megabytes. A freshly saved draft used to show up in the list
    // only once the whole payload had downloaded, which read as "saving a draft did
    // not work" for ~10 s.
    //
    // `keyContacts` is selected because the count column needs its length, but it is
    // replaced with a plain count before the response is written — the entries carry
    // base64 headshots, so serialising them to render "3 contacts" would reintroduce
    // the weight this projection exists to remove.
    const tableView = searchParams.get("view") === "table";

    const tableSelect = {
      id: true,
      slug: true,
      companyName: true,
      companyLogo: true,
      brandColor: true,
      status: true,
      type: true,
      createdAt: true,
      updatedAt: true,
      currentStep: true,
      keyContacts: true,
      // TF-6: a single boolean, so the Employee Resources index can say which plans
      // have published the fifth hub without a per-plan request. It is the plan's own
      // flag because the hub has no `Benefit` row to derive it from.
      employeeResourcesEnabled: true,
      // TF-6: whether that hub has ever been CREATED for this plan — i.e. whether the
      // location has a placement at all. Seeding happens the first time the plan's
      // Employee Resources surface mounts (or when it is published), so this is the
      // row's "Create Page" vs. "Edit Page" decision. One row suffices: existence is
      // all that is asked. It is replaced with a plain boolean before the response is
      // written, so the table still ships no relation payload.
      topicPlacements: {
        where: { location: "employee_resources" },
        select: { id: true },
        take: 1,
      },
    };

    const fullSelect = {
      id: true,
      slug: true,
      companyName: true,
      companyWebsite: true,
      companyLogo: true,
      logoFileName: true,
      brandColor: true,
      secondaryColor: true,
      missionHeadline: true,
      backgroundImg: true,
      backgroundImgName: true,
      thumbnailImg: true,
      thumbnailImgName: true,
      secondaryBannerImg: true,
      secondaryBannerImgName: true,
      faviconImg: true,
      faviconImgName: true,
      status: true,
      type: true,
      createdAt: true,
      updatedAt: true,
      currentStep: true,
      keyContacts: true,
      employeePortalPreview: true,
      documents: {
        select: {
          id: true,
          title: true,
          fileName: true,
          type: true,
          category: true,
        } as any,
      },
    };

    const summarySelect = {
      id: true,
      slug: true,
      companyName: true,
      status: true,
      type: true,
      createdAt: true,
      updatedAt: true,
    };

    // Get clients with pagination and document count
    const [clients, total] = await Promise.all([
      prisma.client.findMany({
        where,
        orderBy,
        skip,
        take: limit,
        // `as any`: Prisma cannot infer one payload type from a conditional select.
        select: (tableView ? tableSelect : summary ? summarySelect : fullSelect) as any,
      }),
      prisma.client.count({ where }),
    ]);

    // Summary and table rows carry no brandImages/documents, so there is nothing to
    // normalise — and the mapper below is the only reason to have fetched them.
    if (summary || tableView) {
      const rows = tableView
        ? (clients as any[]).map((row) => {
            const { keyContacts, topicPlacements, ...rest } = row;
            return {
              ...rest,
              keyContactsCount: countKeyContacts(keyContacts),
              // Existence, not content: the index only needs to know whether the hub
              // has been set up, so the relation read collapses to one boolean.
              employeeResourcesCreated:
                Array.isArray(topicPlacements) && topicPlacements.length > 0,
            };
          })
        : clients;

      return NextResponse.json({
        success: true,
        data: rows,
        pagination: {
          page,
          limit,
          total,
          pages: Math.ceil(total / limit),
        },
      });
    }

    // Add document count and normalized brandImages (merge JSON with legacy fields)
    const clientsWithDocumentCount = clients.map((client) => {
      const clientAny = client as any;
      const buildImage = (url?: string | null, fileName?: string | null) =>
        url ? { url, fileName: fileName || "" } : null;

      // brandImages JSON may exist in DB even if not in Prisma type; rely on legacy fields as fallback
      const brandImagesJson = clientAny.brandImages || {};
      const fallbackBrandImages = {
        header: buildImage(clientAny.backgroundImg, clientAny.backgroundImgName),
        thumbnail: buildImage(clientAny.thumbnailImg, clientAny.thumbnailImgName),
        secondaryBanner: buildImage(
          clientAny.secondaryBannerImg,
          clientAny.secondaryBannerImgName,
        ),
        favicon: buildImage(clientAny.faviconImg, clientAny.faviconImgName),
      };

      const brandImages = {
        ...fallbackBrandImages,
        ...brandImagesJson,
        // If JSON exists but misses a slot, keep fallback for that slot
        header: brandImagesJson.header ?? fallbackBrandImages.header,
        thumbnail: brandImagesJson.thumbnail ?? fallbackBrandImages.thumbnail,
        secondaryBanner:
          brandImagesJson.secondaryBanner ?? fallbackBrandImages.secondaryBanner,
        favicon: brandImagesJson.favicon ?? fallbackBrandImages.favicon,
      };

      return {
        ...clientAny,
        documentCount: (clientAny.documents || []).length,
        brandImages,
      };
    });

    return NextResponse.json({
      success: true,
      data: clientsWithDocumentCount,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    console.error("Error fetching clients:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();

    // Stamp the tenant at creation.
    //
    // Every teammate read filters on `organizationId`, so a plan created without one
    // is invisible to the org-scoped layer until the T1 backfill happens to run again.
    // `getOrCreateOrganizationForUser` is idempotent and also catches up any plans
    // still missing a stamp. It is applied AFTER the spread so a caller-supplied
    // `organizationId` cannot place the plan in someone else's organization.
    const organizationId = await getOrCreateOrganizationForUser(session.user.id);

    const client = await prisma.client.create({
      data: {
        ...body,
        userId: session.user.id,
        organizationId,
      }
    });

    // T7: if the caller supplied contacts, project them onto the teammate layer — the
    // hub reads profile + assignment now, not this JSON.
    if ((body as Record<string, unknown>)?.keyContacts != null) {
      await mirrorPlanContactsSafely({
        organizationId,
        actorUserId: session.user.id,
        clientId: client.id,
        keyContacts: (body as Record<string, unknown>).keyContacts,
      });
    }

    return NextResponse.json({
      success: true,
      data: client
    });
  } catch (error) {
    console.error("Error creating client:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
