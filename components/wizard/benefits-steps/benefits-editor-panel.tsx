"use client";

import React, { useRef, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useBenefitsWizardStore } from "@/lib/benefits-wizard-store";
import { HelpCardLayoutEditor } from "./help-card-layout-editor";
import {
  MOVEMENT_TOAST_DURATION,
  QuickAnswersBuilder,
  QuickAnswersDestinationDialog,
  demoteFeaturedCard,
  reorderFeaturedCards,
  restoreTopicBoard,
  saveTopicText,
  scrollToQuickAnswersTopic,
  useTopicBoard,
  type BoardPayload,
} from "./quick-answers-builder";
import {
  overridesFromTextValues,
  previewTopicFromValues,
  replaceTopicInBoard,
} from "@/lib/topics/text-overrides";
import { UNGROUPED_TOPIC_GROUP_ID } from "@/lib/topics/ungrouped";
import type { HelpCardContent, HelpCardLayoutEntry } from "@/types/benefit";
import {
  helpCardRowSizes,
  isHelpCardEnabled,
  normalizeHelpCardColumns,
  setHelpCardEnabled,
} from "@/lib/help-card-layout";
import { topicLocationForCategory } from "@/lib/topic-locations";
import {
  EditorPanelWrapper,
  PANEL_SECTION_CARD,
  PANEL_SECTION_SURFACE,
} from "@/components/wizard/new-client-steps/sections/components/editor-panel-wrapper";
import {
  benefitEditAnchor,
  portalSectionId,
} from "@/lib/portal-editor-sections";
import {
  BENEFIT_CATEGORY_GALLERY,
  toCategoryGalleryKey,
} from "@/lib/benefit-category-gallery";
import { resolveJourneyImage } from "@/lib/benefits-video-fallback";
import { ModalGallery } from "@/components/ui/modalGallery";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { BrandImageUpload } from "@/components/ui/brand-image-upload";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  ImageIcon,
  ImagePlus,
  Layout,
  Link2,
  Mail,
  HelpCircle,
  CheckCircle2,
  Circle,
  Pencil,
  Search,
  ChevronsUpDown,
  Trash2,
  GripVertical,
  Settings,
  Video,
  Upload,
  CalendarClock,
  LogIn,
} from "lucide-react";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { invalidateClientCache } from "@/lib/fetch-client";
import {
  DEFAULT_SCHEDULE_CTA_LABEL,
  PORTAL_HEADER_CTA_OPTIONS,
  PORTAL_HEADER_CTA_SCHEDULE_FIELDS,
  normalizePortalHeaderCta,
  portalHeaderCtaIncomplete,
  portalHeaderCtaLabel,
  portalHeaderCtaNeedsLoginUrl,
  type PortalHeaderCta,
  type PortalHeaderCtaMode,
} from "@/lib/portal-header-cta";
import { compressImage } from "@/lib/image-compression";
import { isFocusInsideDialog } from "@/lib/preview-scroll";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import {
  SupportContact,
  FAQItem,
  BenefitsStep1Data,
  BenefitsStep3Data,
} from "@/lib/benefits-wizard-store";
import {
  KeyContact,
  BrandImageData,
  CompanyLogoData,
  MobileHeroPosition,
} from "@/types/new-client-wizard";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { v4 as uuidv4 } from "uuid";
import { BannerOverlaySettingsCard } from "@/components/wizard/new-client-steps/sections/components/banner-overlay-settings-card";
import { TypographySection } from "@/components/wizard/new-client-steps/sections/typography-section";
import {
  normalizeKeyContactCardStyle,
  type KeyContactCardStyle,
} from "@/lib/key-contact-card-style";
import {
  HeroBackgroundCard,
  type HeroSegmentMode,
} from "@/components/wizard/new-client-steps/sections/components/hero-background-card";
import { KeyContactImageCard } from "@/components/wizard/shared/key-contact-image-card";
import {
  ACCOUNT_ACCESS_CARD_ID,
  getHelpCardContent,
  helpCardCatalogFor,
  helpCardCategoryLabel,
} from "@/lib/help-card-defaults";
import { uploadFileToR2 } from "@/lib/upload-to-r2";
import {
  uploadBenefitBrandImage,
} from "@/lib/benefits-payload";
import { describeBenefitsActionError } from "@/lib/benefits-errors";
import { toNextImageSrc } from "@/lib/branding-image-url";
import { resolvePortalPrimaryContact } from "@/lib/portal-primary-contact";
import { toast } from "sonner";
import {
  formatPhoneNumber,
  normalizePhoneNumber,
} from "@/components/wizard/steps/sections/user-setup-section/user-setup-section.funcs";

/**
 * Section 8 — the two ways this benefit's KEY CONTACT can be drawn in the closing
 * "Have Questions?" band. The copy lives with the buttons that render it; the
 * values and the fallback rule live in `lib/key-contact-card-style.ts`.
 */
/**
 * The last Quick Answers board seen for a plan + location, kept at MODULE scope.
 *
 * Card Options is built from this board (its cards ARE the Featured placements).
 * It used to live in component state only, so a remount — which happens while the
 * portal panel re-reads its benefit — started from "no board", fell back to the
 * static catalog, and dropped a card the advisor had just promoted out of the
 * list for the seconds the read took. Coming back here means the list never
 * blinks: a promoted card is simply there.
 */
const lastBoardByPlanLocation = new Map<string, BoardPayload>();

function boardMemoryKey(
  planId: string | null | undefined,
  location: string | null | undefined,
): string | null {
  return planId && location ? `${planId}:${location}` : null;
}

function rememberTopicBoard(
  planId: string | null | undefined,
  location: string | null | undefined,
  board: BoardPayload | null | undefined,
): void {
  const key = boardMemoryKey(planId, location);
  if (!key || !board) return;
  lastBoardByPlanLocation.set(key, board);
}

const KEY_CONTACT_CARD_STYLE_CHOICES: {
  value: KeyContactCardStyle;
  label: string;
  hint: string;
}[] = [
  {
    value: "default",
    label: "Default style",
    hint: "The same white card the rest of the contacts on the page use.",
  },
  {
    value: "highlighted",
    label: "Highlighted",
    hint: "Filled with the plan's primary colour, with the contents inverted.",
  },
];

interface BenefitsEditorPanelProps {
  isOpen: boolean;
  isAnimating: boolean;
  onClose: () => void;
  activeSection?: string | null;
  editorScrollContainerRef?: React.RefObject<HTMLDivElement>;
  /** Called when the user switches between Edit / Desktop / Mobile in Hero Background */
  onHeroSegmentModeChange?: (mode: HeroSegmentMode) => void;
  /** Layout variant passed through to EditorPanelWrapper */
  variant?: "fixed" | "inline";
  /**
   * Left offset for the fixed variant, passed through to EditorPanelWrapper so the
   * panel can sit *beside* the sidebar instead of painting over it. Step 2 supplies
   * `var(--sidebar-width, 16rem)`; the other steps omit it and keep `left-0`.
   */
  leftOffset?: string;
  /**
   * Background surface for the panel and its footer. Defaults to the dashboard's
   * white. The portal passes a light grey so the editor reads as its own tool
   * column against the white participant page.
   */
  surfaceClassName?: string;
  /**
   * Height of the panel's header bar, passed through to EditorPanelWrapper.
   * Defaults to the app Header's height (`h-16`), which is what the Preview
   * tabs need; the Create Benefits wizard passes the taller stepper header
   * height so its panel header lines up with the wizard's Header.
   */
  headerHeightClassName?: string;
  /** Optional footer (e.g. a save status line). */
  footer?: React.ReactNode;
  /**
   * Called after the Quick Answers builder saves its placements. That builder
   * writes through its own endpoint rather than the Steps 1/3 draft, so a live
   * preview has to revalidate to show the change.
   */
  onTopicsSaved?: () => void;
  /**
   * The Quick Answers board as it now stands, emitted optimistically on every move.
   * The portal editor patches it into the benefit cache so the page beside the
   * panel updates in the same frame instead of waiting for a refetch.
   */
  onTopicsBoardChange?: (board: BoardPayload) => void;
  /** Plan/company name shown next to the benefit category badge in the header */
  planCompanyName?: string;
  /**
   * Portal-only badge rendered BEFORE the company/category badge.
   *
   * The portal passes its red **Live** tag here; the dashboard wizard and Edit
   * Benefit leave it unset, so their headers are unchanged.
   */
  headerBadgePrefix?: React.ReactNode;
  /** The plan's company website — analysis target for the AI typography suggestion */
  companyWebsite?: string;
  /** Fields flagged by the last failed step validation (renders red borders) */
  errorFields?: string[];
  /** Lenis-backed scroll for the editor panel (falls back to native scroll) */
  onScrollEditorTo?: (top: number) => void;
  /**
   * The PORTAL's "Benefit Documents" section: the plan's own files, the ones the
   * hub lists under "Documents & Forms".
   *
   * Documents are `Document` rows rather than benefit draft fields, so this
   * section edits the library itself (AI-named upload, list, preview, replace,
   * delete) and the page beside the panel re-reads it — nothing here waits for
   * Save. Create/Edit Benefits has no use for it: its documents are wizard Step 4,
   * saved with the draft.
   *
   * Rendered as a section of its own between Quick Answers and "Have Questions?",
   * shifting both of those (and every `extraSection`) down one.
   */
  benefitDocumentsSection?: React.ReactNode;
  /**
   * Sections appended AFTER the last numbered one, numbered from 9 (or 10 when a
   * `visibilitySection` leads the panel, and one higher again when
   * `benefitDocumentsSection` is present).
   *
   * Create/Edit Benefits has no footer of its own, so the portal's panel passes
   * its Disclosure section here instead of the wizard growing a section it would
   * never fill.
   */
  extraSections?: { title: string; content: React.ReactNode }[];
  /**
   * The portal's "Hidden / Published" control, rendered as Section 1 above every
   * other section — and shifting the rest down one.
   *
   * Only the PORTAL panel passes it: the dashboard wizard and Edit Benefit have no
   * publish switch, and an unset value keeps their numbering exactly as before.
   */
  visibilitySection?: React.ReactNode;
  /**
   * "Open on this section", from the portal page's blue button.
   *
   * The panel scrolls itself, so the request has to reach the wrapper: this
   * component owns that wrapper and would otherwise drop it, which is exactly why
   * every hub button opened the panel at the top.
   */
  focusRequest?: { id: string; nonce: number } | null;
}

export function BenefitsEditorPanel({
  isOpen,
  isAnimating,
  onClose,
  activeSection,
  highlightedField,
  planCompanyName,
  headerBadgePrefix,
  companyWebsite,
  errorFields = [],
  onScrollEditorTo,
  editorScrollContainerRef: externalScrollRef,
  variant,
  leftOffset,
  surfaceClassName,
  headerHeightClassName,
  footer,
  onTopicsSaved,
  onTopicsBoardChange,
  onHeroSegmentModeChange,
  benefitDocumentsSection,
  extraSections,
  visibilitySection,
  focusRequest,
}: BenefitsEditorPanelProps & { highlightedField?: string | null }) {
  const { stepData, saveStepData } = useBenefitsWizardStore();
  const step1Data = (stepData.step1 || {}) as BenefitsStep1Data;

  /**
   * The category's key contact headshot, drawn in the Key Contact Image card
   * while the advisor has not chosen their own. It is only a preview — the field
   * itself stays empty, and the banner resolves the same person at render time.
   */
  const keyContactHeadshot = (() => {
    const contacts = (step1Data as any)?.selectedPlan?.keyContacts;
    const primary = resolvePortalPrimaryContact(
      contacts,
      step1Data.benefitCategory,
    );
    const shot = primary?.headshot;
    return shot ? String(shot) : "";
  })();
  const step3Data = (stepData.step3 || {
    faqs: [],
    supportContacts: [],
  }) as BenefitsStep3Data;

  /**
   * Default backgrounds for the Header Background's "Choose Default Image" gallery,
   * matched to the benefit category (Retirement / Group Health / Group Life /
   * Custom→Wellness).
   *
   * The same set Step 1's Branding accordion offers for this slot, from the shared
   * module — the two screens edit one `brandImages.header`, so a different gallery on
   * each would be a difference the advisor cannot explain.
   */
  const heroGalleryKey = toCategoryGalleryKey(step1Data.benefitCategory);
  const heroGalleryImages = heroGalleryKey
    ? BENEFIT_CATEGORY_GALLERY[heroGalleryKey] || undefined
    : undefined;

  // Resolve R2 keys (org/...) to the same-origin proxy so a header background that was
  // pre-populated from the User profile in Step 1 displays correctly in the editor.
  const resolvedHeaderUrl = step1Data.brandImages?.header?.url
    ? toNextImageSrc(
        step1Data.brandImages.header.url,
        step1Data.brandImages.header.url,
      )
    : null;

  // ── Hero Background segment mode & position state ──
  const [heroSegmentMode, setHeroSegmentMode] =
    useState<HeroSegmentMode>("edit");
  const desktopHeroPosition: MobileHeroPosition = (step1Data as any)
    ?.desktopHeroBackgroundPosition ?? { x: 50, y: 50 };
  const mobileHeroPosition: MobileHeroPosition = (step1Data as any)
    ?.mobileHeroBackgroundPosition ?? { x: 50, y: 50 };
  const internalScrollRef = useRef<HTMLDivElement>(null);
  const editorScrollContainerRef = externalScrollRef || internalScrollRef;

  /** Default-photo gallery for the Branding section's Header Background. */
  const [heroGalleryOpen, setHeroGalleryOpen] = useState(false);

  // Refs for scrolling
  const sectionsRef = {
    typography: useRef<HTMLDivElement>(null),
    branding: useRef<HTMLDivElement>(null),
    messaging: useRef<HTMLDivElement>(null),
    planVideo: useRef<HTMLDivElement>(null),
    helpCards: useRef<HTMLDivElement>(null),
    quickAnswers: useRef<HTMLDivElement>(null),
    benefitDocuments: useRef<HTMLDivElement>(null),
    haveQuestions: useRef<HTMLDivElement>(null),
  };

  // TF-3: which location's Quick Answers this benefit owns. `null` for Employee
  // Resources (reserved for TF-6), where the section is simply not offered.
  const quickAnswersLocation = topicLocationForCategory(
    step1Data.benefitCategory,
  );

  /**
   * Section 6's Card Layout has to list the SAME cards Quick Access shows, or an
   * advisor arranges a card that is not on the page (and a promoted question never
   * appears here at all). This is the board the builder edits — same SWR key, so
   * no extra request and both views re-render from the same write.
   */
  const featuredBoard = useTopicBoard(step1Data.planId, quickAnswersLocation);
  const helpCardCategoryLabelValue = helpCardCategoryLabel(
    step1Data.benefitCategory,
    step1Data.benefitTitle,
  );
  /**
   * The NEWEST board this panel has been handed.
   *
   * Quick Access writes placements optimistically and tells us through
   * `onBoardChange`, but the board READ that follows can still answer with the
   * pre-write list for a few seconds (the benefit GET runs beside it). Reading
   * only the cache there made a just-promoted card show up, blink out, and come
   * back — so the board we were told about wins while it carries a card the read
   * does not. A failed write hands back the rolled-back board, which clears it.
   */
  const latestBoardRef = useRef<BoardPayload | null>(null);
  const handleTopicsBoardChange = (board: BoardPayload) => {
    latestBoardRef.current = board;
    rememberTopicBoard(step1Data.planId, quickAnswersLocation, board);
    onTopicsBoardChange?.(board);
  };
  // Whatever the panel last saw of this board — including from before a remount.
  const liveBoard = featuredBoard.data?.board;
  useEffect(() => {
    rememberTopicBoard(step1Data.planId, quickAnswersLocation, liveBoard);
  }, [liveBoard, step1Data.planId, quickAnswersLocation]);
  const featuredSource = useMemo(() => {
    const remembered =
      lastBoardByPlanLocation.get(
        boardMemoryKey(step1Data.planId, quickAnswersLocation) ?? "",
      ) ?? null;
    const held = latestBoardRef.current;
    if (!liveBoard) return held ?? remembered ?? undefined;
    if (!held) return liveBoard;
    // Prefer the board this panel last WROTE whenever its Featured membership
    // differs from the read — an ADDED card (a promotion) AND a REMOVED one (a
    // demotion or an undo). The old test only caught additions, so a demoted card
    // could reappear from a stale read for a few seconds.
    const liveTopicIds = new Set(
      liveBoard.featured.map((topic) => topic.topicId),
    );
    const heldTopicIds = new Set(held.featured.map((topic) => topic.topicId));
    const membershipDiffers =
      held.featured.length !== liveBoard.featured.length ||
      held.featured.some((topic) => !liveTopicIds.has(topic.topicId)) ||
      liveBoard.featured.some((topic) => !heldTopicIds.has(topic.topicId));
    return membershipDiffers ? held : liveBoard;
  }, [liveBoard, step1Data.planId, quickAnswersLocation]);

  /**
   * The last board that actually carried this plan's Featured list.
   *
   * The Card Layout below lists those cards, and a revalidating (or
   * re-mounting) read hands back `undefined` for a moment. Falling straight into
   * "catalog mode" there dropped a card the advisor had just promoted out of the
   * list, and the card came back when the read settled — a flash of a row that
   * vanished and returned seconds later. Holding the last good board keeps the
   * row exactly where it is.
   */
  const lastFeaturedCatalogRef = useRef<HelpCardContent[] | undefined>(undefined);
  const featuredCardCatalog = useMemo<HelpCardContent[] | undefined>(() => {
    // No payload at all yet: the first read, or a revalidation in flight.
    if (!featuredSource) return lastFeaturedCatalogRef.current;

    const featured = featuredSource.featured ?? [];
    // The plan genuinely has no placements: keep the catalog behaviour.
    if (featured.length === 0) {
      lastFeaturedCatalogRef.current = undefined;
      return undefined;
    }

    const catalog = helpCardCatalogFor(helpCardCategoryLabelValue);
    const access = getHelpCardContent(ACCOUNT_ACCESS_CARD_ID, catalog);
    const topicCards: HelpCardContent[] = featured.map((topic) => ({
      id: topic.slug.replace(/^sys\./, ""),
      title: topic.title,
      paragraphs: [],
      cta: topic.cta?.label ?? "",
      ...(topic.summary ? { body: topic.summary } : {}),
    }));
    const next = [...(access ? [access] : []), ...topicCards];
    lastFeaturedCatalogRef.current = next;
    return next;
  }, [featuredSource, helpCardCategoryLabelValue]);

  /**
   * The list Card Layout draws: the board's own order (Account Access plus the
   * Featured placements) carrying the saved PRIMARY at its saved EDGE.
   *
   * Using the board rather than the stored layout is what puts a question that was
   * demoted and then promoted back at the END of the list — the board appends it —
   * instead of in the slot it held before, which is what the stored layout would
   * still say.
   *
   * The board cannot answer which edge the primary sits on, though. Left/Right
   * writes that into the stored layout (row 1 holds the primary plus one card, so
   * index 0 = left and index 1 = right), so it is read back from there — without
   * it the list would rebuild with the primary first on every render, the control
   * would flip straight back to "left", and both buttons would look dead.
   */
  const helpCardLayoutValue = useMemo<HelpCardLayoutEntry[] | undefined>(() => {
    if (!featuredCardCatalog) return step1Data.helpCards;
    const stored = Array.isArray(step1Data.helpCards) ? step1Data.helpCards : [];
    const catalogIds = featuredCardCatalog.map((card) => card.id);
    // Hidden cards keep their flag: the board says which cards EXIST, while
    // `enabled: false` is the advisor's own show/hide choice, saved with the layout
    // and read by the portal section. Dropping it here made a hidden card reappear
    // the moment this list was rebuilt.
    const disabledIds = new Set(
      stored
        .filter((entry) => entry?.enabled === false)
        .map((entry) => entry.id),
    );
    // The primary's right-edge slot depends on the grid width AND the packing
    // rule: slot 1 with 3 across, slot 2 with 4 (slot 1 on a full 8-card page).
    const columns = normalizeHelpCardColumns(step1Data.helpCardColumns);
    const row1Slots = helpCardRowSizes(catalogIds.length, columns)[0] ?? 1;
    const rightEdge = Math.max(row1Slots - 1, 1);
    const storedPrimaryIndex = stored.findIndex(
      (entry) => entry?.primary === true,
    );
    const storedPrimaryId = stored[storedPrimaryIndex]?.id;
    const primaryId =
      storedPrimaryId && catalogIds.includes(storedPrimaryId)
        ? storedPrimaryId
        : ACCOUNT_ACCESS_CARD_ID;

    // Everybody else keeps the board's order; only the primary moves, into the
    // first slot (left edge) or the last slot of the primary's row (right edge).
    if (!catalogIds.includes(primaryId)) {
      return featuredCardCatalog.map((card) => ({ id: card.id }));
    }
    const others = catalogIds.filter((id) => id !== primaryId);
    const at =
      storedPrimaryIndex >= rightEdge
        ? Math.min(rightEdge, others.length)
        : 0;
    return [
      ...others.slice(0, at),
      primaryId,
      ...others.slice(at),
    ].map((id) => ({
      id,
      ...(id === primaryId ? { primary: true } : {}),
      ...(disabledIds.has(id) ? { enabled: false } : {}),
    }));
  }, [featuredCardCatalog, step1Data.helpCards, step1Data.helpCardColumns]);

  /**
   * Whether the Account Access card is on the page at all — the layout's own
   * `enabled` flag, the same one the Card Layout's per-card checkbox writes, so
   * the two controls can never disagree.
   */
  const accountAccessVisible = isHelpCardEnabled(
    helpCardLayoutValue?.find((entry) => entry.id === ACCOUNT_ACCESS_CARD_ID),
  );

  /**
   * Show or hide the Account Access card from beside its own fields.
   *
   * Hiding is not deleting: the card keeps its slot, and the Plan / Group ID,
   * login URL and recordkeeper below stay saved, so ticking it again puts the
   * card straight back where it was. A hidden card also stops being the
   * Primary's candidate — `setHelpCardEnabled` re-arranges around the flag.
   */
  const setAccountAccessVisible = (visible: boolean) => {
    const next = setHelpCardEnabled(
      helpCardLayoutValue,
      ACCOUNT_ACCESS_CARD_ID,
      visible,
      {
        catalog: featuredCardCatalog,
        columns: normalizeHelpCardColumns(step1Data.helpCardColumns),
      },
    );
    saveStepData(1, { ...step1Data, helpCards: next } as any);
  };

  /**
   * A card the advisor asked to send back to Quick Answers. Held until they pick
   * a section — the SAME dialog the Quick Answers builder shows (that component
   * is exported from there), so the two halves of the panel cannot disagree.
   */
  const [pendingDemotion, setPendingDemotion] = useState<{
    topicId: string;
    title: string;
  } | null>(null);

  /** Card Layout's "Move to Quick Answers" — find the Featured placement behind it. */
  const moveCardToQuickAnswers = (cardId: string) => {
    const board = featuredSource;
    if (!board) return;
    const topic = board.featured.find(
      (entry) => entry.slug.replace(/^sys\./, "") === cardId,
    );
    if (!topic) {
      toast.error("Couldn’t move that card", {
        description:
          "Only Featured questions can move between sections. Add it to Featured first, then try again.",
      });
      return;
    }
    setPendingDemotion({ topicId: topic.topicId, title: topic.title });
  };

  /** The card whose demote is in flight, so its button can spin. */
  const [demotingCardId, setDemotingCardId] = useState<string | null>(null);

  /** Answer the section picker with the builder's own demote write. */
  const moveIntoQuickAnswers = (groupId: string) => {
    const board = featuredSource;
    const pending = pendingDemotion;
    setPendingDemotion(null);
    const planId = step1Data.planId;
    const location = quickAnswersLocation;
    if (!board || !pending || !planId || !location) {
      return;
    }
    const groupName =
      board.groups.find((group) => group.id === groupId)?.name ??
      "Quick Answers";
    const cardId = board.featured
      .find((topic) => topic.topicId === pending.topicId)
      ?.slug.replace(/^sys\./, "");
    if (cardId) setDemotingCardId(cardId);

    // The optimistic board write has already moved the card on screen, so the
    // confirmation fires NOW — waiting for the round trip read as a late toast.
    toast.success(`${pending.title} moved to Quick Answers`, {
      description: `It now sits in ${groupName}.`,
      // Movement confirmations stay up twice as long — they carry two actions.
      duration: MOVEMENT_TOAST_DURATION,
      // Undo re-sends the board exactly as it was before this move.
      cancel: {
        label: "Undo",
        onClick: () => {
          void restoreTopicBoard({
            planId,
            location,
            board,
            onBoardChange: handleTopicsBoardChange,
          })
            .then(() => onTopicsSaved?.())
            .catch((error: unknown) => {
              const copy = describeBenefitsActionError(error, {
                title: "Couldn’t undo that move",
                description:
                  "The card is still in its new section. Check your connection, then try again.",
              });
              toast.error(copy.title, { description: copy.description });
            });
        },
      },
      // Jump the panel down to the row the card now occupies in Quick Answers.
      action: {
        label: "View",
        onClick: () => {
          scrollToQuickAnswersTopic(pending.topicId);
        },
      },
    });

    void demoteFeaturedCard({
      planId,
      location,
      board,
      topicId: pending.topicId,
      groupId,
      // Also keeps this panel's own list in step, not just the host's preview.
      onBoardChange: handleTopicsBoardChange,
    })
      // The page beside the panel renders from the BENEFIT payload, so give it the
      // same nudge a builder save does.
      .then(() => onTopicsSaved?.())
      .catch((error: unknown) => {
        const copy = describeBenefitsActionError(error, {
          title: "Couldn’t move the card to Quick Answers",
          description:
            "The card is still in its original section. Check your connection, then try again.",
        });
        toast.error(copy.title, { description: copy.description });
      })
      .finally(() => setDemotingCardId(null));
  };

  /**
   * The real sections a demoted card can join — never the virtual "Questions"
   * group, which the participant page draws as a stray last group.
   */
  const demotionGroups = useMemo(
    () =>
      (featuredSource?.groups ?? []).filter(
        (group) => group.id !== UNGROUPED_TOPIC_GROUP_ID,
      ),
    [featuredBoard.data],
  );

  // Field-level refs so a validation error (e.g. the required Login URL) can
  // scroll the editor straight to the offending input instead of just the
  // top of its section. The login URL now lives on the Account Access card in
  // Section 4, so that is where this points.
  const insuranceLoginUrlRef = useRef<HTMLDivElement>(null);
  const companyLogoRef = useRef<HTMLDivElement>(null);
  const brandImagesHeaderRef = useRef<HTMLDivElement>(null);
  const benefitTitleRef = useRef<HTMLDivElement>(null);
  const shortDescriptionRef = useRef<HTMLDivElement>(null);
  // Section 1's own required fields: a Login button needs somewhere to send
  // participants, and a booking button needs its link and its label — so
  // validation scrolls straight to these inputs too.
  const headerCtaLoginUrlRef = useRef<HTMLDivElement>(null);
  const headerCtaScheduleUrlRef = useRef<HTMLDivElement>(null);
  const headerCtaScheduleLabelRef = useRef<HTMLDivElement>(null);
  const fieldRefs: Record<string, React.RefObject<HTMLDivElement>> = {
    companyLogo: companyLogoRef,
    "brandImages.header": brandImagesHeaderRef,
    benefitTitle: benefitTitleRef,
    shortDescription: shortDescriptionRef,
    insuranceLoginUrl: insuranceLoginUrlRef,
    headerCtaLoginUrl: headerCtaLoginUrlRef,
    [PORTAL_HEADER_CTA_SCHEDULE_FIELDS.url]: headerCtaScheduleUrlRef,
    [PORTAL_HEADER_CTA_SCHEDULE_FIELDS.label]: headerCtaScheduleLabelRef,
  };

  // ── Portal Header button (Section 1) ──
  // The one PLAN-level control in this panel: the single call to action in the
  // portal header. Stored on the plan, not on this Benefit row.
  const planHeaderCta = (step1Data as any)?.selectedPlan?.employeePortalPreview
    ?.headerCta as unknown;
  // A value the advisor has touched wins; otherwise this shows what the plan
  // stores — and Login when it stores nothing, which is every existing plan.
  const headerCtaSetting = normalizePortalHeaderCta(
    step1Data.headerCta ?? planHeaderCta,
  );
  const updateHeaderCta = (patch: Partial<PortalHeaderCta>) =>
    saveStepData(1, {
      ...step1Data,
      headerCta: normalizePortalHeaderCta({ ...headerCtaSetting, ...patch }),
    });

  // Red-border helper: a field is invalid when flagged by validation and its
  // value is still empty (so the border clears as soon as it's filled).
  const isFieldInvalid = (field: string): boolean => {
    if (!errorFields.includes(field)) return false;
    switch (field) {
      case "companyLogo":
        return !(step1Data.companyLogo?.url || "").trim();
      case "brandImages.header":
        return !(step1Data.brandImages?.header?.url || "").trim();
      case "benefitTitle":
        return !(step1Data.benefitTitle || "").trim();
      case "shortDescription":
        return !(step1Data.shortDescription || "").trim();
      case "insuranceLoginUrl":
        return !(step1Data.insuranceLoginUrl || "").trim();
      case "headerCtaLoginUrl":
        return portalHeaderCtaNeedsLoginUrl(headerCtaSetting);
      case PORTAL_HEADER_CTA_SCHEDULE_FIELDS.url:
        return (
          headerCtaSetting.mode === "schedule" &&
          !(headerCtaSetting.url || "").trim()
        );
      case PORTAL_HEADER_CTA_SCHEDULE_FIELDS.label:
        return (
          headerCtaSetting.mode === "schedule" &&
          !(headerCtaSetting.label || "").trim()
        );
      default:
        return false;
    }
  };

  const [videoUploading, setVideoUploading] = useState(false);
  const [videoUploadProgress, setVideoUploadProgress] = useState(0);

  // ── Section 4: Video Source ──
  const [videoSourceMode, setVideoSourceMode] = useState<"upload" | "url">(
    "upload",
  );
  const [videoUrlDraft, setVideoUrlDraft] = useState("");
  const [isVideoDragOver, setIsVideoDragOver] = useState(false);
  const videoFileInputRef = useRef<HTMLInputElement | null>(null);

  // ── Section 5: Default Image (the no-video image) ──
  const [fallbackImageBusy, setFallbackImageBusy] = useState(false);
  const [fallbackGalleryOpen, setFallbackGalleryOpen] = useState(false);
  const fallbackImageInputRef = useRef<HTMLInputElement | null>(null);

  // ── Section 4: Thumbnail ──
  const [thumbnailMode, setThumbnailMode] = useState<"upload" | "frame">(
    "upload",
  );
  const [thumbnailBusy, setThumbnailBusy] = useState(false);
  const [thumbnailFrameTime, setThumbnailFrameTime] = useState(0);
  const [thumbnailDuration, setThumbnailDuration] = useState(0);
  const thumbnailVideoRef = useRef<HTMLVideoElement | null>(null);

  const VIDEO_LABELS = [
    "Advisor Intro",
    "This benefit",
    "Our Services",
  ] as const;
  const THUMBNAIL_MAX_EDGE = 640;
  // The journey image is a wide panel, so allow a larger downscale than a poster.
  const FALLBACK_IMAGE_MAX_EDGE = 1280;

  /** R2 keys load through the authed proxy; absolute URLs load as-is. */
  const resolvedPlanVideoUrl = step1Data.planVideo
    ? step1Data.planVideo.startsWith("http") ||
      step1Data.planVideo.startsWith("/api/")
      ? step1Data.planVideo
      : `/api/r2/object?key=${encodeURIComponent(step1Data.planVideo)}`
    : "";
  const resolvedThumbnailUrl = step1Data.planVideoThumbnail
    ? step1Data.planVideoThumbnail.startsWith("data:") ||
      step1Data.planVideoThumbnail.startsWith("http")
      ? step1Data.planVideoThumbnail
      : `/api/r2/object?key=${encodeURIComponent(step1Data.planVideoThumbnail)}`
    : "";
  // The plan's own no-video image, else this category's stock image — the exact
  // value the live hub paints, so "no image chosen" is previewed honestly.
  const resolvedFallbackImageUrl = resolveJourneyImage(
    step1Data.planVideoFallbackImage,
    step1Data.benefitCategory,
  );

  const [highlightedSection, setHighlightedSection] = React.useState<
    string | null
  >(null);

  // When an editor control is focused or changed, ask the preview to scroll to
  // the corresponding element. Maps editor field keys → preview data-preview-field
  // (the portal's own Edit Panel listens for the same event and scrolls the live
  // hub page to the matching section).
  const focusPreviewField = (field: string) => {
    window.dispatchEvent(
      new CustomEvent("benefitsPreviewScrollTo", { detail: { field } }),
    );
  };

  /**
   * `onFocusCapture` for a panel container: same hand-off, but keyboard focus
   * counts as focus too — and focus inside a dialog (the image cropper, the
   * card's text editor, the footer editor) is not a request to scroll the page
   * behind it.
   */
  const focusPreviewOnFocus =
    (field: string) => (event: React.FocusEvent<HTMLElement>) => {
      if (isFocusInsideDialog(event.target)) return;
      focusPreviewField(field);
    };

  // Scroll to the requested section — or, when the event carries a field id
  // (e.g. the required Login URL validation), to that specific input.
  useEffect(() => {
    if (!activeSection || !isOpen) return;
    setHighlightedSection(activeSection);

    let attempts = 0;
    let scrollTimer: ReturnType<typeof setTimeout> | null = null;

    const scrollToTarget = () => {
      const fieldElement = highlightedField
        ? fieldRefs[highlightedField]?.current
        : null;
      const sectionElement =
        sectionsRef[activeSection as keyof typeof sectionsRef]?.current;
      const element = fieldElement || sectionElement;
      const container = editorScrollContainerRef.current;

      // The section/field may not be mounted yet (accordion animating in),
      // so retry briefly before giving up.
      if (!element || !container) {
        if (attempts < 15) {
          attempts += 1;
          scrollTimer = setTimeout(scrollToTarget, 100);
        }
        return;
      }

      const rect = element.getBoundingClientRect();
      const containerRect = container.getBoundingClientRect();
      const targetScroll = Math.max(
        0,
        container.scrollTop + (rect.top - containerRect.top) - 20,
      );
      // The editor scroller is driven by Lenis, which would override a raw
      // scrollTo — so go through the Lenis-backed helper when provided.
      if (onScrollEditorTo) {
        onScrollEditorTo(targetScroll);
      } else {
        container.scrollTo({ top: targetScroll, behavior: "smooth" });
      }

      // Focus the first input/textarea inside so the user can type at once.
      const focusable = element.querySelector(
        "input, textarea",
      ) as HTMLElement | null;
      if (focusable) focusable.focus({ preventScroll: true });
    };

    scrollTimer = setTimeout(scrollToTarget, 350);
    const clearHighlightTimer = setTimeout(
      () => setHighlightedSection(null),
      2000,
    );

    return () => {
      if (scrollTimer) clearTimeout(scrollTimer);
      clearTimeout(clearHighlightTimer);
    };
  }, [activeSection, isOpen, highlightedField]);

  // --- Logic from Step 1 ---
  const handleLogoChange = async (imageData: BrandImageData) => {
    const uploaded = await uploadBenefitBrandImage(imageData, {
      clientId: step1Data.planId,
      fileName: imageData.fileName || "benefit-logo.png",
      slot: "logo",
    });
    saveStepData(1, {
      ...step1Data,
      companyLogo: {
        url: uploaded.url,
        fileName: uploaded.fileName,
        fileSize: uploaded.fileSize,
        width: uploaded.width,
        height: uploaded.height,
        hasTransparency: false,
        warnings: [],
      } as CompanyLogoData,
    });
  };

  const handleBackgroundImageChange = async (imageData: BrandImageData) => {
    const uploaded = await uploadBenefitBrandImage(imageData, {
      clientId: step1Data.planId,
      fileName: imageData.fileName || "benefit-background.png",
      slot: "background",
    });
    saveStepData(1, {
      ...step1Data,
      brandImages: {
        ...step1Data.brandImages,
        header: uploaded,
      },
    });
  };

  // ── Plan Video upload (shared by the file picker and the dropzone) ──
  const uploadPlanVideoFile = async (file: File) => {
    if (!file.type.startsWith("video/")) {
      toast.error("Choose a video file", {
        description: "Select an MP4, MOV, or WebM file and try again.",
      });
      return;
    }

    focusPreviewField("planVideo");
    setVideoUploading(true);
    setVideoUploadProgress(0);

    try {
      const clientId = step1Data?.planId || undefined;
      const key = await uploadFileToR2({
        file,
        purpose: "upload",
        clientId,
        fileName: file.name,
        subPath: "plan-videos",
        onProgress: (loaded, total) => {
          setVideoUploadProgress(Math.round((loaded / total) * 100));
        },
      });

      if (key) {
        // Store the raw R2 key — the GET handler will generate a presigned URL for portal viewers
        saveStepData(1, {
          ...step1Data,
          planVideo: key,
          planVideoFileName: file.name,
          planVideoRemoved: false,
        });
      } else {
        toast.error("Couldn’t upload the video", {
          description:
            "The upload didn’t finish. Check your connection and try again.",
        });
      }
    } catch (err) {
      console.error("Video upload error:", err);
      toast.error("Couldn’t upload the video", {
        description: "Check the file and your connection, then try again.",
      });
    } finally {
      setVideoUploading(false);
      setVideoUploadProgress(0);
    }
  };

  const handlePlanVideoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    void uploadPlanVideoFile(file);
    e.target.value = "";
  };

  const handleVideoDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsVideoDragOver(true);
  };

  const handleVideoDragLeave = () => setIsVideoDragOver(false);

  const handleVideoDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsVideoDragOver(false);
    focusPreviewField("planVideo");
    const file = e.dataTransfer.files?.[0];
    if (file) void uploadPlanVideoFile(file);
  };

  /** Pasted URLs save directly as the video source (no upload). */
  const handleApplyVideoUrl = () => {
    focusPreviewField("planVideo");
    const url = videoUrlDraft.trim();
    if (!url) {
      toast.error("Paste a video link first", {
        description:
          "Paste a direct video link (starting with https://) or upload a file instead.",
      });
      return;
    }
    if (!/^https?:\/\//i.test(url) && !url.startsWith("/")) {
      toast.error("Enter a valid video link", {
        description:
          "The link must start with https:// and point directly to a video file.",
      });
      return;
    }
    const fileName =
      decodeURIComponent(url.split("?")[0].split("/").pop() || "") ||
      "External video";
    saveStepData(1, {
      ...step1Data,
      planVideo: url,
      planVideoFileName: fileName,
      planVideoRemoved: false,
    });
    setVideoUrlDraft("");
  };

  const handleVideoLabelChange = (label: string) => {
    focusPreviewField("planVideo");
    saveStepData(1, { ...step1Data, planVideoLabel: label });
  };

  /**
   * "Show on page" — whether the video section appears on the portal at all.
   *
   * Stored on the Benefit row (`planVideoVisible`) and read by the hub pages, which
   * skip the whole section when it is false. Absent means visible, so rows saved
   * before this toggle existed keep their video.
   */
  const handlePlanVideoVisibilityChange = (visible: boolean) => {
    focusPreviewField("planVideo");
    saveStepData(1, { ...step1Data, planVideoVisible: visible });
  };

  // ── Thumbnail (uploaded image or a captured video frame) ──
  const applyThumbnail = async (dataUrl: string) => {
    // A thumbnail is the video's poster — keep the preview on the video section
    // while it changes.
    focusPreviewField("planVideo");
    try {
      setThumbnailBusy(true);
      const compressed = await compressImage(dataUrl, {
        maxWidth: THUMBNAIL_MAX_EDGE,
        maxHeight: THUMBNAIL_MAX_EDGE,
        quality: 0.8,
        mimeType: "image/jpeg",
      });
      saveStepData(1, { ...step1Data, planVideoThumbnail: compressed });
    } catch (error) {
      console.error("Error processing thumbnail:", error);
      toast.error("Couldn’t process that image", {
        description:
          "Try a different JPG, PNG, or WebP image, or choose a smaller file.",
      });
    } finally {
      setThumbnailBusy(false);
    }
  };

  const handleThumbnailFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    focusPreviewField("planVideo");
    if (!file.type.startsWith("image/")) {
      toast.error("Choose an image file", {
        description: "Select a JPG, PNG, or WebP image and try again.",
      });
      e.target.value = "";
      return;
    }
    const dataUrl = await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    });
    if (!dataUrl) {
      toast.error("Couldn’t read that image", {
        description:
          "The file may be damaged or in an unsupported format. Try a different image.",
      });
      e.target.value = "";
      return;
    }
    await applyThumbnail(dataUrl);
    e.target.value = "";
  };

  const handleThumbnailScrub = (time: number) => {
    setThumbnailFrameTime(time);
    const video = thumbnailVideoRef.current;
    if (video) video.currentTime = time;
  };

  const captureThumbnailFrame = async () => {
    focusPreviewField("planVideo");
    const video = thumbnailVideoRef.current;
    if (!video || !video.videoWidth) return;
    const scale = Math.min(1, THUMBNAIL_MAX_EDGE / video.videoWidth);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    await applyThumbnail(canvas.toDataURL("image/jpeg", 0.85));
  };

  const handleRemoveThumbnail = () => {
    focusPreviewField("planVideo");
    saveStepData(1, { ...step1Data, planVideoThumbnail: undefined });
  };

  const handleRemovePlanVideo = () => {
    focusPreviewField("planVideo");
    saveStepData(1, {
      ...step1Data,
      planVideo: undefined,
      planVideoFileName: undefined,
      planVideoThumbnail: undefined,
      planVideoRemoved: true,
    });
  };

  // ── Default Image (shown instead of a video) ──
  //
  // Kept separate from the thumbnail: a thumbnail is a video's poster, this is
  // what the journey section shows when there is no video at all. Persisted on
  // the Benefit row as `planVideoFallbackImage` (a gallery URL or an R2 key —
  // the PUT uploads a data URL and stores the key).
  const handleRemoveFallbackImage = () => {
    focusPreviewField("planVideo");
    saveStepData(1, { ...step1Data, planVideoFallbackImage: undefined });
  };

  const handleFallbackImageFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    focusPreviewField("planVideo");
    if (!file.type.startsWith("image/")) {
      toast.error("Choose an image file", {
        description: "Select a JPG, PNG, or WebP image and try again.",
      });
      e.target.value = "";
      return;
    }
    const dataUrl = await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    });
    if (!dataUrl) {
      toast.error("Couldn’t read that image", {
        description:
          "The file may be damaged or in an unsupported format. Try a different image.",
      });
      e.target.value = "";
      return;
    }
    try {
      setFallbackImageBusy(true);
      const compressed = await compressImage(dataUrl, {
        maxWidth: FALLBACK_IMAGE_MAX_EDGE,
        maxHeight: FALLBACK_IMAGE_MAX_EDGE,
        quality: 0.85,
        mimeType: "image/jpeg",
      });
      saveStepData(1, {
        ...step1Data,
        planVideoFallbackImage: compressed,
      });
    } catch (error) {
      console.error("Error processing default image:", error);
      toast.error("Couldn’t process that image", {
        description:
          "Try a different JPG, PNG, or WebP image, or choose a smaller file.",
      });
    } finally {
      setFallbackImageBusy(false);
      e.target.value = "";
    }
  };

  // Hero overlay settings handler
  const handleOverlaySettingsChange = (settings: {
    backgroundOpacity?: number;
    containerBlockOpacity?: number;
    containerInverted?: boolean;
    backgroundInverted?: boolean;
    useGradient?: boolean;
  }) => {
    const updated: any = { ...step1Data };
    if (settings.backgroundOpacity !== undefined) {
      updated.heroBackgroundOpacity = settings.backgroundOpacity;
    }
    if (settings.containerBlockOpacity !== undefined) {
      updated.heroContainerBlockOpacity = settings.containerBlockOpacity;
    }
    if (settings.containerInverted !== undefined) {
      updated.heroContainerInverted = settings.containerInverted;
    }
    if (settings.backgroundInverted !== undefined) {
      updated.heroBackgroundInverted = settings.backgroundInverted;
    }
    if (settings.useGradient !== undefined) {
      updated.heroUseGradient = settings.useGradient;
    }
    saveStepData(1, updated);
  };

  const headerCtaPayloadKey = JSON.stringify(headerCtaSetting);
  /** The value last read from / written to the plan, so no echo PUT fires. */
  const savedHeaderCtaRef = useRef<string | null>(null);

  // Adopt the plan's stored value as the baseline whenever it (re)loads and the
  // advisor has not edited the control yet.
  useEffect(() => {
    if (step1Data.headerCta) return;
    savedHeaderCtaRef.current = JSON.stringify(
      normalizePortalHeaderCta(planHeaderCta),
    );
  }, [planHeaderCta, step1Data.headerCta]);

  /** Debounced write of the header CTA onto the plan (`employeePortalPreview`). */
  useEffect(() => {
    const planId = step1Data.planId;
    if (!planId || !step1Data.headerCta) return;

    if (savedHeaderCtaRef.current === null) {
      savedHeaderCtaRef.current = headerCtaPayloadKey;
      return;
    }
    if (savedHeaderCtaRef.current === headerCtaPayloadKey) return;
    // A Login button without its URL — or a booking button without its link and
    // label — is incomplete. Keep the plan on whatever it last stored until the
    // advisor supplies them, rather than publishing a dead button to the live
    // portal.
    if (portalHeaderCtaIncomplete(headerCtaSetting)) return;

    const timer = setTimeout(async () => {
      try {
        await fetch(`/api/clients/${planId}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          // The API shallow-merges `employeePortalPreview`, so `headerCta` lands
          // beside the rest of the blob instead of replacing it.
          body: JSON.stringify({
            employeePortalPreview: {
              headerCta: JSON.parse(headerCtaPayloadKey),
            },
          }),
        });
        savedHeaderCtaRef.current = headerCtaPayloadKey;
        // The portal header renders from the cached client payload.
        invalidateClientCache(planId);
      } catch (error) {
        console.error("Header CTA save error:", error);
      }
    }, 500);

    return () => clearTimeout(timer);
  }, [step1Data.planId, step1Data.headerCta, headerCtaPayloadKey]);

  /**
   * The visibility section, when present, is Section 1 — every numbered section
   * below moves down one so the panel never shows two "Section 1"s.
   */
  const sectionNumber = (index: number) => index + (visibilitySection ? 1 : 0);

  const SectionHeader = ({
    number,
    title,
  }: {
    number: number;
    title: string;
  }) => (
    <div className="mb-6">
      <h3 className="text-[11px] font-semibold text-muted-foreground uppercase tracking-[0.1em]">
        Section {number}: {title}
      </h3>
      <div className="h-px w-12 bg-border mt-2" />
    </div>
  );

  return (
    <EditorPanelWrapper
      isOpen={isOpen}
      isAnimating={isAnimating}
      onClose={onClose}
      editorScrollContainerRef={editorScrollContainerRef}
      variant={variant}
      leftOffset={leftOffset}
      surfaceClassName={surfaceClassName}
      headerHeightClassName={headerHeightClassName}
      footer={footer}
      // The page's blue buttons (and the footer's) ask for a section by anchor;
      // without this the panel would open at the top.
      focusRequest={focusRequest}
      headerBadge={
        headerBadgePrefix || planCompanyName || step1Data?.benefitCategory ? (
          <>
            {headerBadgePrefix}
            {planCompanyName || step1Data?.benefitCategory ? (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-accent-blue/10 px-2 py-0.5 text-xs font-semibold text-accent-blue">
                {planCompanyName ? (
                  <span className="max-w-[180px] truncate">
                    {planCompanyName}
                  </span>
                ) : null}
                {planCompanyName && step1Data?.benefitCategory ? (
                  <span className="opacity-60">-</span>
                ) : null}
                {step1Data?.benefitCategory ? (
                  <span>{step1Data.benefitCategory}</span>
                ) : null}
              </span>
            ) : null}
          </>
        ) : undefined
      }
    >
      {/* No horizontal padding here: EditorPanelWrapper already insets the body
          by `px-4`, which is the spacing the Edit Client and Employee Resources
          panels use. The old `p-6` added 24px on each side on top of that. */}
      <div className="flex flex-col gap-12 pb-20">
        {/* Visibility — only the portal panel passes this, and it leads: whether the
            hub is published frames everything set below it. The description matches
            the Employee Resources panel's Section 1 word for word, adapted to a
            benefit rather than the fifth hub. */}
        {visibilitySection ? (
          <div className="transition-all duration-500 rounded-xl">
            <SectionHeader number={1} title="Visibility" />
            <p className="mb-4 text-[13px] text-muted-foreground leading-relaxed">
              Whether participants can reach this page. Publishing adds this benefit
              to the Benefits Hub - nothing is deleted.
            </p>
            {visibilitySection}
          </div>
        ) : null}

        {/* Portal Header Button — the only other plan-level section. */}
        <div className="transition-all duration-500 rounded-xl">
          <SectionHeader
            number={sectionNumber(1)}
            title="Portal Header Button"
          />
          <p className="mb-4 text-[13px] text-muted-foreground leading-relaxed">
            Every portal page carries one call to action in its header. This
            is a plan-wide setting, so it applies to every benefit in this
            plan.
          </p>
          <div className={cn(PANEL_SECTION_CARD, "space-y-4")}>
            <RadioGroup
              value={headerCtaSetting.mode}
              onValueChange={(value) =>
                updateHeaderCta({ mode: value as PortalHeaderCtaMode })
              }
              className="gap-2"
            >
              {PORTAL_HEADER_CTA_OPTIONS.map((option) => (
                <label
                  key={option.value}
                  htmlFor={`panel-header-cta-${option.value}`}
                  className={cn(
                    "flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors",
                    headerCtaSetting.mode === option.value
                      ? "border-accent-blue bg-accent-blue/5"
                      : "border-border hover:bg-muted/40",
                  )}
                >
                  <RadioGroupItem
                    value={option.value}
                    id={`panel-header-cta-${option.value}`}
                    className="mt-0.5"
                  />
                  <span className="min-w-0">
                    <span className="block text-[13px] font-semibold text-foreground">
                      {option.label}
                    </span>
                    <span className="block text-[12px] text-muted-foreground">
                      {option.description}
                    </span>
                  </span>
                </label>
              ))}
            </RadioGroup>

            {/* Login URL — where the Login button sends participants. Required
                while Login is selected, and kept when the advisor switches modes
                so the link is not lost. This is the element the required-field
                validation scrolls to. */}
            {headerCtaSetting.mode === "login" && (
              <div
                ref={headerCtaLoginUrlRef}
                data-field="headerCtaLoginUrl"
                className="space-y-2 animate-in fade-in slide-in-from-top-1 duration-200"
              >
                <Label
                  htmlFor="panel-header-cta-login-url"
                  className="text-xs font-bold text-foreground"
                >
                  Login URL <span className="text-red-500">*</span>
                </Label>
                <Input
                  id="panel-header-cta-login-url"
                  value={headerCtaSetting.loginUrl || ""}
                  onChange={(event) =>
                    updateHeaderCta({ loginUrl: event.target.value })
                  }
                  placeholder="https://portal.empower.com/auth/login"
                  type="url"
                  aria-required="true"
                  destructive={isFieldInvalid("headerCtaLoginUrl")}
                  className="h-9"
                />
                <p
                  className={cn(
                    "text-[11px]",
                    isFieldInvalid("headerCtaLoginUrl")
                      ? "text-red-500 dark:text-red-400"
                      : "text-muted-foreground",
                  )}
                >
                  Required while Login is selected. Opens in a new tab when
                  participants click Login in the header.
                </p>
              </div>
            )}

            {/* Booking details are only meaningful for that option, and are kept
                when the advisor switches away so the link is not lost. Both are
                required while Schedule a Call is selected: a booking button with
                nowhere to go — or with words nobody chose — is not something to
                publish to the live portal. */}
            {headerCtaSetting.mode === "schedule" && (
              <div className="space-y-3 animate-in fade-in slide-in-from-top-1 duration-200">
                <div
                  ref={headerCtaScheduleUrlRef}
                  data-field={PORTAL_HEADER_CTA_SCHEDULE_FIELDS.url}
                  className="space-y-2"
                >
                  <Label
                    htmlFor="panel-header-cta-schedule-url"
                    className="text-xs font-bold text-foreground"
                  >
                    Booking link <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    id="panel-header-cta-schedule-url"
                    value={headerCtaSetting.url || ""}
                    onChange={(event) =>
                      updateHeaderCta({ url: event.target.value })
                    }
                    placeholder="https://calendly.com/your-team/benefits-review"
                    aria-required="true"
                    destructive={isFieldInvalid(
                      PORTAL_HEADER_CTA_SCHEDULE_FIELDS.url,
                    )}
                    className="h-9"
                  />
                  <p
                    className={cn(
                      "text-[11px]",
                      isFieldInvalid(PORTAL_HEADER_CTA_SCHEDULE_FIELDS.url)
                        ? "text-red-500 dark:text-red-400"
                        : "text-muted-foreground",
                    )}
                  >
                    Required while Schedule a Call is selected. Opens in a new
                    tab when participants click it.
                  </p>
                </div>
                <div
                  ref={headerCtaScheduleLabelRef}
                  data-field={PORTAL_HEADER_CTA_SCHEDULE_FIELDS.label}
                  className="space-y-2"
                >
                  <Label
                    htmlFor="panel-header-cta-schedule-label"
                    className="text-xs font-bold text-foreground"
                  >
                    Button label <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    id="panel-header-cta-schedule-label"
                    value={headerCtaSetting.label || ""}
                    onChange={(event) =>
                      updateHeaderCta({ label: event.target.value })
                    }
                    placeholder={DEFAULT_SCHEDULE_CTA_LABEL}
                    maxLength={28}
                    aria-required="true"
                    destructive={isFieldInvalid(
                      PORTAL_HEADER_CTA_SCHEDULE_FIELDS.label,
                    )}
                    className="h-9"
                  />
                  <p
                    className={cn(
                      "text-[11px]",
                      isFieldInvalid(PORTAL_HEADER_CTA_SCHEDULE_FIELDS.label)
                        ? "text-red-500 dark:text-red-400"
                        : "text-muted-foreground",
                    )}
                  >
                    Required while Schedule a Call is selected. Keep it short —
                    the header has room for about 28 characters.
                  </p>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2">
              <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                Header shows
              </span>
              {headerCtaSetting.mode === "none" ? (
                <span className="text-[13px] text-muted-foreground">
                  No button
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-blue px-3 py-1 text-[12px] font-semibold text-white">
                  {headerCtaSetting.mode === "login" ? (
                    <LogIn className="h-3.5 w-3.5" />
                  ) : (
                    <CalendarClock className="h-3.5 w-3.5" />
                  )}
                  {portalHeaderCtaLabel(headerCtaSetting)}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Typography Section */}
        <div
          ref={sectionsRef.typography}
          className="transition-all duration-500 rounded-xl"
          // Typography is the whole page's frame, so its controls point the
          // preview at the top of the page.
          onFocusCapture={focusPreviewOnFocus("messaging")}
        >
          <SectionHeader number={sectionNumber(2)} title="Typography" />
          <TypographySection
            value={step1Data?.typographyTheme}
            onChange={(id) =>
              saveStepData(1, { ...step1Data, typographyTheme: id })
            }
            title="Typography"
            compact
            className={PANEL_SECTION_SURFACE}
            // Same AI suggestion as Create Plan, using the selected
            // plan's company website.
            enableAiSuggestion
            websiteUrl={companyWebsite}
            companyName={planCompanyName}
          />
        </div>

        {/* Branding Section */}
        <div
          ref={sectionsRef.branding}
          className={cn(
            "transition-all duration-500 rounded-xl",
            highlightedSection === "branding"
              ? "ring-2 ring-blue-500/50 scale-[1.01] shadow-lg p-4 -m-4 bg-white dark:bg-gray-800"
              : "",
          )}
        >
          <SectionHeader number={sectionNumber(3)} title="Branding" />
          <div className={cn(PANEL_SECTION_CARD, "space-y-8")}>
            <div
              className={cn(
                "space-y-4 rounded-xl transition-all duration-300",
                isFieldInvalid("companyLogo") &&
                  "ring-2 ring-red-500 ring-offset-2 ring-offset-background p-2 -m-2",
              )}
              // The benefit provider's logo — printed under the banner's portrait.
              data-edit-anchor={benefitEditAnchor.providerLogo}
              data-field="companyLogo"
              ref={companyLogoRef}
              onMouseDown={() => focusPreviewField("companyLogo")}
              onFocusCapture={focusPreviewOnFocus("companyLogo")}
            >
              <Label className="text-xs font-bold text-foreground">
                Benefit Logo <span className="text-red-500">*</span>
              </Label>
              <BrandImageUpload
                slotKey="companyLogo"
                slot={{
                  title: "",
                  description:
                    "This logo identifies the benefit provider (e.g. Waypoint, Integrity).",
                  recommendedSize: "900×900 px",
                  accept: ".svg,.png,.jpg,.jpeg",
                  required: true,
                  previewAspectRatio: 1,
                  previewLabel: "Logo Preview",
                }}
                currentImage={
                  step1Data.companyLogo
                    ? ({
                        url: step1Data.companyLogo.url,
                        fileName: step1Data.companyLogo.fileName,
                        fileSize: step1Data.companyLogo.fileSize || 0,
                        width: step1Data.companyLogo.width || 0,
                        height: step1Data.companyLogo.height || 0,
                        recommendedSize: "900x900",
                        status: "ok",
                        warnings: [],
                      } as BrandImageData)
                    : undefined
                }
                onImageChange={handleLogoChange}
                onImageRemove={() =>
                  saveStepData(1, { ...step1Data, companyLogo: null })
                }
                hideButtons={true}
                useUniversalModal={true}
                universalModalType="normalizer"
                // Provider logo — a real logo, so opt in explicitly.
                universalModalAllowBackgroundRemoval={true}
                universalModalNormalizeLogoForHeader={true}
                universalModalCustomConfig={{
                  modalTitle: "Benefit Logo",
                  modalDescription:
                    "This logo identifies the benefit provider (e.g. Waypoint, Integrity).",
                }}
              />
            </div>
            <div
              className={cn(
                "space-y-4 rounded-xl transition-all duration-300",
                isFieldInvalid("brandImages.header") &&
                  "ring-2 ring-red-500 ring-offset-2 ring-offset-background p-2 -m-2",
              )}
              // The hero photograph — where a hub page's "Edit hero background"
              // button lands. The section above it holds the provider logo.
              data-edit-anchor={benefitEditAnchor.heroImage}
              data-field="brandImages.header"
              ref={brandImagesHeaderRef}
              onMouseDownCapture={() => focusPreviewField("brandImagesHeader")}
              onFocusCapture={focusPreviewOnFocus("brandImagesHeader")}
            >
              <Label className="text-xs font-bold text-foreground">
                Header Background <span className="text-red-500">*</span>
              </Label>
              <HeroBackgroundCard
                heroImageData={
                  step1Data.brandImages?.header
                    ? {
                        ...step1Data.brandImages.header,
                        previewUrl: resolvedHeaderUrl ?? undefined,
                        url:
                          resolvedHeaderUrl ?? step1Data.brandImages.header.url,
                      }
                    : null
                }
                onImageChange={handleBackgroundImageChange}
                onImageRemove={() =>
                  saveStepData(1, {
                    ...step1Data,
                    brandImages: { ...step1Data.brandImages, header: null },
                  })
                }
                onEditClick={() => {}}
                onFileSelect={handleBackgroundImageChange}
                // Was a no-op, so the card's "Choose Default Image" button did
                // nothing at all. It now opens the per-category gallery.
                onDefaultPhotoClick={() => setHeroGalleryOpen(true)}
                segmentMode={heroSegmentMode}
                onSegmentModeChange={(mode) => {
                  setHeroSegmentMode(mode);
                  if (onHeroSegmentModeChange) {
                    onHeroSegmentModeChange(mode);
                  }
                }}
                desktopPosition={desktopHeroPosition}
                onDesktopPositionChange={(pos) => {
                  saveStepData(1, {
                    ...step1Data,
                    desktopHeroBackgroundPosition: pos,
                  } as any);
                }}
                mobilePosition={mobileHeroPosition}
                onMobilePositionChange={(pos) => {
                  saveStepData(1, {
                    ...step1Data,
                    mobileHeroBackgroundPosition: pos,
                  } as any);
                }}
              />
            </div>
            {/* The welcome banner's circular portrait. Empty means the category's
                key contact headshot, which is the default — this is only an
                override. Plan-level, so Step 2 writes it through to the plan. */}
            <div
              // The banner's circular portrait override.
              data-edit-anchor={benefitEditAnchor.keyContactImage}
              className="space-y-4 rounded-xl transition-all duration-300"
              onMouseDown={() => focusPreviewField("messaging")}
              onFocusCapture={focusPreviewOnFocus("messaging")}
            >
              <KeyContactImageCard
                value={step1Data.heroPortraitImage || ""}
                defaultImage={keyContactHeadshot}
                onChange={(url) =>
                  saveStepData(1, {
                    ...step1Data,
                    heroPortraitImage: url,
                  } as any)
                }
                clientId={step1Data?.planId}
              />
            </div>
            {/* Hero Overlay Settings */}
            <div
              className="space-y-4"
              onMouseDownCapture={() => focusPreviewField("messaging")}
              onFocusCapture={focusPreviewOnFocus("messaging")}
            >
              <Label className="text-xs font-bold text-foreground">
                Hero Overlay Settings
              </Label>
              <BannerOverlaySettingsCard
                backgroundOpacity={step1Data.heroBackgroundOpacity ?? 1.0}
                containerBlockOpacity={
                  step1Data.heroContainerBlockOpacity ?? 0.67
                }
                containerInverted={step1Data.heroContainerInverted ?? false}
                backgroundInverted={step1Data.heroBackgroundInverted ?? false}
                useGradient={step1Data.heroUseGradient ?? false}
                onSettingsChange={handleOverlaySettingsChange}
              />
            </div>
          </div>
        </div>

        {/* Messaging Section */}
        <div
          ref={sectionsRef.messaging}
          data-edit-anchor={benefitEditAnchor.messaging}
          className={cn(
            "transition-all duration-500 rounded-xl",
            highlightedSection === "messaging"
              ? "ring-2 ring-blue-500/50 scale-[1.01] shadow-lg p-4 -m-4 bg-white dark:bg-gray-800"
              : "",
          )}
        >
          <SectionHeader number={sectionNumber(4)} title="Benefit Messaging" />
          <div className={cn(PANEL_SECTION_CARD, "space-y-6")}>
            <div
              className="space-y-2"
              data-field="benefitTitle"
              ref={benefitTitleRef}
            >
              <Label className="text-xs font-bold text-foreground">
                Intro Headline <span className="text-red-500">*</span>
              </Label>
              <Input
                value={step1Data.benefitTitle || ""}
                onChange={(e) =>
                  saveStepData(1, {
                    ...step1Data,
                    benefitTitle: e.target.value,
                  })
                }
                onFocus={() => focusPreviewField("benefitTitle")}
                destructive={isFieldInvalid("benefitTitle")}
                placeholder="e.g. 401(k) Retirement Plan"
                className={cn(
                  "h-11 shadow-sm border-muted",
                  isFieldInvalid("benefitTitle") &&
                    "border-red-500 dark:border-red-500",
                )}
                maxLength={35}
              />
              <div className="flex justify-end">
                <span
                  className={`text-[11px] tabular-nums ${
                    (step1Data.benefitTitle || "").length >= 33
                      ? "text-red-500"
                      : (step1Data.benefitTitle || "").length < 10
                      ? "text-amber-500"
                      : "text-green-600"
                  }`}
                >
                  {(step1Data.benefitTitle || "").length}/35
                </span>
              </div>
            </div>
            <div
              className="space-y-2"
              data-field="shortDescription"
              ref={shortDescriptionRef}
            >
              <Label className="text-xs font-bold text-foreground">
                Intro Message <span className="text-red-500">*</span>
              </Label>
              <Textarea
                value={step1Data.shortDescription || ""}
                onChange={(e) =>
                  saveStepData(1, {
                    ...step1Data,
                    shortDescription: e.target.value,
                  })
                }
                onFocus={() => focusPreviewField("shortDescription")}
                destructive={isFieldInvalid("shortDescription")}
                placeholder="Provide a helpful overview for employees..."
                className={cn(
                  "min-h-[120px] shadow-sm border-muted leading-relaxed",
                  isFieldInvalid("shortDescription") &&
                    "border-red-500 dark:border-red-500",
                )}
                maxLength={450}
              />
              <div className="flex justify-end">
                <span className="text-[11px] text-muted-foreground tabular-nums">
                  {(step1Data.shortDescription || "").length}/450
                </span>
              </div>
            </div>

            {/* Closing & Signature */}
            <div className="space-y-3 pt-4 border-t border-border">
              <Label className="text-xs font-bold text-foreground">
                Closing & Signature
              </Label>
              <div className="space-y-2">
                <div className="flex items-center space-x-2">
                  <input
                    type="radio"
                    id="emsig-user"
                    name="signatureMode"
                    checked={(step1Data.signatureMode || "user") === "user"}
                    onFocus={() => focusPreviewField("messaging")}
                    onChange={() =>
                      saveStepData(1, { ...step1Data, signatureMode: "user" })
                    }
                    className="h-4 w-4"
                  />
                  <Label
                    htmlFor="emsig-user"
                    className="text-xs font-normal cursor-pointer"
                  >
                    Use Contact&rsquo;s Name & Title
                  </Label>
                </div>
                <div className="flex items-center space-x-2">
                  <input
                    type="radio"
                    id="emsig-custom"
                    name="signatureMode"
                    checked={(step1Data.signatureMode || "user") === "custom"}
                    onFocus={() => focusPreviewField("messaging")}
                    onChange={() =>
                      saveStepData(1, { ...step1Data, signatureMode: "custom" })
                    }
                    className="h-4 w-4"
                  />
                  <Label
                    htmlFor="emsig-custom"
                    className="text-xs font-normal cursor-pointer"
                  >
                    Custom Signature
                  </Label>
                </div>
              </div>

              {(step1Data.signatureMode || "user") === "custom" && (
                <div className="space-y-3 pl-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <Input
                        value={step1Data.customClosing || ""}
                        onChange={(e) =>
                          saveStepData(1, {
                            ...step1Data,
                            customClosing: e.target.value,
                          })
                        }
                        onFocus={() => focusPreviewField("messaging")}
                        placeholder='Closing text e.g. "We hope to inspire you to save!"'
                        className="h-9 shadow-sm border-muted text-xs flex-1"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          saveStepData(1, {
                            ...step1Data,
                            customClosingBold: !(
                              step1Data.customClosingBold ?? true
                            ),
                          })
                        }
                        className={`h-9 w-9 flex items-center justify-center rounded text-xs font-bold transition-colors ${
                          step1Data.customClosingBold ?? true
                            ? "bg-blue-600 text-white"
                            : "border border-gray-300 bg-white text-gray-600 hover:bg-gray-50"
                        }`}
                        title="Bold"
                      >
                        B
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          saveStepData(1, {
                            ...step1Data,
                            customClosingItalic: !step1Data.customClosingItalic,
                          })
                        }
                        className={`h-9 w-9 flex items-center justify-center rounded text-xs italic transition-colors ${
                          step1Data.customClosingItalic
                            ? "bg-blue-600 text-white"
                            : "border border-gray-300 bg-white text-gray-600 hover:bg-gray-50"
                        }`}
                        title="Italic"
                      >
                        I
                      </button>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <Input
                        value={step1Data.customSignatureName || ""}
                        onChange={(e) =>
                          saveStepData(1, {
                            ...step1Data,
                            customSignatureName: e.target.value,
                          })
                        }
                        onFocus={() => focusPreviewField("messaging")}
                        placeholder='Signature name e.g. "[Name] - [Position]"'
                        className="h-9 shadow-sm border-muted text-xs flex-1"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          saveStepData(1, {
                            ...step1Data,
                            customSignatureNameBold:
                              !step1Data.customSignatureNameBold,
                          })
                        }
                        className={`h-9 w-9 flex items-center justify-center rounded text-xs font-bold transition-colors ${
                          step1Data.customSignatureNameBold
                            ? "bg-blue-600 text-white"
                            : "border border-gray-300 bg-white text-gray-600 hover:bg-gray-50"
                        }`}
                        title="Bold"
                      >
                        B
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          saveStepData(1, {
                            ...step1Data,
                            customSignatureNameItalic:
                              !step1Data.customSignatureNameItalic,
                          })
                        }
                        className={`h-9 w-9 flex items-center justify-center rounded text-xs italic transition-colors ${
                          step1Data.customSignatureNameItalic
                            ? "bg-blue-600 text-white"
                            : "border border-gray-300 bg-white text-gray-600 hover:bg-gray-50"
                        }`}
                        title="Italic"
                      >
                        I
                      </button>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <Input
                        value={step1Data.customSignatureCompany || ""}
                        onChange={(e) =>
                          saveStepData(1, {
                            ...step1Data,
                            customSignatureCompany: e.target.value,
                          })
                        }
                        onFocus={() => focusPreviewField("messaging")}
                        placeholder="Company Name"
                        className="h-9 shadow-sm border-muted text-xs flex-1"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          saveStepData(1, {
                            ...step1Data,
                            customSignatureCompanyBold:
                              !step1Data.customSignatureCompanyBold,
                          })
                        }
                        className={`h-9 w-9 flex items-center justify-center rounded text-xs font-bold transition-colors ${
                          step1Data.customSignatureCompanyBold
                            ? "bg-blue-600 text-white"
                            : "border border-gray-300 bg-white text-gray-600 hover:bg-gray-50"
                        }`}
                        title="Bold"
                      >
                        B
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          saveStepData(1, {
                            ...step1Data,
                            customSignatureCompanyItalic: !(
                              step1Data.customSignatureCompanyItalic ?? true
                            ),
                          })
                        }
                        className={`h-9 w-9 flex items-center justify-center rounded text-xs italic transition-colors ${
                          step1Data.customSignatureCompanyItalic ?? true
                            ? "bg-blue-600 text-white"
                            : "border border-gray-300 bg-white text-gray-600 hover:bg-gray-50"
                        }`}
                        title="Italic"
                      >
                        I
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Per-line style controls for "Use Contact's Name & Title" mode */}
              {(step1Data.signatureMode || "user") === "user" && (
                <div className="space-y-2 pl-4">
                  <Label className="text-[11px] text-muted-foreground">
                    Text Style
                  </Label>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted-foreground">
                        Closing
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            saveStepData(1, {
                              ...step1Data,
                              customClosingBold: !(
                                step1Data.customClosingBold ?? true
                              ),
                            })
                          }
                          className={`h-7 w-7 flex items-center justify-center rounded text-[11px] font-bold transition-colors ${
                            step1Data.customClosingBold ?? true
                              ? "bg-blue-600 text-white"
                              : "border border-gray-300 bg-white text-gray-600 hover:bg-gray-50"
                          }`}
                          title="Bold"
                        >
                          B
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            saveStepData(1, {
                              ...step1Data,
                              customClosingItalic:
                                !step1Data.customClosingItalic,
                            })
                          }
                          className={`h-7 w-7 flex items-center justify-center rounded text-[11px] italic transition-colors ${
                            step1Data.customClosingItalic
                              ? "bg-blue-600 text-white"
                              : "border border-gray-300 bg-white text-gray-600 hover:bg-gray-50"
                          }`}
                          title="Italic"
                        >
                          I
                        </button>
                      </div>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted-foreground">
                        Signature Name
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            saveStepData(1, {
                              ...step1Data,
                              customSignatureNameBold:
                                !step1Data.customSignatureNameBold,
                            })
                          }
                          className={`h-7 w-7 flex items-center justify-center rounded text-[11px] font-bold transition-colors ${
                            step1Data.customSignatureNameBold
                              ? "bg-blue-600 text-white"
                              : "border border-gray-300 bg-white text-gray-600 hover:bg-gray-50"
                          }`}
                          title="Bold"
                        >
                          B
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            saveStepData(1, {
                              ...step1Data,
                              customSignatureNameItalic:
                                !step1Data.customSignatureNameItalic,
                            })
                          }
                          className={`h-7 w-7 flex items-center justify-center rounded text-[11px] italic transition-colors ${
                            step1Data.customSignatureNameItalic
                              ? "bg-blue-600 text-white"
                              : "border border-gray-300 bg-white text-gray-600 hover:bg-gray-50"
                          }`}
                          title="Italic"
                        >
                          I
                        </button>
                      </div>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted-foreground">
                        Company Name
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            saveStepData(1, {
                              ...step1Data,
                              customSignatureCompanyBold:
                                !step1Data.customSignatureCompanyBold,
                            })
                          }
                          className={`h-7 w-7 flex items-center justify-center rounded text-[11px] font-bold transition-colors ${
                            step1Data.customSignatureCompanyBold
                              ? "bg-blue-600 text-white"
                              : "border border-gray-300 bg-white text-gray-600 hover:bg-gray-50"
                          }`}
                          title="Bold"
                        >
                          B
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            saveStepData(1, {
                              ...step1Data,
                              customSignatureCompanyItalic: !(
                                step1Data.customSignatureCompanyItalic ?? true
                              ),
                            })
                          }
                          className={`h-7 w-7 flex items-center justify-center rounded text-[11px] italic transition-colors ${
                            step1Data.customSignatureCompanyItalic ?? true
                              ? "bg-blue-600 text-white"
                              : "border border-gray-300 bg-white text-gray-600 hover:bg-gray-50"
                          }`}
                          title="Italic"
                        >
                          I
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Plan Video Section */}
        <div
          ref={sectionsRef.planVideo}
          data-edit-anchor={benefitEditAnchor.video}
          className={cn(
            "transition-all duration-500 rounded-xl",
            highlightedSection === "planVideo"
              ? "ring-2 ring-blue-500/50 scale-[1.01] shadow-lg p-4 -m-4 bg-white dark:bg-gray-800"
              : "",
          )}
        >
          <SectionHeader number={sectionNumber(5)} title="Video Source" />
          <p className="text-[13px] text-muted-foreground mb-6">
            Add the video shown in the journey section, say what it covers, and
            choose a poster image. With no video, the Default Image below is
            shown instead — upload your own or pick one from the gallery.
          </p>

          {/* 4a — Video Source: upload a file or paste a URL. */}
          <div className="space-y-4 mb-6 p-4 border border-muted rounded-lg bg-white dark:bg-gray-800">
            {/* Show on page — hides the whole video section on the portal when off. */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-muted pb-3">
              <div className="flex items-center gap-2">
                <Switch
                  id="plan-video-visible"
                  checked={step1Data.planVideoVisible !== false}
                  onCheckedChange={handlePlanVideoVisibilityChange}
                />
                <Label
                  htmlFor="plan-video-visible"
                  className="cursor-pointer text-xs font-bold text-foreground"
                >
                  Show on page
                </Label>
              </div>
              <span className="text-[11px] text-muted-foreground">
                {step1Data.planVideoVisible !== false
                  ? "The video section is visible on the portal."
                  : "The video section is hidden on the portal."}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <Label className="text-xs font-bold text-foreground">
                Video Source
              </Label>
              <div className="inline-flex overflow-hidden rounded-lg border border-muted">
                <button
                  type="button"
                  aria-pressed={videoSourceMode === "upload"}
                  onClick={() => {
                    focusPreviewField("planVideo");
                    setVideoSourceMode("upload");
                  }}
                  className={cn(
                    "flex h-8 items-center gap-1.5 px-3 text-xs font-medium transition-colors",
                    videoSourceMode === "upload"
                      ? "bg-[#23919C] text-white"
                      : "bg-white text-muted-foreground hover:bg-muted dark:bg-gray-800",
                  )}
                >
                  <Upload className="h-3.5 w-3.5" />
                  Upload File
                </button>
                <button
                  type="button"
                  aria-pressed={videoSourceMode === "url"}
                  onClick={() => {
                    focusPreviewField("planVideo");
                    setVideoSourceMode("url");
                  }}
                  className={cn(
                    "flex h-8 items-center gap-1.5 border-l border-muted px-3 text-xs font-medium transition-colors",
                    videoSourceMode === "url"
                      ? "bg-[#23919C] text-white"
                      : "bg-white text-muted-foreground hover:bg-muted dark:bg-gray-800",
                  )}
                >
                  <Link2 className="h-3.5 w-3.5" />
                  Paste URL
                </button>
              </div>
            </div>

            {videoSourceMode === "upload" ? (
              <div className="space-y-3">
                <div
                  role="button"
                  tabIndex={0}
                  aria-label="Drag a video here or choose a file"
                  onClick={() => videoFileInputRef.current?.click()}
                  onMouseDown={() => focusPreviewField("planVideo")}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      videoFileInputRef.current?.click();
                    }
                  }}
                  onDragOver={handleVideoDragOver}
                  onDragLeave={handleVideoDragLeave}
                  onDrop={handleVideoDrop}
                  className={cn(
                    "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-8 text-center transition-colors",
                    isVideoDragOver
                      ? "border-[#23919C] bg-teal-50/60 dark:bg-teal-900/20"
                      : "border-muted hover:border-[#23919C]/60 hover:bg-muted/40",
                    videoUploading && "pointer-events-none opacity-60",
                  )}
                >
                  <Upload className="h-6 w-6 text-[#23919C]" />
                  <p className="text-sm font-medium">
                    Drag a video or file here
                  </p>
                  <p className="text-xs text-muted-foreground">
                    or click to choose a file · MP4, WebM, OGG
                  </p>
                  {videoUploading && (
                    <div className="mt-2 w-full max-w-xs">
                      <div className="h-2 w-full rounded-full bg-gray-200 dark:bg-gray-700">
                        <div
                          className="h-2 rounded-full bg-[#23919C] transition-all duration-300"
                          style={{ width: `${videoUploadProgress}%` }}
                        />
                      </div>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        Uploading… {videoUploadProgress}%
                      </p>
                    </div>
                  )}
                </div>
                <input
                  ref={videoFileInputRef}
                  type="file"
                  accept="video/*,.mp4,.webm,.ogg"
                  onChange={handlePlanVideoUpload}
                  onFocus={() => focusPreviewField("planVideo")}
                  className="hidden"
                  disabled={videoUploading}
                />
              </div>
            ) : (
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  value={videoUrlDraft}
                  onChange={(e) => setVideoUrlDraft(e.target.value)}
                  onFocus={() => focusPreviewField("planVideo")}
                  placeholder="https://…/video.mp4"
                  className="h-9 flex-1 text-sm"
                />
                <Button type="button" size="sm" onClick={handleApplyVideoUrl}>
                  Use URL
                </Button>
              </div>
            )}

            {step1Data.planVideo && (
              <Card className="border border-muted shadow-sm">
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-center gap-3">
                    <Video className="h-5 w-5 text-blue-600" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">
                        {step1Data.planVideoFileName || "External video"}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Current video source
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleRemovePlanVideo}
                      className="text-destructive hover:text-destructive"
                    >
                      <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                      Remove
                    </Button>
                  </div>
                  <div className="aspect-video overflow-hidden rounded-lg bg-black">
                    <video
                      src={resolvedPlanVideoUrl}
                      poster={resolvedThumbnailUrl || undefined}
                      controls
                      className="h-full w-full object-contain"
                      playsInline
                      preload="metadata"
                    />
                  </div>
                </CardContent>
              </Card>
            )}
          </div>

          {/* 4b — Default Image: what the journey section shows with NO video.
              Shown only while there is no video, so the advisor can see exactly
              what visitors get and change it from here. */}
          {!step1Data.planVideo && (
            <div className="space-y-3 mb-6 p-4 border border-muted rounded-lg bg-white dark:bg-gray-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label className="text-xs font-bold text-foreground">
                  Default Image
                </Label>
                <span className="text-[11px] text-muted-foreground">
                  Shown instead of a video
                </span>
              </div>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={resolvedFallbackImageUrl}
                  alt="Journey section default image"
                  className="h-20 w-36 shrink-0 rounded-md border border-muted object-cover"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">
                    {step1Data.planVideoFallbackImage
                      ? "Your image"
                      : "Category default"}
                  </p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    Upload your own image, or pick one from the gallery with
                    &ldquo;Add Default Image&rdquo;. This is the image visitors
                    see on this benefit page while there is no video.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={fallbackImageBusy}
                  onClick={() => fallbackImageInputRef.current?.click()}
                  onMouseDown={() => focusPreviewField("planVideo")}
                >
                  <Upload className="mr-1.5 h-3.5 w-3.5" />
                  {fallbackImageBusy ? "Processing…" : "Upload Image"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setFallbackGalleryOpen(true)}
                  onMouseDown={() => focusPreviewField("planVideo")}
                >
                  <ImagePlus className="mr-1.5 h-3.5 w-3.5" />
                  Add Default Image
                </Button>
                {step1Data.planVideoFallbackImage && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleRemoveFallbackImage}
                    className="text-destructive hover:text-destructive"
                  >
                    <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                    Remove
                  </Button>
                )}
              </div>
              <input
                ref={fallbackImageInputRef}
                type="file"
                accept="image/*"
                onChange={handleFallbackImageFileChange}
                onFocus={() => focusPreviewField("planVideo")}
                className="hidden"
              />
            </div>
          )}

          {/* 4c + 4d describe a video, so they only appear once one is added:
              without a video there is no runtime to label and no frame to poster.
              (The portal hides the same label — see BenefitsVideoSection.) */}
          {resolvedPlanVideoUrl && (
            <>
              {/* 4b — What's the video about? */}
              <div className="space-y-3 mb-6 p-4 border border-muted rounded-lg bg-white dark:bg-gray-800">
                <Label className="text-xs font-bold text-foreground">
                  {"What's the video about?"}
                </Label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {VIDEO_LABELS.map((label) => (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={step1Data.planVideoLabel === label}
                      onClick={() => handleVideoLabelChange(label)}
                      className={cn(
                        "rounded-lg border px-3 py-2 text-sm font-medium transition-colors",
                        step1Data.planVideoLabel === label
                          ? "border-[#23919C] bg-[#23919C] text-white"
                          : "border-muted bg-white text-muted-foreground hover:border-[#23919C]/60 hover:text-foreground dark:bg-gray-800",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 4c — Thumbnail: uploaded image or a captured video frame. */}
              <div className="space-y-3 mb-6 p-4 border border-muted rounded-lg bg-white dark:bg-gray-800">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <Label className="text-xs font-bold text-foreground">
                    Thumbnail
                  </Label>
                  <div className="inline-flex overflow-hidden rounded-lg border border-muted">
                    <button
                      type="button"
                      aria-pressed={thumbnailMode === "upload"}
                      onClick={() => {
                        focusPreviewField("planVideo");
                        setThumbnailMode("upload");
                      }}
                      className={cn(
                        "flex h-8 items-center gap-1.5 px-3 text-xs font-medium transition-colors",
                        thumbnailMode === "upload"
                          ? "bg-[#23919C] text-white"
                          : "bg-white text-muted-foreground hover:bg-muted dark:bg-gray-800",
                      )}
                    >
                      <ImagePlus className="h-3.5 w-3.5" />
                      Upload Image
                    </button>
                    <button
                      type="button"
                      aria-pressed={thumbnailMode === "frame"}
                      disabled={!resolvedPlanVideoUrl}
                      title={
                        resolvedPlanVideoUrl
                          ? undefined
                          : "Add a video source first"
                      }
                      onClick={() => {
                        focusPreviewField("planVideo");
                        setThumbnailMode("frame");
                      }}
                      className={cn(
                        "flex h-8 items-center gap-1.5 border-l border-muted px-3 text-xs font-medium transition-colors",
                        thumbnailMode === "frame"
                          ? "bg-[#23919C] text-white"
                          : "bg-white text-muted-foreground hover:bg-muted dark:bg-gray-800",
                        !resolvedPlanVideoUrl &&
                          "cursor-not-allowed opacity-50 hover:bg-white dark:hover:bg-gray-800",
                      )}
                    >
                      <Video className="h-3.5 w-3.5" />
                      From Video
                    </button>
                  </div>
                </div>

                {thumbnailMode === "upload" ? (
                  <div className="space-y-2">
                    <Input
                      type="file"
                      accept="image/*"
                      onChange={handleThumbnailFileChange}
                      onFocus={() => focusPreviewField("planVideo")}
                      disabled={thumbnailBusy}
                      className="text-sm"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      JPG, PNG, or WebP. Downscaled to {THUMBNAIL_MAX_EDGE} px.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <video
                      ref={thumbnailVideoRef}
                      src={resolvedPlanVideoUrl || undefined}
                      className="aspect-video w-full rounded-md bg-black"
                      playsInline
                      preload="metadata"
                      onLoadedMetadata={(e) =>
                        setThumbnailDuration(e.currentTarget.duration || 0)
                      }
                    />
                    <input
                      type="range"
                      min={0}
                      max={thumbnailDuration || 0}
                      step={0.1}
                      value={Math.min(
                        thumbnailFrameTime,
                        thumbnailDuration || 0,
                      )}
                      onChange={(e) =>
                        handleThumbnailScrub(Number(e.target.value))
                      }
                      onFocus={() => focusPreviewField("planVideo")}
                      aria-label="Choose the video frame to use"
                      className="w-full accent-[#23919C]"
                    />
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void captureThumbnailFrame()}
                      disabled={thumbnailBusy || !resolvedPlanVideoUrl}
                    >
                      Use This Frame
                    </Button>
                  </div>
                )}

                {resolvedThumbnailUrl && (
                  <div className="flex items-center gap-3 rounded-lg border bg-muted/30 p-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={resolvedThumbnailUrl}
                      alt="Current video thumbnail"
                      className="h-16 w-28 rounded-md object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">Current thumbnail</p>
                      <p className="text-xs text-muted-foreground">
                        Shown before the video plays.
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={handleRemoveThumbnail}
                      className="shrink-0 text-destructive hover:text-destructive"
                    >
                      Remove
                    </Button>
                  </div>
                )}
              </div>
            </>
          )}

          {/* Video Section Overrides */}
          <div className="space-y-4 mb-6 p-4 border border-muted rounded-lg bg-white dark:bg-gray-800">
            <Label className="text-xs font-bold text-foreground">
              Video Section Text
            </Label>
            <p className="text-[11px] text-muted-foreground -mt-2">
              Customize the header, subtitle, and body text shown in the
              Retirement Journey section below the welcome banner.
            </p>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label className="text-[11px] font-medium text-muted-foreground">
                  Header
                </Label>
                <Input
                  value={step1Data.journeyHeader || ""}
                  onChange={(e) =>
                    saveStepData(1, {
                      ...step1Data,
                      journeyHeader: e.target.value,
                    })
                  }
                  onFocus={() => focusPreviewField("journeyHeader")}
                  placeholder="Section Header"
                  className="h-9 shadow-sm border-muted text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-[11px] font-medium text-muted-foreground">
                  Subtitle
                </Label>
                <Input
                  value={step1Data.journeySubtitle || ""}
                  onChange={(e) =>
                    saveStepData(1, {
                      ...step1Data,
                      journeySubtitle: e.target.value,
                    })
                  }
                  onFocus={() => focusPreviewField("journeySubtitle")}
                  placeholder="e.g. Build your future with confidence."
                  className="h-9 shadow-sm border-muted text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-[11px] font-medium text-muted-foreground">
                  Body Text
                </Label>
                <Textarea
                  value={step1Data.journeyBodyText || ""}
                  onChange={(e) =>
                    saveStepData(1, {
                      ...step1Data,
                      journeyBodyText: e.target.value,
                    })
                  }
                  onFocus={() => focusPreviewField("journeyBodyText")}
                  placeholder="Preview of the featured video."
                  className="min-h-[80px] shadow-sm border-muted text-sm leading-relaxed"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Help Cards Section — follows Video Source in this panel's order.
            Its wide Account Access card is driven by the three fields below — the
            SAME stored values Benefit Access & Materials edits (`insurancePlanId`,
            `insuranceLoginUrl` and `providerContact`), so the card and that section
            cannot disagree. */}
        <div
          ref={sectionsRef.helpCards}
          data-edit-anchor={benefitEditAnchor.help}
          className={cn(
            "transition-all duration-500 rounded-xl",
            highlightedSection === "helpCards"
              ? "ring-2 ring-blue-500/50 scale-[1.01] shadow-lg p-4 -m-4 bg-white dark:bg-gray-800"
              : "",
          )}
        >
          <SectionHeader
            number={sectionNumber(6)}
            title="How Can We Help You Today?"
          />
          <p className="text-[13px] text-muted-foreground mb-6">
            Start with the Plan / Group ID the Account Access card prints, where
            its &ldquo;Register or Log In&rdquo; button sends participants, and
            who administers the benefit — then arrange the card layout below.
          </p>

          <div className="space-y-4 rounded-lg border border-muted bg-white p-4 dark:bg-gray-800">
            {/* Is this card on the page at all? The layout's own flag, so the
                Card Layout checkbox below reads back the state chosen here. */}
            <div className="flex items-start gap-2.5 rounded-md border border-muted bg-muted/20 p-3">
              <Checkbox
                id="account-access-visible"
                data-testid="account-access-visible"
                checked={accountAccessVisible}
                onCheckedChange={(checked) => {
                  // The card lives in "How Can We Help You Today?".
                  focusPreviewField("helpCards");
                  setAccountAccessVisible(checked === true);
                }}
                className="mt-0.5"
              />
              <div className="space-y-0.5">
                <Label
                  htmlFor="account-access-visible"
                  className="text-xs font-bold text-foreground"
                >
                  Show the Account Access card
                </Label>
                <p className="text-[11px] text-muted-foreground">
                  Untick to take the card off the page. The fields below stay
                  saved and the card keeps its place, so ticking it again brings
                  it straight back — and the remaining cards re-fill the rows
                  while it is hidden.
                </p>
              </div>
            </div>

            {/* The Plan / Group ID, login URL and provider describe the Account
                Access card, so they hide with it — a short height/fade animation
                keeps the toggle from jumping the panel. */}
            <AnimatePresence initial={false}>
              {accountAccessVisible && (
                <motion.div
                  key="account-access-fields"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{
                    duration: 0.25,
                    ease: [0.22, 1, 0.36, 1] as [number, number, number, number],
                  }}
                  className="overflow-hidden"
                >
                  <div className="space-y-4 pt-1">
            {/* Plan / Group ID — printed as "PLAN / GROUP ID: …" on the card. */}
            <div className="space-y-2">
              <Label className="text-xs font-bold text-foreground">
                Plan / Group ID
              </Label>
              <Input
                value={step1Data.insurancePlanId || ""}
                onChange={(e) => {
                  // The same xxxx-xxxx-xxxx formatting the Section 6 field applies,
                  // so both views of this one value always look identical.
                  const raw = e.target.value
                    .replace(/[^a-zA-Z0-9]/g, "")
                    .toUpperCase()
                    .slice(0, 12);
                  const groups: string[] = [];
                  for (let i = 0; i < raw.length; i += 4) {
                    groups.push(raw.slice(i, i + 4));
                  }
                  saveStepData(1, {
                    ...step1Data,
                    insurancePlanId: groups.join("-"),
                  });
                }}
                onFocus={() => focusPreviewField("insurancePlanId")}
                placeholder="xxxx-xxxx-xxxx"
                className="h-11 shadow-sm border-muted font-mono tracking-wider"
              />
              <p className="text-[11px] text-muted-foreground">
                This appears as &ldquo;PLAN / GROUP ID: [value]&rdquo; on the
                Account Access card.
              </p>
            </div>

            {/* Required — the card's CTA destination. This is the element the
                required-field validation scrolls to. */}
            <div
              className="space-y-2"
              ref={insuranceLoginUrlRef}
              data-field="insuranceLoginUrl"
            >
              <Label className="text-xs font-bold text-foreground">
                Register or Log In Button URL{" "}
                <span className="text-red-500">*</span>
              </Label>
              <Input
                value={step1Data.insuranceLoginUrl || ""}
                onChange={(e) =>
                  saveStepData(1, {
                    ...step1Data,
                    insuranceLoginUrl: e.target.value,
                  })
                }
                onFocus={() => focusPreviewField("insuranceLoginUrl")}
                placeholder="e.g. https://portal.empower.com/auth/login"
                destructive={isFieldInvalid("insuranceLoginUrl")}
                data-field="insuranceLoginUrl"
                type="url"
                className={cn(
                  "h-11 shadow-sm border-muted",
                  isFieldInvalid("insuranceLoginUrl") &&
                    "border-red-500 dark:border-red-500",
                )}
              />
              <p className="text-[11px] text-muted-foreground">
                Required. Where the &ldquo;Register or Log In&rdquo; button
                sends participants.
              </p>
            </div>

            {/* Provider / Recordkeeper — the "Administered by …" line. */}
            <div className="space-y-3 border-t pt-4">
              <div>
                <Label className="text-xs font-bold text-foreground">
                  Provider / Recordkeeper
                </Label>
                <p className="text-[11px] text-muted-foreground mt-1">
                  The company that administers this benefit — the card shows it
                  as &ldquo;Administered by …&rdquo;.
                </p>
              </div>
              <Input
                value={step1Data.providerContact?.companyName || ""}
                onChange={(e) =>
                  saveStepData(1, {
                    ...step1Data,
                    providerContact: {
                      ...(step1Data.providerContact || {}),
                      companyName: e.target.value,
                    },
                  })
                }
                // "Administered by …" on the card — the preview scrolls to it.
                onFocus={() => focusPreviewField("providerContact")}
                placeholder="e.g. Voya, Empower, Principal, Fidelity"
                className="h-11 shadow-sm border-muted"
              />
              <div className="grid grid-cols-2 gap-3">
                <Input
                  value={step1Data.providerContact?.contactName || ""}
                  onChange={(e) =>
                    saveStepData(1, {
                      ...step1Data,
                      providerContact: {
                        ...(step1Data.providerContact || {}),
                        contactName: e.target.value,
                      },
                    })
                  }
                  onFocus={() => focusPreviewField("providerContact")}
                  placeholder="Provider contact (optional)"
                  className="h-11 shadow-sm border-muted"
                />
                <Input
                  type="tel"
                  // Capped at a formatted 10-digit US number.
                  maxLength={14}
                  value={formatPhoneNumber(
                    step1Data.providerContact?.phone || "",
                  )}
                  onChange={(e) => {
                    const digits = normalizePhoneNumber(e.target.value);
                    if (digits.length > 10) return;
                    saveStepData(1, {
                      ...step1Data,
                      providerContact: {
                        ...(step1Data.providerContact || {}),
                        phone: digits,
                      },
                    });
                  }}
                  onFocus={() => focusPreviewField("providerContact")}
                  placeholder="Provider phone (optional)"
                  className="h-11 shadow-sm border-muted"
                />
              </div>
            </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Card layout, AFTER the Account Access fields: the fields name what
              the card shows, so the advisor sets them first and arranges the
              cards they belong to underneath. */}
          <div
            className="mt-4 rounded-lg border border-muted bg-white p-4 dark:bg-gray-800"
            // Arranging the cards (order, show/hide, columns) is an edit of the
            // benefit hub's "How Can We Help You Today?" section.
            onMouseDownCapture={() => focusPreviewField("helpCards")}
            onFocusCapture={focusPreviewOnFocus("helpCards")}
          >
            <HelpCardLayoutEditor
              value={helpCardLayoutValue}
              // The plan, so "Edit Topic" can upload a document for one card.
              planId={step1Data.planId}
              // 3 or 4 across, stored beside the layout it belongs to.
              columns={step1Data.helpCardColumns}
              onColumnsChange={(helpCardColumns) =>
                saveStepData(1, { ...step1Data, helpCardColumns } as any)
              }
              // The benefit being created/edited, so `[Benefit Category]` reads
              // "Retirement Account Access" (or the advisor's Custom name).
              category={helpCardCategoryLabelValue}
              // Exactly the Featured cards Quick Access lists, plus Account
              // Access — so an advisor can never arrange a card that is not on
              // the page, and a promoted question appears here straight away.
              catalog={featuredCardCatalog}
              // The show/hide checkbox is offered here too: it writes the layout's
              // own `enabled` flag, which the portal section reads, so it hides a
              // card without touching its Featured membership.
              showEnabledToggle
              // Only a placement can be sent back to Quick Answers; Account Access
              // is synthesised, and the editor leaves its button out.
              onMoveToQuickAnswers={
                featuredCardCatalog ? moveCardToQuickAnswers : undefined
              }
              // The card being written: its button spins until the save settles.
              movingCardId={demotingCardId}
              // This plan's Featured placements, so each row can edit its own text
              // (title / card line / answer), saved per plan.
              topics={featuredSource?.featured}
              media={featuredBoard.data?.media}
              // AWAIT the write: the dialog must not close until the cache holds the
              // saved copy, or reopening it within the round trip shows the old text.
              onSaveText={async (topic, values) => {
                if (!step1Data.planId || !quickAnswersLocation) return;
                const overrides = overridesFromTextValues(topic, values);
                if (Object.keys(overrides).length === 0) return;
                try {
                  await saveTopicText({
                    planId: step1Data.planId,
                    location: quickAnswersLocation,
                    topicId: topic.topicId,
                    overrides,
                    onBoardChange: handleTopicsBoardChange,
                    onSaved: () => onTopicsSaved?.(),
                  });
                } catch (error: unknown) {
                  const copy = describeBenefitsActionError(error, {
                    title: "Couldn’t save that text",
                    description:
                      "Your edit is still in the dialog. Check your connection, then try again.",
                  });
                  toast.error(copy.title, { description: copy.description });
                  // Re-throw so the dialog stays open and the edit is not lost.
                  throw error;
                }
              }}
              // Live preview while the text editor is open: an added/removed step
              // (or any text change) reaches the page beside the panel at once.
              onPreviewText={(topic, values) => {
                const board = featuredSource;
                if (!board) return;
                handleTopicsBoardChange(
                  replaceTopicInBoard(
                    board,
                    previewTopicFromValues(topic, values),
                  ),
                );
              }}
              onChange={(helpCards) => {
                saveStepData(1, { ...step1Data, helpCards } as any);

                // The order is arranged HERE, so it has to reach the placements
                // too — the Featured list in Quick Access reads the same board.
                const board = featuredSource;
                if (
                  !board ||
                  board.featured.length === 0 ||
                  !step1Data.planId ||
                  !quickAnswersLocation
                ) {
                  return;
                }
                const topicIdBySlug = new Map(
                  board.featured.map((topic) => [
                    topic.slug.replace(/^sys\./, ""),
                    topic.topicId,
                  ]),
                );
                const orderedTopicIds = helpCards
                  .map((entry) => topicIdBySlug.get(entry.id))
                  .filter((topicId): topicId is string => Boolean(topicId));
                if (orderedTopicIds.length !== board.featured.length) return;

                // Only an actual REORDER belongs on the board. A show/hide toggle, a
                // new primary or an edge flip re-orders the LAYOUT, not the
                // placements — writing that here is what shuffled the Featured cards
                // after an unrelated tweak. Compare the order with the primary's
                // edge removed, so only a real drag counts as a change.
                const layoutPrimaryId =
                  helpCards.find((entry) => entry.primary)?.id ?? "";
                const primaryTopicId = topicIdBySlug.get(layoutPrimaryId);
                const withoutPrimary = (ids: (string | undefined)[]) =>
                  ids.filter(
                    (id): id is string => Boolean(id) && id !== primaryTopicId,
                  );
                const nextRest = withoutPrimary(orderedTopicIds);
                const currentRest = withoutPrimary(
                  board.featured.map((topic) => topic.topicId),
                );
                const orderChanged =
                  nextRest.length !== currentRest.length ||
                  nextRest.some((id, index) => id !== currentRest[index]);
                if (!orderChanged) return;

                void reorderFeaturedCards({
                  planId: step1Data.planId,
                  location: quickAnswersLocation,
                  board,
                  orderedTopicIds,
                  // The page beside the panel renders from the BENEFIT payload, so
                  // the new order has to reach that cache too — otherwise the grid
                  // only catches up on a reload.
                  onBoardChange: handleTopicsBoardChange,
                }).catch((error: unknown) => {
                  const copy = describeBenefitsActionError(error, {
                    title: "Couldn’t save the card order",
                    description:
                      "Your layout is still on screen. Check your connection, then try again.",
                  });
                  toast.error(copy.title, { description: copy.description });
                });
              }}
            />

            <QuickAnswersDestinationDialog
              open={pendingDemotion !== null}
              topicTitle={pendingDemotion?.title ?? ""}
              groups={demotionGroups}
              onPick={moveIntoQuickAnswers}
              onCancel={() => setPendingDemotion(null)}
            />
          </div>
        </div>

        {/* Quick Answers Section (TF-3).
            The long tail of questions, grouped — the other half of the same placement
            table Section 4 arranges. It writes placements directly rather than the
            wizard's `faqs` draft, because a question needs a group and an order that
            the legacy FAQ array cannot express, and because promoting one to a
            Featured card has to remove it from here.

            `mode="answers"` on purpose: Section 6's Card Layout already owns which
            cards are Featured and in what order, so this half edits ONLY the grouped
            questions. A second Featured list here could only disagree with it. */}
        {quickAnswersLocation && step1Data.planId && (
          <div
            ref={sectionsRef.quickAnswers}
            data-edit-anchor={benefitEditAnchor.quickAnswers}
            className={cn(
              "transition-all duration-500 rounded-xl",
              highlightedSection === "quickAnswers"
                ? "ring-2 ring-blue-500/50 scale-[1.01] shadow-lg p-4 -m-4 bg-white dark:bg-gray-800"
                : "",
            )}
          >
            <SectionHeader
              number={sectionNumber(7)}
              title="Get Quick Answers to Common Benefits Questions"
            />
            <p className="text-[13px] text-muted-foreground mb-6">
              Every other question about this benefit, grouped and searchable.
              Move one to &ldquo;Featured card&rdquo; to promote it into the card
              grid above, or to &ldquo;Hidden&rdquo; to take it off the page.
            </p>
            <div
              className="rounded-lg border border-muted bg-white p-4 dark:bg-gray-800"
              // Question edits and moves change the hub's "Get Quick Answers" band.
              onMouseDownCapture={() => focusPreviewField("quickAnswers")}
              onFocusCapture={focusPreviewOnFocus("quickAnswers")}
            >
              <QuickAnswersBuilder
                planId={step1Data.planId}
                location={quickAnswersLocation}
                // The questions half only — the Featured cards are arranged in
                // Section 6, so they are not listed a second time here.
                mode="answers"
                onSaved={onTopicsSaved}
                onBoardChange={handleTopicsBoardChange}
              />
            </div>
          </div>
        )}

        {/* Benefit Documents — the plan's own files, exactly the ones the hub's
            "Documents & Forms" band lists. Portal only: these are `Document` rows
            on the plan rather than draft fields, so the section writes the library
            itself (AI-named upload, list, preview, replace, delete) and the page
            beside the panel re-reads it. Nothing here waits for Save. */}
        {benefitDocumentsSection && (
          <div
            ref={sectionsRef.benefitDocuments}
            data-edit-anchor={benefitEditAnchor.documents}
            className={cn(
              "transition-all duration-500 rounded-xl",
              highlightedSection === "benefitDocuments"
                ? "ring-2 ring-blue-500/50 scale-[1.01] shadow-lg p-4 -m-4 bg-white dark:bg-gray-800"
                : "",
            )}
          >
            <SectionHeader number={sectionNumber(8)} title="Benefit Documents" />
            <p className="text-[13px] text-muted-foreground mb-6">
              The files participants find under Documents & Forms on this
              benefit&rsquo;s page. Upload one from your computer — its name is
              filled in for you — or review, replace and remove what is already
              there. Changes reach the page as soon as they are made.
            </p>
            <div className="rounded-lg border border-muted bg-white p-4 dark:bg-gray-800">
              {benefitDocumentsSection}
            </div>
          </div>
        )}

        {/* Have Questions? Section — the band that closes the page, and how its KEY
            CONTACT is drawn. A benefit-level setting: it rides the Benefit row's
            `keyContactCardStyle` out to whichever hub page renders this benefit. */}
        <div
          ref={sectionsRef.haveQuestions}
          data-edit-anchor={benefitEditAnchor.haveQuestions}
          className={cn(
            "transition-all duration-500 rounded-xl",
            highlightedSection === "haveQuestions"
              ? "ring-2 ring-blue-500/50 scale-[1.01] shadow-lg p-4 -m-4 bg-white dark:bg-gray-800"
              : "",
          )}
          // The style is drawn on the closing "Have Questions?" band.
          onFocusCapture={focusPreviewOnFocus("haveQuestions")}
        >
          <SectionHeader
            number={sectionNumber(benefitDocumentsSection ? 9 : 8)}
            title="Have Questions?"
          />
          <p className="text-[13px] text-muted-foreground mb-6">
            The people who close the page for this benefit, taken from its
            support contacts. Its key contact can be drawn like everyone else,
            or highlighted so they stand out from the row.
          </p>
          <div className="space-y-3 rounded-lg border border-muted bg-white p-4 dark:bg-gray-800">
            <Label className="text-xs font-bold text-foreground">
              Key contact card style
            </Label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {KEY_CONTACT_CARD_STYLE_CHOICES.map((choice) => {
                const isActive =
                  normalizeKeyContactCardStyle(
                    step1Data.keyContactCardStyle,
                  ) === choice.value;
                return (
                  <button
                    key={choice.value}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => {
                      // The style is drawn on the closing "Have Questions?" band.
                      focusPreviewField("haveQuestions");
                      saveStepData(1, {
                        ...step1Data,
                        keyContactCardStyle: choice.value,
                      });
                    }}
                    className={cn(
                      "rounded-lg border px-3 py-2 text-left transition-colors",
                      isActive
                        ? "border-[#23919C] bg-[#23919C] text-white"
                        : "border-muted bg-white text-muted-foreground hover:border-[#23919C]/60 hover:text-foreground dark:bg-gray-800",
                    )}
                  >
                    <span className="block text-sm font-medium">
                      {choice.label}
                    </span>
                    <span
                      className={cn(
                        "mt-0.5 block text-[11px] leading-snug",
                        isActive ? "text-white/80" : "text-muted-foreground",
                      )}
                    >
                      {choice.hint}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Default-image gallery for the journey section's no-video image. Its
          trigger is the "Add Default Image" button in the Video Source section,
          so the dialog is mounted with the panel. Same per-category imagery Step
          1 offers for the header background. */}
      <ModalGallery
        open={fallbackGalleryOpen}
        onOpenChange={setFallbackGalleryOpen}
        images={heroGalleryImages}
        onSelect={(url) => {
          // Stored as chosen; a gallery entry is already a stable path/URL, so
          // nothing needs uploading. Uploads take the file-input path above.
          focusPreviewField("planVideo");
          saveStepData(1, { ...step1Data, planVideoFallbackImage: url });
          setFallbackGalleryOpen(false);
        }}
      />

      {/* Default-photo gallery for the Header Background. Its trigger lives inside
                the upload card's empty state, so the dialog is mounted with the panel. */}
      <ModalGallery
        open={heroGalleryOpen}
        onOpenChange={setHeroGalleryOpen}
        images={heroGalleryImages}
        onSelect={(url) => {
          // Applied as chosen, uncropped — the banner paints this with
          // `background-size: cover`, so any framing is preserved rather than
          // lost to a crop the advisor did not ask for. Their own upload path
          // goes through the card's "New Image" control.
          handleBackgroundImageChange({
            url,
            fileName: "default-header.jpg",
            fileSize: 0,
            width: 0,
            height: 0,
            recommendedSize: "1920×1080 px",
            status: "ok",
            warnings: [],
          });
        }}
      />

      {extraSections?.map((section, index) => (
        <div
          key={section.title}
          // The same address the page beside the panel uses to scroll here, so the
          // page's blue edit affordances work on this panel too.
          data-section-id={portalSectionId(section.title)}
          className="mt-8 border-t pt-6"
        >
          <SectionHeader
            // Numbered after the last real section, whichever panel it is: the
            // portal's documents section takes slot 8 and pushes these along.
            number={sectionNumber(benefitDocumentsSection ? 10 : 9) + index}
            title={section.title}
          />
          {section.content}
        </div>
      ))}
    </EditorPanelWrapper>
  );
}
