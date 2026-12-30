import { NextRequest, NextResponse } from "next/server";
import { normalizeKeyContactCardStyle } from "@/lib/key-contact-card-style";
import { uploadBrandingToR2 } from "@/lib/branding-r2";
import { adoptBrandingKeyIntoPlan } from "@/lib/branding-rehome.server";
import prisma from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { planIdOrSlug } from "@/lib/plan-lookup";
import { getPresignedReadUrl, isR2Configured } from "@/lib/r2";
import { getCategoryPortalVisibility } from "@/lib/portal-category-visibility";
import {
  resolvePortalAdvisorId,
  isLocalDevLoopback,
} from "@/lib/portal-access";
import {
  resolvePlanAccess,
  type RequiredLevel,
} from "@/lib/teammates/access.server";
import { removeBenefitCategoryAccess } from "@/lib/teammates/assignments.server";
import { resolveOrganizationId } from "@/lib/organization";
import type { PermissionFunction } from "@/types/teammate";
import {
  ensureLocationSeeded,
  syncNewLibraryTopics,
} from "@/lib/topics/seed-plan-topics";
import { loadLocationTopics } from "@/lib/topics/resolve-location";
import { loadActionHubPanels } from "@/lib/topics/action-hub.server";
import {
  isTopicFrameworkArmed,
  topicReadSourceForPlan,
} from "@/lib/topics/read-source";
import { topicLocationForCategory } from "@/lib/topic-locations";
import type {
  ActionHubRow,
  EffectiveTopic,
  ResolvedLocationTopics,
  TopicsPayload as SharedTopicsPayload,
} from "@/types/topic";

/**
 * Shared helper: resolve a client by ObjectId or slug, then authorize the caller.
 *
 * Two very different callers share this:
 *  - Public portal (`forPortal=1`): anonymous employees. The owning advisor is
 *    derived from the plan slug, so the request is already scoped to that plan
 *    and the whole check is "does this plan belong to that advisor?".
 *  - Dashboard session: T2 requires the caller's assignment to be checked. The
 *    plan is therefore looked up WITHOUT the legacy `userId` filter — a teammate
 *    is not the owner, so an owner-scoped lookup would 403 them before any
 *    assignment check could run — and `require` decides what they may do.
 *
 * `require` is optional so existing callers keep the pre-T2 ownership rule; both
 * handlers below pass it.
 */
async function resolveClient(
  id: string,
  request: NextRequest,
  require?: {
    permission: PermissionFunction;
    level: RequiredLevel;
    category?: string | null;
  },
): Promise<[any, NextResponse | null]> {
  const forPortal = request.nextUrl.searchParams.get("forPortal") === "1";
  const portalAdvisorId = forPortal
    ? await resolvePortalAdvisorId(request)
    : undefined;

  // Development-only localhost preview: no session and no plan owner, so the
  // plan is resolved by id/slug alone (never enabled outside `next dev`).
  const devPublic = forPortal && isLocalDevLoopback(request);

  let sessionUserId: string | undefined;
  if (!portalAdvisorId) {
    const session = await getServerSession(authOptions);
    sessionUserId = session?.user?.id;
    if (!sessionUserId && !devPublic) {
      return [
        null,
        NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
      ];
    }
  }

  // Resolve the plan by id OR slug in ONE query, instead of testing the shape of the
  // identifier first.
  //
  // The `ObjectId.isValid(id)` gate this replaces was a MongoDB-era workaround: handing a
  // non-ObjectId to `where: { id }` threw `P2023`. PostgreSQL simply does not match a
  // malformed value, so the shape test is unnecessary — and actively harmful, because ids
  // are cuids now and `isValid` is false for every one of them. The id lookup was therefore
  // skipped, the slug fallback could never match an id, and the plan was NEVER resolved.
  // That is what broke Create Benefit and Edit Benefit after the migration: the row could
  // not be written because its plan could not be found. (plans/postgres-migration.md, P5a.)
  //
  // Portal requests stay scoped to the owning advisor; session requests look the plan up
  // unscoped so a teammate can be authorized by their assignment.
  const client = await prisma.client.findFirst({
    where: {
      AND: [
        planIdOrSlug(id),
        ...(portalAdvisorId ? [{ userId: portalAdvisorId }] : []),
      ],
    },
  });

  if (!client) {
    return [
      null,
      NextResponse.json({ error: "Client not found" }, { status: 404 }),
    ];
  }

  // Public portal: the plan must belong to the advisor its slug resolved to.
  if (portalAdvisorId) {
    if (client.userId !== portalAdvisorId) {
      return [null, NextResponse.json({ error: "Forbidden" }, { status: 403 })];
    }
    return [client, null];
  }

  // Dev-local preview: intentionally open in development.
  if (!sessionUserId) return [client, null];

  // Dashboard session — T2 authorization.
  if (require) {
    const access = await resolvePlanAccess({
      userId: sessionUserId,
      clientIdOrSlug: client.id,
      category: require.category ?? null,
      permission: require.permission,
      level: require.level,
    });
    if (!access.allowed) {
      return [
        null,
        NextResponse.json(
          { error: access.message, code: access.reason },
          { status: access.reason === "plan_not_found" ? 404 : 403 },
        ),
      ];
    }
    return [client, null];
  }

  // No requirement supplied: fall back to the pre-T2 ownership rule.
  if (client.userId !== sessionUserId) {
    return [null, NextResponse.json({ error: "Forbidden" }, { status: 403 })];
  }
  return [client, null];
}

/**
 * Convert R2 keys in a benefit to presigned URLs for the planVideo field.
 */
async function signBenefitVideo(b: any) {
  if (!isR2Configured() || !b?.planVideo) return b;

  const extractKey = (v: string): string | null => {
    if (!v || v.startsWith("http")) return null;
    try {
      const u = new URL(v, "http://localhost");
      const k = u.searchParams.get("key");
      if (k) return k;
    } catch {
      /* not a URL, treat as raw key */
    }
    return v;
  };

  const rawKey = extractKey(String(b.planVideo));
  if (rawKey) {
    try {
      const url = await getPresignedReadUrl({ key: rawKey });
      if (url) return { ...b, planVideo: url };
    } catch {
      /* keep original */
    }
  }
  return b;
}

/**
 * The resolved topic placements for this hub, or `null` when the caller should keep
 * rendering the legacy `helpCards` / `faqs` JSON (TF-2).
 *
 * Three gates, cheapest first:
 *
 *  1. No location (an unrecognised category) — nothing to resolve.
 *  2. `withTopics` not set AND the framework is not armed anywhere — return without a
 *     single query, so every legacy plan's portal payload is byte-for-byte what it was.
 *  3. A plan whose read source is still `legacy` gets `null` unless it explicitly asked,
 *     which is what keeps a seeded-but-not-rolled-out plan rendering today's page.
 *
 * A failure here is logged and swallowed: a participant's benefit page must not 500
 * because an optional section could not be resolved.
 */
/** The shared shape the hub pages cast the response to (see `types/topic.ts`). */
type TopicsPayload = SharedTopicsPayload;

/** Every visible topic on this location that can open an Action Hub panel. */
function actionHubTopics(resolved: ResolvedLocationTopics): EffectiveTopic[] {
  const visible = [
    ...resolved.featured,
    ...resolved.groups.flatMap((group) => group.topics),
  ].filter((topic) => topic.isActionHub);

  const seen = new Set<string>();
  return visible.filter((topic) => {
    if (seen.has(topic.topicId)) return false;
    seen.add(topic.topicId);
    return true;
  });
}

async function loadTopicsPayload(params: {
  clientId: string;
  category: string;
  withTopics: boolean;
}): Promise<TopicsPayload | null> {
  const location = topicLocationForCategory(params.category);
  if (!location) return null;
  if (!params.withTopics && !isTopicFrameworkArmed()) return null;

  try {
    const placementCount = await prisma.topicPlacement.count({
      where: { clientId: params.clientId, location },
    });
    const source = topicReadSourceForPlan(params.clientId, placementCount > 0);
    if (!params.withTopics && source === "legacy") return null;

    const resolved = await loadLocationTopics(params.clientId, location);

    // Rows are keyed by the topic's PUBLISHED slug, which is what a rendered card
    // carries; the loader keys by id because that is what the placement stores.
    const hubTopics = actionHubTopics(resolved);
    const panelsByTopicId = await loadActionHubPanels({
      clientId: params.clientId,
      topicIds: hubTopics.map((topic) => topic.topicId),
    });
    const actionHubPanels: Record<string, ActionHubRow[]> = {};
    for (const topic of hubTopics) {
      const rows = panelsByTopicId[topic.topicId];
      if (rows && rows.length > 0) actionHubPanels[topic.slug] = rows;
    }

    return { source, ...resolved, actionHubPanels };
  } catch (error) {
    console.error("[benefits] topic resolve failed:", params.category, error);
    return null;
  }
}

/**
 * GET /api/clients/[id]/benefits/[category]
 * Returns a single benefit by category. R2 keys are converted to presigned URLs.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: { id: string; category: string } },
) {
  try {
    const [client, error] = await resolveClient(params.id, request, {
      // T2: reading a benefit requires `create_benefits: view` on this plan,
      // within the assignment's category scope.
      permission: "create_benefits",
      level: "view",
      category: params.category,
    });
    if (error) return error;

    const benefit = await prisma.benefit.findUnique({
      where: {
        clientId_category: {
          clientId: client!.id,
          category: params.category,
        },
      },
    });

    if (!benefit) {
      return NextResponse.json({ success: true, benefit: null, topics: null });
    }

    const signed = await signBenefitVideo(benefit);

    // The Featured cards and Quick Answers come from placements once this plan is on
    // the rollout list. The portal needs no query parameter of its own: `withTopics`
    // exists for the admin builder's preview and for tests.
    const topics = await loadTopicsPayload({
      clientId: client!.id,
      category: params.category,
      withTopics: request.nextUrl.searchParams.get("withTopics") === "1",
    });

    return NextResponse.json({ success: true, benefit: signed, topics });
  } catch (error) {
    console.error("Error fetching benefit:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

/**
 * PUT /api/clients/[id]/benefits/[category]
 * Upserts a benefit by category. Also performs dual-write to employeePortalPreview.
 */
export async function PUT(
  request: NextRequest,
  { params }: { params: { id: string; category: string } },
) {
  try {
    const [client, error] = await resolveClient(params.id, request, {
      // T2: saving a benefit requires `create_benefits: edit`. THIS is what
      // makes "a Viewer cannot save edits" true at the API layer rather than
      // only in the UI.
      permission: "create_benefits",
      level: "edit",
      category: params.category,
    });
    if (error) return error;

    const clientId = client!.id;
    const category = params.category;
    const body = await request.json();

    // Draft auto-save (Benefits Step 1) passes `?updateOnly=1`: it must only ever
    // update an EXISTING Benefit row, never create one. Otherwise merely visiting
    // the Benefits page would re-create Benefit rows the user has deleted (the
    // upsert below would insert a fresh row for every category). Only explicit
    // user actions (publish/hide toggle, FAQ save, editor save) may create a row.
    const updateOnly = request.nextUrl.searchParams.get("updateOnly") === "1";
    if (updateOnly) {
      const existing = await prisma.benefit.findUnique({
        where: {
          clientId_category: { clientId, category },
        },
        select: { id: true },
      });
      if (!existing) {
        return NextResponse.json({
          success: true,
          benefit: null,
          skipped: true,
        });
      }
    }

    // TF-1: seeding the default topics only makes sense when this save CREATES the
    // category. One indexed lookup is cheaper than seeding on every autosave, and it
    // keeps a later save from touching a layout the advisor already arranged.
    // `updateOnly` saves have already proved the row exists.
    const existedBeforeSave = updateOnly
      ? true
      : Boolean(
          await prisma.benefit.findUnique({
            where: { clientId_category: { clientId, category } },
            select: { id: true },
          }),
        );

    // ── Persist branding as R2 KEYS, never data URLs ──
    //
    // These columns are read by list/portal routes that forward them to the browser, so
    // an inline base64 image costs every reader megabytes — measured at 3.7 MB for six
    // Benefit rows, and 7.4 MB once the same values were copied into the legacy
    // `employeePortalPreview` mirror below. Uploading first means both the row and the
    // mirror carry a short key, which `BrandingImage` / `useBrandingImageUrl` already
    // resolve. Values that are already keys/URLs, `null`/`""` (explicit clears) and
    // `undefined` (field omitted ⇒ leave the column untouched) pass through unchanged.
    const toR2Key = async (
      value: unknown,
      slot: "logo" | "background",
      fileName: string,
    ): Promise<string | null | undefined> => {
      if (value === undefined) return undefined;
      if (value === null || value === "") return value;
      if (typeof value !== "string") return undefined;
      if (!value.startsWith("data:")) {
        // A key the plan does not own yet — the advisor's shared brand
        // background, typically seeded as the Hero Banner Image default — is
        // COPIED into this plan's branding folder, so the benefit owns the
        // object and a later change in Settings cannot break this hub. Keys
        // already under `plans/{clientId}/` pass straight through.
        return await adoptBrandingKeyIntoPlan({
          source: value,
          planId: clientId,
          slot,
          fileName,
        });
      }
      const key = await uploadBrandingToR2({
        dataUrlOrFile: value,
        fileName,
        clientId,
        slot,
      });
      if (!key) {
        // R2 not configured / upload failed: keep the inline value so the logo still
        // saves, but say so — this is the path that reintroduces multi-MB rows.
        console.warn(
          "[benefits] R2 unavailable, storing inline image data:",
          category,
        );
      }
      return key ?? value;
    };

    const partnerLogo = await toR2Key(
      body.partnerLogo,
      "logo",
      "benefit-logo.png",
    );
    const backgroundImage = await toR2Key(
      body.backgroundImage,
      "background",
      "benefit-background.png",
    );
    const landingCardImage = await toR2Key(
      body.landingCardImage,
      "background",
      "benefit-landing-card.png",
    );
    const planVideoThumbnail = await toR2Key(
      body.planVideoThumbnail,
      "background",
      "plan-video-thumbnail.png",
    );
    // The no-video image. Same rule as the thumbnail: store a key, never a data URL.
    const planVideoFallbackImage = await toR2Key(
      body.planVideoFallbackImage,
      "background",
      "plan-video-fallback.png",
    );
    const insuranceBackgroundImage = await toR2Key(
      body.insuranceBackgroundImage,
      "background",
      "insurance-background.png",
    );

    // Upsert the Benefit row
    const benefit = await prisma.benefit.upsert({
      where: {
        clientId_category: { clientId, category },
      },
      create: {
        clientId,
        category,
        title: body.title || category,
        shortDescription: body.shortDescription ?? null,
        journeyHeader: body.journeyHeader ?? null,
        journeySubtitle: body.journeySubtitle ?? null,
        journeyBodyText: body.journeyBodyText ?? null,
        planVideo: body.planVideo ?? null,
        planVideoFileName: body.planVideoFileName ?? null,
        planVideoLabel: body.planVideoLabel ?? null,
        planVideoThumbnail: planVideoThumbnail ?? null,
        planVideoFallbackImage: planVideoFallbackImage ?? null,
        // A new row defaults to visible unless the editor explicitly hid it.
        planVideoVisible: body.planVideoVisible ?? true,
        partnerLogo: partnerLogo ?? null,
        backgroundImage: backgroundImage ?? null,
        landingCardImage: landingCardImage ?? null,
        landingCardBody: body.landingCardBody ?? null,
        helpCards: body.helpCards ?? null,
        // 3 or 4 cards per row. Null keeps the shipped default (3).
        helpCardColumns:
          body.helpCardColumns === undefined || body.helpCardColumns === null
            ? null
            : Number(body.helpCardColumns),
        insurancePlanId: body.insurancePlanId ?? null,
        insuranceLoginUrl: body.insuranceLoginUrl ?? null,
        insuranceBackgroundImage: insuranceBackgroundImage ?? null,
        insuranceContainerBlockOpacity:
          body.insuranceContainerBlockOpacity ?? null,
        faqs: body.faqs ?? null,
        supportContacts: body.supportContacts ?? null,
        providerContact: body.providerContact ?? null,
        // "Have Questions?" key contact card style. A new row takes the neutral
        // card unless the editor says otherwise.
        keyContactCardStyle: normalizeKeyContactCardStyle(
          body.keyContactCardStyle,
        ),
        signatureMode: body.signatureMode ?? null,
        customClosing: body.customClosing ?? null,
        customSignatureName: body.customSignatureName ?? null,
        customSignatureCompany: body.customSignatureCompany ?? null,
        customClosingBold: body.customClosingBold ?? null,
        customClosingItalic: body.customClosingItalic ?? null,
        customSignatureNameBold: body.customSignatureNameBold ?? null,
        customSignatureNameItalic: body.customSignatureNameItalic ?? null,
        customSignatureCompanyBold: body.customSignatureCompanyBold ?? null,
        customSignatureCompanyItalic: body.customSignatureCompanyItalic ?? null,
        heroBackgroundOpacity: body.heroBackgroundOpacity ?? null,
        heroContainerBlockOpacity: body.heroContainerBlockOpacity ?? null,
        heroContainerInverted: body.heroContainerInverted ?? null,
        heroBackgroundInverted: body.heroBackgroundInverted ?? null,
        heroUseGradient: body.heroUseGradient ?? null,
        desktopHeroBackgroundPosition:
          body.desktopHeroBackgroundPosition ?? null,
        mobileHeroBackgroundPosition: body.mobileHeroBackgroundPosition ?? null,
        isEnabled: body.isEnabled ?? true,
      },
      update: {
        title: body.title !== undefined ? body.title : undefined,
        shortDescription:
          body.shortDescription !== undefined
            ? body.shortDescription
            : undefined,
        journeyHeader:
          body.journeyHeader !== undefined ? body.journeyHeader : undefined,
        journeySubtitle:
          body.journeySubtitle !== undefined ? body.journeySubtitle : undefined,
        journeyBodyText:
          body.journeyBodyText !== undefined ? body.journeyBodyText : undefined,
        planVideo: body.planVideo !== undefined ? body.planVideo : undefined,
        planVideoFileName:
          body.planVideoFileName !== undefined
            ? body.planVideoFileName
            : undefined,
        planVideoLabel:
          body.planVideoLabel !== undefined ? body.planVideoLabel : undefined,
        planVideoThumbnail: planVideoThumbnail,
        planVideoFallbackImage: planVideoFallbackImage,
        // Patch semantics: an omitted flag leaves the stored value alone.
        planVideoVisible:
          body.planVideoVisible !== undefined
            ? Boolean(body.planVideoVisible)
            : undefined,
        // Same rule: a save that never opens Section 8 cannot reset the style.
        keyContactCardStyle:
          body.keyContactCardStyle !== undefined
            ? normalizeKeyContactCardStyle(body.keyContactCardStyle)
            : undefined,
        partnerLogo: partnerLogo,
        backgroundImage: backgroundImage,
        landingCardImage: landingCardImage,
        landingCardBody:
          body.landingCardBody !== undefined ? body.landingCardBody : undefined,
        helpCards: body.helpCards !== undefined ? body.helpCards : undefined,
        // Patch semantics: an omitted value leaves the stored choice alone.
        helpCardColumns:
          body.helpCardColumns !== undefined
            ? body.helpCardColumns === null
              ? null
              : Number(body.helpCardColumns)
            : undefined,
        insurancePlanId:
          body.insurancePlanId !== undefined ? body.insurancePlanId : undefined,
        insuranceLoginUrl:
          body.insuranceLoginUrl !== undefined
            ? body.insuranceLoginUrl
            : undefined,
        insuranceBackgroundImage: insuranceBackgroundImage,
        insuranceContainerBlockOpacity:
          body.insuranceContainerBlockOpacity !== undefined
            ? body.insuranceContainerBlockOpacity
            : undefined,
        faqs: body.faqs !== undefined ? body.faqs : undefined,
        supportContacts:
          body.supportContacts !== undefined ? body.supportContacts : undefined,
        providerContact:
          body.providerContact !== undefined ? body.providerContact : undefined,
        signatureMode:
          body.signatureMode !== undefined ? body.signatureMode : undefined,
        customClosing:
          body.customClosing !== undefined ? body.customClosing : undefined,
        customSignatureName:
          body.customSignatureName !== undefined
            ? body.customSignatureName
            : undefined,
        customSignatureCompany:
          body.customSignatureCompany !== undefined
            ? body.customSignatureCompany
            : undefined,
        customClosingBold:
          body.customClosingBold !== undefined
            ? body.customClosingBold
            : undefined,
        customClosingItalic:
          body.customClosingItalic !== undefined
            ? body.customClosingItalic
            : undefined,
        customSignatureNameBold:
          body.customSignatureNameBold !== undefined
            ? body.customSignatureNameBold
            : undefined,
        customSignatureNameItalic:
          body.customSignatureNameItalic !== undefined
            ? body.customSignatureNameItalic
            : undefined,
        customSignatureCompanyBold:
          body.customSignatureCompanyBold !== undefined
            ? body.customSignatureCompanyBold
            : undefined,
        customSignatureCompanyItalic:
          body.customSignatureCompanyItalic !== undefined
            ? body.customSignatureCompanyItalic
            : undefined,
        heroBackgroundOpacity:
          body.heroBackgroundOpacity !== undefined
            ? body.heroBackgroundOpacity
            : undefined,
        heroContainerBlockOpacity:
          body.heroContainerBlockOpacity !== undefined
            ? body.heroContainerBlockOpacity
            : undefined,
        heroContainerInverted:
          body.heroContainerInverted !== undefined
            ? body.heroContainerInverted
            : undefined,
        heroBackgroundInverted:
          body.heroBackgroundInverted !== undefined
            ? body.heroBackgroundInverted
            : undefined,
        heroUseGradient:
          body.heroUseGradient !== undefined ? body.heroUseGradient : undefined,
        desktopHeroBackgroundPosition:
          body.desktopHeroBackgroundPosition !== undefined
            ? body.desktopHeroBackgroundPosition
            : undefined,
        mobileHeroBackgroundPosition:
          body.mobileHeroBackgroundPosition !== undefined
            ? body.mobileHeroBackgroundPosition
            : undefined,
        isEnabled: body.isEnabled !== undefined ? body.isEnabled : undefined,
      },
    });

    // TF-1: a NEW category starts with the library's default Featured cards and Quick
    // Answers. Deliberately after the row is written and never fatal: a seeding failure
    // must not fail a benefit save, and the read path still falls back to the legacy
    // `helpCards` / `faqs` JSON until the plan is switched over.
    if (!existedBeforeSave) {
      try {
        await ensureLocationSeeded({ clientId, category });
        // A content pass can ADD topics to the library (Contribution limits,
        // Auto-escalation). A plan already on the framework picks them up when
        // the benefit is saved; `scripts/topics/backfill-topic-content.ts`
        // covers plans that are not re-saved.
        await syncNewLibraryTopics({ clientId, category });
      } catch (seedError) {
        console.error("[benefits] topic seeding failed:", category, seedError);
      }
    }

    // DUAL-WRITE: Sync benefit back to employeePortalPreview JSON for backward compatibility
    try {
      const allBenefits = await prisma.benefit.findMany({
        where: { clientId },
      });
      const existingEp = (client as any).employeePortalPreview || {};

      // Map existing legacy benefits by category so we can preserve legacy-only
      // fields (e.g. `image`) when the corresponding Benefit row is not yet
      // backfilled. Prevents the dual-write from wiping a previously-saved header.
      const norm = (cat: string) =>
        (cat || "").toLowerCase().trim().replace(/\s+/g, " ");
      const legacyByCategory = new Map<string, any>();
      const existingLegacy = Array.isArray(existingEp.benefits)
        ? existingEp.benefits
        : [];
      for (const lb of existingLegacy) {
        const key = norm(String(lb?.category ?? ""));
        if (key && !legacyByCategory.has(key)) legacyByCategory.set(key, lb);
      }

      // Map Benefit rows → legacy benefit array shape
      const benefitsArray = allBenefits.map((b) => {
        const legacy = legacyByCategory.get(norm(b.category));
        const bg = b.backgroundImage || legacy?.image || null;
        return {
          id: b.category.toLowerCase().replace(/\s+/g, "-"),
          title: b.title,
          category: b.category,
          isEnabled: b.isEnabled,
          shortDescription: b.shortDescription,
          journeyHeader: b.journeyHeader,
          journeySubtitle: b.journeySubtitle,
          journeyBodyText: b.journeyBodyText,
          planVideo: b.planVideo,
          planVideoFileName: b.planVideoFileName,
          planVideoLabel: b.planVideoLabel,
          planVideoThumbnail: b.planVideoThumbnail,
          planVideoFallbackImage: b.planVideoFallbackImage,
          // Editor's "Show on page" toggle (the hub hides the whole video section
          // when this is false).
          planVideoVisible: b.planVideoVisible,
          // Section 8's key contact card style, mirrored for the legacy readers.
          keyContactCardStyle: b.keyContactCardStyle,
          partnerLogo: b.partnerLogo,
          // Legacy consumers (portal-welcome-banner, completeness check) read the
          // header background from `image`; the new Benefit model calls it
          // `backgroundImage`. Write both so neither breaks during dual-write.
          image: bg,
          backgroundImage: bg,
          // Dedicated landing page card content (Benefits at a Glance).
          landingCardImage: b.landingCardImage,
          landingCardBody: b.landingCardBody,
          helpCards: b.helpCards,
          insurancePlanId: b.insurancePlanId,
          insuranceLoginUrl: b.insuranceLoginUrl,
          insuranceBackgroundImage: b.insuranceBackgroundImage,
          insuranceContainerBlockOpacity: b.insuranceContainerBlockOpacity,
          faqs: b.faqs,
          supportContacts: b.supportContacts,
          providerContact: b.providerContact,
          signatureMode: b.signatureMode,
          customClosing: b.customClosing,
          customSignatureName: b.customSignatureName,
          customSignatureCompany: b.customSignatureCompany,
          customClosingBold: b.customClosingBold,
          customClosingItalic: b.customClosingItalic,
          customSignatureNameBold: b.customSignatureNameBold,
          customSignatureNameItalic: b.customSignatureNameItalic,
          customSignatureCompanyBold: b.customSignatureCompanyBold,
          customSignatureCompanyItalic: b.customSignatureCompanyItalic,
          heroBackgroundOpacity: b.heroBackgroundOpacity,
          heroContainerBlockOpacity: b.heroContainerBlockOpacity,
          heroContainerInverted: b.heroContainerInverted,
          heroBackgroundInverted: b.heroBackgroundInverted,
          heroUseGradient: b.heroUseGradient,
          desktopHeroBackgroundPosition: b.desktopHeroBackgroundPosition,
          mobileHeroBackgroundPosition: b.mobileHeroBackgroundPosition,
        };
      });

      await prisma.client.update({
        where: { id: clientId },
        data: {
          employeePortalPreview: { ...existingEp, benefits: benefitsArray },
        },
      });
    } catch (dualWriteErr) {
      console.error(
        "Dual-write to employeePortalPreview failed (non-fatal):",
        dualWriteErr,
      );
    }

    const signed = await signBenefitVideo(benefit);

    return NextResponse.json({ success: true, benefit: signed });
  } catch (error) {
    console.error("Error upserting benefit:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

/**
 * DELETE /api/clients/[id]/benefits/[category]
 *
 * Default: soft-disables a benefit (sets isEnabled = false). "Hidden" is a real
 * state the Portal Visibility toggle depends on, so it stays the default.
 *
 * `?purge=1`: HARD delete, used only by the Create Benefits Cancel flow, and only
 * after the client has verified the row did not pre-exist (see
 * lib/benefit-draft). It also drops the category from the legacy
 * `employeePortalPreview` mirror — portal pages fall back to that JSON, so
 * leaving the entry behind would keep a cancelled benefit visible.
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: { id: string; category: string } },
) {
  try {
    const [client, error] = await resolveClient(params.id, request);
    if (error) return error;

    const category = params.category;

    const purge = request.nextUrl.searchParams.get("purge") === "1";
    if (purge) {
      const deleted = await prisma.benefit.deleteMany({
        where: {
          clientId: client!.id,
          category,
        },
      });

      // Benefit-scoped comment threads are keyed by (clientId, category) rather than a
      // Benefit FK, so the delete above does NOT take them with it. Drop the purged
      // category's threads explicitly, matching the normalized key the comments module
      // stores. Deleting the thread cascades its messages.
      await prisma.commentThread.deleteMany({
        where: {
          clientId: client!.id,
          benefitCategory: String(category ?? "")
            .toLowerCase()
            .trim()
            .replace(/\s+/g, " "),
        },
      });

      // A deleted benefit must not leave anybody holding access to it. Collaborators
      // scoped to this category lose that scope (an assignment covering only this
      // category is removed); their TeammateProfile is never touched, so they stay an
      // active teammate and keep any other plan/category. `all`-scope grants are left
      // alone — the plan grant still covers the categories that remain.
      const session = await getServerSession(authOptions);
      const actorUserId = session?.user?.id;
      if (actorUserId) {
        try {
          const organizationId =
            (client as any).organizationId ??
            (await resolveOrganizationId(client!.userId));
          await removeBenefitCategoryAccess({
            organizationId,
            clientId: client!.id,
            category,
            actorUserId,
          });
        } catch (accessCleanupError) {
          // The Benefit row is already gone; report the cleanup failure but do not turn
          // a completed delete into a 500 the client would retry.
          console.error(
            "Purge: collaborator access cleanup failed (non-fatal):",
            accessCleanupError,
          );
        }
      }

      try {
        const existingEp: any = (client as any).employeePortalPreview;
        if (existingEp && Array.isArray(existingEp.benefits)) {
          const norm = (cat: unknown) =>
            String(cat ?? "")
              .toLowerCase()
              .trim()
              .replace(/\s+/g, " ");
          const target = norm(category);
          const benefits = existingEp.benefits.filter(
            (b: any) => norm(b?.category) !== target,
          );
          if (benefits.length !== existingEp.benefits.length) {
            await prisma.client.update({
              where: { id: client!.id },
              data: { employeePortalPreview: { ...existingEp, benefits } },
            });
          }
        }
      } catch (mirrorErr) {
        // The row is already gone; a stale mirror entry is recoverable, so don't
        // fail the purge over it.
        console.error(
          "Purge: legacy mirror cleanup failed (non-fatal):",
          mirrorErr,
        );
      }

      return NextResponse.json({ success: true, purged: deleted.count });
    }

    await prisma.benefit.updateMany({
      where: {
        clientId: client!.id,
        category,
      },
      data: {
        isEnabled: false,
      },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error deleting benefit:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
