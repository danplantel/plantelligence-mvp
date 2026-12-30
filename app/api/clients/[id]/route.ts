import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { planIdOrSlug } from "@/lib/plan-lookup";
import {
  resolvePortalAdvisorId,
  isLocalDevLoopback,
} from "@/lib/portal-access";
import {
  NO_ACCESS_MESSAGE,
  permissionAllows,
  resolvePlanAccess,
} from "@/lib/teammates/access.server";
import {
  renameClientSlug,
  isSlugTaken,
  resolvePortalSlug,
} from "@/lib/slug-registry";
import {
  processBase64Image,
  processBase64ImageWithCrop,
  isBase64Image,
  type CropMetadata,
} from "@/lib/image-processing";
import {
  getCategoryPortalVisibility,
  filterContactsByPortalVisibility,
} from "@/lib/portal-category-visibility";
import { resolvePersistedDocumentCategory } from "@/lib/document-category";
import {
  normalizeClientBrandingKeysForResponse,
  toR2BrandingKey,
} from "@/lib/branding-image-url";
import { getPresignedReadUrl, isR2Configured } from "@/lib/r2";
import { normalizeContactImagesToR2 } from "@/lib/branding-r2";
import { adoptBrandingKeyIntoPlan } from "@/lib/branding-rehome.server";
import { getOrCreateOrganizationForUser } from "@/lib/organization";
import { buildPortalKeyContacts } from "@/lib/teammates/hub-contacts.server";
import { mirrorPlanContacts } from "@/lib/teammates/contact-mirror.server";
import { mergeDisclaimersPayload } from "@/lib/disclaimer-constants";

/**
 * Convert the advisor's User.disclaimer into a single display string for the
 * portal footer. The field may be plain text, an array of Disclaimer objects
 * ({ id, text, locations, ... }), or a JSON-stringified array of those objects.
 */
function normalizeUserDisclaimerToText(raw: unknown): string {
  if (!raw) return "";
  // Normalize to \n so newlines are preserved consistently in the portal footer:
  // - \r\n / \r (Windows/mixed line endings) → \n
  // - literal backslash-n (double-encoded text) → real newline
  const normalizeBreaks = (s: string) =>
    s.replace(/\\n/g, "\n").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const toString = (d: any): string => {
    if (typeof d === "string") return normalizeBreaks(d);
    return d && typeof d.text === "string" ? normalizeBreaks(d.text) : "";
  };
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const texts = parsed.map(toString).filter(Boolean);
        if (texts.length > 0) return texts.join("\n\n");
      } else if (typeof parsed === "string") {
        // JSON-wrapped string (e.g. "\"line1\\nline2\"") — unescape and use it
        return normalizeBreaks(parsed);
      }
    } catch {
      // Not JSON — treat as plain text below
    }
    return normalizeBreaks(raw);
  }
  if (Array.isArray(raw)) {
    const texts = raw.map(toString).filter(Boolean);
    if (texts.length > 0) return texts.join("\n\n");
  }
  return "";
}

export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } },
) {
  try {
    let clientId = params.id;
    const forPortal = request.nextUrl.searchParams.get("forPortal") === "1";

    // Public portal: identify the advisor that owns this plan so anonymous
    // employees can load it. The plan slug/ObjectId from the path resolves the
    // owning advisor here. When none can be resolved (e.g. local dev with no
    // session) the session check below still applies.
    const portalAdvisorId = forPortal
      ? await resolvePortalAdvisorId(request)
      : undefined;

    // Resolve the owner used to scope lookups:
    //  - public portal (plan slug) → the advisor derived from the plan
    //  - dashboard / logged-in portal → the session user
    //  - development-only localhost preview → no owner (id/slug lookup is open)
    const devPublic = forPortal && isLocalDevLoopback(request);
    let ownerId: string | undefined = portalAdvisorId;
    // Track the session identity separately from `ownerId`: `ownerId` also holds
    // the portal advisor, and the two need different authorization rules (T2).
    let sessionUserId: string | undefined;
    if (!ownerId) {
      // Local loopback portal previews are intentionally open in development —
      // skip the session lookup entirely so preview page loads don't pay for
      // NextAuth JWT decoding / DB backfills.
      if (devPublic) {
        // ownerId stays undefined → unscoped (development-only) lookup below.
      } else {
        const session = await getServerSession(authOptions);
        if (session?.user?.id) {
          sessionUserId = session.user.id;
          ownerId = session.user.id;
        } else {
          return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
        }
      }
    }

    // One lookup for either form. A PORTAL request is scoped to the advisor its slug resolved
    // to, so no cross-tenant plan is ever returned to an anonymous visitor.
    //
    // A dashboard request is deliberately NOT scoped by `sessionUserId`, and that is the whole
    // bug this fixes. `ownerId` here is the session user, so `userId: ownerId` asked for "the
    // plan I created" — and a teammate is never `Client.userId`. The lookup therefore matched
    // nothing, this route returned 404 "Client not found", and the `resolvePlanAccess` check
    // below (which is the T2 rule that a teammate's ASSIGNMENT decides) was never reached.
    // Every dashboard read of a single plan by an invited teammate failed: the Edit Benefit
    // Contacts tab lost the plan's `keyContacts`, so the support-contact roster showed only the
    // contacts the steps synthesise locally instead of the plan's own.
    //
    // Unscoped lookup is not a widening of access: the session authorization block below still
    // runs and refuses any plan the caller has no assignment for. Mirrors
    // `[id]/benefits/[category]`, which scopes by `portalAdvisorId` alone for this reason.
    //
    // The previous two-step "try ObjectId, then slug" is equivalent to this single `OR` —
    // and it had to go: a cuid fails a 24-hex test, so the id step stopped running and by-id
    // requests fell through to the slug path and matched nothing (plan §5).
    let client = portalAdvisorId
      ? await prisma.client.findFirst({
          where: { ...planIdOrSlug(clientId), userId: portalAdvisorId },
        })
      : await prisma.client.findFirst({ where: planIdOrSlug(clientId) });

    // Retired (alias) slug — a slug this plan previously used. Resolve the
    // owning plan so old QR/printed links still load, and report the canonical
    // slug so the portal can redirect to it.
    let isAlias = false;
    let canonicalSlug: string | null = null;
    if (!client) {
      const resolved = await resolvePortalSlug(clientId);
      if (resolved) {
        // Same rule as the lookup above: scoped for a portal request, unscoped for a session
        // request (whose authorization is the `resolvePlanAccess` check that follows).
        const found = portalAdvisorId
          ? await prisma.client.findFirst({
              where: { id: resolved.clientId, userId: portalAdvisorId },
            })
          : await prisma.client.findUnique({
              where: { id: resolved.clientId },
            });
        if (found) {
          client = found;
          isAlias = !resolved.isCurrent;
          canonicalSlug = resolved.currentSlug;
        }
      }
    }

    if (!client) {
      return NextResponse.json({ error: "Client not found" }, { status: 404 });
    }

    // Authorization (T2 Part B item 1).
    //  - Portal request: the plan must belong to the advisor its slug resolved to.
    //  - Dashboard session: the caller's ASSIGNMENT decides. The legacy
    //    `client.userId === ownerId` rule is deliberately not used, because a
    //    teammate is never the owner and that check would lock them out of every
    //    plan they are legitimately assigned to.
    //  - Dev-local preview: intentionally open in development.
    //
    // No specific function row is required to read the plan shell: an assignment
    // is enough. Category-scoped and function-scoped checks happen on the
    // benefit/document routes, which is where a Contributor gets refused.
    if (portalAdvisorId) {
      if (client.userId !== portalAdvisorId) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
    } else if (sessionUserId) {
      const access = await resolvePlanAccess({
        userId: sessionUserId,
        clientIdOrSlug: client.id,
      });
      if (!access.allowed) {
        return NextResponse.json(
          { error: access.message, code: access.reason },
          { status: access.reason === "plan_not_found" ? 404 : 403 },
        );
      }
    }

    if (!canonicalSlug) {
      canonicalSlug = ((client as any).slug as string) || null;
    }

    // After resolving by slug, use the actual MongoDB ObjectId for all subsequent
    // DB queries (Prisma requires valid ObjectIds for relation fields like clientId)
    clientId = client.id;

    // Attach the advisor's (User's) disclaimer from their profile so the portal
    // footer renders the advisor's disclosures instead of the client's. Resolved
    // server-side so it works for both the logged-in dashboard flow (dev) and the
    // public portal (production).
    // Portal requests must exclude soft-archived docs (`archivedAt` set). Do not use
    // `where: { archivedAt: null }` in Prisma MongoDB: it omits rows where the field is
    // missing on the BSON document (common for older rows), so `forPortal=1` returned [] while
    // the advisor GET (no filter) showed all documents. Filter active docs in JS instead.
    // The advisor disclaimer and document rows are independent — run them in parallel
    // to avoid two serial MongoDB round trips on every portal load.
    const [advisorUser, documentsRaw] = await Promise.all([
      prisma.user
        .findUnique({
          where: { id: client.userId },
          select: { disclaimer: true },
        })
        .catch((err) => {
          console.error("Error fetching advisor disclaimer:", err);
          return null;
        }),
      (prisma.document.findMany as any)({
        where: {
          clientId: clientId,
        },
        select: {
          id: true,
          title: true,
          fileName: true,
          fileUrl: true,
          storageKey: true,
          type: true,
          shortDescription: true,
          language: true,
          category: true,
          uploadedAt: true,
          expirationDate: true,
          showQrCode: true,
          archivedAt: true,
        },
        orderBy: {
          uploadedAt: "desc",
        },
      }),
    ]);

    const advisorDisclaimer = normalizeUserDisclaimerToText(
      (advisorUser as any)?.disclaimer,
    );

    const documents = forPortal
      ? documentsRaw.filter(
          (d: { archivedAt: Date | null }) => d.archivedAt == null,
        )
      : documentsRaw;

    // Authoritative "which hubs does this plan actually have?" signal, for the portal
    // header's benefit links. It mirrors what GET /api/benefits reports for the
    // dashboard's Published/Hidden switch: a hub needs a Benefit row (no row ⇒ "Not
    // created"), the row must not be disabled, and the category must not be hidden in
    // `categoryPortalVisibility`.
    //
    // The legacy `employeePortalPreview.benefits` mirror cannot stand in for this: it
    // is prefilled with Step 5 template entries for categories the advisor never built
    // (each isEnabled:false), so "not created" and "deliberately hidden" look identical
    // in it. Portal-only, and only 4 tiny rows, so the dashboard pays nothing.
    const benefitHubs = forPortal
      ? (
          await prisma.benefit.findMany({
            where: { clientId: client.id },
            select: { category: true, isEnabled: true, title: true },
          })
        ).map((b) => ({
          category: b.category,
          isEnabled: b.isEnabled !== false,
          // The Custom benefit's advisor-chosen name lives in `title` (see
          // lib/benefit-custom-name). Carried so the portal header can label the
          // "Wellness Programs" link with it instead of the generic hub name.
          title: b.title ?? null,
        }))
      : undefined;

    // Required for portal / My Benefits Team: normalize visibility; fallback to employeePortalPreview if top-level missing (e.g. old client or saved only in previewData)
    const rawVisibility =
      (client as any).categoryPortalVisibility ??
      (typeof (client as any).employeePortalPreview === "object" &&
        (client as any).employeePortalPreview?.categoryPortalVisibility);
    const categoryPortalVisibility = getCategoryPortalVisibility(rawVisibility);

    // For portal/My Benefits Team: key contacts are always returned. Category
    // visibility toggles only suppress contacts in a hidden category when at least
    // one other category is visible; when every hub is hidden (default for new
    // plans) contacts are still shown. Hidden-by-category cards are not sent here.
    //
    // T7: the portal's cards come from PROFILE + ASSIGNMENT, not from the stored
    // `keyContacts` array. That array is now only an authoring surface — the mirror
    // (`lib/teammates/contact-mirror.server.ts`) projects it onto the teammate layer,
    // and this rebuilds the card shape from there. Presentation settings (layout, card
    // colours, logo scale) are not contact details, so they still come from the blob.
    let keyContactsToReturn: any = (client as any).keyContacts;
    if (forPortal) {
      // Legacy rows may predate the org stamp; the helper is idempotent and catches
      // those up rather than rendering an empty hub.
      const planOrganizationId =
        (client as any).organizationId ??
        (await getOrCreateOrganizationForUser(client.userId));

      const derived = await buildPortalKeyContacts({
        organizationId: planOrganizationId,
        clientId: client.id,
        presentation: (client as any).keyContacts,
      });

      const rawContacts = Array.isArray(derived)
        ? derived
        : (derived as any)?.contacts ?? (derived as any)?.Contacts;
      const contactsArray = Array.isArray(rawContacts) ? rawContacts : [];
      const byVisibility = filterContactsByPortalVisibility(
        contactsArray as Record<string, unknown>[],
        categoryPortalVisibility,
      );
      // `showOnPortal` is derived from `showOnBenefitsHub`, so this drops exactly the
      // people the advisor switched display off for (T7 Part B item 2).
      const filtered = byVisibility.filter(
        (c: any) => c?.showOnPortal !== false,
      );
      keyContactsToReturn = Array.isArray(derived)
        ? filtered
        : { ...(derived as object), contacts: filtered };
    }

    const dataPayload = normalizeClientBrandingKeysForResponse(
      {
        ...client,
        documents,
        categoryPortalVisibility, // always set so portal filter works
        keyContacts: keyContactsToReturn,
        advisorDisclaimer,
      },
      client.userId, // advisor ID (from session or plan-derived)
      clientId,
    );

    // Attached after normalization so it can't be mistaken for a branding key.
    if (benefitHubs) (dataPayload as any).benefitHubs = benefitHubs;

    // TF-6: whether this plan has published the Employee Resources hub. The portal
    // header decides whether to show its nav link from this flag, and the hub page
    // refuses to render without it.
    (dataPayload as any).employeeResourcesEnabled =
      (client as any).employeeResourcesEnabled === true;

    // Generate presigned URLs for R2-backed portal media (plan videos + branding
    // images) so public portal viewers (no session) can load them.
    // Portal pages cannot use the authenticated /api/r2/object proxy or the
    // logged-in Benefit API directly, so we sign R2 keys here using the
    // dual-written employeePortalPreview.benefits data. This also fixes the
    // welcome-banner background when an advisor uploads a new background in
    // Settings (stored as an R2 key) — without signing it would 401 on the
    // public portal.
    if (forPortal && isR2Configured()) {
      const signR2Value = async (value: unknown): Promise<string | null> => {
        if (value == null || value === "") return null;
        const s = String(value).trim();
        if (s.startsWith("data:") || /^https?:\/\//i.test(s)) return null;
        const key = toR2BrandingKey(s);
        if (!key) return null;
        try {
          // 24h so a long-lived portal session doesn't hit an expired URL.
          return await getPresignedReadUrl({
            key,
            expiresInSeconds: 24 * 60 * 60,
          });
        } catch {
          return null;
        }
      };

      const BENEFIT_SIGN_FIELDS = [
        "planVideo",
        "planVideoThumbnail",
        "image",
        "backgroundImage",
        "landingCardImage",
        "partnerLogo",
      ] as const;

      const ep = (dataPayload as any).employeePortalPreview;
      if (ep?.benefits && Array.isArray(ep.benefits)) {
        const benefitsWithUrls = await Promise.all(
          ep.benefits.map(async (b: any) => {
            let next = b;
            for (const field of BENEFIT_SIGN_FIELDS) {
              const raw = b?.[field];
              if (raw == null || raw === "") continue;
              const url = await signR2Value(raw);
              if (url) next = { ...next, [field]: url };
            }
            return next;
          }),
        );
        (dataPayload as any).employeePortalPreview = {
          ...ep,
          benefits: benefitsWithUrls,
        };
      }

      // Client-level branding fields (logo, hero backgrounds, thumbnail…).
      const CLIENT_SIGN_FIELDS = [
        "companyLogo",
        "backgroundImg",
        "secondaryBannerImg",
        "thumbnailImg",
        "faviconImg",
      ] as const;
      for (const field of CLIENT_SIGN_FIELDS) {
        const raw = (dataPayload as any)?.[field];
        if (raw == null || raw === "") continue;
        const url = await signR2Value(raw);
        if (url) (dataPayload as any)[field] = url;
      }
    }

    return NextResponse.json({
      success: true,
      data: dataPayload,
      // Canonical (current) slug + whether the requested URL was a retired
      // alias — lets the portal redirect old links to the current URL.
      canonicalSlug,
      isAlias,
    });
  } catch (error) {
    console.error("Error fetching client:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: { id: string } },
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    let clientId = params.id;
    const body = await request.json();

    // The portal's inline Editing Panel writes NARROW payloads — Home sends only
    // plan-branding/hero/mission fields, My Benefits Team sends only keyContacts.
    // Requiring that page's own function for those shapes closes the gap where a
    // collaborator with key_contacts edit could not save, while a plan-branding
    // teammate could save contacts. Mixed payloads (Edit Client, saveBenefit)
    // keep the existing broad gate below.
    const bodyKeys = Object.keys(body ?? {});
    const isTeamOnly =
      bodyKeys.length === 1 && bodyKeys[0] === "keyContacts";
    const HOME_ONLY_KEYS = new Set([
      "companyName",
      "companyWebsite",
      // The portal Home panel's Company Information section edits the slug too.
      "portalUrl",
      "companyLogo",
      "logoFileName",
      "brandImages",
      "brandColor",
      "primaryColor",
      "secondaryColor",
      "typographyTheme",
      "heroTitle",
      "heroDescription",
      "heroOverlayOpacity",
      "heroBackgroundOpacity",
      "heroContainerOpacity",
      "heroContainerBackgroundOpacity",
      "heroContainerBlockOpacity",
      "heroCompanyNameColor",
      "heroContainerInverted",
      "heroBackgroundInverted",
      "heroUseGradient",
      "desktopHeroBackgroundPosition",
      "mobileHeroBackgroundPosition",
      "heroPortraitImage",
      "missionHeadline",
      "missionBody",
      "appointmentLink",
      "disclaimers",
    ]);
    const isHomeOnly =
      bodyKeys.length > 0 && bodyKeys.every((key) => HOME_ONLY_KEYS.has(key));

    // Dual lookup: primary key first, then slug. Deliberately NOT a single `OR` — the two
    // steps have different scoping (the id lookup is unscoped because the ownership check
    // below reports it distinctly), and the shape test that used to gate the first step no
    // longer works now that ids are cuids (plan §5).
    let existingClient = await prisma.client.findFirst({
      where: { id: clientId },
    });

    if (!existingClient) {
      existingClient = await prisma.client.findFirst({
        where: { slug: clientId, userId: session.user.id },
      });
    }

    if (!existingClient) {
      return NextResponse.json({ error: "Client not found" }, { status: 404 });
    }

    // T2: authorization is the caller's ASSIGNMENT, not `Client.userId`.
    //
    // A teammate is never `Client.userId`, so the old equality check refused every Editor/Admin
    // with a 403 — the exact error the Benefits wizard's save hit, because `saveBenefit()` PUTs
    // here (the plan-level half: branding, contacts, the benefits mirror) BEFORE writing the
    // category row via `/api/clients/[id]/benefits/[category]`.
    //
    // This one route is shared by two flows, so the caller must hold edit rights for either:
    //  - `create_benefits` — the Benefits wizard / Edit Benefit save, and
    //  - `plan_details_branding` — Edit Plan's save (`hooks/useEditClient.ts`).
    // Owners short-circuit (resolvePlanAccess returns kind "owner"); a caller with no assignment,
    // a deactivated profile, or a read-only role (Viewer) is still refused.
    const access = await resolvePlanAccess({
      userId: session.user.id,
      clientIdOrSlug: existingClient.id,
    });
    if (!access.allowed) {
      return NextResponse.json(
        { error: access.message, code: access.reason },
        { status: access.reason === "plan_not_found" ? 404 : 403 },
      );
    }
    if (access.kind === "teammate") {
      const canEditHome = permissionAllows(
        access.permissionSet,
        "plan_details_branding",
        "edit",
      );
      const canEditBenefits = permissionAllows(
        access.permissionSet,
        "create_benefits",
        "edit",
      );
      const canEditContacts = permissionAllows(
        access.permissionSet,
        "key_contacts",
        "edit",
      );

      const allowed = isHomeOnly
        ? canEditHome
        : isTeamOnly
          ? canEditContacts
          : canEditHome || canEditBenefits;

      if (!allowed) {
        return NextResponse.json(
          { error: NO_ACCESS_MESSAGE, code: "permission_denied" },
          { status: 403 },
        );
      }
    }

    // After resolving by slug, use the actual MongoDB ObjectId for all subsequent DB queries
    clientId = existingClient.id;

    // Extract data from payload
    const {
      companyName,
      companyWebsite,
      portalUrl,
      companyLogo,
      logoFileName,
      primaryColor,
      brandColor,
      secondaryColor,
      typographyTheme,
      missionHeadline,
      missionBody,
      appointmentLink,
      keyContacts,
      documentsData,
      provideSpanishVersions,
      disclaimers,
      disclaimersData, // Support DisclaimersData object (with disclaimers, disclosuresText, useDefaultDisclosures)
      status,
      brandImages,
      heroTitle,
      heroDescription,
      heroOverlayOpacity,
      heroBackgroundOpacity,
      heroContainerOpacity,
      heroContainerBackgroundOpacity,
      heroContainerBlockOpacity,
      heroCompanyNameColor,
      heroContainerInverted,
      heroBackgroundInverted,
      heroUseGradient,
      desktopHeroBackgroundPosition,
      mobileHeroBackgroundPosition,
      heroPortraitImage,
      employeePortalPreview,
      categoryPortalVisibility,
    } = body;

    // Extract logo URL if it's an object
    let logoUrl =
      typeof companyLogo === "object" && companyLogo?.url
        ? companyLogo.url
        : companyLogo;

    const logoCropData =
      typeof companyLogo === "object" && companyLogo?.cropData
        ? (companyLogo.cropData as CropMetadata)
        : undefined;

    if (logoUrl && isBase64Image(logoUrl)) {
      try {
        if (logoCropData && logoCropData.cropped) {
          const imageToProcess = logoCropData.originalImage || logoUrl;
          logoUrl = await processBase64ImageWithCrop(
            imageToProcess,
            logoCropData,
          );
        }
      } catch (error) {
        console.warn("Failed to crop company logo, using original:", error);
      }
    }

    // Extract brand images from brandImages object.
    //
    // A slot the advisor DELETED arrives as `null` (the branding editor writes one
    // for a removed image). Two bugs lived here:
    //   - the hero fell back to the Featured Image's URL, so deleting the Hero
    //     Banner Image saved the thumbnail as the hero; and
    //   - a cleared slot fell back to the stored column, so a delete never stuck
    //     and the image came back on the next load.
    // Absent (undefined) still means "not sent" and keeps the stored value, so a
    // narrow payload that carries no images cannot wipe them.
    const imageSlot = (key: string) => (brandImages as any)?.[key];
    const cleared = (key: string) => imageSlot(key) === null;
    let backgroundImg = cleared("header")
      ? null
      : imageSlot("header")?.url || existingClient.backgroundImg;
    let backgroundImgName = cleared("header")
      ? null
      : imageSlot("header")?.fileName || existingClient.backgroundImgName;
    let thumbnailImg = cleared("thumbnail")
      ? null
      : imageSlot("thumbnail")?.url || existingClient.thumbnailImg;
    let thumbnailImgName = cleared("thumbnail")
      ? null
      : imageSlot("thumbnail")?.fileName || existingClient.thumbnailImgName;
    let secondaryBannerImg = cleared("secondaryBanner")
      ? null
      : imageSlot("secondaryBanner")?.url || existingClient.secondaryBannerImg;
    let secondaryBannerImgName = cleared("secondaryBanner")
      ? null
      : imageSlot("secondaryBanner")?.fileName ||
        existingClient.secondaryBannerImgName;
    // The Employee Resources hub's header band has no Client column — it lives in
    // `employeePortalPreview` (below), because that hub is opt-in and does not own a
    // Benefit row. Read here so the Brand Images slot saves with the other images.
    const employeeResourcesHeroUrl = String(
      (brandImages as any)?.employeeResourcesHero?.url || "",
    ).trim();
    let faviconImg = cleared("favicon")
      ? null
      : imageSlot("favicon")?.url || existingClient.faviconImg;
    let faviconImgName = cleared("favicon")
      ? null
      : imageSlot("favicon")?.fileName || existingClient.faviconImgName;

    // ── Adopt borrowed images ──────────────────────────────────────────────
    // A plan can hold a key it does not OWN — most often the advisor's shared
    // brand background, which the Benefit editor seeds the Hero Banner Image
    // from and the plan then stores. That object belongs to the advisor's
    // profile: changing it in Settings deletes it, leaving this plan (and every
    // benefit that copied the key) with a broken hero. Copy it into
    // `plans/{clientId}/branding/…` on the way through, so the plan owns its
    // object and the advisor's profile can change freely. Keys already plan-
    // scoped, `data:` URLs and `https:` URLs are returned untouched.
    logoUrl = await adoptBrandingKeyIntoPlan({
      source: logoUrl,
      planId: clientId,
      slot: "logo",
      fileName: (companyLogo as { fileName?: string } | null)?.fileName,
    });
    backgroundImg =
      (await adoptBrandingKeyIntoPlan({
        source: backgroundImg,
        planId: clientId,
        slot: "background",
        fileName: backgroundImgName,
      })) ?? null;
    thumbnailImg =
      (await adoptBrandingKeyIntoPlan({
        source: thumbnailImg,
        planId: clientId,
        slot: "thumbnail",
        fileName: thumbnailImgName,
      })) ?? null;
    secondaryBannerImg =
      (await adoptBrandingKeyIntoPlan({
        source: secondaryBannerImg,
        planId: clientId,
        slot: "secondaryBanner",
        fileName: secondaryBannerImgName,
      })) ?? null;
    faviconImg =
      (await adoptBrandingKeyIntoPlan({
        source: faviconImg,
        planId: clientId,
        slot: "favicon",
        fileName: faviconImgName,
      })) ?? null;

    if (brandImages && typeof brandImages === "object") {
      const headerCropData = (brandImages as any)?.header?.cropData as
        | CropMetadata
        | undefined;
      const thumbnailCropData = (brandImages as any)?.thumbnail?.cropData as
        | CropMetadata
        | undefined;
      const secondaryBannerCropData = (brandImages as any)?.secondaryBanner
        ?.cropData as CropMetadata | undefined;
      const faviconCropData = (brandImages as any)?.favicon?.cropData as
        | CropMetadata
        | undefined;

      if (backgroundImg && isBase64Image(backgroundImg)) {
        try {
          if (headerCropData && headerCropData.cropped) {
            const imageToProcess =
              headerCropData.originalImage || backgroundImg;
            backgroundImg = await processBase64ImageWithCrop(
              imageToProcess,
              headerCropData,
            );
          }
        } catch (error) {
          console.warn(
            "Failed to crop background image, using original:",
            error,
          );
        }
      }
      if (thumbnailImg && isBase64Image(thumbnailImg)) {
        try {
          if (thumbnailCropData && thumbnailCropData.cropped) {
            const imageToProcess =
              thumbnailCropData.originalImage || thumbnailImg;
            thumbnailImg = await processBase64ImageWithCrop(
              imageToProcess,
              thumbnailCropData,
            );
          }
        } catch (error) {
          console.warn(
            "Failed to crop thumbnail image, using original:",
            error,
          );
        }
      }
      if (secondaryBannerImg && isBase64Image(secondaryBannerImg)) {
        try {
          if (secondaryBannerCropData && secondaryBannerCropData.cropped) {
            const imageToProcess =
              secondaryBannerCropData.originalImage || secondaryBannerImg;
            secondaryBannerImg = await processBase64ImageWithCrop(
              imageToProcess,
              secondaryBannerCropData,
            );
          }
        } catch (error) {
          console.warn(
            "Failed to crop secondary banner image, using original:",
            error,
          );
        }
      }
      if (faviconImg && isBase64Image(faviconImg)) {
        try {
          if (faviconCropData && faviconCropData.cropped) {
            const imageToProcess = faviconCropData.originalImage || faviconImg;
            faviconImg = await processBase64ImageWithCrop(
              imageToProcess,
              faviconCropData,
            );
          }
        } catch (error) {
          console.warn("Failed to crop favicon image, using original:", error);
        }
      }
    }

    // Preserve existing brandImages._meta if brandImages is provided
    let brandImagesToSave = brandImages;
    if (brandImages && (existingClient as any).brandImages) {
      // Merge _meta from existing brandImages if it exists
      const existingBrandImages = (existingClient as any).brandImages;
      if (existingBrandImages._meta) {
        brandImagesToSave = {
          ...brandImages,
          _meta: {
            ...existingBrandImages._meta,
            ...(brandImages as any)._meta,
          },
        };
      }
    }

    // ── Portal URL → slug ────────────────────────────────────────────────
    // The plan's `slug` is its portal URL. When the user edits the Portal URL,
    // sanitize it and pick a value free across the WHOLE namespace (current
    // slugs + retired aliases), excluding this plan. The rename is applied via
    // the registry so the OLD slug is retained as an alias (old links keep
    // working); the old slug stays reserved to this plan.
    let newSlug: string | null = null;
    if (portalUrl && typeof portalUrl === "string" && portalUrl.trim()) {
      const sanitized = portalUrl
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, "-")
        .replace(/-+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 30);

      if (sanitized && sanitized !== existingClient.slug) {
        let candidate = sanitized;
        let suffix = 2;
        while (await isSlugTaken(candidate, existingClient.id)) {
          candidate = `${sanitized}-${suffix}`;
          suffix++;
          if (suffix > 999) {
            candidate = `${sanitized}-${Date.now().toString(36)}`;
            break;
          }
        }
        newSlug = candidate;

        try {
          await renameClientSlug(existingClient.id, newSlug);
        } catch (renameError) {
          console.error("Failed to rename portal slug:", renameError);
          newSlug = null; // leave the existing slug unchanged
        }
      }
    }

    // Prepare update data
    // Detect a real rename so the activity feed can report it. Every save writes
    // `companyName` (falling back to the stored value), so equality here means unchanged.
    const nextCompanyName = companyName || existingClient.companyName;
    const isRename =
      Boolean(nextCompanyName) &&
      nextCompanyName !== existingClient.companyName;

    const updateData: any = {
      companyName: nextCompanyName,
      // Written only on an actual change — `updatedAt` cannot stand in, because every edit
      // touches it. `previousName` lets the feed say what the plan was renamed from.
      ...(isRename
        ? {
            previousName: existingClient.companyName,
            nameUpdatedAt: new Date(),
          }
        : {}),
      companyWebsite: companyWebsite ?? existingClient.companyWebsite,
      ...(newSlug !== null && { slug: newSlug }),
      companyLogo: logoUrl ?? existingClient.companyLogo,
      logoFileName: logoFileName ?? existingClient.logoFileName,
      brandColor: brandColor || primaryColor || existingClient.brandColor,
      secondaryColor: secondaryColor || existingClient.secondaryColor,
      typographyTheme:
        typographyTheme !== undefined
          ? typographyTheme
          : (existingClient as any)?.typographyTheme,
      missionHeadline: missionHeadline ?? existingClient.missionHeadline,
      missionBody: missionBody ?? existingClient.missionBody,
      appointmentLink: appointmentLink ?? existingClient.appointmentLink,
      heroTitle:
        heroTitle !== undefined ? heroTitle : (existingClient as any).heroTitle,
      heroDescription:
        heroDescription !== undefined
          ? heroDescription
          : (existingClient as any).heroDescription,
      heroOverlayOpacity:
        heroOverlayOpacity !== undefined
          ? heroOverlayOpacity
          : (existingClient as any).heroOverlayOpacity,
      heroBackgroundOpacity:
        heroBackgroundOpacity !== undefined
          ? heroBackgroundOpacity
          : (existingClient as any).heroBackgroundOpacity,
      heroContainerOpacity:
        heroContainerOpacity !== undefined
          ? heroContainerOpacity
          : (existingClient as any).heroContainerOpacity,
      heroContainerBackgroundOpacity:
        (body as any).heroContainerBackgroundOpacity !== undefined
          ? (body as any).heroContainerBackgroundOpacity
          : (existingClient as any)?.heroContainerBackgroundOpacity ??
            (existingClient as any)?.heroContainerOpacity,
      heroContainerBlockOpacity:
        (body as any).heroContainerBlockOpacity !== undefined
          ? (body as any).heroContainerBlockOpacity
          : (existingClient as any)?.heroContainerBlockOpacity ??
            (existingClient as any)?.heroContainerOpacity,
      heroCompanyNameColor:
        heroCompanyNameColor !== undefined
          ? heroCompanyNameColor
          : (existingClient as any).heroCompanyNameColor,
      heroContainerInverted:
        heroContainerInverted !== undefined
          ? heroContainerInverted
          : (existingClient as any)?.heroContainerInverted ?? false,
      heroBackgroundInverted:
        heroBackgroundInverted !== undefined
          ? heroBackgroundInverted
          : (existingClient as any)?.heroBackgroundInverted ?? false,
      // heroInverted: heroInverted !== undefined ? heroInverted : (existingClient as any).heroInverted, // Removed: missing from schema
      heroUseGradient:
        heroUseGradient !== undefined
          ? heroUseGradient
          : (existingClient as any).heroUseGradient,
      desktopHeroBackgroundPosition:
        (body as any).desktopHeroBackgroundPosition !== undefined
          ? (body as any).desktopHeroBackgroundPosition
          : (existingClient as any)?.desktopHeroBackgroundPosition,
      mobileHeroBackgroundPosition:
        (body as any).mobileHeroBackgroundPosition !== undefined
          ? (body as any).mobileHeroBackgroundPosition
          : (existingClient as any)?.mobileHeroBackgroundPosition,
      // The welcome banner's portrait override. An empty string is a real value —
      // it is how "go back to the key contact's headshot" is expressed — so the
      // check is `!== undefined`, not truthiness.
      heroPortraitImage:
        heroPortraitImage !== undefined
          ? heroPortraitImage || null
          : (existingClient as any)?.heroPortraitImage ?? null,
      // Contact images must be R2 keys, not inline data URLs: `keyContacts` is read by
      // the benefits/portal routes and forwarded to the browser, so a base64 headshot
      // here costs every reader hundreds of KB (measured: 447 KB on one plan). The
      // helper returns the value unchanged when there is nothing inline to convert.
      //
      // Only touched when the caller actually sent `keyContacts`. Falling back to the
      // stored value meant EVERY PUT — including Step 5's two disclaimer saves, which
      // never send contacts — ran the R2 normaliser over the existing array and wrote
      // it straight back.
      ...(keyContacts != null
        ? {
            keyContacts: await normalizeContactImagesToR2(
              keyContacts as any,
              params.id,
            ),
          }
        : {}),
      // employeePortalPreview: merge patch with existing data.
      // Benefits are now managed via the dedicated Benefit API with dual-write
      // keeping this field in sync. Only merge top-level preview fields here.
      //
      // Only written when the caller sent it. Writing the stored value back (the old
      // behaviour) made every PUT rewrite this JSON column, and — worse — let a stale
      // read from the start of this request clobber a concurrent writer, which is
      // exactly the hazard the dual-write already creates on the publish path.
      ...(employeePortalPreview !== undefined || employeeResourcesHeroUrl
        ? {
            employeePortalPreview: {
              ...((existingClient as any).employeePortalPreview || {}),
              ...(employeePortalPreview as any),
              // Written from the Brand Images slot; absent leaves the stored value
              // alone, so a save that never touched this slot cannot erase it.
              ...(employeeResourcesHeroUrl
                ? { employeeResourcesHeroImage: employeeResourcesHeroUrl }
                : {}),
            },
          }
        : {}),
      // Category Display (Show/Hide): always persist when sent by Edit Client so Hide state is not lost
      categoryPortalVisibility:
        (body as any).categoryPortalVisibility !== undefined
          ? getCategoryPortalVisibility((body as any).categoryPortalVisibility)
          : (existingClient as any).categoryPortalVisibility,
      // Handle disclaimers: support both old format (string) and new DisclaimersData
      // format (JSON object).
      //
      // Each editor writes only the slice it owns — Edit Plan the text, Benefits Step 5
      // `byCategory` + `footerBackground`, Buy/Publish `byCategory` — so the incoming
      // object is MERGED over the stored envelope rather than replacing it. A blind
      // replace dropped every key the caller did not know about, which is how the
      // portal's footer background (and the per-category disclosures) reverted after an
      // unrelated save. Legacy plain text still replaces, as it always did.
      disclaimers: (() => {
        // If disclaimersData is provided (new format), save as JSON object
        if (disclaimersData) {
          return mergeDisclaimersPayload(
            existingClient.disclaimers,
            disclaimersData,
          ) as any;
        }
        if (disclaimers !== undefined) {
          if (typeof disclaimers === "string") {
            try {
              const parsed = JSON.parse(disclaimers);
              return mergeDisclaimersPayload(
                existingClient.disclaimers,
                parsed,
              );
            } catch {
              // Unparseable string is the legacy plain-text shape — keep as text.
              return disclaimers;
            }
          }
          return mergeDisclaimersPayload(
            existingClient.disclaimers,
            disclaimers,
          ) as any;
        }
        // Otherwise, keep existing
        return existingClient.disclaimers;
      })(),
      status: status || existingClient.status,
      backgroundImg,
      backgroundImgName,
      thumbnailImg,
      thumbnailImgName,
      secondaryBannerImg,
      secondaryBannerImgName,
      faviconImg,
      faviconImgName,
    };

    // Add brandImages if provided (will work after Prisma generate)
    // TEMPORARILY DISABLED: Uncomment after running: npx prisma generate
    // if (brandImagesToSave !== undefined) {
    //   updateData.brandImages = brandImagesToSave;
    // }

    // Retried: on MongoDB a write can be aborted mid-flight by the server's
    // transaction lifetime limit or a dropped socket, and both are reproducible as a
    // bare P2028 on `prisma.client.update` (observed as a 221s request that ended in
    // a 500). The operation never committed, so replaying it is safe.
    const updatedClient = await withRetry(() =>
      prisma.client.update({
        where: { id: clientId },
        data: updateData,
      }),
    );

    // Handle documents if provided
    if (documentsData) {
      try {
        // Collect existing documents for restoration before any potential deletions
        const existingDocsMap = new Map<string, string>();
        const storageKeyById = new Map<string, string>();
        const allDbDocs = await prisma.document.findMany({
          where: { clientId },
          select: {
            id: true,
            fileUrl: true,
            storageKey: true,
            type: true,
            expirationDate: true,
            categorySuggested: true,
            categoryConfidence: true,
            showQrCode: true,
            sortOrder: true,
            uploadedAt: true,
            archivedAt: true,
          },
        });
        type ExistingDocRow = (typeof allDbDocs)[number];
        // Only Document-type rows are deleted/recreated below, so only they are
        // candidates for id reuse and metadata carry-over (an SPD/SBC row keeps
        // its own id and must not collide with a recreated Document row).
        const existingDocsById = new Map<string, ExistingDocRow>();
        const existingDocsByStorageKey = new Map<string, ExistingDocRow>();
        allDbDocs.forEach((d) => {
          existingDocsMap.set(d.id, d.fileUrl || "");
          const sk = d.storageKey && String(d.storageKey).trim();
          if (sk) storageKeyById.set(d.id, sk);
          if ((d.type ?? "Document") !== "Document") return;
          existingDocsById.set(d.id, d);
          if (sk && !existingDocsByStorageKey.has(sk)) {
            existingDocsByStorageKey.set(sk, d);
          }
        });

        // Reverse index (R2 key -> _id) so a re-created row keeps its ORIGINAL id.
        // Recreating with a fresh id on every save invalidated every
        // `/api/documents/<id>` reference (the benefit documents section PATCHes by id)
        // and reset uploadedAt / expirationDate for documents that never changed.
        const idByStorageKey = new Map<string, string>();
        allDbDocs.forEach((d) => {
          const sk = d.storageKey && String(d.storageKey).trim();
          if (sk && !idByStorageKey.has(sk)) idByStorageKey.set(sk, d.id);
        });

        // The replace below deletes every Document row and recreates it from the
        // incoming payload. That payload only carries wizard-shape fields, so any
        // metadata the caller did not send (Review Date, category hints, QR flag,
        // custom order, original upload time, archive state) is carried over from
        // the row it replaces — otherwise a plain Edit Plan save wipes every
        // document's Review Date and the next page load shows no date.
        const parseIncomingDate = (value: unknown): Date | null => {
          if (value == null) return null;
          if (value instanceof Date) {
            return Number.isNaN(value.getTime()) ? null : value;
          }
          const raw = String(value).trim();
          if (!raw) return null;
          const parsed = new Date(raw);
          return Number.isNaN(parsed.getTime()) ? null : parsed;
        };
        const resolveExpirationDate = (
          incoming: any,
          previous: ExistingDocRow | undefined,
        ): Date | null => {
          // An explicit `null` means the caller cleared the Review Date.
          if (incoming && incoming.expirationDate === null) return null;
          const parsed = parseIncomingDate(incoming?.expirationDate);
          if (parsed) return parsed;
          return previous?.expirationDate ?? null;
        };
        const preservedMetadata = (
          incoming: any,
          previous: ExistingDocRow | undefined,
        ) => {
          const expirationDate = resolveExpirationDate(incoming, previous);
          return {
            ...(expirationDate ? { expirationDate } : {}),
            ...(previous?.categorySuggested != null
              ? { categorySuggested: previous.categorySuggested }
              : {}),
            ...(previous?.categoryConfidence != null
              ? { categoryConfidence: previous.categoryConfidence }
              : {}),
            ...(previous?.showQrCode != null
              ? { showQrCode: previous.showQrCode }
              : {}),
            ...(previous?.sortOrder != null
              ? { sortOrder: previous.sortOrder }
              : {}),
            ...(previous?.archivedAt != null
              ? { archivedAt: previous.archivedAt }
              : {}),
            uploadedAt: previous?.uploadedAt ?? new Date(),
          };
        };

        // Create new documents
        const documentsToCreate = [];
        const documentsToUpdate: Array<{ id: string; data: any }> = [];

        // Add SPD document if exists
        if (documentsData.spdFile && documentsData.spdFile.fileName) {
          // Only create if file is base64, not a URL
          if (
            documentsData.spdFile.file &&
            !documentsData.spdFile.file.startsWith("/api/")
          ) {
            documentsToCreate.push({
              clientId,
              title: "Summary Plan Description (SPD)",
              fileName: documentsData.spdFile.fileName,
              fileUrl: documentsData.spdFile.file,
              type: "SPD",
              category: "Retirement",
            });
          }
        }

        // Add other documents if exists
        if (
          documentsData.otherDocuments &&
          Array.isArray(documentsData.otherDocuments)
        ) {
          for (const doc of documentsData.otherDocuments) {
            // Only create if file is base64
            if (doc.file && doc.fileName && !doc.file.startsWith("/api/")) {
              documentsToCreate.push({
                clientId,
                title: doc.title || doc.fileName || "Document",
                fileName: doc.fileName,
                fileUrl: doc.file,
                type: doc.type || "Document",
                category: resolvePersistedDocumentCategory(
                  doc.type || "Document",
                  doc.category,
                ),
              });
            } else if (doc.file && doc.file.startsWith("/api/documents/")) {
              // Preserve existing document by restoring its URL
              const match = doc.file.match(/\/api\/documents\/([^\/?]+)/);
              const docId = match ? match[1] : doc.id;
              const fileUrl = existingDocsMap.get(docId);
              if (fileUrl) {
                documentsToCreate.push({
                  clientId,
                  title: doc.title || doc.fileName || "Document",
                  fileName: doc.fileName,
                  fileUrl: fileUrl,
                  type: doc.type || "Document",
                  category: resolvePersistedDocumentCategory(
                    doc.type || "Document",
                    doc.category,
                  ),
                } as any);
              }
            }
          }
        }

        // Add SBC document if exists
        if (documentsData.sbcFile && documentsData.sbcFile.fileName) {
          if (
            documentsData.sbcFile.file &&
            !documentsData.sbcFile.file.startsWith("/api/")
          ) {
            documentsToCreate.push({
              clientId,
              title: "Summary of Benefits and Coverage (SBC)",
              fileName: documentsData.sbcFile.fileName,
              fileUrl: documentsData.sbcFile.file,
              type: "SBC",
              category: "Group Health",
            });
          } else if (
            documentsData.sbcFile.file &&
            documentsData.sbcFile.file.startsWith("/api/")
          ) {
            const match = documentsData.sbcFile.file.match(
              /\/api\/documents\/([^\/?]+)/,
            );
            const docId = match ? match[1] : null;
            const fileUrl = docId ? existingDocsMap.get(docId) : null;
            if (fileUrl) {
              documentsToCreate.push({
                clientId,
                title: "Summary of Benefits and Coverage (SBC)",
                fileName: documentsData.sbcFile.fileName,
                fileUrl: fileUrl,
                type: "SBC",
                category: "Group Health",
              });
            }
          }
        }

        // Delete all existing Document type documents first
        // We'll recreate all from retirementPlanDocuments.
        //
        // This is a BLANKET, CLIENT-WIDE replace driven by a list the client built for
        // a single hub, so it must never run on a payload that failed to build: an
        // empty/absent `retirementPlanDocuments` would previously delete every document
        // on the plan and put nothing back. The client only sends `documentsData` when
        // it genuinely added documents (see lib/save-benefit.ts), and step 4 removes a
        // document through its own DELETE immediately, so "empty list" never means
        // "delete everything" here.
        const incomingDocs = documentsData.retirementPlanDocuments;
        const canReplaceDocuments =
          Array.isArray(incomingDocs) && incomingDocs.length > 0;

        if (!canReplaceDocuments) {
          console.warn(
            "[clients PUT] documentsData had no retirementPlanDocuments — skipping the document replace so existing documents are preserved",
            { clientId },
          );
        } else {
          await withRetry(() =>
            prisma.document.deleteMany({
              where: {
                clientId,
                type: "Document",
              },
            }),
          );
        }

        // Helper function to detect language (same as in complete-v2)
        const detectLanguage = (
          name: string,
          fileName: string,
          desc: string | null,
          storedLanguage?: string,
        ): string => {
          // Use stored language if available
          if (storedLanguage === "ES" || storedLanguage === "EN") {
            return storedLanguage;
          }

          const source = `${name} ${fileName} ${desc || ""}`.toLowerCase();

          // Check for explicit markers
          if (
            source.includes("[es]") ||
            source.includes("(es)") ||
            source.includes("español") ||
            source.includes("espanol")
          ) {
            return "ES";
          }
          if (
            source.includes("[en]") ||
            source.includes("(en)") ||
            source.includes("english")
          ) {
            return "EN";
          }

          // Check for Spanish words
          const spanishWords = [
            "aquí",
            "puedes",
            "guía",
            "jubilación",
            "descripción",
            "información",
            "participante",
            "inscripción",
            "formulario",
            "folleto",
            "notificación",
            "solicitud",
          ];
          const hasSpanishWords = spanishWords.some((word) =>
            source.includes(word),
          );
          if (hasSpanishWords) {
            return "ES";
          }

          // Check for Spanish characters
          if (/[áéíóúñüÁÉÍÓÚÑÜ]/.test(source)) {
            return "ES";
          }

          // Default to English
          return "EN";
        };

        // Process retirement plan documents - same logic as in complete-v2.
        // Gated on `canReplaceDocuments`: when the replace was skipped the rows still
        // exist, so creating them again here would duplicate every document.
        if (canReplaceDocuments) {
          for (let i = 0; i < incomingDocs.length; i++) {
            const doc = incomingDocs[i] as any;

            // Support both formats (same as in complete-v2):
            // 1. Document format: { id, name, file, type, size, status, shortDescription, originalFileName, language }
            // 2. OptionalFiles format: { fileName, fileData, fileType, description, language }

            let fileUrl: string | null = null;
            let documentName: string = `Document ${i + 1}`;
            let originalFileName: string = `Document ${i + 1}`;
            let shortDescription: string | null = null;
            let storedLanguage: string | undefined = undefined;

            // R2-stored document (from benefits wizard or edit flow)
            const rawKeyIn =
              doc.storageKey && typeof doc.storageKey === "string"
                ? doc.storageKey.trim()
                : "";
            // Keys are normally org/...; accept any non-trivial string path to avoid losing uploads
            const looksLikeObjectKey = (k: string) =>
              k.startsWith("org/") || (k.includes("/") && k.length > 8);
            let docStorageKey = looksLikeObjectKey(rawKeyIn) ? rawKeyIn : null;
            // The id-shape test that used to guard this was a MongoDB artifact, and is now
            // actively harmful: existing Document ids are cuids, so a 24-hex check rejects
            // every real id and the stored R2 key is never recovered — silently losing the
            // pointer to the file. A map miss costs nothing, so just look it up.
            if (!docStorageKey && doc.id) {
              const fromDb = storageKeyById.get(String(doc.id));
              if (
                fromDb &&
                String(fromDb).trim() &&
                looksLikeObjectKey(String(fromDb).trim())
              ) {
                docStorageKey = String(fromDb).trim();
              }
            }
            if (doc && docStorageKey) {
              documentName =
                doc.name ||
                doc.originalFileName ||
                doc.fileName ||
                doc.title ||
                `Document ${i + 1}`;
              originalFileName =
                doc.originalFileName ||
                doc.name ||
                doc.fileName ||
                documentName;
              shortDescription = doc.shortDescription || null;
              storedLanguage = doc.language;

              const previousDoc =
                (doc.id ? existingDocsById.get(String(doc.id)) : undefined) ??
                existingDocsByStorageKey.get(docStorageKey);
              const reusedId =
                previousDoc?.id ?? idByStorageKey.get(docStorageKey);

              await prisma.document.create({
                data: {
                  ...(reusedId ? { id: reusedId } : {}),
                  title: documentName,
                  fileName: originalFileName,
                  fileUrl: "r2:stored",
                  storageKey: docStorageKey,
                  shortDescription: shortDescription,
                  type: "Document",
                  category: resolvePersistedDocumentCategory(
                    "Document",
                    doc.category,
                  ),
                  language: detectLanguage(
                    documentName,
                    originalFileName,
                    shortDescription,
                    storedLanguage,
                  ),
                  clientId: clientId,
                  ...preservedMetadata(doc, previousDoc),
                },
              });
              continue;
            }

            // Check if it's in Document format
            if (doc && doc.file && (doc.name || doc.originalFileName)) {
              // Document format
              const isApiUrl =
                typeof doc.file === "string" &&
                doc.file.startsWith("/api/documents/");
              // Skip R2 placeholder so we don't treat it as inline data
              const isR2Placeholder = doc.file === "r2:stored";
              if (isR2Placeholder) {
                continue;
              }

              if (isApiUrl) {
                // Get fileUrl from existing document before deletion
                const match = doc.file.match(/\/api\/documents\/([^\/?]+)/);
                if (match) {
                  const docId = match[1];
                  fileUrl = existingDocsMap.get(docId) || null;
                }
                // Same as the storage-key recovery above: the map is keyed by real ids, so
                // a shape test only prevents the recovery it exists to perform.
                if (!fileUrl && doc.id) {
                  fileUrl = existingDocsMap.get(doc.id) || null;
                }
                if (!fileUrl) {
                  continue;
                }
              } else {
                fileUrl = doc.file;
                if (
                  fileUrl &&
                  !fileUrl.startsWith("data:") &&
                  !fileUrl.startsWith("http") &&
                  !fileUrl.startsWith("/api/")
                ) {
                  fileUrl = `data:application/pdf;base64,${fileUrl}`;
                }
              }

              documentName =
                doc.name || doc.originalFileName || `Document ${i + 1}`;
              originalFileName =
                doc.originalFileName || doc.name || documentName;
              shortDescription = doc.shortDescription || null;
              storedLanguage = doc.language;
            }
            // Check if it's in OptionalFiles format
            else if (doc && doc.fileName && doc.fileData) {
              // OptionalFiles format
              fileUrl = doc.fileData;
              if (fileUrl && !fileUrl.startsWith("data:")) {
                // If it's just base64 data, add data URL prefix
                fileUrl = `data:application/pdf;base64,${fileUrl}`;
              }
              documentName = doc.fileName || `Document ${i + 1}`;
              originalFileName = doc.fileName;
              shortDescription = doc.description || null;
              storedLanguage = doc.language;
            }

            // Skip if no file or no name
            if (!fileUrl || !documentName) {
              continue;
            }

            // Detect language
            const detectedLanguage = detectLanguage(
              documentName,
              originalFileName,
              shortDescription,
              storedLanguage,
            );

            // Create document, reusing the original _id when this row already existed
            // (matched by incoming id or R2 key) so ids stay stable across saves, and
            // carry over metadata the incoming payload does not include (Review Date,
            // QR flag, custom order, upload time, archive state).
            const previousDoc =
              (doc.id ? existingDocsById.get(String(doc.id)) : undefined) ??
              (docStorageKey
                ? existingDocsByStorageKey.get(docStorageKey)
                : undefined);
            const reusedId =
              previousDoc?.id ??
              (docStorageKey ? idByStorageKey.get(docStorageKey) : undefined);
            // `fileUrl` is a `let` narrowed to `string` by the guard above; capture it
            // so the narrowing survives into the retry closure (TS discards
            // control-flow narrowing for captured `let` bindings).
            const fileUrlToStore = fileUrl;
            await withRetry(() =>
              prisma.document.create({
                data: {
                  ...(reusedId ? { id: reusedId } : {}),
                  title: documentName,
                  fileName: originalFileName,
                  fileUrl: fileUrlToStore,
                  shortDescription: shortDescription,
                  type: "Document",
                  category: resolvePersistedDocumentCategory(
                    "Document",
                    doc.category,
                  ),
                  language: detectedLanguage,
                  clientId: clientId,
                  ...preservedMetadata(doc, previousDoc),
                },
              }),
            );
          }
        }
      } catch (docError) {
        console.error("Error handling documents:", docError);
        // Don't fail the entire update if documents fail
      }
    }

    // T7: project this plan's contacts onto the teammate layer, because the hub reads
    // profile + assignment now. Guarded on the request having actually written
    // `keyContacts`, so the two Step 5 disclaimer saves do not trigger a needless
    // reconcile.
    if (keyContacts != null) {
      try {
        await mirrorPlanContacts({
          organizationId:
            (updatedClient as any).organizationId ??
            (await getOrCreateOrganizationForUser(session.user.id)),
          actorUserId: session.user.id,
          clientId,
          keyContacts: (updatedClient as any).keyContacts,
        });
      } catch (error) {
        // The plan is already saved, and a mirror failure must not fail the save the
        // advisor asked for. The backfill (`teammates:backfill-contacts`) repairs it.
        console.error("[clients/[id]] contact mirror failed", error);
      }
    }

    return NextResponse.json({
      success: true,
      data: updatedClient,
      message: "Client updated successfully",
    });
  } catch (error: any) {
    console.error("Error updating client:", error);

    // Log detailed Prisma error information
    if (error instanceof Error) {
      console.error("Error message:", error.message);
      console.error("Error stack:", error.stack);
    }

    // Check for Prisma-specific error properties
    const prismaError = error as any;
    if (prismaError.code) console.error("Prisma error code:", prismaError.code);
    if (prismaError.meta)
      console.error(
        "Prisma error meta:",
        JSON.stringify(prismaError.meta, null, 2),
      );

    return NextResponse.json(
      {
        error: "Failed to update client",
        details: error?.message || "Unknown error",
        code: (error as any)?.code,
      },
      { status: 500 },
    );
  }
}

/**
 * Retry a Prisma operation when it fails TRANSIENTLY, and return its result.
 *
 * Retryable:
 *  - **P2034** — write conflict / deadlock.
 *  - **P2028** — `Transaction API error: Transaction with { txnNumber: N } has been
 *    aborted`. On MongoDB this is what a transaction that exceeded the server's
 *    `transactionLifetimeLimitSeconds` (default 60s) reports, and it is also what a
 *    transient connection drop inside a write reports. Either way the operation did
 *    NOT commit, so replaying it is safe — actually required, since the alternative
 *    is a 500 on a save the advisor already confirmed.
 *  - **P1017 / MongoNetworkError / MongoServerSelectionError** — the socket went away.
 *
 * Anything else (validation, a genuine constraint violation) is rethrown on the first
 * attempt so a real bug is never hidden behind three slow retries.
 *
 * NOTE: this the *only* place writes to a Client are retried, so a transient abort no
 * longer surfaces as "Failed to update client".
 */
async function withRetry<T>(fn: () => Promise<T>, maxRetries = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error: any) {
      lastError = error;
      const retryable =
        error?.code === "P2034" ||
        error?.code === "P2028" ||
        error?.code === "P1017" ||
        error?.name === "MongoNetworkError" ||
        error?.name === "MongoServerSelectionError";
      if (!retryable || attempt === maxRetries) throw error;
      console.warn(
        `[clients PUT] transient Prisma failure (${
          error?.code ?? error?.name
        }), retry ${attempt} of ${maxRetries - 1}`,
      );
      // Short linear back-off (300/600ms). The aborted transaction is already gone, so
      // there is nothing to wait for beyond letting a momentary blip pass.
      await new Promise((r) => setTimeout(r, 300 * attempt));
    }
  }
  throw lastError;
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: { id: string } },
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    let clientId = params.id;

    // Dual lookup: primary key first, then slug — same shape and the same reasoning as the
    // PUT handler above. The ownership check below is what actually refuses a foreign plan.
    let client = await prisma.client.findFirst({
      where: { id: clientId },
    });

    if (!client) {
      client = await prisma.client.findFirst({
        where: { slug: clientId, userId: session.user.id },
      });
    }

    if (!client) {
      return NextResponse.json({ error: "Client not found" }, { status: 404 });
    }

    if (client.userId !== session.user.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    // After resolving by slug, use the actual MongoDB ObjectId for all subsequent DB queries
    clientId = client.id;

    // Get client name before deletion for meeting cleanup
    const clientName = client.companyName;

    // Find the associated wizard session so we can clean up sub-records.
    const wizardSession = await prisma.newClientWizardSession.findFirst({
      where: { userId: session.user.id, completed: false },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });

    // Free the portal URL claimed by this plan. Lingering wizard draft sessions
    // can keep their NewClientCompanyBasics.portalUrl in the DB, which makes the
    // URL report as "taken" after the client is deleted. Clean up ALL of this
    // user's sessions that claim the deleted plan's portal URL — matched by the
    // client's slug (completed plans) or by the client's company name (drafts) —
    // in addition to the latest incomplete session as a fallback.
    const staleBasics = await prisma.newClientCompanyBasics.findMany({
      where: {
        session: { userId: session.user.id },
        OR: [
          ...(client.companyName ? [{ companyName: client.companyName }] : []),
          ...(client.slug ? [{ portalUrl: client.slug }] : []),
        ],
      },
      select: { sessionId: true },
    });
    const staleSessionIds = Array.from(
      new Set([
        ...(wizardSession ? [wizardSession.id] : []),
        ...staleBasics.map((b) => b.sessionId),
      ]),
    );

    // Delete webinars outside the transaction (raw command + MongoDB transactions
    // can conflict). Typed Prisma, not $runCommandRaw: the raw command serializes
    // ObjectId filter values to strings, so it matched nothing once webinars were
    // stored with real ObjectIds — the plan's webinars were silently left behind.
    await prisma.webinar.deleteMany({
      where: { clientId, userId: session.user.id },
    });

    // Delete related records individually (avoids MongoDB multi-document transaction write conflicts)
    const deleteOps = [
      // Benefit rows have a required BenefitToClient relation — they must be
      // removed before the client, otherwise prisma.client.delete() throws P2014.
      () => prisma.benefit.deleteMany({ where: { clientId } }),
      () => prisma.document.deleteMany({ where: { clientId } }),
      () =>
        prisma.meeting.deleteMany({
          where: {
            userId: session.user.id,
            OR: [{ clientId }, { client: clientName, clientId: null }],
          },
        }),
      () => prisma.marketingAsset.deleteMany({ where: { clientId } }),
      () => prisma.marketingFlyer.deleteMany({ where: { clientId } }),
      () => prisma.video.deleteMany({ where: { clientId } }),
      ...(staleSessionIds.length > 0
        ? [
            () =>
              prisma.newClientCompanyBasics.deleteMany({
                where: { sessionId: { in: staleSessionIds } },
              }),
            () =>
              prisma.newClientWelcomeStatement.deleteMany({
                where: { sessionId: { in: staleSessionIds } },
              }),
            () =>
              prisma.newClientKeyContacts.deleteMany({
                where: { sessionId: { in: staleSessionIds } },
              }),
            () =>
              prisma.newClientContactBuilder.deleteMany({
                where: { sessionId: { in: staleSessionIds } },
              }),
            () =>
              prisma.newClientComplianceDocuments.deleteMany({
                where: { sessionId: { in: staleSessionIds } },
              }),
            () =>
              prisma.newClientEmployeePortalPreview.deleteMany({
                where: { sessionId: { in: staleSessionIds } },
              }),
            () =>
              prisma.newClientWizardSession.deleteMany({
                where: { id: { in: staleSessionIds } },
              }),
          ]
        : []),
      () => prisma.client.delete({ where: { id: clientId } }),
    ];

    // `deleteOps` is intentionally heterogeneous (one factory per model), so annotate
    // the iteration type — otherwise `withRetry`'s generic cannot be inferred and the
    // union of PrismaPromise return types is rejected.
    for (const op of deleteOps as Array<() => Promise<unknown>>) {
      await withRetry(op);
    }

    return NextResponse.json({
      success: true,
      message: "Client and all associated data deleted successfully",
    });
  } catch (error) {
    console.error("Error deleting client:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
