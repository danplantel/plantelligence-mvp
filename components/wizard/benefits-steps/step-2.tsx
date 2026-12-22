"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { createPortal } from "react-dom";
import { BenefitPortalPreview } from "./benefit-portal-preview";
import { BenefitsEditorPanel } from "./benefits-editor-panel";
import { useBenefitsEditorState } from "./hooks/use-benefits-editor-state";
import { useBenefitsLenisScroll } from "./hooks/use-benefits-lenis-scroll";
import { useBenefitsWizardStore } from "@/lib/benefits-wizard-store";
import {
  beginBenefitsSave,
  failBenefitsSave,
  finishBenefitsSave,
} from "@/lib/benefits-save-status";
import {
  BenefitsActionError,
  benefitsActionErrorFromResponse,
  describeBenefitsActionError,
} from "@/lib/benefits-errors";
import {
    applyTypographyToElement,
    getPortalShapeCssVars,
} from "@/lib/typography-themes";
import { fetchClientOnce } from "@/lib/fetch-client";
import {
    WIZARD_HEADER_HEIGHT_CLASS,
    WIZARD_HEADER_HEIGHT_PX,
} from "@/lib/app-header-height";
import { usePreviewEditorLayout } from "@/lib/preview-editor-layout";
import {
    PREVIEW_SAFE_AREA_BOTTOM,
    PREVIEW_SAFE_AREA_TOP,
} from "@/lib/preview-safe-areas";
import { PortalHeader } from "@/components/pages/client-portal/sections/portal-header";
import { Smartphone, Monitor } from "lucide-react";

/** Native preview widths for each mode */
const DESKTOP_WIDTH = 1400;
/** Height of the fixed app header on wizard pages (h-[72px] with stepper) */
const HEADER_HEIGHT = WIZARD_HEADER_HEIGHT_PX;
/** Estimated height of the fixed bottom navigation bar from BenefitsWizard */
const BOTTOM_NAV_HEIGHT = 72;
/** Mobile preview aspect ratio (18:9 phone) */
const MOBILE_ASPECT_RATIO = 18 / 9;
/** Mobile preview width in px */
const MOBILE_WIDTH = 200;
/** Reference mobile viewport width — content renders at 390 px and scales down */
const REFERENCE_MOBILE_WIDTH = 390;

type PreviewMode = "desktop" | "mobile";

/**
 * Renders children into an iframe so that CSS viewport-based media queries
 * (Tailwind sm:, md:, lg:, etc.) evaluate against the iframe's actual width
 * rather than the parent browser window.
 *
 * Exported so the Edit Benefit Preview tab
 * ([`EditBenefitPreviewSection`](components/pages/benefits/edit-benefit-preview-section.tsx))
 * renders its mobile preview exactly like this step does.
 */
export function MobilePreviewFrame({
    children,
    width,
    themeKey,
}: {
    children: React.ReactNode;
    width: number;
    /** Changing this re-syncs the iframe's root CSS variables (typography theme). */
    themeKey?: string | null;
}) {
    const iframeRef = useRef<HTMLIFrameElement>(null);
    const [mountNode, setMountNode] = useState<HTMLElement | null>(null);

    const scale = width / REFERENCE_MOBILE_WIDTH;
    const innerHeight = Math.round((width * MOBILE_ASPECT_RATIO) / scale);

    useEffect(() => {
        const iframe = iframeRef.current;
        if (!iframe) return;
        const doc = iframe.contentDocument;
        if (!doc) return;

        doc.open();
        doc.write(
            '<!DOCTYPE html><html style="overflow:hidden"><head>' +
            '<meta name="viewport" content="width=' + REFERENCE_MOBILE_WIDTH + ', initial-scale=1">' +
            '</head><body style="overflow:hidden; width:100%; height:100%; margin:0"></body></html>',
        );
        doc.close();

        const parentStyles = Array.from(
            document.querySelectorAll("style, link[rel=stylesheet]"),
        ) as (HTMLStyleElement | HTMLLinkElement)[];
        parentStyles.forEach((el) => {
            const clone = el.cloneNode(true) as HTMLElement;
            doc.head.appendChild(clone);
        });

        document.body.classList.forEach((cls) => { doc.body.classList.add(cls); });

        const rootStyles = getComputedStyle(document.documentElement);
        const vars = Array.from(document.documentElement.style).filter((k) => k.startsWith("--"));
        vars.forEach((k) => { doc.documentElement.style.setProperty(k, rootStyles.getPropertyValue(k)); });

        setMountNode(doc.body);
        return () => { setMountNode(null); };
    }, [width]);

    // Re-sync the root CSS variables (typography theme) into the iframe whenever
    // the theme changes, so the mobile preview updates live without a remount.
    // The corner radius is set explicitly: it lives on the preview containers,
    // never on the parent <html>, precisely so it cannot reshape the dashboard.
    useEffect(() => {
        const doc = iframeRef.current?.contentDocument;
        if (!doc) return;
        const rootStyles = getComputedStyle(document.documentElement);
        Array.from(document.documentElement.style)
            .filter((k) => k.startsWith("--"))
            .forEach((k) =>
                doc.documentElement.style.setProperty(k, rootStyles.getPropertyValue(k)),
            );
        const shape = getPortalShapeCssVars(themeKey);
        (Object.entries(shape) as [string, string][]).forEach(([key, value]) => {
            doc.documentElement.style.setProperty(key, value);
        });
    }, [themeKey]);

    const height = Math.round(width * MOBILE_ASPECT_RATIO);

    return (
        <iframe
            ref={iframeRef}
            title="Mobile Preview"
            style={{
                width: `${width}px`,
                height: `${height}px`,
                border: "none",
                background: "white",
                flexShrink: 0,
            }}
        >
            {mountNode &&
                createPortal(
                    /* The scrolling page, then the home-indicator strip. The strip
                     * sits outside the scroll container, so the page's final row
                     * stops above the bottom curve. The top safe area is NOT drawn
                     * here: it belongs to the host's sticky header block, so the
                     * notch's band and the chrome are one opaque surface and nothing
                     * can slide through the seam between them. The screen keeps its
                     * own rounded clip too, so the page is cut by a phone-shaped
                     * screen rather than by the outer bezel. */
                    <div
                        style={{
                            width: `${REFERENCE_MOBILE_WIDTH}px`,
                            height: `${innerHeight}px`,
                            transform: `scale(${scale})`,
                            transformOrigin: "top left",
                            display: "flex",
                            flexDirection: "column",
                            overflow: "hidden",
                            background: "white",
                        }}
                    >
                        <div
                            className="[&::-webkit-scrollbar]:hidden"
                            style={{
                                flex: "1 1 auto",
                                minHeight: 0,
                                overflowY: "auto",
                                overflowX: "hidden",
                                scrollbarWidth: "none",
                                msOverflowStyle: "none",
                            }}
                        >
                            {children}
                        </div>
                        <div
                            aria-hidden
                            style={{ height: PREVIEW_SAFE_AREA_BOTTOM, flexShrink: 0 }}
                        />
                    </div>,
                    mountNode,
                )}
        </iframe>
    );
}

export function BenefitsStep2() {
    const editorState = useBenefitsEditorState();
    // Disable main Lenis smooth scroll — the preview uses native scrolling,
    // and the page scroll is locked. Lenis would intercept wheel events and
    // prevent them from reaching the preview container.
    const { editorScrollContainerRef, scrollEditorTo } = useBenefitsLenisScroll(editorState.isEditorOpen, true);
    const { currentStep, stepData } = useBenefitsWizardStore();
    const step1Data = stepData.step1;

    // ── Portal typography theme ──
    // Applied to the document root while Step 2 is mounted so both the desktop
    // preview (inherited CSS variables) and the mobile preview iframe (which
    // copies root custom properties) reflect the selected theme live.
    useEffect(() => {
        return applyTypographyToElement(
            typeof document !== "undefined" ? document.documentElement : null,
            step1Data?.typographyTheme,
        );
    }, [step1Data?.typographyTheme]);
    const barRef = useRef<HTMLDivElement>(null);
    const [barHeight, setBarHeight] = useState(52);

    // ── Preview mode & scaling state ──
    const [previewMode, setPreviewMode] = useState<PreviewMode>("desktop");

    const previewContentRef = useRef<HTMLDivElement>(null);
    const [scale, setScale] = useState(1);
    // The layout width the portal is rendered at before `scale` is applied — see `updateScale`.
    // It is the 1400px desktop reference, or the container's own width when there is more room
    // than that.
    const [referenceWidth, setReferenceWidth] = useState(DESKTOP_WIDTH);
    const [scaledHeight, setScaledHeight] = useState<number | undefined>(undefined);

    // Refs for the scrollable preview area and its container
    const scrollableRef = useRef<HTMLDivElement>(null);

    // Auto-open the editing panel when Step 2 mounts — this is the step the
    // advisor actually edits on, so arriving here should show the panel already
    // open (matching the Create Plan wizard's Step 2).
    //
    // NOTE: this must not depend on state it also mutates. The previous version
    // guarded on `editorInitialized` and listed `editorState` as a dependency, so
    // setting the flag re-rendered the component, React ran the cleanup for the
    // re-run and cleared the timer that was meant to open the panel — and because
    // the wrapper renders off-screen until `isAnimating` is true, the panel never
    // appeared at all. An empty dependency list keeps the cleanup for unmount only.
    useEffect(() => {
        editorState.setIsEditorOpen(true);
        const timer = setTimeout(() => editorState.setIsEditorAnimating(true), 10);
        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Close editor immediately (no animation) when leaving Step 2
    const prevStepRef = useRef(currentStep);
    useEffect(() => {
        if (currentStep !== 2 && prevStepRef.current === 2) {
            // Immediately close editor — skip 200ms animation delay to prevent layout gap
            editorState.setIsEditorAnimating(false);
            editorState.setIsEditorOpen(false);

            // Dispatch event so BenefitsWizard knows to restore --sidebar-width
            window.dispatchEvent(
                new CustomEvent("step5EditorStateChange", {
                    detail: { isOpen: false },
                }),
            );
        }
        prevStepRef.current = currentStep;
    }, [currentStep, editorState.setIsEditorAnimating, editorState.setIsEditorOpen]);

    // Measure bar height (button bar only, excludes the header spacer)
    useEffect(() => {
        if (barRef.current) {
            setBarHeight(barRef.current.offsetHeight);
            const observer = new ResizeObserver(() => {
                if (barRef.current) setBarHeight(barRef.current.offsetHeight);
            });
            observer.observe(barRef.current);
            return () => observer.disconnect();
        }
    }, []);

    // ── Lock body scroll while on Step 2 ──
    useEffect(() => {
        const originalBodyOverflow = document.body.style.overflow;
        const originalHtmlOverflow = document.documentElement.style.overflow;
        document.body.style.overflow = "hidden";
        document.documentElement.style.overflow = "hidden";

        return () => {
            document.body.style.overflow = originalBodyOverflow;
            document.documentElement.style.overflow = originalHtmlOverflow;

            // Dispatch events so BenefitsWizard knows to restore --sidebar-width
            window.dispatchEvent(
                new CustomEvent("step5EditorStateChange", {
                    detail: { isOpen: false },
                }),
            );
            window.dispatchEvent(new CustomEvent("closeBenefitsEditor"));
        };
    }, []);

    // ── Scale calculation (desktop only — mobile uses iframe, no scaling) ──
    const updateScale = useCallback(() => {
        if (previewMode === "mobile") return;
        const content = previewContentRef.current;
        const scrollable = scrollableRef.current;
        if (!content || !scrollable) return;

        const availableWidth = scrollable.clientWidth;

        /**
         * The layout width the portal is rendered at, and the scale that makes that layout
         * span the container exactly.
         *
         * The two have to agree, and that agreement is what removes the gutters. Rendering the
         * content at the container's own width and *then* scaling it by
         * `availableWidth / DESKTOP_WIDTH` left the box `availableWidth² / 1400` wide, so every
         * container narrower than the 1400px reference showed background down both sides —
         * which is what happened whenever the Editing Panel was closed, since that is when the
         * container is widest.
         *
         * Rendering at the reference width and scaling by `availableWidth / referenceWidth`
         * fills the container in every case. Taking `max` for the reference also means a window
         * with more room than the reference renders 1:1 rather than being scaled *up*, so the
         * portal is never magnified past its true size.
         */
        const referenceWidth = Math.max(availableWidth, DESKTOP_WIDTH);
        setReferenceWidth(referenceWidth);

        const newScale = availableWidth / referenceWidth;
        setScale(newScale);

        const contentHeight = content.scrollHeight;
        setScaledHeight(contentHeight * newScale);
    }, [previewMode]);

    useEffect(() => {
        if (previewMode === "mobile") return;
        const raf = requestAnimationFrame(() => updateScale());
        return () => cancelAnimationFrame(raf);
    }, [updateScale, editorState.isEditorOpen, previewMode]);

    // Observe the scaled content div for size changes (e.g. images loading)
    // so scaledHeight stays in sync with actual content height.
    useEffect(() => {
        const content = previewContentRef.current;
        if (!content || previewMode === "mobile") return;
        const observer = new ResizeObserver(() => {
            updateScale();
        });
        observer.observe(content);
        return () => observer.disconnect();
    }, [updateScale, previewMode]);

    useEffect(() => {
        const scrollable = scrollableRef.current;
        if (!scrollable) return;

        const observer = new ResizeObserver(() => {
            if (previewMode !== "mobile") updateScale();
        });
        observer.observe(scrollable);
        return () => observer.disconnect();
    }, [updateScale, previewMode]);

    // Recalculate when preview mode changes (desktop only)
    useEffect(() => {
        if (previewMode !== "mobile") {
            const timer = setTimeout(() => updateScale(), 100);
            return () => clearTimeout(timer);
        }
    }, [previewMode, updateScale]);

    // When mobile mode activates, reset scaling states
    useEffect(() => {
        if (previewMode === "mobile") {
            setScale(1);
            setScaledHeight(undefined);
        }
    }, [previewMode]);

    const editorIsOpen = editorState.isEditorOpen || editorState.isEditorAnimating;

    /**
     * Reserve a column for the Editing Panel *beside* the sidebar, and ask the sidebar
     * to rail-collapse while it is open.
     *
     * The wizard widens `--sidebar-width` to 36rem for the steps whose panel is pinned
     * to the left edge (see `BenefitsWizard`). That moved everything else out of the
     * panel's way but left the panel itself painted over the nav, so the sidebar
     * disappeared for the whole step. This is the shared contract the Preview pages use
     * (see `lib/preview-editor-layout.ts`): `--editor-inset` carries the panel's width,
     * the Sidebar listens for the event and collapses to its icon rail so the nav stays
     * visible, and anything that must clear both is written as
     * `calc(var(--sidebar-width) + var(--editor-inset))`.
     *
     * That is also why `BenefitsWizard` skips its widening on this step: with both in
     * play the panel and the preview would each be pushed out by another 36rem.
     */
    usePreviewEditorLayout(editorIsOpen);

    // Total fixed vertical space: header + toggle button bar + bottom nav
    const totalFixedHeight = HEADER_HEIGHT + barHeight + BOTTOM_NAV_HEIGHT;

    // Resolve the plan/company logo for the portal header (the client's company
    // logo — NOT the benefit provider logo). The wizard store deliberately does
    // NOT persist selectedPlan (see benefits-wizard-store partialize), so a
    // reload that lands directly on Step 2 leaves the store without a logo.
    // Fetch the plan here (authoritative) and fall back to the store's
    // selectedPlan set during Step 1.
    //
    // The request is only needed on that reload path: `selectedPlan` is stripped
    // when the store is persisted (see `companyWebsite` below), so a full page load
    // genuinely has nothing. In the normal Step 1 -> Step 2 flow the store already
    // holds the row, and re-fetching it was a duplicate GET /api/clients/<id>.
    //
    // The fetched row is keyed to the plan it came from rather than cleared before
    // the request. Clearing it first blanked every plan-derived field — the company
    // logo most visibly — and popped it back in once the response arrived, on every
    // mount. Keying by planId still prevents a plan switch from showing the previous
    // plan's logo, because a mismatched entry is simply ignored.
    const [fetchedPlan, setFetchedPlan] = useState<{ planId: string; data: any } | null>(null);
    const planDetails =
        step1Data?.selectedPlan ??
        (fetchedPlan && fetchedPlan.planId === step1Data?.planId
            ? fetchedPlan.data
            : null);

    useEffect(() => {
        const planId = step1Data?.planId;
        if (!planId) return;
        // Step 1 already loaded this plan — nothing to fetch.
        if (step1Data.selectedPlan) return;
        // This plan's row is already in hand.
        if (fetchedPlan?.planId === planId) return;

        let cancelled = false;
        (async () => {
            try {
                // Shared single-flight cache (lib/fetch-client) — Step 1 has almost
                // always already read this row, so the reload path costs no request.
                const data = await fetchClientOnce(planId);
                if (cancelled || !data) return;
                setFetchedPlan({ planId, data });
            } catch {
                /* keep whatever the store already provides */
            }
        })();
        return () => { cancelled = true; };
    }, [step1Data?.planId, step1Data?.selectedPlan, fetchedPlan?.planId]);

    // Prefill the typography theme from the plan's saved value when this session
    // has none (e.g. resuming an existing plan to add another benefit), so the
    // theme shown here matches what the live portal already uses.
    useEffect(() => {
        const savedTheme = planDetails?.typographyTheme;
        if (!savedTheme) return;
        const store = useBenefitsWizardStore.getState();
        const latest = store.stepData.step1;
        if (!latest || latest.typographyTheme) return;
        store.saveStepData(1, { ...latest, typographyTheme: savedTheme });
    }, [planDetails?.typographyTheme]);

    // The welcome banner's chosen portrait is a PLAN-level setting (the banner is
    // the plan's), so seed it from the plan the same way the theme is seeded, and
    // write it back below when the advisor changes it here.
    useEffect(() => {
        const savedPortrait = (planDetails as any)?.heroPortraitImage;
        if (!savedPortrait) return;
        const store = useBenefitsWizardStore.getState();
        const latest = store.stepData.step1;
        if (!latest || latest.heroPortraitImage) return;
        store.saveStepData(1, { ...latest, heroPortraitImage: savedPortrait });
    }, [(planDetails as any)?.heroPortraitImage]);

    // Persist a change to that portrait straight onto the plan. The wizard's own
    // draft only carries it until Finish, and the banner renders from the Client
    // row on every live hub — so without this the advisor would not see their
    // image on the portal until the whole benefit was published.
    //
    // A freshly cropped portrait is a DATA URL: it is only meant to drive the
    // in-page preview, and Save Changes (`saveBenefit`) uploads it and writes the
    // key. PUT-ing it here would store the base64 itself in the Client row, so the
    // deferred values are skipped.
    useEffect(() => {
        const planId = step1Data?.planId;
        const portrait = String(step1Data?.heroPortraitImage || "");
        const savedOnPlan = String((planDetails as any)?.heroPortraitImage || "");
        if (!planId || portrait === savedOnPlan) return;
        if (portrait.startsWith("data:")) return;

        const timer = setTimeout(async () => {
            try {
                await fetch(`/api/clients/${planId}`, {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ heroPortraitImage: portrait }),
                });
            } catch (error) {
                console.error("Key contact image save error:", error);
            }
        }, 600);

        return () => clearTimeout(timer);
    }, [step1Data?.planId, step1Data?.heroPortraitImage, (planDetails as any)?.heroPortraitImage]);

    const resolveCompanyLogo = (p: any): string | undefined => {
        if (!p) return undefined;
        return typeof p.companyLogo === "object"
            ? (p.companyLogo as any)?.url
            : p.companyLogo || undefined;
    };
    const planCompanyLogo =
        resolveCompanyLogo(planDetails)
        || resolveCompanyLogo(step1Data?.selectedPlan)
        || undefined;

    // Plan/company name shown next to the benefit category badge in the editor
    // header. Prefer the freshly fetched plan (authoritative after a reload,
    // since the store's selectedPlan is stripped from persistence).
    const planCompanyName =
        ((planDetails?.companyName as string | undefined) || "").trim()
        || (((step1Data?.selectedPlan as any)?.companyName as string | undefined) || "").trim()
        || "";

    // Auto-save the "How Can We Help You Today?" cards (Section 4) to the Benefit
    // row so the live Benefits Hub pages reflect edits even before the wizard is
    // completed. (The Step 1 auto-save only runs while Step 1 is mounted, so Step
    // 2 needs its own. `updateOnly=1` keeps it from creating stray Benefit rows.)
    //
    // What was last sent — or first seen — so opening this step (or navigating
    // back to it) does not PUT a layout that has not changed and flash "Saving…".
    const helpCardsSavedRef = useRef<string | null>(null);
    useEffect(() => {
        const planId = step1Data?.planId;
        const categoryRaw = step1Data?.benefitCategory;
        const helpCards = step1Data?.helpCards;
        if (
            !planId ||
            !categoryRaw ||
            !Array.isArray(helpCards) ||
            helpCards.length === 0
        )
            return;

        const category =
            categoryRaw === "Custom"
                ? "Company / Plan Sponsor"
                : categoryRaw;
        // Only a CHANGED layout is an edit; the first sighting is the baseline.
        const cardsKey = JSON.stringify({ planId, category, helpCards });
        if (helpCardsSavedRef.current === null) {
            helpCardsSavedRef.current = cardsKey;
            return;
        }
        if (helpCardsSavedRef.current === cardsKey) return;

        const timer = setTimeout(async () => {
            helpCardsSavedRef.current = cardsKey;
            beginBenefitsSave();
            try {
                const response = await fetch(
                    `/api/clients/${planId}/benefits/${encodeURIComponent(category)}?updateOnly=1`,
                    {
                        method: "PUT",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ helpCards }),
                    },
                );
                if (!response.ok) {
                    const detail = await response
                        .json()
                        .then((value: any) => value?.error)
                        .catch(() => null);
                    throw benefitsActionErrorFromResponse({
                        status: response.status,
                        error: typeof detail === "string" ? detail : undefined,
                    });
                }
                finishBenefitsSave();
            } catch (error) {
                const copy =
                    error instanceof BenefitsActionError
                        ? { title: error.title, description: error.description }
                        : describeBenefitsActionError(error, {
                              title: "Your help cards weren’t saved",
                              description:
                                  "Your edits are still on screen. Check your connection, then try again.",
                          });
                failBenefitsSave(copy);
                console.error("Help cards auto-save error:", error);
            }
        }, 600);

        return () => clearTimeout(timer);
    }, [step1Data?.helpCards, step1Data?.planId, step1Data?.benefitCategory]);

    // ── Error Validation Scroll-to ──
    // The benefits page's Next handler flags the Step 2 required fields. Record
    // them (so the editor panel can render red borders) and open the editor on
    // the owning section + field so the panel scrolls straight to the control.
    const [errorFields, setErrorFields] = useState<string[]>([]);

    useEffect(() => {
        const handleValidationError = (raw: Event | string[]) => {
            const fields: string[] | undefined = Array.isArray(raw)
                ? raw
                : (raw as CustomEvent<{ fields?: string[] }>).detail?.fields;
            if (!fields || fields.length === 0) return;

            setErrorFields(fields);

            // Step 2 required fields, in document order, mapped to the editor
            // section + field id they live in.
            const step2Fields = [
                // Section 1's required fields lead the panel: the Login URL while
                // Login is selected, the booking link and button label while
                // Schedule a Call is selected.
                "headerCtaLoginUrl",
                "headerCtaScheduleUrl",
                "headerCtaScheduleLabel",
                "companyLogo",
                "brandImages.header",
                "benefitTitle",
                "shortDescription",
                "insuranceLoginUrl",
            ];
            const sectionForField: Record<string, string> = {
                headerCtaLoginUrl: "headerCta",
                headerCtaScheduleUrl: "headerCta",
                headerCtaScheduleLabel: "headerCta",
                companyLogo: "branding",
                "brandImages.header": "branding",
                benefitTitle: "messaging",
                shortDescription: "messaging",
                // The required login URL now lives on the Account Access card in
                // Section 4 ("How Can We Help You Today?").
                insuranceLoginUrl: "helpCards",
            };
            const firstMissing = step2Fields.find((f) => fields.includes(f));
            if (!firstMissing) return;

            window.dispatchEvent(
                new CustomEvent("openBenefitsEditor", {
                    detail: {
                        sectionId: sectionForField[firstMissing],
                        fieldId: firstMissing,
                    },
                }),
            );
        };

        // Guaranteed direct entry point (in addition to the event).
        (window as any).__benefitsStep2ScrollToFields = (fields: string[]) =>
            handleValidationError(fields);

        window.addEventListener(
            "benefitsStep2ValidationError",
            handleValidationError as EventListener,
        );
        return () => {
            window.removeEventListener(
                "benefitsStep2ValidationError",
                handleValidationError as EventListener,
            );
            delete (window as any).__benefitsStep2ScrollToFields;
        };
    }, []);

    const togglePreviewMode = () => {
        setPreviewMode((prev) => (prev === "desktop" ? "mobile" : "desktop"));
    };

    const brandColor =
        planDetails?.brandColor
        || step1Data?.selectedPlan?.brandColor
        || "#1F3A60";
    const secondaryColor =
        planDetails?.secondaryColor
        || step1Data?.selectedPlan?.secondaryColor
        || "#6B7280";

    return (
        <div className="w-full transition-all duration-200">
            {/* Spacer so content doesn't jump behind the fixed bar */}
            <div style={{ height: HEADER_HEIGHT + barHeight }} />

            {/* Toggle edit panel button + Mobile Preview toggle — fixed directly under the app header */}
            <div
                className="fixed top-0 z-[45]"
                style={{
                    // Sidebar + the panel's reserved column — same offsets as the preview —
                    // LESS the rail's reserved column. Without that term this bar runs on under
                    // the rail and its right-hand Mobile/Desktop toggle lands on the rail's own
                    // header and close button. It used to lean on `z-[45]` beating the rail's
                    // `z-40`; either rail now claims `z-50`, so clearing the column is what keeps
                    // the controls off it. The `max` covers the Messages rail, which takes the
                    // same column, and it also lines the bar up with the wizard footer.
                    left: "calc(var(--sidebar-width, 16rem) + var(--editor-inset, 0px))",
                    width:
                        "calc(100% - var(--sidebar-width, 16rem) - var(--editor-inset, 0px) - max(var(--comments-inset, 0px), var(--messages-inset, 0px)))",
                }}
            >
                {/* Spacer to clear the fixed header */}
                <div style={{ height: `${HEADER_HEIGHT}px` }} />
                <div
                    ref={barRef}
                    className="flex items-center justify-between px-4 py-3 bg-gray-100 dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700"
                >
                    {/* Left: Edit Panel toggle */}
                    <button
                        type="button"
                        onClick={() => {
                            if (editorIsOpen) {
                                editorState.handleCloseEditor();
                            } else {
                                editorState.setIsEditorOpen(true);
                                setTimeout(() => editorState.setIsEditorAnimating(true), 10);
                            }
                        }}
                        className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 shadow-sm hover:bg-gray-50 transition-colors dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
                    >
                        {editorIsOpen ? (
                            <>
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                                </svg>
                                Close Edit Panel
                            </>
                        ) : (
                            <>
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                                </svg>
                                Open Edit Panel
                            </>
                        )}
                    </button>

                    {/* Right: Mobile/Desktop preview toggle */}
                    <button
                        type="button"
                        onClick={togglePreviewMode}
                        className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 shadow-sm hover:bg-gray-50 transition-colors dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
                        title={previewMode === "mobile" ? "Switch to Desktop preview" : "Switch to Mobile preview"}
                    >
                        {previewMode === "mobile" ? (
                            <>
                                <Monitor className="w-4 h-4" />
                                Desktop Preview
                            </>
                        ) : (
                            <>
                                <Smartphone className="w-4 h-4" />
                                Mobile Preview
                            </>
                        )}
                    </button>
                </div>
            </div>

            {/* ── Original fixed-overlay editor panel (slides in from the left) ── */}
            <BenefitsEditorPanel
                isOpen={editorState.isEditorOpen}
                isAnimating={editorState.isEditorAnimating}
                onClose={editorState.handleCloseEditor}
                // Sit beside the (rail-collapsed) sidebar rather than over it. The
                // wrapper's class-level `left-0` is what hid the nav on this step.
                leftOffset="var(--sidebar-width, 16rem)"
                // The wizard's Header carries the stepper and is 72px tall, so the
                // panel's own header is the same height and the two bars line up.
                headerHeightClassName={WIZARD_HEADER_HEIGHT_CLASS}
                activeSection={editorState.activeSection}
                highlightedField={editorState.highlightedField}
                planCompanyName={planCompanyName}
                // Thread the plan's website through so the Typography section can
                // offer the AI suggestion (planDetails is authoritative after a
                // reload, since the store's selectedPlan is stripped on persist).
                companyWebsite={
                    planDetails?.companyWebsite ||
                    (step1Data?.selectedPlan as any)?.companyWebsite ||
                    ""
                }
                errorFields={errorFields}
                editorScrollContainerRef={editorScrollContainerRef}
                onScrollEditorTo={scrollEditorTo}
                onHeroSegmentModeChange={(mode) => {
                    if (mode === "desktop" && previewMode !== "desktop") {
                        setPreviewMode("desktop");
                    } else if (mode === "mobile" && previewMode !== "mobile") {
                        setPreviewMode("mobile");
                    }
                }}
            />

            {/* ════════════════════════════════════════════════════════════════
                Scalable preview — flex column: portal header (sticky) + scrollable content
                ════════════════════════════════════════════════════════════════ */}
            <div
                className="fixed z-40 flex flex-col"
                style={{
                    top: `${HEADER_HEIGHT + barHeight}px`,
                    // Clears the sidebar, the Editing Panel's reserved column *and* the rail's —
                    // whichever of the two rails is open, they share it — so the preview sits
                    // beside whichever is open rather than being covered by it. It is a scaled
                    // render rather than reflowing content, so being pushed degrades it
                    // gracefully — it gets smaller — which is what makes pushing the right answer
                    // here instead of letting the rail overlay it.
                    left: "calc(var(--sidebar-width, 16rem) + var(--editor-inset, 0px))",
                    width:
                        "calc(100% - var(--sidebar-width, 16rem) - var(--editor-inset, 0px) - max(var(--comments-inset, 0px), var(--messages-inset, 0px)))",
                    height: `calc(100vh - ${totalFixedHeight}px)`,
                }}
            >
                {/* Portal header — sticky at top of the scroll container.
                    Hidden in mobile mode where it's rendered inside the iframe. */}
                {previewMode !== "mobile" && (
                    <div className="sticky top-0 z-10 shadow-md">
                        <PortalHeader
                            companyData={{ companyLogo: planCompanyLogo }}
                            brandColor={brandColor}
                            secondaryColor={secondaryColor}
                            clientId={step1Data?.planId}
                            categoryPortalVisibility={step1Data?.benefitVisibility ?? null}
                            benefits={(step1Data?.selectedPlan as any)?.employeePortalPreview?.benefits ?? null}
                            // The header button chosen in Section 1, live — the
                            // preview must not wait for the debounced plan PUT.
                            headerCta={step1Data?.headerCta}
                            enableNavigation={false}
                            scale={scale}
                            // Same reference the body below is laid out at, so the header and the
                            // page under it are always at one scale.
                            referenceWidth={referenceWidth}
                        />
                    </div>
                )}

                {/* Scrollable content — items-center keeps the preview centered */}
                <div
                    ref={scrollableRef}
                    data-preview-scroll-container
                    className="flex-1 overflow-x-hidden overflow-y-auto bg-gray-300 dark:bg-gray-950 flex flex-col items-center"
                >
                    {previewMode === "mobile" ? (
                        /* ── Mobile phone frame ──
                         * Centred by its own auto margins rather than by the
                         * container's `justify-center`: an auto margin resolves to 0
                         * once the device is taller than the viewport, so a short
                         * window scrolls the whole bezel instead of slicing its top
                         * and bottom edges off an un-scrollable overhang. */
                        <div className="my-auto flex w-full flex-shrink-0 items-center justify-center px-4 py-6">
                            <div
                                className="relative rounded-[36px] border-[4px] border-gray-800 dark:border-gray-700 bg-gray-900 p-[4px] shadow-2xl flex-shrink-0"
                                style={{ width: MOBILE_WIDTH + 20 }}
                            >
                                {/* Phone notch — over the screen's status strip, never the header. */}
                                <div className="absolute top-[7px] left-1/2 -translate-x-1/2 w-[90px] h-[5px] bg-gray-900 dark:bg-gray-800 rounded-full z-50" />
                                {/* Side buttons (decorative) */}
                                <div className="absolute top-24 -left-[3px] w-[3px] h-8 bg-gray-700 dark:bg-gray-600 rounded-l" />
                                <div className="absolute top-36 -left-[3px] w-[3px] h-12 bg-gray-700 dark:bg-gray-600 rounded-l" />
                                <div className="absolute top-20 -right-[3px] w-[3px] h-10 bg-gray-700 dark:bg-gray-600 rounded-r" />
                                {/* The screen carries the rounded clip, so the page is cut
                                    by a phone-shaped screen rather than by the outer bezel.
                                    The bezel keeps no clip of its own, which is what lets
                                    the decorative side buttons sit outside its edge. */}
                                <div className="overflow-hidden rounded-[25px] bg-white">
                                    <MobilePreviewFrame
                                        width={MOBILE_WIDTH}
                                        themeKey={step1Data?.typographyTheme}
                                    >
                                        {/* The screen's top safe area rides WITH the
                                            header: one sticky, opaque surface flush with
                                            the screen's top edge. As a separate band it
                                            left a seam the page scrolled through, so
                                            section content showed above the header. */}
                                        <div className="sticky top-0 w-full z-50 shrink-0 bg-white">
                                            <div
                                                aria-hidden
                                                style={{ height: PREVIEW_SAFE_AREA_TOP }}
                                            />
                                            <PortalHeader
                                                companyData={{ companyLogo: planCompanyLogo }}
                                                brandColor={brandColor}
                                                secondaryColor={secondaryColor}
                                                clientId={step1Data?.planId}
                                                categoryPortalVisibility={step1Data?.benefitVisibility ?? null}
                                                benefits={(step1Data?.selectedPlan as any)?.employeePortalPreview?.benefits ?? null}
                                                headerCta={step1Data?.headerCta}
                                                typographyTheme={step1Data?.typographyTheme}
                                                enableNavigation={false}
                                            />
                                        </div>
                                        <div>
                                            <BenefitPortalPreview mobile brandColor={brandColor} secondaryColor={secondaryColor} />
                                        </div>
                                    </MobilePreviewFrame>
                                </div>
                            </div>
                        </div>
                    ) : (
                        /* ── Desktop: scaled preview ── */
                        <div
                            style={{
                                height: scaledHeight != null ? `${scaledHeight}px` : "100%",
                            }}
                        >
                            <div
                                ref={previewContentRef}
                                style={{
                                    transform: `scale(${scale})`,
                                    transformOrigin: "center top",
                                    // Always the reference width `scale` was computed from, so the
                                    // scaled result spans the container instead of leaving
                                    // background down the sides.
                                    width: `${referenceWidth}px`,
                                    overflowX: "hidden",
                                }}
                            >
                                <BenefitPortalPreview brandColor={brandColor} secondaryColor={secondaryColor} />
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
