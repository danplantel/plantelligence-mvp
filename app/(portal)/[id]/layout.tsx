"use client";

import { useParams, usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { PortalHeader } from "@/components/pages/client-portal/sections/portal-header";
import { Footer } from "@/components/layout/footer";
import {
  ClientPortalProvider,
  useClientPortal,
} from "@/contexts/client-portal-context";
import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import {
  useCommentSurface,
  type CommentSurfaceInput,
} from "@/components/comments/comment-mode-provider";
import { PortalCommentsRail } from "@/components/comments/portal-comments-rail";
import {
  PortalCommentsZoom,
  usePortalReplicaGeometry,
} from "@/components/comments/portal-comments-zoom";
import { PortalInstallApp } from "@/components/pages/client-portal/sections/portal-install-app";
import { PortalChatbot } from "@/components/pages/client-portal/sections/portal-chatbot";
import { useIsFramed } from "@/hooks/useIsFramed";
import { portalCommentsSurface } from "@/lib/comments/portal-surface";
import { Button } from "@/components/ui/button";
import { PortalPopUpOverlay } from "@/components/pages/client-portal/sections/portal-popup-overlay";
import { PortalSectionEditButton } from "@/components/portal-editing/portal-section-edit-button";
import { PORTAL_SECTION_IDS } from "@/lib/portal-editor-sections";
import { PORTAL_FOOTER_ID } from "@/lib/portal-section-anchors";
import { AnimatePresence, motion } from "framer-motion";
import {
  resolveDefaultDisclosuresText,
  resolveOrgOnlyDisclaimerText,
} from "@/lib/disclaimer-constants";
import { getPortalThemeCssVars } from "@/lib/typography-themes";
import { benefitCategoryToVisibilityKey } from "@/lib/portal-category-visibility";
import {
  customBenefitNameToSlug,
  isPlaceholderBenefitName,
} from "@/lib/benefit-custom-name";
import { getPortalCountdown, normalizePortalCtaUrl } from "@/lib/portal-banner";
import { onBrandTextColor } from "@/lib/color-utils";
import { resolvePortalFooterColor } from "@/lib/portal-footer-color";
import { portalLegalHref } from "@/lib/legal/legal-config";
import { holdPortalLightSurface } from "@/lib/portal-light-surface";

interface BannerAsset {
  id: string;
  headline: string;
  body?: string;
  ctaText?: string;
  bgColor: string;
  data?: Record<string, unknown>;
  createdAt: string;
}

function ClientViewLayoutContent({ children }: { children: React.ReactNode }) {
  const { clientData } = useClientPortal();
  // A framed portal (the dashboard's Employee Resources preview) never shows the
  // plan's authored pop-up — see the `PortalPopUpOverlay` block below.
  const isFramed = useIsFramed();
  // Logged-in user's organization name — used as a fallback when the
  // advisor's onboarding branding org name is empty, so the footer's
  // [Organization Name] doesn't collapse to the plan's company name.
  const { data: session } = useSession();
  const params = useParams();
  const clientId = params.id as string;
  const pathname = usePathname();
  const [previousPage, setPreviousPage] = useState(true);
  const [banner, setBanner] = useState<BannerAsset | null>(null);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const fixedHeaderRef = useRef<HTMLDivElement>(null);
  const [fixedHeaderHeight, setFixedHeaderHeight] = useState(0);

  // While the panel / rail is open the portal page is drawn as a scaled replica
  // (`PortalCommentsZoom`). Nothing pinned to the viewport can live INSIDE that
  // transform — a `fixed` bar there only moves on the JS frame that reads the
  // scroll, so it visibly lags the compositor — so this header is a sibling of
  // the replica and is redrawn at the same scale and width instead. That is the
  // only change: it is still a real `position: fixed` bar.
  const replica = usePortalReplicaGeometry();
  const previewScaled = replica.scaled;
  const previewScale = replica.scale > 0 ? replica.scale : 1;

  // Fetch published top banners (portal-notice type only)
  useEffect(() => {
    if (!clientId) return;
    fetch(
      `/api/marketing/assets/public?clientId=${clientId}&type=portal-notice`,
    )
      .then((r) => r.json())
      .then((res) => {
        if (res.success && Array.isArray(res.data) && res.data.length > 0) {
          setBanner(res.data[0]);
        }
      })
      .catch(() => {});
  }, [clientId]);

  const dismissBanner = useCallback(() => {
    setBannerDismissed(true);
  }, []);
  const brandColor = clientData?.brandColor || "#1F3A60";
  const secondaryColor = clientData?.secondaryColor || "#6B7280";
  // Portal typography theme (portal-only — the dashboard stays on Manrope).
  // Unset/unknown values resolve to Classic inside getPortalThemeCssVars, which
  // carries both the fonts and the theme's corner radius.
  const typographyTheme = clientData?.typographyTheme;

  // Portal footer background color — the plan's `footerBackground` preference,
  // resolved by the SAME helper every other portal surface uses so the Landing page,
  // the Benefit Hubs, My Benefits Team and News & Events can never disagree.
  const footerBgColor = resolvePortalFooterColor(
    (clientData as any)?.disclaimers,
    brandColor,
    secondaryColor,
  );
  const organizationName =
    (clientData as any)?.branding?.organizationName ||
    session?.user?.organizationName ||
    clientData?.companyName ||
    "";
  const basePath = clientId ? `/${clientId}` : "";

  /**
   * The Custom benefit's own portal slug, derived from its advisor-chosen name
   * (`Benefit.title` on the "Company / Plan Sponsor" hub). Null when the hub is still
   * unnamed: the page is then reachable only at the legacy `/wellness-programs` segment.
   */
  const customHubSlug = (() => {
    const hubs = (clientData as any)?.benefitHubs;
    if (!Array.isArray(hubs)) return null;
    const hub = hubs.find(
      (h: any) =>
        benefitCategoryToVisibilityKey(String(h?.category || "")) === "Other",
    );
    const title = String(hub?.title || "").trim();
    return title && !isPlaceholderBenefitName(title)
      ? customBenefitNameToSlug(title)
      : null;
  })();

  /**
   * Every portal page now carries a **Disclosure** section in its own panel —
   * the Home panel, each benefit hub, and (via `PortalFooterSection`) News &
   * Events, My Benefits Team and Employee Resources. The footer's blue button
   * therefore always opens the current page's panel at `disclosure`, where the
   * full-width `PortalFooterDialog` opens itself; no cross-page navigation is
   * needed.
   */

  /**
   * Register this portal page as a comment surface.
   *
   * Called UNCONDITIONALLY: `useCommentSurface` is a no-op when no provider is mounted, so the flag,
   * the session and the viewport decide whether anything is listening rather than this component
   * guessing at it — which also keeps the hook order identical in both cases, the thing a
   * conditional call would break.
   *
   * The surface is addressed by the plan's SLUG, which is what the portal itself uses, and
   * `resolveCommentAccess` resolves slugs — so the same gate the dashboard uses answers here with no
   * extra lookup and no second rule.
   */
  const portalSurface = useMemo<CommentSurfaceInput | null>(() => {
    const surface = portalCommentsSurface({
      pathname: pathname ?? "",
      planSlug: clientId,
      customHubSlug,
    });
    return surface
      ? { clientId, targetType: surface.targetType, category: surface.category }
      : null;
  }, [pathname, clientId, customHubSlug]);

  useCommentSurface(portalSurface);

  useEffect(() => {
    const prev = sessionStorage.getItem("previousPage");
    setPreviousPage(false);

    if (prev) {
      setPreviousPage(true);
      sessionStorage.removeItem("previousPage");
    }
  }, []);

  // Portal pages are always light-branded — they must NOT respond to the
  // dashboard's dark-mode preference. The dashboard sets a global `.dark`
  // class on <html> via next-themes, which activates every `dark:` utility in
  // portal components. While a portal route is mounted, remove `.dark` so the
  // whole portal stays light; restore it when leaving so the advisor's
  // dashboard dark-mode setting is preserved.
  useEffect(() => {
    const root = document.documentElement;
    const hadDark = root.classList.contains("dark");
    const prevColorScheme = root.style.colorScheme;

    /**
     * Overlays with their OWN theme prop (the toaster) cannot read the class we
     * strip below, so tell them the surface is light for as long as this portal
     * is mounted.
     */
    const releaseLightHold = holdPortalLightSurface();

    const enforceLight = () => {
      if (root.classList.contains("dark")) root.classList.remove("dark");
      if (root.style.colorScheme !== "light") {
        root.style.colorScheme = "light";
      }
    };

    enforceLight();

    /**
     * next-themes re-applies the stored class when it mounts (and on every theme
     * change), which lands AFTER this effect and left the portal's own tooling —
     * the floating Edit / Comments buttons, which sit outside `.portal-root` and
     * so were not covered by its light-theme overrides — rendering in dark mode.
     * Keep the class off for as long as the portal is mounted.
     */
    const observer = new MutationObserver(enforceLight);
    observer.observe(root, {
      attributes: true,
      attributeFilter: ["class", "style"],
    });

    return () => {
      observer.disconnect();
      releaseLightHold();
      root.classList.toggle("dark", hadDark);
      root.style.colorScheme = prevColorScheme;
    };
  }, []);

  const onClick = () => {
    window.location.href = `/edit-client/${clientId}`;
  };

  // Determine current category from pathname
  const getCurrentCategory = () => {
    if (pathname?.includes("/retirement")) return "Retirement Plan";
    if (pathname?.includes("/health-insurance"))
      return "Group Health / Dental / Vision";
    if (pathname?.includes("/life-insurance")) return "Group Life / Disability";
    if (pathname?.includes("/wellness-programs")) return "Wellness Programs";
    // The Custom benefit's own name-slug segment addresses the same page.
    if (customHubSlug && pathname?.includes(`/${customHubSlug}`)) {
      return "Wellness Programs";
    }
    return "Benefits Hub / Client Website"; // Default to hub for main page or other plan pages
  };

  // Map a portal page label → canonical per-category disclaimer key
  const getCurrentCategoryKey = () => {
    const category = getCurrentCategory();
    if (category === "Retirement Plan") return "Retirement";
    if (category === "Group Health / Dental / Vision") return "Group Health";
    if (category === "Group Life / Disability") return "Group Life";
    if (category === "Wellness Programs") return "Other";
    return null; // Benefits Hub main page is not a per-category disclaimer
  };

  // Parse and filter disclaimers based on priority
  const getDisclosuresText = () => {
    // Note: clientData might not have 'branding' sub-object in this context
    const orgName =
      (clientData as any)?.branding?.organizationName ||
      session?.user?.organizationName ||
      clientData?.companyName ||
      "[Organization Name]";
    const compName = clientData?.companyName || "[Company Name]";

    // Universal disclaimer text with placeholders resolved. Only the Benefits Hub
    // pages (Retirement, Group Health, Group Life, Other) include a [Company Name];
    // the Landing Page, News and Events, etc. use the organization name only.
    const isCategoryHub = !!getCurrentCategoryKey();
    const universalText = resolveDefaultDisclosuresText(
      orgName,
      compName,
      isCategoryHub,
    );

    if (!clientData?.disclaimers) {
      // No client disclaimers → fall back to the advisor's profile disclaimer,
      // then to the universal text.
      const advisorFallback = (clientData as any)?.advisorDisclaimer;
      if (advisorFallback) {
        const resolved = isCategoryHub
          ? advisorFallback
              .replace(/\[Organization Name\]/g, orgName)
              .replace(/\[Company Name\]/g, compName)
          : resolveOrgOnlyDisclaimerText(advisorFallback, orgName);
        return resolved
          .replace(/\\n/g, "\n")
          .replace(/\r\n/g, "\n")
          .replace(/\r/g, "\n");
      }
      return universalText;
    }

    let disclaimersArray: any[] = [];
    let savedDisclosuresText: string | null = null;
    let useDefaultDisclosures = false;
    let byCategory: Record<string, any> | null = null;

    try {
      const parsed =
        typeof clientData.disclaimers === "string"
          ? JSON.parse(clientData.disclaimers)
          : clientData.disclaimers;

      if (parsed && typeof parsed === "object") {
        disclaimersArray = Array.isArray(parsed.disclaimers)
          ? parsed.disclaimers
          : [];
        savedDisclosuresText = parsed.disclosuresText || null;
        useDefaultDisclosures = !!parsed.useDefaultDisclosures;
        byCategory =
          parsed.byCategory && typeof parsed.byCategory === "object"
            ? parsed.byCategory
            : null;
      }
    } catch (e) {
      console.warn("Failed to parse disclaimers:", e);
      // Fallback to treating as string if it's not JSON
      if (typeof clientData.disclaimers === "string") {
        return clientData.disclaimers;
      }
      return universalText;
    }

    const currentCategory = getCurrentCategory();
    const currentCategoryKey = getCurrentCategoryKey();

    // 0. Per-category disclaimer (byCategory) — highest priority on category pages.
    // Each benefit category (Retirement, Group Health, Group Life, Other) can have
    // its own disclaimer configured in the Create Benefit Flow (BenefitsStep5),
    // mapped to that category's portal hub page:
    //   Retirement   → /retirement
    //   Group Health → /health-insurance
    //   Group Life   → /life-insurance
    //   Other        → /wellness-programs
    const perCategoryDisclaimer = currentCategoryKey
      ? byCategory?.[currentCategoryKey]
      : null;
    if (perCategoryDisclaimer?.text) {
      // Normalize any literal backslash-n / Windows line endings defensively
      // so newlines always render in the footer even if the text arrived
      // double-encoded, and resolve any leftover placeholders so a stored
      // [Organization Name] / [Company Name] never renders literally.
      return perCategoryDisclaimer.text
        .replace(/\\n/g, "\n")
        .replace(/\r\n/g, "\n")
        .replace(/\r/g, "\n")
        .replace(/\[Organization Name\]/g, orgName)
        .replace(/\[Company Name\]/g, compName);
    }

    // ── Home Page footer disclaimer (created in Step 5a) ──
    // On the Benefits Hub main page (no category selected) the footer must use
    // the dedicated "Home Page" footer disclaimer. Prefer a disclaimer whose
    // location is "Home Page" or "Global" (or one marked apply-all), and
    // resolve [Organization Name] / [Company Name] so the placeholder never
    // renders literally.
    if (!currentCategoryKey) {
      const homePageDisclaimers = disclaimersArray.filter(
        (d: any) =>
          d?.text &&
          (d.locations?.includes("Home Page") ||
            d.locations?.includes("Global") ||
            d.apply_all_benefits_categories === true),
      );
      if (homePageDisclaimers.length > 0) {
        const homeText = homePageDisclaimers[0].text;
        return homeText
          .replace(/\\n/g, "\n")
          .replace(/\r\n/g, "\n")
          .replace(/\r/g, "\n")
          .replace(/\[Organization Name\]/g, orgName)
          .replace(/\[Company Name\]/g, compName);
      }
    }

    // The footer disclosures come from the advisor's profile (User.disclaimer)
    // when available. This is resolved server-side in GET /api/clients/[id] and
    // attached as advisorDisclaimer, so it works for both the logged-in dashboard
    // flow and the public portal. On the Benefits Hub main page (no
    // per-category disclaimer) and as a fallback for category pages without a
    // per-category disclaimer, the advisor's disclosures remain the source.
    const advisorDisclaimer = (clientData as any)?.advisorDisclaimer;
    if (advisorDisclaimer) {
      // Resolve any leftover placeholders (hub pages include the company name;
      // the Landing Page / News and Events use the organization name only) and
      // normalize newlines defensively.
      const resolved = isCategoryHub
        ? advisorDisclaimer
            .replace(/\[Organization Name\]/g, orgName)
            .replace(/\[Company Name\]/g, compName)
        : resolveOrgOnlyDisclaimerText(advisorDisclaimer, orgName);
      return resolved
        .replace(/\\n/g, "\n")
        .replace(/\r\n/g, "\n")
        .replace(/\r/g, "\n");
    }

    // 1. Category-specific disclaimers (apply_all = false, matches category)
    // Note: If user selected "Benefits Hub" and apply_all = false, it only shows on the Hub main page ("benefits_hub").
    const categorySpecific = disclaimersArray.filter(
      (d: any) =>
        !d.apply_all_benefits_categories &&
        (d.locations?.includes(currentCategory) ||
          d.locations?.includes("global") ||
          (!currentCategory && d.locations?.includes("Home Page"))),
    );

    // 2. All-categories disclaimers (apply_all = true)
    // These appear across all categories regardless of the specific category selected in locations,
    // as long as they are targeted at the Hub/Portal components.
    const allCategories = disclaimersArray.filter(
      (d: any) => d.apply_all_benefits_categories === true,
    );

    // Resolve any leftover [Organization Name] / [Company Name] placeholders in
    // a disclaimer text so a stored template never renders literally.
    const resolvePlaceholders = (t: string): string =>
      t
        .replace(/\\n/g, "\n")
        .replace(/\r\n/g, "\n")
        .replace(/\r/g, "\n")
        .replace(/\[Organization Name\]/g, orgName)
        .replace(/\[Company Name\]/g, compName);

    // Combine following priority: Per-category > Category-specific > All-categories > Universal
    // (We include universal if useDefaultDisclosures is true OR if it's the final fallback)
    const prioritizedTexts = [
      ...(perCategoryDisclaimer?.text
        ? [resolvePlaceholders(perCategoryDisclaimer.text)]
        : []),
      ...categorySpecific.map((d) => resolvePlaceholders(d.text)),
      ...allCategories.map((d) => resolvePlaceholders(d.text)),
    ];

    // Add universal disclaimer if enabled or as final priority
    if (useDefaultDisclosures || prioritizedTexts.length === 0) {
      prioritizedTexts.push(universalText);
    } else if (savedDisclosuresText && disclaimersArray.length === 0) {
      // Legacy support for single string
      return savedDisclosuresText;
    }

    if (prioritizedTexts.length > 0) {
      // Remove exactly duplicate texts (case-insensitive trim) and join
      const uniqueTexts = Array.from(
        new Set(prioritizedTexts.map((t) => t?.trim()).filter(Boolean)),
      );
      return uniqueTexts.join("\n\n");
    }

    return universalText;
  };

  // ── Countdown logic for countdown-type banners ──
  const bannerData = banner?.data ?? {};
  const noticeType = bannerData.noticeType as string | undefined;
  const countdownTarget = bannerData.countdownTarget as string | undefined;
  const ctaText = banner?.ctaText || (bannerData.ctaText as string | undefined);
  // Absolute for the new tab, but a `mailto:`/`tel:`/same-site CTA is kept as-is
  // (see lib/portal-banner.ts).
  const portalCtaUrl = normalizePortalCtaUrl(
    bannerData.portalCtaUrl as string | undefined,
  );
  /**
   * The CTA button's OWN colour, as chosen in the Portal Notice editor (`buttonColor`).
   *
   * It was being ignored here: the button was hard-coded to a translucent black pill,
   * so the advisor's pick showed in the editor's preview and then vanished in the
   * portal. The label colour comes from the fill rather than from the banner's white
   * text — a plan's secondary colour is often light, and white on it is unreadable.
   *
   * A notice saved before that control existed carries no colour, and keeps the
   * translucent pill — it reads on any banner background.
   */
  const ctaButtonColor = String(bannerData.buttonColor ?? "").trim();
  const ctaButtonStyle: React.CSSProperties = ctaButtonColor
    ? { background: ctaButtonColor, color: onBrandTextColor(ctaButtonColor) }
    : { background: "rgba(0,0,0,0.25)", color: "#ffffff" };

  const [countdown, setCountdown] = useState({
    d: 0,
    h: 0,
    m: 0,
    s: 0,
    expired: false,
  });
  useEffect(() => {
    if (noticeType !== "countdown" || !countdownTarget) return;
    const target = new Date(countdownTarget).getTime();
    if (isNaN(target)) return;
    const tick = () => {
      const parts = getPortalCountdown(countdownTarget);
      if (!parts) return;
      setCountdown({
        d: parts.days,
        h: parts.hours,
        m: parts.minutes,
        s: parts.seconds,
        expired: parts.expired,
      });
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [noticeType, countdownTarget]);

  const pad = (n: number) => n.toString().padStart(2, "0");

  const showBanner = banner && !bannerDismissed;

  const disclosuresText = getDisclosuresText();

  // ── Measure fixed header+banner height so main content stays below it ──
  useEffect(() => {
    if (fixedHeaderRef.current) {
      setFixedHeaderHeight(fixedHeaderRef.current.offsetHeight);
    }
    const onResize = () => {
      if (fixedHeaderRef.current) {
        setFixedHeaderHeight(fixedHeaderRef.current.offsetHeight);
      }
    };
    window.addEventListener("resize", onResize);
    // Re-measure after a small delay to account for font/image loading
    const timer = setTimeout(onResize, 300);
    return () => {
      window.removeEventListener("resize", onResize);
      clearTimeout(timer);
    };
  }, [showBanner]);

  return (
    <div
      className="min-h-screen bg-white portal-root"
      style={{
        // Fonts + the theme's corner treatment. `--portal-radius` re-shapes
        // every `rounded-*` utility inside the portal (see tailwind.config.js).
        ...(getPortalThemeCssVars(
          typographyTheme,
        ) as unknown as React.CSSProperties),
        // UI chrome (nav, buttons, labels, inputs) always uses Outfit in the
        // portal; headline/body text overrides this via the font utilities.
        fontFamily: "var(--font-ui)",
      }}
    >
      {/* `right` rather than `w-full`: with a rail open, `left-0 right-<inset>` is what shortens the
          header to the rail's edge. With no rail the variable is 0px, which is the full width
          `w-full` used to give. A scaled replica draws the header at the replica's scale instead —
          see the `previewScaled` branch below. */}
      <div
        ref={fixedHeaderRef}
        // Marks the fixed chrome (banner + header) for the landing page's Ask bar,
        // which lifts itself below this height when the field takes focus.
        data-portal-header=""
        className="fixed left-0 z-50"
        style={
          previewScaled
            ? {
                // Drawn as part of the replica's picture, but outside its
                // transform: same scale, same left edge (past the editor panel),
                // same laid-out width, so it lines up with the scaled page
                // exactly — and stays genuinely fixed while scrolling.
                top: 0,
                left: replica.leftInsetPx,
                width: replica.pageWidthPx
                  ? `${replica.pageWidthPx}px`
                  : "100vw",
                transform: `scale(${previewScale})`,
                transformOrigin: "top left",
              }
            : {
                top: 0,
                right:
                  "max(var(--comments-inset, 0px), var(--messages-inset, 0px))",
              }
        }
      >
        {/* Published Top Banner — rendered above the header */}
        {showBanner && (
          <div
            // A taller bar on a phone: more vertical room, a larger headline, a
            // bigger CTA and a proper tap target for the close button.
            className="relative w-full flex items-center justify-between gap-2.5 px-4 py-3 text-white shadow-sm sm:gap-2 sm:px-4 sm:py-2.5 sm:justify-center"
            style={{ background: banner.bgColor || "#23919c" }}
          >
            {/* PHONE: two columns — this is the LEFT one, holding the headline
                with the countdown directly UNDERNEATH it, so the clock never has
                to share a line with the CTA (that overlap was the bug).
                DESKTOP: the same pair on one centred line, exactly as before. */}
            <div className="flex min-w-0 flex-1 flex-col items-start gap-1 sm:flex-row sm:flex-1 sm:items-center sm:justify-center sm:gap-4 sm:text-center">
              {/* Two lines on a phone: a banner headline reads at ~35 characters
                  per line in this column, so a single clamped line threw away half
                  of a 70-character headline. Desktop keeps one line. */}
              <span className="max-w-full line-clamp-2 text-[13px] font-medium leading-snug sm:line-clamp-1 sm:text-sm sm:font-medium">
                {banner.headline ||
                  (noticeType === "countdown" && countdownTarget
                    ? "Countdown"
                    : "Announcement")}
              </span>
              {noticeType === "countdown" &&
                countdownTarget &&
                (countdown.expired ? (
                  <span className="text-xs font-bold leading-none whitespace-nowrap sm:text-base">
                    Expired
                  </span>
                ) : (
                  <div className="flex items-center gap-1 text-[11px] font-bold tabular-nums tracking-wider whitespace-nowrap sm:gap-2 sm:text-base">
                    {countdown.d > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-black/25 px-1.5 py-1 sm:gap-1 sm:px-2 sm:py-1">
                        <span>{countdown.d}</span>
                        <span className="text-[10px] opacity-80 sm:text-sm">
                          d
                        </span>
                      </span>
                    )}
                    <span className="inline-flex items-center rounded-md bg-black/25 px-1.5 py-1 sm:px-2 sm:py-1">
                      {pad(countdown.h)}
                    </span>
                    <span className="text-[11px] opacity-50 sm:text-lg sm:-mx-0.5">
                      :
                    </span>
                    <span className="inline-flex items-center rounded-md bg-black/25 px-1.5 py-1 sm:px-2 sm:py-1">
                      {pad(countdown.m)}
                    </span>
                    <span className="text-[11px] opacity-50 sm:text-lg sm:-mx-0.5">
                      :
                    </span>
                    <span className="inline-flex items-center rounded-md bg-black/25 px-1.5 py-1 sm:px-2 sm:py-1">
                      {pad(countdown.s)}
                    </span>
                  </div>
                ))}
            </div>
            {/* PHONE: the RIGHT column of the two — the CTA and its dismiss,
                side by side, aligned to the bar's right edge and free of the
                countdown now that the clock lives in the left column.
                DESKTOP: pinned to the right of the bar, as before. */}
            <div className="flex shrink-0 items-center gap-1.5 sm:absolute sm:right-4 sm:top-1/2 sm:-translate-y-1/2 sm:gap-2">
              {ctaText && (
                <>
                  {portalCtaUrl ? (
                    <a
                      href={portalCtaUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex max-w-[45vw] items-center truncate rounded-lg px-3 py-1.5 text-[11px] font-semibold shadow-sm hover:opacity-90 transition-opacity sm:max-w-none sm:px-4 sm:py-1.5 sm:text-xs"
                      style={ctaButtonStyle}
                    >
                      {ctaText}
                    </a>
                  ) : (
                    <span
                      className="inline-flex max-w-[45vw] items-center truncate rounded-lg px-3 py-1.5 text-[11px] font-semibold shadow-sm sm:max-w-none sm:px-4 sm:py-1.5 sm:text-xs"
                      style={ctaButtonStyle}
                    >
                      {ctaText}
                    </span>
                  )}
                </>
              )}
              <button
                type="button"
                onClick={dismissBanner}
                className="rounded-full p-1.5 transition-colors hover:bg-white/20 sm:p-1"
                aria-label="Dismiss banner"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-5 w-5"
                  aria-hidden="true"
                >
                  <path d="M18 6 6 18" />
                  <path d="m6 6 12 12" />
                </svg>
              </button>
            </div>
          </div>
        )}
        {previousPage && (
          <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50">
            <Button
              onClick={() => (window.location.href = `/dashboard`)}
              className="px-10 mr-3 py-4 text-lg bg-[#1F3A60] text-white font-semibold rounded-full shadow-xl hover:bg-[#2c4b80] hover:scale-105 transition-all duration-200"
            >
              ← Go back to dashboard
            </Button>

            <Button
              onClick={onClick}
              className="px-10 py-4 text-lg bg-[#1F3A60] text-white font-semibold rounded-full shadow-xl hover:bg-[#2c4b80] hover:scale-105 transition-all duration-200"
            >
              ← Go back to editing
            </Button>
          </div>
        )}
        <PortalHeader
          companyData={{
            companyLogo: clientData?.companyLogo,
          }}
          brandColor={brandColor}
          secondaryColor={secondaryColor}
          clientId={clientId}
          categoryPortalVisibility={
            (clientData as any)?.categoryPortalVisibility
          }
          // Which hubs this plan actually has, and whether each is published — the
          // header hides the link for a category with no Benefit row.
          benefitHubs={(clientData as any)?.benefitHubs}
          // TF-6: Employee Resources has no Benefit row, so it cannot come from
          // `benefitHubs`. The plan's own flag is the only answer, and this is the
          // header the portal actually renders (the landing page passes hideHeader).
          employeeResourcesEnabled={
            (clientData as any)?.employeeResourcesEnabled === true
          }
          // Section 1 of the editing panel: Login, a booking button, or none. The
          // whole `employeePortalPreview` blob already ships in the portal payload,
          // so no extra fetch is needed; the header normalizes it (absent ⇒ Login).
          headerCta={(clientData as any)?.employeePortalPreview?.headerCta}
          // The plan's typography theme, so the header's own buttons and links
          // follow its corner treatment — including while the editing panel
          // changes it.
          typographyTheme={typographyTheme}
        />
      </div>

      {/* The page and its footer ARE the replica; the header above is chrome
          pinned to the viewport. Keeping the header outside this transform is
          what lets it stay genuinely fixed while the page scrolls. */}
      <PortalCommentsZoom>
        <div
          style={
            {
              "--brand-color": brandColor,
              "--secondary-color": secondaryColor,
              paddingTop: fixedHeaderHeight || undefined,
              // Reserve the rail's column while it is open. Inside the replica
              // the zoom resets this to 0px — the scale already leaves the
              // column clear — so this only ever applies to the flat portal.
              paddingRight:
                "max(var(--comments-inset, 0px), var(--messages-inset, 0px))",
            } as React.CSSProperties
          }
        >
          <AnimatePresence mode="wait">{children}</AnimatePresence>
        </div>

        {/* The footer carries the portal-wide (or this hub's) disclosure, so it is
            a region the advisor edits — the blue button takes them straight to the
            Disclosure section of whichever panel this page opens. It renders
            nothing for a participant. */}
        <div id={PORTAL_FOOTER_ID} className="relative">
          <Footer
            brandColor={footerBgColor}
            disclosuresText={disclosuresText}
            organizationName={organizationName}
            companyName={clientData?.companyName || ""}
            // The legal pages are plan-scoped: the footer on every portal page
            // points at THIS plan's copy of each document.
            privacyHref={portalLegalHref(clientId, "privacy")}
            termsHref={portalLegalHref(clientId, "terms")}
          />
          <PortalSectionEditButton
            sectionId={PORTAL_SECTION_IDS.disclosure}
            label="Edit footer"
            className="right-4 top-4"
          />
        </div>
      </PortalCommentsZoom>

      {/* The published pop-up — a viewport-centred dialog, so it is CHROME, not
          part of the replica. Left inside the zoom it inherited the replica's
          transform: `fixed inset-0` resolved against the replica's box and the
          card was drawn at the replica's scale, so with the Editing Panel or the
          Comments rail open it appeared tiny and off to one side. Same reason the
          header is drawn outside the transform.

          Omitted when framed: a dashboard preview is a WORKING surface, and a
          modal the advisor once published would cover the page they came to edit
          (and fight the Editing Panel for the screen). The pop-up belongs to the
          participant's visit, not to the preview — see `useIsFramed`. */}
      {!isFramed && (
        <PortalPopUpOverlay
          clientId={clientId}
          companyName={clientData?.companyName}
          companyLogo={clientData?.companyLogo}
          // Extra paths that count as "benefits" pages for pop-up targeting, so a
          // pop-up scoped to the benefit hubs still shows on the Custom benefit page.
          benefitPagePaths={customHubSlug ? [`/${customHubSlug}`] : []}
        />
      )}
    </div>
  );
}

export default function ClientViewLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  /**
   * A shared flyer is a PUBLIC marketing asset, not a portal page.
   *
   * `/…/flyers/{id}` is the link a meeting email hands to an employee, so it must
   * render the flyer and nothing else: no portal header, footer, install prompt or
   * chatbot. More importantly, it must not be gated by the portal bootstrap —
   * `ClientPortalProvider` replaces its children with "The client portal you are
   * looking for does not exist…" whenever the plan read fails, which is what a
   * recipient saw instead of the flyer. The page resolves its own plan server-side,
   * so skipping the provider here costs it nothing.
   *
   * The check lives in this thin wrapper (one hook, always called) rather than
   * inside the provider subtree, so the hook order never changes for a mounted
   * layout when the visitor navigates between a flyer and the portal.
   */
  const params = useParams<{ flyerId?: string }>();
  if (params?.flyerId) return <>{children}</>;

  return <ClientViewLayoutChrome>{children}</ClientViewLayoutChrome>;
}

function ClientViewLayoutChrome({ children }: { children: React.ReactNode }) {
  // Inside another page's frame (the dashboard's Employee Resources preview) the host
  // toolbar owns the floating controls, so the "Ask a question" pill stays out of the
  // replica. A portal in its own tab is never framed, so nothing changes there.
  const isFramed = useIsFramed();

  return (
    <ClientPortalProvider>
      {/* Arm the Comments rail. The provider renders its children untouched unless the link asked
          for the rail AND the visitor is a signed-in advisor on a desktop — so a participant, and
          anyone opening a plain portal link, gets exactly the portal that existed before this.
          Inside it, `ClientViewLayoutContent` draws the page as a scaled replica while the rail is
          open, so it reads as the participant's screen rather than reflowing into the remaining
          column. Both are no-ops when the rail is not armed. */}
      <PortalCommentsRail>
        <ClientViewLayoutContent>{children}</ClientViewLayoutContent>
      </PortalCommentsRail>
      {/* Outside the zoom wrapper and outside the rail: the install prompt is chrome of its own,
          so the Comments preview must neither scale it nor scroll it away. It arms itself from
          browser APIs and hides on its own when dismissed or already installed. */}
      <PortalInstallApp />
      {/* The floating "Ask a question" action replaces the old header button. Sits
          outside the zoom wrapper for the same reason as the install prompt: it is
          portal chrome, not page content, and must stay full size and pinned to the
          viewport corner. Reads the plan's colours from the portal context.
          Omitted when framed — see `useIsFramed`. */}
      {!isFramed && <PortalChatbot />}
    </ClientPortalProvider>
  );
}
