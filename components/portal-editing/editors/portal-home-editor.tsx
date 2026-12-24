"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { usePlanPreviewEditorSections } from "@/components/wizard/new-client-steps/sections/components/plan-preview-editor-sections";
import { PortalFooterDialog } from "@/components/portal-editing/portal-footer-dialog";
import { PortalBenefitsGlanceSection } from "@/components/portal-editing/portal-benefits-glance-section";
import {
  PortalCompanyInformationSection,
  type PortalUrlAvailability,
} from "@/components/portal-editing/portal-company-information-section";
import { PortalEditorActionBar } from "@/components/portal-editing/portal-editor-action-bar";
import { PortalEditorShell } from "@/components/portal-editing/portal-editor-shell";
import { usePortalDirtyReport } from "@/components/portal-editing/portal-draft-badge";
import { usePortalAutosave } from "@/components/portal-editing/use-portal-autosave";
import { usePortalEditing } from "@/components/portal-editing/portal-editing-provider";
import { customBenefitTitleFromHubs } from "@/lib/benefit-custom-name";
import type { PortalDisclaimersEnvelope } from "@/lib/portal-disclosures";
import { MISSION_STATEMENT_PRESETS } from "@/components/wizard/new-client-steps/constants/welcome-statements";
import { HERO_RECOMMENDED_SIZE_LABEL } from "@/components/wizard/new-client-steps/sections/utils/hero-utils";
import { useClientPortal } from "@/contexts/client-portal-context";
import {
  normalizeTypographyThemeId,
  type TypographyThemeId,
} from "@/lib/typography-themes";
import { sameDraft } from "@/lib/portal-draft-compare";
import { PORTAL_FOOTER_ID } from "@/lib/portal-section-anchors";
import {
  scrollPreviewOnFocus,
  scrollPreviewTo,
} from "@/lib/preview-scroll";
import {
  currentPortalRouteSlug,
  redirectPortalToSlug,
} from "@/lib/portal-url-redirect";
import type {
  BrandImageData,
  BrandImagesData,
  CompanyBasicsData,
  CompanyLogoData,
} from "@/types/new-client-wizard";

/**
 * Where each shared Step 2 / Edit Client field lives on the live home page.
 *
 * `ClientPortal` carries the same `data-preview-field` markers the wizard and
 * dashboard previews use ("banner" for the hero + welcome copy, "mission" for
 * the mission statement, "benefitsGlance" for the aim cards), so the Home panel
 * can scroll the page beside it the way those previews scroll their staged copy.
 */
const HOME_PREVIEW_FIELD_SELECTORS: Record<string, string> = {
  banner: '[data-preview-field="banner"]',
  mission: '[data-preview-field="mission"]',
};

const DEFAULT_WELCOME_MESSAGE =
  MISSION_STATEMENT_PRESETS[0]?.bodyText ||
  "This website was created as your central source for exploring and taking advantage of your company benefits. Our goal is to make it easy for you to stay informed, engaged, and confident in the resources available to you.\n\nWhether you're just getting started or continuing your journey, this site is here to help you make the most of everything our company has to offer.";

const DEFAULT_MISSION_BODY =
  MISSION_STATEMENT_PRESETS[0]?.bodyText ||
  "When people are supported, great things happen. This hub was created to help you understand and take advantage of the opportunities available to you as a team member. From everyday resources to long-term planning tools, everything you need is right here.";

/** Turn a legacy URL/name pair into the BrandImageData shape the cards read. */
function brandImageFromLegacy(
  url?: string | null,
  fileName?: string | null,
  recommendedSize = "",
): BrandImageData | null {
  if (!url) return null;
  return {
    url,
    fileName: fileName ?? "",
    fileSize: 0,
    width: 0,
    height: 0,
    recommendedSize,
    status: "ok",
    warnings: [],
  };
}

/** Map the portal payload onto the same `CompanyBasicsData` the Step 2 panel uses. */
function companyFromClient(
  clientData: Record<string, any> | null,
): CompanyBasicsData {
  const rawBrandImages = (clientData?.brandImages ?? {}) as Record<string, any>;
  const logoUrl =
    typeof clientData?.companyLogo === "string" ? clientData.companyLogo : "";

  const brandImages: BrandImagesData = {
    header:
      rawBrandImages.header ??
      brandImageFromLegacy(
        clientData?.backgroundImg,
        clientData?.backgroundImgName,
        HERO_RECOMMENDED_SIZE_LABEL,
      ),
    thumbnail:
      rawBrandImages.thumbnail ??
      brandImageFromLegacy(
        clientData?.thumbnailImg,
        clientData?.thumbnailImgName,
      ),
    secondaryBanner:
      rawBrandImages.secondaryBanner ??
      brandImageFromLegacy(
        clientData?.secondaryBannerImg,
        clientData?.secondaryBannerImgName,
      ),
    favicon: rawBrandImages.favicon ?? null,
    employeeResourcesHero: rawBrandImages.employeeResourcesHero ?? null,
  };

  return {
    companyName: String(clientData?.companyName ?? ""),
    companyWebsite: String(clientData?.companyWebsite ?? ""),
    // The plan's slug IS its portal URL; the field edits it under that name.
    portalUrl: String(clientData?.slug ?? ""),
    companyLogo: logoUrl
      ? {
          url: logoUrl,
          fileName: String(clientData?.logoFileName ?? ""),
          fileSize: 0,
          width: 0,
          height: 0,
          hasTransparency:
            logoUrl.includes("data:image/png") ||
            logoUrl.includes("data:image/svg"),
          warnings: [],
        }
      : null,
    primaryColor: String(clientData?.brandColor ?? "#1F3A60"),
    secondaryColor: String(clientData?.secondaryColor ?? "#6B7280"),
    typographyTheme: normalizeTypographyThemeId(
      clientData?.typographyTheme,
    ) as TypographyThemeId,
    brandImages,
    appointmentLink: String(clientData?.appointmentLink ?? ""),
    heroTitle: String(clientData?.heroTitle ?? ""),
    heroDescription: String(clientData?.heroDescription ?? ""),
    missionHeadline: String(clientData?.missionHeadline ?? ""),
    missionBody: String(clientData?.missionBody ?? ""),
    heroOverlayOpacity: clientData?.heroOverlayOpacity,
    heroBackgroundOpacity: clientData?.heroBackgroundOpacity,
    heroContainerOpacity: clientData?.heroContainerOpacity,
    heroContainerBackgroundOpacity: clientData?.heroContainerBackgroundOpacity,
    heroContainerBlockOpacity: clientData?.heroContainerBlockOpacity,
    heroCompanyNameColor: clientData?.heroCompanyNameColor,
    heroContainerInverted: clientData?.heroContainerInverted ?? false,
    heroBackgroundInverted: clientData?.heroBackgroundInverted ?? false,
    heroUseGradient: clientData?.heroUseGradient ?? false,
    desktopHeroBackgroundPosition: clientData?.desktopHeroBackgroundPosition,
    mobileHeroBackgroundPosition: clientData?.mobileHeroBackgroundPosition,
    heroPortraitImage: String(clientData?.heroPortraitImage ?? ""),
  };
}

/**
 * The snapshot `queueChange` / `save` compare drafts against. The plan's `slug`
 * is its Portal URL, but the draft key is `portalUrl` (what the PUT accepts), so
 * mirror the slug under that key.
 */
function baselineFromClient(
  clientData: Record<string, any> | null,
): Record<string, any> {
  return {
    ...(clientData ?? {}),
    portalUrl: String(clientData?.slug ?? ""),
  };
}

/** Fields the live portal reads directly — patched optimistically while typing. */
function clientPatchForField(
  field: string,
  value: any,
): Record<string, unknown> {
  if (field === "primaryColor") return { brandColor: value };
  // `Client.slug` is the portal route the page beside the panel is addressed by.
  if (field === "portalUrl") return { slug: value };

  if (field === "brandImages") {
    const images = (value ?? {}) as BrandImagesData;
    return {
      brandImages: images,
      backgroundImg: images.header?.url ?? "",
      backgroundImgName: images.header?.fileName ?? "",
      thumbnailImg: images.thumbnail?.url ?? "",
      thumbnailImgName: images.thumbnail?.fileName ?? "",
      secondaryBannerImg: images.secondaryBanner?.url ?? "",
      secondaryBannerImgName: images.secondaryBanner?.fileName ?? "",
    };
  }

  return { [field]: value };
}

/** The PUT payload for a single field. The route merges narrow payloads. */
function payloadForField(field: string, value: any): Record<string, unknown> {
  if (field === "primaryColor") return { brandColor: value };
  if (field === "portalUrl") return { portalUrl: value };
  return { [field]: value };
}

/**
 * A logo's URL, whichever shape it arrives in.
 *
 * The draft holds the upload result (`CompanyLogoData`); the plan stores the URL,
 * and the baseline can be either (straight from the API, or merged from a save
 * payload). Comparing the URL is what makes "put the old logo back" read as clean.
 */
function logoUrlOf(value: any): string {
  if (typeof value === "string") return value;
  return String(value?.url ?? "");
}

/**
 * Portal Home editor.
 *
 * Renders the exact same Editing Panel sections as Create Plan Step 2 and Edit
 * Client's Preview tab (`usePlanPreviewEditorSections`) against the plan's live
 * portal data. Every change patches the portal context immediately, so the page
 * beside the panel repaints at once — but nothing is written until Save. Cancel
 * discards the draft by refetching the saved row.
 */
export function PortalHomeEditor() {
  const { clientData } = useClientPortal();
  const {
    planId,
    beginSave,
    finishSave,
    failSave,
    resetSave,
    patchClientData,
    refetchPortal,
  } = usePortalEditing();

  const [companyData, setCompanyData] = useState<CompanyBasicsData>(() =>
    companyFromClient(clientData as Record<string, any> | null),
  );
  const [useDefaultWelcomeMessage, setUseDefaultWelcomeMessage] =
    useState(false);
  const [useDefaultBody, setUseDefaultBody] = useState(false);
  const [revision, setRevision] = useState(0);

  const headlineRef = useRef<HTMLInputElement>(null);
  const bodyTextRef = useRef<HTMLTextAreaElement>(null);

  // The draft. `pendingRef` merges every field touched since the last successful
  // PUT, so one autosave sends one payload; `isDirty` drives the autosave loop
  // and the live preview itself comes from `patchClientData`.
  const pendingRef = useRef<Record<string, any>>({});
  const savingRef = useRef(false);
  const [isDirty, setIsDirty] = useState(false);
  /**
   * A Portal URL rename the server accepted while this tab is still addressed by
   * the old slug. It becomes redirect-able only once the field's availability
   * check confirms the accepted slug is free — see `validatedPortalRename`.
   */
  const [pendingPortalRename, setPendingPortalRename] = useState<{
    id: number;
    slug: string;
  } | null>(null);
  /** The latest availability result reported by the Portal URL field. */
  const [portalUrlValidation, setPortalUrlValidation] = useState<{
    slug: string;
    status: PortalUrlAvailability;
  } | null>(null);
  const renameSeqRef = useRef(0);
  const announcedRenameIdRef = useRef<number | null>(null);
  const handlePortalUrlValidationChange = useCallback(
    (validation: { slug: string; status: PortalUrlAvailability }) => {
      setPortalUrlValidation(validation);
    },
    [],
  );
  /**
   * Moves on every edit so the autosave debounce restarts on each keystroke —
   * `isDirty` is already true for the second one and would not.
   */
  const [draftVersion, setDraftVersion] = useState(0);
  // The panel footer's status follows this draft.
  usePortalDirtyReport(isDirty);
  /**
   * The plan as it was LOADED — the comparison for "is this actually a change?".
   * `pendingRef` alone could not answer that: queueing a field and then setting it
   * back left its key queued forever, so the badge stayed on after a revert.
   */
  const baselineRef = useRef<Record<string, any> | null>(null);

  // Re-seed the local editor from the saved plan on first mount (and after a
  // failed save refetch). Optimistic patches this editor made keep the same
  // hydration key, so typing is never reset.
  const hydrationKey = `${clientData?.id ?? ""}:${revision}`;
  const hydratedKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!clientData) return;
    if (hydratedKeyRef.current === hydrationKey) return;
    hydratedKeyRef.current = hydrationKey;
    baselineRef.current = baselineFromClient(
      clientData as Record<string, any>,
    );
    setCompanyData(companyFromClient(clientData as Record<string, any>));
    setUseDefaultWelcomeMessage(
      !clientData.heroDescription ||
        clientData.heroDescription === DEFAULT_WELCOME_MESSAGE,
    );
    setUseDefaultBody(
      !clientData.missionBody ||
        clientData.missionBody === DEFAULT_MISSION_BODY,
    );
  }, [clientData, hydrationKey]);

  const queueChange = useCallback((fields: Record<string, any>) => {
    const baseline = baselineRef.current ?? {};
    const next: Record<string, any> = { ...pendingRef.current, ...fields };
    // A field put back exactly as it was loaded is not a change: drop it, so the
    // header badge disappears without a save. A logo compares by URL (the draft
    // holds the data object; the plan stores the URL).
    for (const key of Object.keys(next)) {
      const saved = baseline[key];
      const unchanged =
        key === "companyLogo"
          ? logoUrlOf(next[key]) === logoUrlOf(saved)
          : sameDraft(next[key], saved);
      if (unchanged) delete next[key];
    }
    pendingRef.current = next;
    setIsDirty(Object.keys(next).length > 0);
    setDraftVersion((value) => value + 1);
  }, []);

  const updateField = useCallback(
    (field: string, value: any) => {
      setCompanyData(
        (previous) => ({ ...previous, [field]: value }) as CompanyBasicsData,
      );
      // Live preview first — the page beside the panel repaints before Save.
      patchClientData(clientPatchForField(field, value));
      queueChange(payloadForField(field, value));
    },
    [patchClientData, queueChange],
  );

  const handleLogoChange = useCallback(
    (logoData: CompanyLogoData | null) => {
      setCompanyData((previous) => ({ ...previous, companyLogo: logoData }));
      patchClientData({
        companyLogo: logoData?.url ?? "",
        logoFileName: logoData?.fileName ?? "",
      });
      queueChange({ companyLogo: logoData });
    },
    [patchClientData, queueChange],
  );

  const handleBrandImagesChange = useCallback(
    (next: BrandImagesData) => {
      updateField("brandImages", next);
    },
    [updateField],
  );

  /**
   * The footer disclosure. It is not a plan column like the hero fields — it lives
   * inside the `disclaimers` envelope, which also carries every benefit's own
   * disclosure and the footer background — so it is patched and queued whole.
   * The envelope the server merges on PUT is the one sent here, so a footer edit
   * can never rewrite a benefit's row.
   */
  const handleDisclaimersChange = useCallback(
    (next: PortalDisclaimersEnvelope) => {
      // Live preview: the portal layout resolves the footer from this value, so
      // the band at the bottom of the page repaints on the keystroke.
      patchClientData({ disclaimers: next });
      queueChange({ disclaimers: next });
    },
    [patchClientData, queueChange],
  );

  /**
   * Write the queued draft. The autosave calls this a beat after the last edit —
   * there is no Save button any more — and reports whether the server accepted
   * it so a failure is not retried in a loop.
   */
  const save = useCallback(async (): Promise<boolean> => {
    if (!planId) return false;
    // A write is already on its way; this draft rides the next pass.
    if (savingRef.current) return true;
    const payload = pendingRef.current;
    if (!Object.keys(payload).length) {
      setIsDirty(false);
      return true;
    }

    savingRef.current = true;
    beginSave();
    try {
      const response = await fetch(`/api/clients/${planId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(body?.error || "Could not save this page.");
      }
      // The server is the authority on what it accepted: an empty Company Name
      // falls back to the stored one, and a Portal URL already in use is suffixed
      // until free. Carry those corrected values into the baseline (and back into
      // the field when the advisor has not typed something newer) so the pending
      // queue compares against what is actually stored.
      const serverSaved = (body?.data ?? null) as Record<string, any> | null;
      const acceptedPayload: Record<string, any> = { ...payload };
      if (serverSaved) {
        if (
          payload.companyName !== undefined &&
          typeof serverSaved.companyName === "string" &&
          serverSaved.companyName !== payload.companyName
        ) {
          acceptedPayload.companyName = serverSaved.companyName;
        }
        if (
          payload.portalUrl !== undefined &&
          typeof serverSaved.slug === "string" &&
          serverSaved.slug !== payload.portalUrl
        ) {
          acceptedPayload.portalUrl = serverSaved.slug;
        }
      }
      const previousPortalUrl = String(baselineRef.current?.portalUrl ?? "");
      const requestedPortalUrl =
        typeof payload.portalUrl === "string" ? payload.portalUrl.trim() : null;
      const savedPortalUrl = String(acceptedPayload.portalUrl ?? "").trim();
      const portalUrlChanged =
        requestedPortalUrl !== null &&
        savedPortalUrl !== "" &&
        savedPortalUrl !== previousPortalUrl;
      const currentRouteSlug = currentPortalRouteSlug(planId);
      const redirectSlug =
        portalUrlChanged && savedPortalUrl !== currentRouteSlug
          ? savedPortalUrl
          : null;
      // The baseline moves to what the server accepted, so the next edit is
      // compared against what is now stored.
      baselineRef.current = {
        ...(baselineRef.current ?? {}),
        ...acceptedPayload,
      };
      const corrected: Record<string, any> = {};
      for (const key of Object.keys(acceptedPayload)) {
        if (
          acceptedPayload[key] !== payload[key] &&
          sameDraft(pendingRef.current[key], payload[key])
        ) {
          corrected[key] = acceptedPayload[key];
        }
      }
      if (Object.keys(corrected).length) {
        setCompanyData(
          (previous) => ({ ...previous, ...corrected }) as CompanyBasicsData,
        );
        const patch: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(corrected)) {
          Object.assign(patch, clientPatchForField(key, value));
        }
        patchClientData(patch);
        pendingRef.current = { ...pendingRef.current, ...corrected };
      }
      // Only fields the advisor has NOT touched again since this request left
      // stay queued. Anything typed while it was in flight is still a draft and
      // goes out on the autosave's next pass — it must not be dropped here.
      const remaining: Record<string, any> = {};
      for (const key of Object.keys(pendingRef.current)) {
        const value = pendingRef.current[key];
        const savedValue = baselineRef.current?.[key];
        const unchanged =
          key === "companyLogo"
            ? logoUrlOf(value) === logoUrlOf(savedValue)
            : sameDraft(value, savedValue);
        if (!unchanged) remaining[key] = value;
      }
      pendingRef.current = remaining;
      setIsDirty(Object.keys(remaining).length > 0);
      finishSave();
      if (portalUrlChanged) {
        // Remember the accepted slug; the redirect prompt unlocks only after the
        // Portal URL field's availability check confirms THIS slug is free.
        if (redirectSlug) {
          renameSeqRef.current += 1;
          setPendingPortalRename({
            id: renameSeqRef.current,
            slug: redirectSlug,
          });
        } else {
          setPendingPortalRename(null);
        }
      }
      return true;
    } catch (error) {
      // Keep the draft (and its live preview) so the advisor can retry; the
      // panel's shared autosave toast carries the message.
      failSave(
        error instanceof Error ? error.message : "Could not save this page.",
      );
      return false;
    } finally {
      savingRef.current = false;
    }
  }, [planId, beginSave, finishSave, failSave, patchClientData]);

  // No Save button: every edit previews at once and writes a beat later.
  usePortalAutosave({ isDirty, version: draftVersion, save });

  /**
   * A saved Portal URL rename that is safe to offer as a redirect.
   *
   * All three must hold: the slug was saved successfully, the availability
   * check has answered "available" for that exact slug, and the field still
   * holds it (a newer draft hides the old prompt). Only then is the "Go to new
   * URL" option shown — in the panel and in the confirmation toast.
   */
  const validatedPortalRename =
    pendingPortalRename &&
    portalUrlValidation?.status === "available" &&
    portalUrlValidation.slug === pendingPortalRename.slug &&
    String(companyData.portalUrl ?? "").trim() === pendingPortalRename.slug &&
    pendingPortalRename.slug !== currentPortalRouteSlug(planId)
      ? pendingPortalRename
      : null;

  useEffect(() => {
    if (!validatedPortalRename) return;
    if (announcedRenameIdRef.current === validatedPortalRename.id) return;
    announcedRenameIdRef.current = validatedPortalRename.id;
    const slug = validatedPortalRename.slug;
    // The old slug stays as a redirecting alias, so the tab keeps working — offer
    // the equivalent URL on the new slug instead of making the advisor edit the
    // address bar themselves.
    toast.success("Portal URL updated", {
      id: "portal-url-updated",
      description: `Your portal now lives at /${slug}.`,
      duration: 8000,
      action: {
        label: "Go to new URL",
        onClick: () => redirectPortalToSlug(slug),
      },
    });
  }, [validatedPortalRename]);

  /**
   * Throw the draft away: refetch the saved plan and re-seed the panel from it.
   * The optimistic patches made by this editor are replaced by the fresh payload,
   * so the portal beside the panel reverts too. The panel stays open.
   */
  const cancel = useCallback(async () => {
    if (savingRef.current) return;
    pendingRef.current = {};
    setIsDirty(false);
    resetSave();

    const fresh = await refetchPortal();
    if (fresh) {
      baselineRef.current = baselineFromClient(
        fresh as Record<string, any>,
      );
      setCompanyData(companyFromClient(fresh as Record<string, any>));
      setUseDefaultWelcomeMessage(
        !fresh.heroDescription ||
          fresh.heroDescription === DEFAULT_WELCOME_MESSAGE,
      );
      setUseDefaultBody(
        !fresh.missionBody || fresh.missionBody === DEFAULT_MISSION_BODY,
      );
      return;
    }
    // The refetch failed — fall back to re-seeding from the context's last copy.
    setRevision((value) => value + 1);
  }, [refetchPortal, resetSave]);

  const missionHeadline = companyData.missionHeadline ?? "";
  const missionBody = companyData.missionBody ?? "";
  const headlineCharCount = missionHeadline.length;
  const bodyCharCount = missionBody.length;

  const handleGenerateMissionHeadline = useCallback(() => {
    const preset =
      MISSION_STATEMENT_PRESETS[
        Math.floor(Math.random() * MISSION_STATEMENT_PRESETS.length)
      ];
    if (preset) updateField("missionHeadline", preset.headline);
  }, [updateField]);

  const handleGenerateMissionBody = useCallback(() => {
    const preset =
      MISSION_STATEMENT_PRESETS[
        Math.floor(Math.random() * MISSION_STATEMENT_PRESETS.length)
      ];
    if (preset) {
      updateField("missionBody", preset.bodyText);
      setUseDefaultBody(false);
    }
  }, [updateField]);

  const handleUseDefaultBody = useCallback(
    (checked: boolean) => {
      setUseDefaultBody(checked);
      if (checked) updateField("missionBody", DEFAULT_MISSION_BODY);
    },
    [updateField],
  );

  // ── Scroll the live home page to the region being edited ──
  // The page beside this panel IS the portal home page, so a focused control
  // asks it to bring its region into view — the same hand-off Create/Edit
  // Benefit and Client make their previews perform.
  const focusPreviewField = useCallback((field: string) => {
    const selector = HOME_PREVIEW_FIELD_SELECTORS[field];
    if (selector) scrollPreviewTo(selector);
  }, []);

  /**
   * The panel's LAST section: the footer disclosure.
   *
   * Appended here rather than added to `usePlanPreviewEditorSections`, because that
   * builder mirrors Create Plan Step 2 / Edit Client's Preview tab, which has no
   * footer. This section is the portal panel's own — but it writes the very record
   * Step 5 and Edit Client's Disclosures tab write, so the two can never disagree.
   *
   * The section itself is a compact card: the panel is only 36rem wide and the
   * Comments rail can take the other side, so the live footer is a sliver while
   * the panel is open. The actual editor lives in a full-width dialog
   * ([`PortalFooterDialog`](../portal-footer-dialog.tsx:52)) whose preview IS the
   * real footer, so the text can be proof-read at the size participants see it.
   */
  const organizationName =
    String((clientData as any)?.branding?.organizationName || "") ||
    companyData.companyName;
  /**
   * Section 1: Company Information.
   *
   * The panel edits the plan's live settings, so the company name, website and
   * portal URL belong at the top — the same fields Create Client's Step 1 shows.
   * Prepending this section renumbers the shared Step 2 sections (Typography
   * becomes Section 2) and everything after them automatically, because
   * `EditorPanelWrapper` numbers the `sections` array by position.
   */
  const portalUrlRedirectSlug = validatedPortalRename?.slug ?? null;
  const companyInformationSection = {
    title: "Company Information",
    content: (
      // Company identity is drawn on the page's header and footer, so its
      // controls bring the page back to the top.
      <div
        onFocusCapture={scrollPreviewOnFocus('[data-preview-field="banner"]')}
      >
        <PortalCompanyInformationSection
          companyName={companyData.companyName}
          companyWebsite={companyData.companyWebsite}
          portalUrl={companyData.portalUrl ?? ""}
          // Exclude this plan from the availability check (its id or portal slug).
          clientId={String(clientData?.id || planId || "")}
          onCompanyNameChange={(value) => updateField("companyName", value)}
          onCompanyWebsiteChange={(value) =>
            updateField("companyWebsite", value)
          }
          onPortalUrlChange={(value) => updateField("portalUrl", value)}
          onPortalUrlValidationChange={handlePortalUrlValidationChange}
          redirectToSlug={portalUrlRedirectSlug}
          onGoToNewPortalUrl={
            portalUrlRedirectSlug
              ? () => redirectPortalToSlug(portalUrlRedirectSlug)
              : undefined
          }
        />
      </div>
    ),
  };
  /**
   * Section 6: the four "Your Benefits at a Glance" cards.
   *
   * They are Benefit rows, not plan fields, so this section carries its own saves
   * (one per card) instead of feeding the panel's plan PUT. It sits BEFORE the
   * disclosure so the footer stays the panel's last section (7).
   */
  const glanceSection = {
    title: "Your Benefits at a Glance",
    content: (
      // The four cards are drawn in the page's "Benefits at a Glance" band.
      <div
        onFocusCapture={scrollPreviewOnFocus(
          '[data-preview-field="benefitsGlance"]',
        )}
      >
        <PortalBenefitsGlanceSection
          planId={String(clientData?.id || "")}
          // The Custom card wears the advisor's own name for that benefit.
          customBenefitName={customBenefitTitleFromHubs(
            (clientData as any)?.benefitHubs,
          )}
        />
      </div>
    ),
  };

  const disclosureSection = {
    title: "Disclosure",
    content: (
      // The disclaimer lands in the footer band below the page.
      <div onFocusCapture={scrollPreviewOnFocus(`#${PORTAL_FOOTER_ID}`)}>
        <PortalFooterDialog
          value={(clientData as any)?.disclaimers}
          // What the footer shows while the plan has no disclosure of its own — the
          // advisor's profile disclaimer, exactly as the portal layout falls back to it.
          fallbackText={String((clientData as any)?.advisorDisclaimer || "")}
          organizationName={organizationName}
          companyName={companyData.companyName}
          brandColor={companyData.primaryColor}
          secondaryColor={companyData.secondaryColor}
          onChange={handleDisclaimersChange}
          // The dialog's Cancel is the panel's Cancel: throw the draft away and
          // refetch the saved plan, then close over the reverted page.
          onCancel={() => void cancel()}
        />
      </div>
    ),
  };

  const { sections, modals } = usePlanPreviewEditorSections({
    companyData,
    onCompanyDataChange: updateField,
    onLogoChange: handleLogoChange,
    defaultWelcomeMessage: DEFAULT_WELCOME_MESSAGE,
    useDefaultWelcomeMessage,
    setUseDefaultWelcomeMessage,
    missionHeadline,
    missionBody,
    defaultBodyText: DEFAULT_MISSION_BODY,
    useDefaultBody,
    headlineRef,
    bodyTextRef,
    handleHeadlineChange: (value) => updateField("missionHeadline", value),
    handleBodyChange: (value) => updateField("missionBody", value),
    handleUseDefaultBody,
    handleGenerateMissionHeadline,
    handleGenerateMissionBody,
    headlineCharCount,
    bodyCharCount,
    isHeadlineValid: headlineCharCount <= 60,
    isBodyValid: bodyCharCount >= 250 && bodyCharCount <= 2000,
    errorFields: [],
    onBrandImagesChange: handleBrandImagesChange,
    // Focusing a shared section's control scrolls the live page to its region.
    onFieldFocus: focusPreviewField,
    preferCompanyDataForOverlay: true,
  });

  return (
    <>
      <PortalEditorShell
        sections={[
          companyInformationSection,
          ...sections,
          glanceSection,
          disclosureSection,
        ]}
        eyebrow="Plan Branding & Messaging"
        title="Editing Panel"
        headerBadge={
          companyData.companyName.trim() ? (
            <span className="inline-flex items-center rounded-md bg-accent-blue/10 px-2 py-0.5 text-xs font-semibold text-accent-blue">
              {companyData.companyName}
            </span>
          ) : undefined
        }
        // The way out, docked to the panel's own footer. The write's status is
        // the panel's shared autosave toast.
        footer={<PortalEditorActionBar />}
      />
      {modals}
    </>
  );
}
