"use client";

import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useSession } from "next-auth/react";
import { useNewClientWizardStore } from "@/lib/new-client-wizard-store";
import {
  resolveContactCompanyName,
  isLoggedInUserContact,
} from "@/lib/resolve-contact-company-name";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  GripVertical,
  LayoutGrid,
  Eye,
  ChevronDown,
  ChevronUp,
  Palette,
  Monitor,
  Smartphone,
  Pencil,
} from "lucide-react";
import { BenefitsCategory, KeyContact } from "@/types/new-client-wizard";
import { cn } from "@/lib/utils";
import {
  WIZARD_HEADER_HEIGHT_CLASS,
  WIZARD_HEADER_HEIGHT_PX,
} from "@/lib/app-header-height";
import { usePreviewEditorLayout } from "@/lib/preview-editor-layout";
import { useContactStyles } from "../sections/hooks/use-contact-styles";
import { EditorPanelWrapper } from "../sections/components/editor-panel-wrapper";
import { ContactSectionEditor } from "../sections/components/contact-section-editor";
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
  MeasuringStrategy,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  arrayMove,
  rectSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { PrimaryContactCard } from "@/components/pages/my-benefits-team/primary-contact-card";
import { BenefitContactCard } from "@/components/pages/client-portal/sections/benefit-contact-card";
import {
  supportCardColumnClass,
  supportCardSize,
  supportContactShowsCta,
  type SupportCardSize,
} from "@/lib/support-card-layout";
import {
  KEY_CONTACT_CARD_STYLE_CHOICES,
  type KeyContactCardStyle,
} from "@/lib/key-contact-card-style";
import { PortalHeader } from "@/components/pages/client-portal/sections/portal-header";
import {
  PREVIEW_SAFE_AREA_BOTTOM,
  PREVIEW_SAFE_AREA_TOP,
} from "@/lib/preview-safe-areas";
import {
  PREVIEW_PHONE_INNER_HEIGHT,
  PREVIEW_PHONE_REFERENCE_WIDTH,
  PREVIEW_PHONE_SCALE,
  PREVIEW_PHONE_SCREEN_HEIGHT,
  PREVIEW_PHONE_WIDTH,
} from "@/lib/preview-phone-frame";

interface NewClientStep3dProps {
  errorFields?: string[];
  onNext?: () => void;
  /**
   * Accepted for the wizard's own navigation. The preview no longer draws a
   * "Back to Categories" button — the stepper above it already moves back, and
   * the button sat under the phone where it read as part of the preview.
   */
  onBack?: () => void;
}

interface LayoutOption {
  id: number;
  name: string;
  description: string;
  preview: React.ReactNode;
}

/** Preview layout constants — mirrors step-2 pattern */
/**
 * The preview canvas is 1200px wide: after its 2rem padding and the Card's own
 * padding, the contact cards get the same ~1088px the portal's My Benefits Team
 * page gives them (`mx-auto max-w-6xl px-8`), so a card in this preview is the
 * size of the same card on the live page instead of a shrunken version of it.
 */
const DESKTOP_PREVIEW_WIDTH = 1200;
const HEADER_HEIGHT = WIZARD_HEADER_HEIGHT_PX;
const BOTTOM_NAV_HEIGHT = 72;

// ==================== SLOT SYSTEM ====================

type CardSlotType = "primary" | "large" | "small";

interface CardSlot {
  id: string;
  type: CardSlotType;
  gridPosition?: {
    row?: number;
    col?: number;
    colSpan?: number;
  };
}

interface ContactPlacement {
  slotId: string;
  contactId: string | number;
}

// Slot definitions for each layout
const getSlotsForLayout = (
  layoutId: number,
  maxContacts: number,
): CardSlot[] => {
  const slots: CardSlot[] = [];

  if (layoutId === 0 || layoutId === 1) {
    // Default Layout: 1 primary + every other contact as a small card (no cap).
    slots.push({ id: "slot-0", type: "primary" });
    for (let i = 1; i < maxContacts; i++) {
      slots.push({ id: `slot-${i}`, type: "small" });
    }
  } else if (layoutId === 4) {
    // Layout 4: 2 large (top row) + 3 small (bottom row)
    slots.push({ id: "slot-0", type: "large" });
    slots.push({ id: "slot-1", type: "large" });
    for (let i = 2; i < Math.min(5, maxContacts); i++) {
      slots.push({ id: `slot-${i}`, type: "small" });
    }
  } else if (layoutId === 2) {
    // Layout 2: every contact as a large horizontal card (no cap; wraps in the
    // responsive grid).
    for (let i = 0; i < maxContacts; i++) {
      slots.push({ id: `slot-${i}`, type: "large" });
    }
  } else if (layoutId === 3) {
    // Layout 3: All small vertical
    for (let i = 0; i < Math.min(8, maxContacts); i++) {
      slots.push({ id: `slot-${i}`, type: "small" });
    }
  }

  return slots;
};

// ==================== HELPERS ====================

/** Whether a contact is the wizard's "Main Contact" (Plan Sponsor or Third
 *  Party / Someone Else). The Main Contact is pinned to the leading/primary
 *  slot and is never draggable, regardless of the chosen layout. */
function isMainContactType(contact: any): boolean {
  const cats: BenefitsCategory[] =
    contact?.benefitsCategories ||
    (contact?.benefitsCategory ? [contact.benefitsCategory] : []);
  return (
    cats.includes("Company / Plan Sponsor") ||
    cats.includes("Third Party Contact")
  );
}

// ==================== COMPONENTS ====================

function SortablePreviewCard({
  id,
  children,
  isDragging: externalIsDragging,
  onEdit,
  disabled = false,
  controlsAboveCard = false,
}: {
  id: string | number;
  /**
   * The card to render. It receives the control row (drag handle at the start, Edit
   * at the end) so the CONTROLS land INSIDE the card — the card components take them
   * through their `topControls` slot.
   */
  children: (controls: React.ReactNode) => React.ReactNode;
  isDragging?: boolean;
  onEdit?: () => void;
  /** When true the card cannot be dragged (e.g. the static Main Contact). */
  disabled?: boolean;
  /**
   * Draw the drag handle / Edit row ABOVE the card instead of inside its frame.
   *
   * The phone preview asks for this: in a 200 px screen the row took a third of
   * the card and pushed the name and benefit pills into what was left.
   */
  controlsAboveCard?: boolean;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id, disabled });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging || externalIsDragging ? 0.5 : 1,
  };

  const dragHandleListeners = {
    ...listeners,
    onPointerDown: (e: React.PointerEvent) => {
      e.stopPropagation();
      if (listeners?.onPointerDown) {
        listeners.onPointerDown(e as any);
      }
    },
  };

  // Shared drag handle (positioning applied by the caller context). Hidden for
  // disabled (static) cards — the Main Contact is never draggable.
  const dragHandle = disabled ? null : (
    <div
      {...dragHandleListeners}
      className={cn(
        "cursor-grab active:cursor-grabbing",
        "bg-gray-200 hover:bg-gray-300 dark:bg-gray-700 dark:hover:bg-gray-600 rounded-md p-1.5 transition-all shadow-sm",
        "opacity-70 group-hover:opacity-100",
        (isDragging || externalIsDragging) &&
          "opacity-100 bg-gray-300 dark:bg-gray-600",
      )}
      style={{
        touchAction: "none",
      }}
      title="Drag to reorder"
    >
      <GripVertical className="w-4 h-4 text-gray-700 dark:text-gray-300" />
    </div>
  );

  // Shared edit button (positioning applied by the caller context)
  const editButton = onEdit ? (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onEdit();
      }}
      className="bg-white border border-gray-300 rounded-md px-2 py-1 text-xs font-medium text-gray-600 hover:bg-gray-100 hover:text-accent-blue shadow-sm"
      title="Edit this contact"
    >
      <Pencil className="w-3 h-3 inline mr-1" />
      Edit
    </button>
  ) : null;

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        "relative w-full min-w-0 h-full group",
        !disabled && "cursor-grab active:cursor-grabbing",
        (isDragging || externalIsDragging) && "cursor-grabbing",
      )}
      {...(disabled ? {} : attributes)}
      {...(disabled ? {} : listeners)}
    >
      {/* The control row: drag handle at the START, Edit button at the END, no
          background of its own. It is handed to the card, which draws it inside its
          own frame above the benefit pills, so nothing sits on top of the card and
          nothing floats outside it. */}
      {controlsAboveCard ? (
        <>
          {/* On the phone the row sits ABOVE the card instead of inside it: at
              200 px the handle and the Edit button took a third of the card and
              squeezed the name and benefit pills. Outside it they cost nothing. */}
          <div className="mb-2 mt-4 flex w-full items-center justify-between gap-2">
            <span className="opacity-70 transition-opacity group-hover:opacity-100">
              {dragHandle}
            </span>
            {editButton && <span>{editButton}</span>}
          </div>
          {children(null)}
        </>
      ) : (
        children(
          <div className="flex w-full items-center justify-between gap-2">
            <span className="opacity-70 transition-opacity group-hover:opacity-100">
              {dragHandle}
            </span>
            {/* Always visible: on a touch device there is no hover, and the
                advisor should not have to guess that the card is editable. */}
            {editButton && <span>{editButton}</span>}
          </div>,
        )
      )}
    </div>
  );
}

// Universal card renderer based on slot type
function RenderCardBySlot({
  slot,
  contact,
  brandColor,
  secondaryColor,
  appointmentLink,
  companyName,
  logoScale,
  index,
  baselineBackgroundColor,
  compact,
  mobileVariant,
  highlighted = false,
  cardSize,
  equalHeight,
  controls,
}: {
  slot: CardSlot;
  contact: any;
  brandColor: string;
  secondaryColor: string;
  appointmentLink: string;
  companyName: string;
  logoScale?: number;
  index?: number;
  baselineBackgroundColor?: string;
  /** When true, SmallVerticalCard uses compact sizing (reduced padding, avatar, text) */
  compact?: boolean;
  /** Phone card design — same prop the live My Benefits Team mobile layouts pass. */
  mobileVariant?: "wide" | "compact";
  /**
   * The key-contact card style, previewed here: `true` fills the card with the
   * plan's primary colour and inverts its contents. View-only — the real setting
   * lives on each benefit (its Have Questions? section).
   */
  highlighted?: boolean;
  /**
   * Element tier for a support card, from how many share its row — the exact value
   * the live page's rows compute (`supportCardSize(count)`), so a card is the same
   * size here as it is on My Benefits Team.
   */
  cardSize?: SupportCardSize;
  /** Level a row's cards when any of them draws a CTA — the live page's rule. */
  equalHeight?: boolean;
  /** The wizard's drag / Edit row, drawn INSIDE the card by its `topControls` slot. */
  controls?: React.ReactNode;
}) {
  // Use index to determine visual primary status (first item is always primary)
  const isPrimaryContact = index === 0;
  const contactWithProps = {
    ...contact,
    isPrimary: isPrimaryContact,
  };

  // NO category chip is drawn by the preview any more: both card types (the primary's
  // `PrimaryContactCard` and the support cards' `BenefitContactCard`) print the pills
  // themselves, exactly as the portal does, so an overlay here would double the tag.

  switch (slot.type) {
    case "primary":
      return (
        // cursor-pointer across the entire primary card so the pointer never
        // "disappears" over the card background — matches the small/large cards,
        // which set cursor-pointer on their whole surface. Interactive children
        // (profile picture, links, CTA) keep their own pointers on top.
        <div className="relative w-full h-full cursor-pointer">
          <PrimaryContactCard
            contact={contactWithProps}
            brandColor={brandColor}
            secondaryColor={secondaryColor}
            appointmentLink={appointmentLink}
            companyName={companyName}
            logoScale={logoScale}
            baselineBackgroundColor={baselineBackgroundColor}
            compact={true}
            highlighted={highlighted}
            topControls={controls}
            // The card reads the tag from THESE props (not from the contact), so the
            // preview has to hand them over or the main card shows no benefit at all.
            categoryLabel={contact.categoryLabel}
            categoryList={contact.categoryList}
          />
        </div>
      );
    // Support cards (every card but the main contact) ARE the live page's card —
    // same component, same props the My Benefits Team layouts pass — so a card in
    // this preview cannot drift from the one the employee sees.
    case "large":
    case "small":
      return (
        <BenefitContactCard
          contact={contactWithProps}
          brandColor={brandColor}
          secondaryColor={secondaryColor}
          // The portal's CTAs wear the plan's PRIMARY colour (see `HaveQuestions`).
          ctaColor={brandColor}
          appointmentLink={appointmentLink}
          companyName={companyName}
          index={index}
          disableAnimation={true}
          baselineBackgroundColor={baselineBackgroundColor}
          compact={compact}
          size={cardSize}
          equalHeight={equalHeight}
          mobileVariant={mobileVariant}
          placement="team"
          highlighted={highlighted}
          topControls={controls}
        />
      );
    default:
      return null;
  }
}

// ==================== MAIN COMPONENT ====================

export function NewClientStep3d({
  errorFields = [],
  onNext,
  onBack,
}: NewClientStep3dProps) {
  const {
    stepData,
    saveStepDataLocally,
    saveStepDataToServer,
    saveAsDraft,
    currentStep,
    advisorProfile,
  } = useNewClientWizardStore();

  // Currently logged-in user — used to show the user's Organization Name on
  // their own contact card instead of the plan/contact company name.
  // The advisor profile (loaded into the wizard store) is a reliable fallback
  // for the org name when the session hasn't been refreshed with it yet.
  const { data: session } = useSession();
  const currentUserEmail =
    session?.user?.email || (advisorProfile as any)?.email || null;
  const currentUserOrgName =
    session?.user?.organizationName ||
    (advisorProfile as any)?.organizationName ||
    null;
  // Seeded advisor contacts store the *organization* email, not the login email,
  // so the org-name override must match on both.
  const currentUserOrgEmail =
    session?.user?.organizationEmail ||
    (advisorProfile as any)?.organizationEmail ||
    null;
  const currentUserEmails = [currentUserEmail, currentUserOrgEmail].filter(
    Boolean,
  ) as string[];

  // The logged-in user's OWN designations (User.designations, via the profile).
  // Their seeded contact row was built without them, and a draft seeded before
  // that was fixed still holds the old row — so their own card reads the live
  // values instead of the stored copy, exactly as its org name and logo do.
  const currentUserDesignations = useMemo(() => {
    const raw =
      (advisorProfile as any)?.designations ??
      (advisorProfile as any)?.user?.designations;
    return Array.isArray(raw)
      ? raw.filter(
          (value: unknown): value is string =>
            typeof value === "string" && value.trim().length > 0,
        )
      : [];
  }, [advisorProfile]);

  // Show skeleton when this step becomes active (step3SubStep === "step3d")
  const step3SubStep = (stepData as any)?.step3SubStep?.step3SubStep;
  const isStep3dActive = step3SubStep === "step3d";
  const [showPreviewSkeleton, setShowPreviewSkeleton] = useState(false);
  /**
   * PREVIEW ONLY — which key-contact card style the advisor is looking at.
   *
   * The saved style lives on each benefit (its Section 8), and this wizard step
   * is plan-level: there is no benefit in scope to read it from. The control exists
   * so the advisor can see both looks of the key contact's card here; nothing about
   * it is persisted or saved with the client.
   */
  const [keyContactStyle, setKeyContactStyle] =
    useState<KeyContactCardStyle>("default");
  useEffect(() => {
    if (isStep3dActive) {
      setShowPreviewSkeleton(true);
      const timer = setTimeout(() => setShowPreviewSkeleton(false), 600);
      return () => clearTimeout(timer);
    }
  }, [isStep3dActive]);

  // Editor state
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [isEditorAnimating, setIsEditorAnimating] = useState(false);
  const editorScrollContainerRef = useRef<HTMLDivElement>(null);


  // Scale state for preview content
  const previewContentRef = useRef<HTMLDivElement>(null);
  const scrollableRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [scaledHeight, setScaledHeight] = useState<number | undefined>(
    undefined,
  );

  // Toolbar height measurement
  const barRef = useRef<HTMLDivElement>(null);
  const [barHeight, setBarHeight] = useState(48);

  // Sync editor state with window events
  useEffect(() => {
    const handleOpenEditor = () => {
      setIsEditorOpen(true);
      setTimeout(() => setIsEditorAnimating(true), 10);
    };
    const handleCloseEditor = () => {
      setIsEditorAnimating(false);
      setTimeout(() => setIsEditorOpen(false), 200);
    };

    window.addEventListener("openStep3Editor", handleOpenEditor);
    window.addEventListener("closeStep3Editor", handleCloseEditor);

    return () => {
      window.removeEventListener("openStep3Editor", handleOpenEditor);
      window.removeEventListener("closeStep3Editor", handleCloseEditor);
    };
  }, []);

  // ── Editor layout: reserve a column BESIDE the sidebar ──
  // This used to widen `--sidebar-width` to the panel's width, which is a value
  // only the preview content reads — the panel itself is pinned to `left: 0`, so
  // it slid straight over the nav and the sidebar appeared to vanish. The shared
  // Preview contract does the opposite: `--editor-inset` holds the panel's width
  // for the content to clear, and the sidebar rail-collapses to its icon column
  // while the panel is open, so the nav stays visible (see `lib/preview-editor-layout`).
  usePreviewEditorLayout(isEditorOpen || isEditorAnimating);

  // ── Measure toolbar height ──
  useEffect(() => {
    const el = barRef.current;
    if (!el) return;
    setBarHeight(el.offsetHeight);
    const observer = new ResizeObserver(() => {
      if (barRef.current) setBarHeight(barRef.current.offsetHeight);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // ── Scale calculation ──
  const updateScale = useCallback(() => {
    const content = previewContentRef.current;
    const scrollable = scrollableRef.current;
    if (!content || !scrollable) return;
    const availableWidth = scrollable.clientWidth;
    const newScale = Math.min(availableWidth / DESKTOP_PREVIEW_WIDTH, 1);
    setScale(newScale);
    const contentHeight = content.scrollHeight;
    setScaledHeight(contentHeight * newScale);
  }, []);

  useEffect(() => {
    const raf = requestAnimationFrame(() => updateScale());
    return () => cancelAnimationFrame(raf);
  }, [updateScale, isEditorOpen]);

  useEffect(() => {
    const content = previewContentRef.current;
    if (!content) return;
    const observer = new ResizeObserver(() => updateScale());
    observer.observe(content);
    return () => observer.disconnect();
  }, [updateScale]);

  useEffect(() => {
    const scrollable = scrollableRef.current;
    if (!scrollable) return;
    const observer = new ResizeObserver(() => updateScale());
    observer.observe(scrollable);
    return () => observer.disconnect();
  }, [updateScale]);

  // Dispatch state change events for WizardStepper
  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("step3EditorStateChange", {
        detail: { isOpen: isEditorOpen },
      }),
    );
  }, [isEditorOpen]);

  const { styles } = useContactStyles();

  // Get brand colors and appointment link
  const brandColor = styles.cardPrimaryColor;
  const secondaryColor = styles.cardSecondaryColor;
  const globalBackgroundColor = "#ffffff";

  const appointmentLink =
    stepData?.companyBasics?.appointmentLink ||
    "https://go.oncehub.com/WFAParticipantInquiry";
  const companyName = stepData?.companyBasics?.companyName || "";
  const planCompanyLogo = stepData?.companyBasics?.companyLogo?.url || "";

  // Get contacts
  const keyContactsData = stepData.keyContacts || { contacts: [] };
  const existingContacts = keyContactsData.contacts || [];
  const contactDisplayOrder =
    keyContactsData.contactDisplayOrder ||
    existingContacts.map((c: KeyContact) => c.id);
  const displayStyle = keyContactsData.displayStyle ?? null;
  const initialLayoutStyle =
    displayStyle === null || displayStyle === 0 ? 1 : displayStyle;

  const lastPersistedKeyContactsData = useRef<any>(null);

  // Sort contacts by display order
  const sortedContacts = useMemo(() => {
    return [...existingContacts].sort((a, b) => {
      const indexA = contactDisplayOrder.indexOf(a.id);
      const indexB = contactDisplayOrder.indexOf(b.id);
      if (indexA === -1 && indexB === -1) return 0;
      if (indexA === -1) return 1;
      if (indexB === -1) return -1;
      return indexA - indexB;
    });
  }, [existingContacts, contactDisplayOrder]);

  // The wizard's Main Contact (Company / Plan Sponsor or Third Party) is pinned
  // to the leading/primary slot and is never draggable in any layout.
  const mainContactId = useMemo<string | number | null>(() => {
    const main = sortedContacts.find((c: any) => isMainContactType(c));
    return main ? main.id : null;
  }, [sortedContacts]);

  // Handle card click to open editor and focus contact
  const handleCardClick = useCallback(
    (contactId: string | number) => {
      // Open editor if it's not open
      if (!isEditorOpen) {
        setIsEditorOpen(true);
        setTimeout(() => setIsEditorAnimating(true), 10);
      }

      // If editor is already open, dispatch focus immediately.
      // If it needs to open first, wait for ContactSectionEditor to mount
      // (EditorPanelWrapper returns null when closed, so the focusContact
      //  event listener won't be registered yet).
      if (isEditorOpen) {
        window.dispatchEvent(
          new CustomEvent("focusContact", { detail: { contactId } }),
        );
      } else {
        // Give React time to render the editor + its useEffect to register the listener
        setTimeout(() => {
          window.dispatchEvent(
            new CustomEvent("focusContact", { detail: { contactId } }),
          );
        }, 300);
      }
    },
    [isEditorOpen],
  );

  const [contacts, setContacts] = useState<KeyContact[]>(sortedContacts);
  const [layoutStyle, setLayoutStyle] = useState<number>(initialLayoutStyle);
  const [activePreviewId, setActivePreviewId] = useState<
    string | number | null
  >(null);
  const [isLayoutSectionCollapsed, setIsLayoutSectionCollapsed] =
    useState(true);
  const [previewMode, setPreviewMode] = useState<"desktop" | "mobile">(
    "desktop",
  );
  const [mobileLayoutStyle, setMobileLayoutStyle] = useState<number>(
    keyContactsData.mobileDisplayStyle ?? 0,
  );
  const isDraggingRef = useRef<boolean>(false);
  const justFinishedDragRef = useRef<boolean>(false);

  // When (re)entering this preview slide, clear any stale drag flags. The
  // order-sync effects that rebuild `previewOrder` from ALL contacts are gated
  // on these flags; if one is left `true` from a previous interaction while the
  // slide stayed mounted, later-added contacts (e.g. the 4th/5th) would render
  // but never be added to the draggable set. Resetting on entry guarantees every
  // visible contact is draggable from the start.
  useEffect(() => {
    isDraggingRef.current = false;
    justFinishedDragRef.current = false;
  }, [isStep3dActive]);

  // Track previous values
  const prevSortedContactsRef = useRef<string>("");
  const prevLayoutStyleRef = useRef<number>(initialLayoutStyle);
  const displayStyleRef = useRef(displayStyle);

  useEffect(() => {
    displayStyleRef.current = displayStyle;
  }, [displayStyle]);

  // Initialize placements: map contacts to slots
  const initializePlacements = (
    contacts: KeyContact[],
    slots: CardSlot[],
  ): ContactPlacement[] => {
    return slots
      .map((slot, index) => ({
        slotId: slot.id,
        contactId: contacts[index]?.id || "",
      }))
      .filter((p) => p.contactId !== "");
  };

  // Get slots for current layout — use sortedContacts.length (store-derived) for consistency
  const slots = useMemo(() => {
    const currentDisplayStyle = layoutStyle === 1 ? 0 : layoutStyle;
    return getSlotsForLayout(currentDisplayStyle, sortedContacts.length);
  }, [layoutStyle, sortedContacts.length]);

  // Derived placements state — use sortedContacts (store-derived) for consistency with previewContacts
  const placements = useMemo(() => {
    return initializePlacements(sortedContacts, slots);
  }, [sortedContacts, slots]);

  // Preview order for sortable list (separate from placements)
  const [previewOrder, setPreviewOrder] = useState<(string | number)[]>(() => {
    return placements.map((p) => p.contactId).filter((id) => id !== "");
  });

  // Sync previewOrder with placements when they change.
  // Guard against infinite loop: placements is a useMemo derived from
  // sortedContacts (which always gets a new reference from Zustand), so
  // the effect would fire every render and setPreviewOrder with a fresh
  // array → another render → another placements reference → …
  const prevPlacementsOrderRef = useRef<string>("");

  useEffect(() => {
    if (isDraggingRef.current || justFinishedDragRef.current) return;

    const baseOrder = placements
      .map((p) => p.contactId)
      .filter((id) => id !== "");
    // The Main Contact is pinned to the leading slot — always move it to the
    // front of the preview order.
    let newOrder = baseOrder;
    if (mainContactId != null) {
      const idx = baseOrder.indexOf(mainContactId);
      if (idx > 0) {
        newOrder = [
          mainContactId,
          ...baseOrder.filter((id) => id !== mainContactId),
        ];
      }
    }
    const newOrderKey = JSON.stringify(newOrder);

    if (prevPlacementsOrderRef.current === newOrderKey) return;
    prevPlacementsOrderRef.current = newOrderKey;

    setPreviewOrder(newOrder);
  }, [placements, mainContactId]);

  // Update placements when contacts or layout changes
  useEffect(() => {
    // Don't update if we're dragging or just finished a drag
    if (isDraggingRef.current || justFinishedDragRef.current) return;

    // Compare full content, not just IDs, to detect property changes (names, role, colors)
    const sortedContactsFull = JSON.stringify(sortedContacts);
    const currentContactsFull = JSON.stringify(contacts);
    const contactsChanged =
      prevSortedContactsRef.current !== sortedContactsFull;
    const localContactsChanged = sortedContactsFull !== currentContactsFull;

    const currentDisplayStyle = displayStyleRef.current ?? null;
    const currentLayoutStyle =
      currentDisplayStyle === null || currentDisplayStyle === 0
        ? 1
        : currentDisplayStyle;
    const layoutChanged = prevLayoutStyleRef.current !== currentLayoutStyle;

    if (layoutChanged) {
      prevLayoutStyleRef.current = currentLayoutStyle;
      setLayoutStyle(currentLayoutStyle);
    }

    // If store data changed and it differs from local state, sync it
    if (contactsChanged && localContactsChanged) {
      prevSortedContactsRef.current = sortedContactsFull;
      setContacts(sortedContacts);
    } else if (contactsChanged) {
      // Data changed in store but already reflected in local (e.g. from a drag)
      prevSortedContactsRef.current = sortedContactsFull;
    }
  }, [sortedContacts, contacts]);

  // Transform KeyContact to Contact format — memoized on a stable JSON key so new
  // object references from the store don't force downstream re-renders, BUT also
  // captures field-level changes (firstName, email, phone, etc.) so that edits in
  // the side panel produce real-time preview updates.
  // Derives from sortedContacts (always reflects current store data) instead of local contacts state
  // which can be stale due to sync-effect guards. Visual order is driven by previewOrder, not by this array.
  const previewContactsKey = useMemo(
    () => JSON.stringify(sortedContacts),
    [sortedContacts],
  );
  const previewContacts = useMemo(() => {
    return sortedContacts.map((contact, index) => {
      const displayName =
        contact.name ||
        (contact.contactType === "individual"
          ? `${contact.firstName || ""} ${contact.lastName || ""}`.trim()
          : contact.displayName) ||
        "Unnamed Contact";

      const mapBenefitsCategory = (
        category: string | undefined,
      ):
        | "Retirement"
        | "Health Insurance"
        | "Life Insurance"
        | "Company / Plan Sponsor"
        | "Other"
        | undefined => {
        if (!category) return "Other";
        if (category === "Group Health") return "Health Insurance";
        if (category === "Group Life") return "Life Insurance";
        if (category === "Retirement") return "Retirement";
        if (category === "Company / Plan Sponsor")
          return "Company / Plan Sponsor";
        if (category === "Other Benefits") return "Other";
        if (category === "Recordkeeper / Vendor") return "Other";
        if (category === "Third Party Contact") return "Other";
        return "Other";
      };

      const contactCategoryList: string[] =
        Array.isArray(contact.benefitsCategories) &&
        contact.benefitsCategories.length > 0
          ? contact.benefitsCategories
          : contact.benefitsCategory
          ? [contact.benefitsCategory]
          : [];

      const rawBenefitsCategory = contactCategoryList[0] || "Other";

      // Display-friendly label for the category badge. EVERY category the person serves is
      // shown, joined by a middle dot ("Retirement · Group Health · Group Life"): one
      // contact row can cover several categories (see `coalesceKeyContactsByPerson`), and
      // this badge is the only place the preview says which hub(s) they speak for.
      const displayCategory = (value: string): string => {
        if (value === "Third Party Contact")
          return "External HR / Administrator";
        // Legacy spellings, folded to the labels the rest of the app shows.
        if (value === "Health Insurance") return "Group Health";
        if (value === "Life Insurance") return "Group Life";
        return value;
      };
      const categoryLabel =
        Array.from(
          new Set(contactCategoryList.map(displayCategory).filter(Boolean)),
        ).join(" · ") || "Other";

      return {
        id: contact.id,
        name: displayName,
        firstName: contact.firstName,
        lastName: contact.lastName,
        title: contact.title,
        // Designations ride along so every card variant (primary / large / small)
        // renders the acronym pills the advisor chose — in the contact form or in
        // the Edit Panel. The logged-in user's own row falls back to the live
        // profile's list only when the row itself carries none (a seeded row written
        // before the seeding copied them), so a panel edit is never overridden.
        designations: (() => {
          const stored = Array.isArray(contact.designations)
            ? contact.designations.filter(
                (value): value is string =>
                  typeof value === "string" && value.trim().length > 0,
              )
            : [];
          if (stored.length > 0) return stored;
          return isLoggedInUserContact(contact, currentUserEmails)
            ? currentUserDesignations
            : [];
        })(),
        customRole: contact.customRole || contact.role,
        email: contact.email,
        phone: contact.phone,
        headshot: contact.headshot,
        logo: contact.companyLogo || planCompanyLogo,
        companyLogo: contact.companyLogo || planCompanyLogo,
        showOnPortal: contact.showOnPortal !== false,
        benefitsCategory: mapBenefitsCategory(rawBenefitsCategory),
        // EVERY category the contact covers, not just the first: the shared card
        // derives its pills from this list (and collapses a contact who covers all of
        // them into one "All Benefits" pill), so dropping it here left the preview
        // showing a single pill where the portal shows the full set.
        benefitsCategories: contactCategoryList,
        benefitsCategoryOther: contact.benefitsCategoryOther,
        categoryLabel,
        // The badge collapses several categories to "Multiple Categories" and lists them
        // on hover, so the card needs the list, not just the joined string.
        categoryList: Array.from(
          new Set(contactCategoryList.map(displayCategory).filter(Boolean)),
        ),
        companyName:
          rawBenefitsCategory === "Company / Plan Sponsor"
            ? contact.companyName || companyName
            : resolveContactCompanyName(
                contact,
                currentUserEmails,
                currentUserOrgName,
              ),
        contactType: contact.contactType,
        displayName: contact.displayName,
        teamImage: contact.teamImage,
        supportIcon: contact.supportIcon,
        isPrimary: contact.isPrimary || false,
        isPrimaryOverall: contact.isPrimaryOverall || false,
        cardPrimaryColor: contact.cardPrimaryColor,
        cardSecondaryColor: contact.cardSecondaryColor,
        cardBackgroundColor: undefined,
        logoScale: contact.logoScale,
        phoneExtension: contact.phoneExtension,
        displayEmail: contact.displayEmail,
        displayPhone: contact.displayPhone,
        displayUrl: contact.displayUrl,
        displayScheduleAppointment: contact.displayScheduleAppointment,
        schedulingUrl: contact.schedulingUrl,
        websiteUrl: contact.websiteUrl,
        enableContactButton: contact.enableContactButton,
        contactButtonType: contact.contactButtonType,
        // Both chosen actions, so the preview draws the same pair of buttons the
        // saved contact (and the portal card) will.
        contactButtonTypes: contact.contactButtonTypes,
        contactInfoOrder: contact.contactInfoOrder,
        actionButtonOrder: contact.actionButtonOrder,
      };
    });
  }, [
    previewContactsKey,
    companyName,
    currentUserEmail,
    currentUserOrgEmail,
    currentUserOrgName,
    currentUserDesignations,
  ]);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    }),
  );

  const handleLayoutChange = async (layoutId: number) => {
    setLayoutStyle(layoutId);
    const displayStyleValue = layoutId === 1 ? 0 : layoutId;
    const updatedKeyContacts = {
      ...keyContactsData,
      contacts: contacts, // Ensure current contacts are included
      contactDisplayOrder: contacts.map((c) => c.id), // Ensure display order is included
      displayStyle: displayStyleValue,
    };
    lastPersistedKeyContactsData.current = updatedKeyContacts;
    await saveStepDataLocally("keyContacts", updatedKeyContacts);

    // Save to server and draft
    try {
      await saveStepDataToServer("keyContacts", updatedKeyContacts);
      await saveAsDraft();
    } catch (error) {
      console.error("Failed to save draft when changing layout:", error);
    }
  };

  const handleMobileLayoutChange = async (mobileLayoutId: number) => {
    setMobileLayoutStyle(mobileLayoutId);
    const updatedKeyContacts = {
      ...keyContactsData,
      contacts: contacts, // Ensure current contacts are included
      contactDisplayOrder: contacts.map((c) => c.id), // Ensure display order is included
      mobileDisplayStyle: mobileLayoutId,
    };
    lastPersistedKeyContactsData.current = updatedKeyContacts;
    await saveStepDataLocally("keyContacts", updatedKeyContacts);

    // Save to server and draft
    try {
      await saveStepDataToServer("keyContacts", updatedKeyContacts);
      await saveAsDraft();
    } catch (error) {
      console.error("Failed to save draft when changing mobile layout:", error);
    }
  };

  // Function to save current state before next step
  const saveCurrentState = useCallback(async (): Promise<boolean> => {
    const currentKeyContactsData = stepData.keyContacts || { contacts: [] };
    const updatedKeyContacts = {
      ...currentKeyContactsData,
      contacts: contacts, // Use current local contacts state
      contactDisplayOrder: contacts.map((c) => c.id), // Use current display order
      displayStyle: layoutStyle === 1 ? 0 : layoutStyle, // Use current layout style
      mobileDisplayStyle: mobileLayoutStyle, // Use current mobile layout style
    };

    await saveStepDataLocally("keyContacts", updatedKeyContacts);

    // Persist the step-specific keyContacts and AWAIT it, so the transition to
    // step 4 (and a later resume) sees the latest contacts. The full-draft
    // snapshot is fired WITHOUT blocking navigation — keyContacts is already
    // durable at that point, and the page autosave / leave-guard keep the draft
    // current. (Duplicate-plan detection already happened at step 1 when this
    // draft was first created, so the draft POST isn't needed to gate this step.)
    try {
      const serverSaved = await saveStepDataToServer(
        "keyContacts",
        updatedKeyContacts,
      );
      if (serverSaved) {
        void saveAsDraft().catch((error) => {
          console.error(
            "Background draft save after step-3d Next failed:",
            error,
          );
        });
      }
      return !!serverSaved;
    } catch (error) {
      console.error("Failed to save key contacts in saveCurrentState:", error);
      return false;
    }
  }, [
    contacts,
    layoutStyle,
    mobileLayoutStyle,
    stepData.keyContacts,
    saveStepDataLocally,
    saveStepDataToServer,
    saveAsDraft,
  ]);

  // Expose saveCurrentState function to parent/window for use before next step
  useEffect(() => {
    (window as any).__step3dSaveCurrentState = saveCurrentState;
    return () => {
      delete (window as any).__step3dSaveCurrentState;
    };
  }, [saveCurrentState]);

  const handlePreviewDragStart = (event: any) => {
    isDraggingRef.current = true;
    setActivePreviewId(event.active.id);
  };

  const handlePreviewDragOver = (event: any) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    // The Main Contact is never reordered.
    if (mainContactId != null && active.id === mainContactId) return;

    setPreviewOrder((items) => {
      // Only the non-Main contacts move; Main stays pinned at the front.
      const pool =
        mainContactId != null
          ? items.filter((id) => id !== mainContactId)
          : items;
      const oldIndex = pool.indexOf(active.id);
      const newIndex = pool.indexOf(over.id);

      if (oldIndex === -1 || newIndex === -1) return items;
      const nextPool = arrayMove(pool, oldIndex, newIndex);
      return mainContactId != null ? [mainContactId, ...nextPool] : nextPool;
    });

    setActivePreviewId(over.id);
  };

  const handlePreviewDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;

    setActivePreviewId(null);

    // The Main Contact is never draggable — bail if it somehow started a drag.
    if (mainContactId != null && active.id === mainContactId) {
      isDraggingRef.current = false;
      return;
    }

    // Calculate final order after drag. Only the non-Main contacts move; the
    // Main Contact is pinned to the leading position in every layout.
    const finalOrder = (() => {
      const pool =
        mainContactId != null
          ? previewOrder.filter((id) => id !== mainContactId)
          : previewOrder;
      const oldIndex = pool.indexOf(active.id);
      const newIndex = pool.indexOf(over?.id || "");

      if (oldIndex === -1 || newIndex === -1) return previewOrder;
      const nextPool = arrayMove(pool, oldIndex, newIndex);
      return mainContactId != null ? [mainContactId, ...nextPool] : nextPool;
    })();

    // Update previewOrder to ensure it's in sync
    setPreviewOrder(finalOrder);

    // Get contacts in the new order
    const newContacts = finalOrder
      .map((id) => contacts.find((c) => c.id === id))
      .filter((c): c is KeyContact => c !== undefined);

    // Fill remaining contacts (those not in finalOrder)
    const remainingContacts = contacts.filter(
      (c) => !finalOrder.includes(c.id),
    );
    const allContactsInOrder = [...newContacts, ...remainingContacts];

    // Only update order, don't change primary status data
    const contactsToUse = allContactsInOrder;

    // Update ref to prevent useEffect from overwriting
    prevSortedContactsRef.current = JSON.stringify(
      contactsToUse.map((c: KeyContact) => c.id),
    );

    // Mark that we just finished a drag
    justFinishedDragRef.current = true;

    // Update contacts (placements will update via useMemo)
    setContacts(contactsToUse);

    // Save to store only if there are changes
    const newDisplayOrder = contactsToUse.map((c) => c.id);
    const currentKeyContactsData = stepData.keyContacts || { contacts: [] };
    const updatedKeyContacts = {
      ...currentKeyContactsData,
      contacts: contactsToUse,
      contactDisplayOrder: newDisplayOrder,
    };

    // Check if data actually changed before saving
    const currentDataString = JSON.stringify(
      lastPersistedKeyContactsData.current,
    );
    const newDataString = JSON.stringify(updatedKeyContacts);

    if (currentDataString !== newDataString) {
      // Update lastPersistedKeyContactsData before saving to prevent infinite loop
      lastPersistedKeyContactsData.current = updatedKeyContacts;

      // Use setTimeout to defer the save and prevent immediate re-render
      setTimeout(async () => {
        await saveStepDataLocally("keyContacts", updatedKeyContacts);

        // Save to server and draft
        try {
          await saveStepDataToServer("keyContacts", updatedKeyContacts);
          await saveAsDraft();
        } catch (error) {
          console.error(
            "Failed to save draft when reordering contacts:",
            error,
          );
        }
      }, 0);
    }

    // Reset dragging flag after state updates with longer delay to ensure useEffect doesn't trigger
    setTimeout(() => {
      isDraggingRef.current = false;
      justFinishedDragRef.current = false;
    }, 300);
  };

  const handlePreviewDragCancel = () => {
    // Reset previewOrder to placements order, keeping the Main Contact pinned
    // to the leading position.
    let resetOrder = placements
      .map((p) => p.contactId)
      .filter((id) => id !== "");
    if (mainContactId != null) {
      const idx = resetOrder.indexOf(mainContactId);
      if (idx > 0) {
        resetOrder = [
          mainContactId,
          ...resetOrder.filter((id) => id !== mainContactId),
        ];
      }
    }
    setPreviewOrder(resetOrder);
    setActivePreviewId(null);
    isDraggingRef.current = false;
  };

  // Sync contacts from store — use a stable JSON key so the effect only
  // fires when the actual data changes, NOT when the store returns a new
  // object reference with identical content (Zustand always creates fresh
  // slices). Without this guard, any store write (e.g. from the editor
  // panel) would cause a new `stepData.keyContacts` reference, triggering
  // this effect → comparing → returning early → but still counting as a
  // re-render cycle, which can cascade into the Radix Checkbox setRef loop.
  const keyContactsFingerprint = useMemo(
    () => (stepData.keyContacts ? JSON.stringify(stepData.keyContacts) : null),
    [stepData.keyContacts],
  );

  useEffect(() => {
    // Don't update if we're dragging or just finished a drag
    if (isDraggingRef.current || justFinishedDragRef.current) return;

    // Keep existing contacts when the store hasn't hydrated yet (skipHydration: true).
    // This prevents the local contacts state from being cleared on initial page load
    // before the Zustand persist middleware has rehydrated from localStorage.
    if (!keyContactsFingerprint) return;

    const currentKeyContactsData = stepData.keyContacts;
    if (!currentKeyContactsData) return;

    if (
      lastPersistedKeyContactsData.current &&
      JSON.stringify(lastPersistedKeyContactsData.current) ===
        keyContactsFingerprint
    ) {
      return;
    }

    lastPersistedKeyContactsData.current = currentKeyContactsData;

    // Actually update the local state when store changes
    const newContacts = currentKeyContactsData.contacts || [];
    setContacts(newContacts);

    const newStyle = currentKeyContactsData.displayStyle ?? null;
    setLayoutStyle(newStyle === null || newStyle === 0 ? 1 : newStyle);

    // Sync mobile layout from store (0 = Stacked, 1 = 2-Column, 2 = Hero + Grid)
    setMobileLayoutStyle(currentKeyContactsData.mobileDisplayStyle ?? 0);

    // Sync preview order if needed, keeping the Main Contact pinned first.
    let newOrder =
      currentKeyContactsData.contactDisplayOrder ||
      newContacts.map((c: any) => c.id);
    if (mainContactId != null) {
      const idx = newOrder.indexOf(mainContactId);
      if (idx > 0) {
        newOrder = [
          mainContactId,
          ...newOrder.filter((id) => id !== mainContactId),
        ];
      }
    }
    setPreviewOrder(newOrder);
  }, [keyContactsFingerprint, mainContactId]);

  // Layout previews
  const layoutOptions: LayoutOption[] = [
    {
      id: 1,
      name: "Layout 1 (Default)",
      description: "1 primary + 4 small vertical (default)",
      preview: (
        <div className="space-y-2">
          <div className="h-20 bg-gray-200 dark:bg-gray-700 rounded" />
          <div className="grid grid-cols-4 gap-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="h-16 bg-gray-200 dark:bg-gray-700 rounded"
              />
            ))}
          </div>
        </div>
      ),
    },
    {
      id: 2,
      name: "Layout 2",
      description: "4 large horizontal cards",
      preview: (
        <div className="grid grid-cols-2 gap-2">
          <div className="h-20 bg-gray-200 dark:bg-gray-700 rounded" />
          <div className="h-20 bg-gray-200 dark:bg-gray-700 rounded" />
          <div className="h-20 bg-gray-200 dark:bg-gray-700 rounded" />
          <div className="h-20 bg-gray-200 dark:bg-gray-700 rounded" />
        </div>
      ),
    },
    {
      id: 3,
      name: "Layout 3",
      description: "8 small vertical cards",
      preview: (
        <div className="grid grid-cols-4 gap-2">
          {Array.from({ length: 8 }).map((_, i) => (
            <div
              key={i}
              className="h-12 bg-gray-200 dark:bg-gray-700 rounded"
            />
          ))}
        </div>
      ),
    },
    {
      id: 4,
      name: "Layout 4",
      description:
        "2 large horizontal (top row) + 3 small vertical (bottom row)",
      preview: (
        <div className="grid grid-cols-6 gap-1.5">
          <div className="col-span-3 h-16 bg-gray-200 dark:bg-gray-700 rounded" />
          <div className="col-span-3 h-16 bg-gray-200 dark:bg-gray-700 rounded" />
          <div className="col-span-2 h-12 bg-gray-200 dark:bg-gray-700 rounded" />
          <div className="col-span-2 h-12 bg-gray-200 dark:bg-gray-700 rounded" />
          <div className="col-span-2 h-12 bg-gray-200 dark:bg-gray-700 rounded" />
        </div>
      ),
    },
  ];

  // Mobile layout options
  const mobileLayoutOptions: LayoutOption[] = [
    {
      id: 0,
      name: "Stacked",
      description: "All cards stacked vertically (single column)",
      preview: (
        <div className="space-y-1.5">
          <div className="h-8 bg-gray-200 dark:bg-gray-700 rounded" />
          <div className="h-6 bg-gray-200 dark:bg-gray-700 rounded" />
          <div className="h-6 bg-gray-200 dark:bg-gray-700 rounded" />
          <div className="h-6 bg-gray-200 dark:bg-gray-700 rounded" />
        </div>
      ),
    },
    {
      id: 1,
      name: "2-Column Grid",
      description: "All cards in a 2-column grid",
      preview: (
        <div className="grid grid-cols-2 gap-1.5">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-8 bg-gray-200 dark:bg-gray-700 rounded" />
          ))}
        </div>
      ),
    },
    {
      id: 2,
      name: "Hero + Grid",
      description: "First card full width, remaining in 2-column grid",
      preview: (
        <div className="space-y-1.5">
          <div className="h-10 bg-gray-200 dark:bg-gray-700 rounded" />
          <div className="grid grid-cols-2 gap-1.5">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="h-6 bg-gray-200 dark:bg-gray-700 rounded"
              />
            ))}
          </div>
        </div>
      ),
    },
  ];

  const currentDisplayStyle = layoutStyle === 1 ? 0 : layoutStyle;
  const previewContent = useMemo(() => {
    if (previewContacts.length === 0 || slots.length === 0) return null;

    // Get contacts in previewOrder, then append any contacts whose IDs are
    // missing from previewOrder (e.g. when previewOrder was initialized from
    // a stale store snapshot with fewer contacts).  This guarantees every
    // contact renders, even if previewOrder hasn't synced yet.
    const orderedById = previewOrder
      .map((id) => previewContacts.find((c) => c.id === id))
      .filter(Boolean) as typeof previewContacts;
    const remaining = previewContacts.filter(
      (c) => !previewOrder.includes(c.id),
    );
    let orderedContacts = [...orderedById, ...remaining];
    // Pin the Main Contact to the leading slot (order is normally already
    // normalized, but this guards against a legacy saved order).
    if (mainContactId != null) {
      const mainIdx = orderedContacts.findIndex((c) => c.id === mainContactId);
      if (mainIdx > 0) {
        const [main] = orderedContacts.splice(mainIdx, 1);
        orderedContacts = [main, ...orderedContacts];
      }
    }

    // ── The row each card belongs to, exactly as the live page groups them ──
    // A support card's element tier comes from how many cards share its row, and a
    // row levels to its tallest card when any of them draws a CTA. Both rules are
    // copied from the My Benefits Team layouts, so this preview cannot draw a card
    // the portal would draw differently.
    const renderedContacts = orderedContacts.slice(0, slots.length);
    const showsCta = (entry: any) =>
      supportContactShowsCta(entry as any, appointmentLink);
    const rowShowsCta = (row: typeof renderedContacts) => row.some(showsCta);
    const isDesktopPreview = previewMode !== "mobile";
    const supportRow = renderedContacts.slice(1);
    const bottomRow = renderedContacts.slice(2);

    const tierFor = (index: number): SupportCardSize | undefined => {
      if (!isDesktopPreview) return undefined;
      if (currentDisplayStyle === 3)
        return supportCardSize(renderedContacts.length);
      if (currentDisplayStyle === 2) return supportCardSize(2);
      if (currentDisplayStyle === 4)
        return index < 2
          ? supportCardSize(2)
          : supportCardSize(Math.max(1, bottomRow.length));
      // Default layout: the row that sits behind the main contact.
      return supportCardSize(Math.max(1, supportRow.length));
    };

    const equalHeightFor = (index: number): boolean | undefined => {
      if (!isDesktopPreview) return undefined;
      if (currentDisplayStyle === 3 || currentDisplayStyle === 2)
        return rowShowsCta(renderedContacts);
      if (currentDisplayStyle === 4)
        return rowShowsCta(
          index < 2 ? renderedContacts.slice(0, 2) : bottomRow,
        );
      return index === 0 ? undefined : rowShowsCta(supportRow);
    };

    // Render contacts in order, assigning slots by index
    const slotElements = orderedContacts
      .slice(0, slots.length)
      .map((contact, index) => {
        const slot = slots[index];
        if (!slot) return null;

        // In mobile preview, use "small" card type for all cards so the main
        // contact renders with a vertical layout (headshot above info) matching
        // the other cards, instead of the desktop horizontal PrimaryContactCard.
        const mobileSlot =
          previewMode === "mobile" ? { ...slot, type: "small" as const } : slot;

        // For desktop Layout 2 & 4, render "large" horizontal cards as compact
        // SmallVerticalCard to match the mobile hero card appearance (vertical layout,
        // reduced padding/avatar/text) instead of the wide horizontal card.
        const largeAsCompact =
          previewMode !== "mobile" &&
          (currentDisplayStyle === 2 || currentDisplayStyle === 4) &&
          slot.type === "large";

        const effectiveSlot = largeAsCompact
          ? { ...slot, type: "small" as const }
          : mobileSlot;

        // Only the phone preview asks for the compact card. On desktop the element
        // tier comes from `size` (see `tierFor`), exactly as the live rows size
        // their cards.
        const isCompact = previewMode === "mobile";

        // Phone card design, mirroring the live page's MobileLayout exactly:
        // Stacked = every card full width; 2-Column = all narrow; Hero + Grid = a
        // full-width hero followed by narrow cards.
        const mobileVariant: "wide" | "compact" | undefined =
          previewMode !== "mobile"
            ? undefined
            : mobileLayoutStyle === 1
            ? "compact"
            : mobileLayoutStyle === 2
            ? index === 0
              ? "wide"
              : "compact"
            : "wide";

        return (
          <SortablePreviewCard
            key={contact.id}
            id={contact.id}
            isDragging={activePreviewId === contact.id}
            disabled={mainContactId != null && contact.id === mainContactId}
            onEdit={() => handleCardClick(contact.id)}
            controlsAboveCard={previewMode === "mobile"}
          >
            {(controls) => (
              <RenderCardBySlot
                slot={effectiveSlot}
                contact={contact}
                brandColor={brandColor}
                secondaryColor={secondaryColor}
                appointmentLink={appointmentLink}
                companyName={companyName}
                logoScale={contact.logoScale}
                index={index}
                baselineBackgroundColor={globalBackgroundColor}
                compact={isCompact}
                mobileVariant={mobileVariant}
                cardSize={tierFor(index)}
                equalHeight={equalHeightFor(index)}
                // Only the KEY contact (the leading card) can wear the highlighted
                // treatment — everyone else keeps the neutral card, exactly as on the
                // live portal.
                highlighted={index === 0 && keyContactStyle === "highlighted"}
                controls={controls}
              />
            )}
          </SortablePreviewCard>
        );
      })
      .filter(Boolean);

    // Mobile layout-specific JSX structure — compact card overrides use a data attribute
    // so the wizard preview can shrink padding, margins, avatar, and text for the narrow
    // phone frame without affecting the real SmallVerticalCard component used elsewhere.
    if (previewMode === "mobile") {
      if (mobileLayoutStyle === 0) {
        // Stacked: all cards in a single column (uniform layout, no special first card)
        return (
          <div className="w-full min-w-0 max-w-none space-y-2">
            {slotElements.map((el, i) => (
              <div key={i} className="w-full min-w-0">
                {el}
              </div>
            ))}
          </div>
        );
      }

      if (mobileLayoutStyle === 1) {
        // 2-Column Grid: all cards in a 2-column grid (compact spacing)
        return (
          <div className="grid w-full min-w-0 grid-cols-2 gap-2 [&>*]:min-w-0">
            {slotElements.map((el, i) => (
              <div key={i} className="w-full min-w-0">
                {el}
              </div>
            ))}
          </div>
        );
      }

      if (mobileLayoutStyle === 2) {
        // Hero + Grid: first card full-width hero, remaining in 2-column grid
        const heroSlot = slotElements[0];
        const gridSlots = slotElements.slice(1);
        return (
          <div className="w-full min-w-0 max-w-none space-y-2">
            <div className="w-full min-w-0">{heroSlot}</div>
            {gridSlots.length > 0 && (
              <div className="grid w-full min-w-0 grid-cols-2 gap-2 [&>*]:min-w-0">
                {gridSlots}
              </div>
            )}
          </div>
        );
      }
    }

    // Desktop layout-specific JSX structure
    if (currentDisplayStyle === 0 || currentDisplayStyle === null) {
      // Default Layout: 1 primary + 4 small
      const primarySlot = slotElements[0];
      const smallSlots = slotElements.slice(1);
      return (
        <div className="w-full min-w-0 max-w-none space-y-4">
          {/* Primary card — compensate for PrimaryContactCard's built-in mt-10 */}
          <div className="w-full min-w-0 shrink-0 -mt-10">{primarySlot}</div>
          {smallSlots.length > 0 && (
            // The live page's support row: a centred flex row whose columns are
            // sized from the card count (`supportCardColumnClass`), not a fixed grid.
            <div className="flex w-full flex-wrap justify-center gap-4 sm:gap-6">
              {smallSlots.map((el, i) => (
                <div
                  key={i}
                  className={supportCardColumnClass(smallSlots.length)}
                >
                  {el}
                </div>
              ))}
            </div>
          )}
        </div>
      );
    }

    if (currentDisplayStyle === 4) {
      // Layout 4: 2 large (top) + 3 small (bottom)
      const largeSlots = slotElements.slice(0, 2);
      const smallSlots = slotElements.slice(2);
      return (
        <div className="w-full min-w-0 max-w-none space-y-4">
          <div className="grid w-full min-w-0 grid-cols-1 md:grid-cols-2 gap-4 [&>*]:min-w-0">
            {largeSlots}
          </div>
          {smallSlots.length > 0 && (
            <div className="grid w-full min-w-0 grid-cols-2 sm:grid-cols-3 gap-4 [&>*]:min-w-0">
              {smallSlots}
            </div>
          )}
        </div>
      );
    }

    if (currentDisplayStyle === 2) {
      // Layout 2: All large
      return (
        <div className="grid w-full min-w-0 grid-cols-1 md:grid-cols-2 gap-4 [&>*]:min-w-0">
          {slotElements}
        </div>
      );
    }

    if (currentDisplayStyle === 3) {
      // Layout 3: one count-driven row of support cards — the live page's row.
      return (
        <div className="flex w-full flex-wrap justify-center gap-4 sm:gap-6">
          {slotElements.map((el, i) => (
            <div
              key={i}
              className={supportCardColumnClass(slotElements.length)}
            >
              {el}
            </div>
          ))}
        </div>
      );
    }

    return null;
  }, [
    slots,
    previewOrder,
    previewContacts,
    mainContactId,
    currentDisplayStyle,
    brandColor,
    secondaryColor,
    appointmentLink,
    companyName,
    activePreviewId,
    handleCardClick,
    mobileLayoutStyle,
    previewMode,
    keyContactStyle,
  ]);

  const totalFixedHeight = HEADER_HEIGHT + barHeight + BOTTOM_NAV_HEIGHT;

  /** Opens/closes the inline Edit Panel — first in the header's right column. */
  const editPanelButton = (
    <button
      type="button"
      onClick={() => {
        if (isEditorOpen) {
          setIsEditorAnimating(false);
          setTimeout(() => setIsEditorOpen(false), 200);
        } else {
          setIsEditorOpen(true);
          setTimeout(() => setIsEditorAnimating(true), 10);
        }
      }}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 shadow-sm hover:bg-gray-50 transition-colors dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
    >
      {isEditorOpen ? "Close Edit Panel" : "Open Edit Panel"}
    </button>
  );

  /**
   * The header's RIGHT column: the panel button, then Desktop/Mobile, the
   * layout-options toggle and the key-contact style.
   *
   * They used to be split — an icon-only toggle in the toolbar and the labelled
   * controls inside the preview card, on the SCALED 1400 px canvas, inches below
   * the button that opens the panel they configure and shrunk with it. The
   * toolbar is outside that canvas, so all of them read at their authored size.
   */
  const previewControls = (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      {editPanelButton}

      {/* Desktop / Mobile Toggle */}
      <div className="inline-flex shrink-0 items-center overflow-hidden rounded-lg border border-gray-200 dark:border-gray-600">
        <button
          type="button"
          onClick={() => setPreviewMode("desktop")}
          aria-pressed={previewMode === "desktop"}
          className={cn(
            "flex items-center gap-1 whitespace-nowrap px-2.5 py-1.5 text-xs transition-all cursor-pointer",
            previewMode === "desktop"
              ? "bg-accent-blue text-white"
              : "bg-white text-gray-600 hover:bg-gray-50 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700",
          )}
        >
          <Monitor className="w-3.5 h-3.5 shrink-0" />
          Desktop
        </button>
        <button
          type="button"
          onClick={() => setPreviewMode("mobile")}
          aria-pressed={previewMode === "mobile"}
          className={cn(
            "flex items-center gap-1 whitespace-nowrap px-2.5 py-1.5 text-xs transition-all cursor-pointer",
            previewMode === "mobile"
              ? "bg-accent-blue text-white"
              : "bg-white text-gray-600 hover:bg-gray-50 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700",
          )}
        >
          <Smartphone className="w-3.5 h-3.5 shrink-0" />
          Mobile
        </button>
      </div>

      {/* Collapsible Layout Button */}
      <button
        type="button"
        onClick={() =>
          setIsLayoutSectionCollapsed(!isLayoutSectionCollapsed)
        }
        aria-expanded={!isLayoutSectionCollapsed}
        className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs transition-all cursor-pointer hover:border-gray-300 hover:bg-gray-50 dark:border-gray-600 dark:hover:border-gray-500 dark:hover:bg-gray-700"
      >
        <LayoutGrid className="w-3.5 h-3.5 shrink-0 text-accent-blue" />
        <span className="text-gray-700 dark:text-gray-300">
          {isLayoutSectionCollapsed
            ? "Show Layout Options"
            : "Hide Layout Options"}
        </span>
        {isLayoutSectionCollapsed ? (
          <ChevronDown className="w-3.5 h-3.5 shrink-0 text-gray-500 dark:text-gray-400" />
        ) : (
          <ChevronUp className="w-3.5 h-3.5 shrink-0 text-gray-500 dark:text-gray-400" />
        )}
      </button>

      {/* Key-contact card style — PREVIEW ONLY: the style itself lives on each
          benefit (its Have Questions? section), and this plan-level preview has
          no benefit to read it from, so the choice is not saved. */}
      <div className="flex shrink-0 items-center gap-1">
        <span className="whitespace-nowrap text-[11px] font-medium text-gray-500 dark:text-gray-400">
          Key contact
        </span>
        <div
          role="group"
          aria-label="Key Contact Card Style"
          className="inline-flex items-center overflow-hidden rounded-lg border border-gray-200 dark:border-gray-600"
        >
          {KEY_CONTACT_CARD_STYLE_CHOICES.map((choice) => {
            const isSelected = keyContactStyle === choice.value;
            return (
              <button
                key={choice.value}
                type="button"
                aria-pressed={isSelected}
                title={choice.hint}
                onClick={() => setKeyContactStyle(choice.value)}
                className={cn(
                  "whitespace-nowrap px-2.5 py-1.5 text-xs font-medium transition-all cursor-pointer",
                  isSelected
                    ? "bg-accent-blue text-white"
                    : "bg-white text-gray-600 hover:bg-gray-50 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700",
                )}
              >
                {choice.value === "default" ? "Default" : "Highlighted"}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );

  /** The sortable cards — shared by the desktop canvas and the phone screen. */
  const sortablePreview = (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      measuring={{
        droppable: {
          strategy: MeasuringStrategy.Always,
        },
      }}
      onDragStart={handlePreviewDragStart}
      onDragOver={handlePreviewDragOver}
      onDragEnd={handlePreviewDragEnd}
      onDragCancel={handlePreviewDragCancel}
    >
      <SortableContext
        key={`layout-${currentDisplayStyle}`}
        items={previewOrder}
        strategy={rectSortingStrategy}
      >
        <div className="w-full min-w-0 max-w-none">{previewContent}</div>
      </SortableContext>
    </DndContext>
  );

  return (
    <div>
      {/* Spacer for fixed elements */}
      <div style={{ height: HEADER_HEIGHT + barHeight }} />

      {/* Fixed Toolbar */}
      <div
        className="fixed top-0 z-[45]"
        style={{
          // Clear the rail AND the editor panel's reserved column.
          left: "calc(var(--sidebar-width, 18rem) + var(--editor-inset, 0px))",
          width:
            "calc(100% - var(--sidebar-width, 18rem) - var(--editor-inset, 0px))",
        }}
      >
        <div style={{ height: HEADER_HEIGHT }} />
        <div
          ref={barRef}
          className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-2 bg-gray-100 border-b border-gray-200 dark:bg-gray-800 dark:border-gray-700"
        >
          {/* Two columns, the same shape Edit Client → Contacts → Contact Card
              Layout Preview uses: LEFT names what is being previewed, RIGHT holds
              the action (the Edit Panel button) and the controls that configure
              it. */}
          {/* Compact so the whole header — copy plus the five controls — holds
              one row. */}
          <div className="min-w-0">
            <h2 className="mb-0.5 flex items-center gap-1.5 text-base font-semibold text-gray-900 dark:text-gray-100">
              <Palette className="w-4 h-4 text-accent-blue" />
              Preview
            </h2>
            <p className="max-w-[420px] text-xs leading-snug text-muted-foreground">
              Choose a layout style for your contact cards. Drag and drop to
              reorder contacts directly in the preview.
            </p>
          </div>

          {previewControls}
        </div>
      </div>
      {/* Side editor panel */}
      <EditorPanelWrapper
        isOpen={isEditorOpen}
        isAnimating={isEditorAnimating}
        editorScrollContainerRef={editorScrollContainerRef}
        // Sit beside the rail instead of over it — the panel's own `left-0`
        // class is what painted the sidebar out of sight.
        leftOffset="var(--sidebar-width, 18rem)"
        // The dashboard Header drops its title and step title while this panel is
        // open, so the panel's header carries them instead — the same handover the
        // Employee Resources panel makes: the step names the surface, the wizard
        // wears the accent-blue pill (it was the page title in the header).
        title="Key Contacts"
        headerBadge={
          <span className="inline-flex items-center rounded-md bg-accent-blue/10 px-2 py-0.5 text-xs font-semibold text-accent-blue">
            Create Plan
          </span>
        }
        // The wizard's Header carries the stepper and is 72px tall, so the
        // panel's own header is the same height and the two bars line up.
        headerHeightClassName={WIZARD_HEADER_HEIGHT_CLASS}
        onClose={() => {
          setIsEditorAnimating(false);
          setTimeout(() => setIsEditorOpen(false), 200);
        }}
      >
        <ContactSectionEditor />
      </EditorPanelWrapper>

      {/* Preview Container — shifts right with sidebar and scales content down */}
      <div
        className="fixed z-40 flex flex-col"
        style={{
          top: HEADER_HEIGHT + barHeight,
          // Same offsets as the toolbar above, so the two stay aligned while the
          // panel is open and slide back over the rail's width when it closes.
          left: "calc(var(--sidebar-width, 18rem) + var(--editor-inset, 0px))",
          width:
            "calc(100% - var(--sidebar-width, 18rem) - var(--editor-inset, 0px))",
          height: `calc(100vh - ${totalFixedHeight}px)`,
        }}
      >
        <div
          ref={scrollableRef}
          className="flex-1 overflow-x-hidden overflow-y-auto bg-gray-300 dark:bg-gray-950 flex flex-col items-center"
        >
          {!showPreviewSkeleton ? (
            <div
              className={previewMode === "mobile" ? "w-full" : undefined}
              style={
                previewMode === "mobile"
                  ? undefined
                  : {
                      height:
                        scaledHeight != null ? `${scaledHeight}px` : "100%",
                    }
              }
            >
              <div
                ref={previewContentRef}
                style={
                  // The desktop canvas is laid out at 1400 px and scaled to fit.
                  // The phone is NOT scaled with it: at 200 px it would shrink
                  // below the size every other preview draws it at, so mobile
                  // mode renders at its natural width, with no canvas padding to
                  // nest the device inside.
                  previewMode === "mobile"
                    ? { width: "100%" }
                    : {
                        transform: `scale(${scale})`,
                        transformOrigin: "center top",
                        width: `${DESKTOP_PREVIEW_WIDTH}px`,
                        padding: "2rem",
                      }
                }
              >
                {/* Combined Preview Section with Collapsible Layout */}
                {/* The card is content only: its title, description and controls
                    all live in the fixed toolbar above, so nothing here has to be
                    read through the scaled canvas. */}
                <Card
                  className={cn(
                    "space-y-4",
                    // In mobile mode the card chrome goes: the phone is the
                    // preview, and a bordered, padded panel around it only added
                    // a section inside a section. The desktop canvas keeps it,
                    // because there it is the page's own surface.
                    previewMode === "mobile"
                      ? "border-0 bg-transparent py-4 shadow-none dark:bg-transparent"
                      : "dark:bg-gray-800 dark:border-gray-700",
                  )}
                >
                  <CardContent
                    className={cn(
                      previewMode === "mobile" ? "space-y-4 p-0" : "space-y-4",
                    )}
                  >
                    {/* Collapsible Layout Section */}
                    {!isLayoutSectionCollapsed && (
                      <div className="space-y-4 pb-6 border-b border-gray-200 dark:border-gray-700">
                        <div>
                          <h4 className="text-xs font-semibold text-gray-900 mb-2 dark:text-gray-100">
                            {previewMode === "mobile"
                              ? "Mobile Layout Style"
                              : "Card Layout Style"}
                          </h4>

                          {/* Desktop Layout Options */}
                          {previewMode === "desktop" && (
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                              {layoutOptions.map((layout) => {
                                const isSelected = layoutStyle === layout.id;
                                return (
                                  <Card
                                    key={layout.id}
                                    className={cn(
                                      "cursor-pointer transition-all duration-200 hover:shadow-md h-[120px] overflow-hidden",
                                      isSelected
                                        ? "border-2 border-accent-blue shadow-sm"
                                        : "border border-gray-200 hover:border-gray-300 dark:border-gray-600 dark:hover:border-gray-500",
                                    )}
                                    onClick={() =>
                                      handleLayoutChange(layout.id)
                                    }
                                  >
                                    <CardContent className="p-1 h-full flex flex-col">
                                      <div className="flex items-center justify-between mb-0.5">
                                        <h4 className="text-[9px] font-semibold text-gray-900 leading-tight dark:text-gray-100">
                                          {layout.name}
                                        </h4>
                                        {isSelected && (
                                          <div className="w-1.5 h-1.5 rounded-full bg-accent-blue flex-shrink-0" />
                                        )}
                                      </div>
                                      <div className="flex-1 flex items-center justify-center overflow-hidden">
                                        <div className="scale-[0.5] origin-center w-full">
                                          {layout.preview}
                                        </div>
                                      </div>
                                    </CardContent>
                                  </Card>
                                );
                              })}
                            </div>
                          )}

                          {/* Mobile Layout Options */}
                          {previewMode === "mobile" && (
                            <div className="grid grid-cols-3 gap-2">
                              {mobileLayoutOptions.map((layout) => {
                                const isSelected =
                                  mobileLayoutStyle === layout.id;
                                return (
                                  <Card
                                    key={layout.id}
                                    className={cn(
                                      "cursor-pointer transition-all duration-200 hover:shadow-md h-[110px] overflow-hidden",
                                      isSelected
                                        ? "border-2 border-accent-blue shadow-sm"
                                        : "border border-gray-200 hover:border-gray-300 dark:border-gray-600 dark:hover:border-gray-500",
                                    )}
                                    onClick={() =>
                                      handleMobileLayoutChange(layout.id)
                                    }
                                  >
                                    <CardContent className="p-1 h-full flex flex-col">
                                      <div className="flex items-center justify-between mb-0.5">
                                        <h4 className="text-[9px] font-semibold text-gray-900 leading-tight dark:text-gray-100">
                                          {layout.name}
                                        </h4>
                                        {isSelected && (
                                          <div className="w-1.5 h-1.5 rounded-full bg-accent-blue flex-shrink-0" />
                                        )}
                                      </div>
                                      <div className="flex-1 flex items-center justify-center overflow-hidden">
                                        <div className="scale-[0.5] origin-center w-full">
                                          {layout.preview}
                                        </div>
                                      </div>
                                    </CardContent>
                                  </Card>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Preview Content.
                        The phone drops straight into the card: no plate behind it
                        and no sizing wrapper around it, so the device sits on the
                        page instead of inside a section inside a section. Its own
                        bezel is what gives it a box. The light plate stays for the
                        desktop canvas, where the cards are shown at real size. */}
                    {previewMode === "mobile" ? (
                      <div
                        className="relative mx-auto rounded-[30px] border-[5px] border-gray-800 bg-gray-900 p-[4px] shadow-2xl dark:border-gray-700"
                        style={{ width: PREVIEW_PHONE_WIDTH + 18 }}
                      >
                            {/* Notch — over the screen's status strip, never the content. */}
                            <div className="absolute left-1/2 top-[7px] z-50 h-[5px] w-[76px] -translate-x-1/2 rounded-full bg-gray-900 dark:bg-gray-800" />
                            {/* Side buttons (decorative) */}
                            <div className="absolute -left-[5px] top-24 h-8 w-[3px] rounded-l bg-gray-700 dark:bg-gray-600" />
                            <div className="absolute -left-[5px] top-36 h-12 w-[3px] rounded-l bg-gray-700 dark:bg-gray-600" />
                            <div className="absolute -right-[5px] top-20 h-10 w-[3px] rounded-r bg-gray-700 dark:bg-gray-600" />
                            {/* `bg-white` only: the portal has no dark mode, so the
                                phone must not follow the dashboard's. */}
                            <div
                              className="overflow-hidden rounded-[25px] bg-white"
                              style={{
                                width: PREVIEW_PHONE_WIDTH,
                                height: PREVIEW_PHONE_SCREEN_HEIGHT,
                              }}
                            >
                              {/* `zoom`, not `transform: scale()`: these cards are
                                  draggable, and a transformed ancestor makes
                                  dnd-kit's pointer math disagree with what is on
                                  screen. `zoom` is a real layout factor, so a
                                  dragged card tracks the cursor. */}
                              <div
                                style={{
                                  width: PREVIEW_PHONE_REFERENCE_WIDTH,
                                  height: PREVIEW_PHONE_INNER_HEIGHT,
                                  zoom: PREVIEW_PHONE_SCALE,
                                  display: "flex",
                                  flexDirection: "column",
                                  // The page's own surface — the grey the desktop
                                  // canvas shows behind the cards. Painted on the
                                  // whole screen, so the margins around the cards
                                  // and the area past the last one are grey too.
                                  background: "#F8F8F3",
                                }}
                              >
                                {/* Safe areas: the screen's corners are rounded,
                                    so the page keeps clear of both curves. */}
                                <div
                                  aria-hidden
                                  style={{
                                    height: PREVIEW_SAFE_AREA_TOP,
                                    flexShrink: 0,
                                  }}
                                />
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
                                  {/* The portal's own chrome, so the phone shows the
                                      page as a participant meets it — sticky, so the
                                      cards scroll beneath their real header. */}
                                  <div className="sticky top-0 z-50 w-full shrink-0 bg-white">
                                    <PortalHeader
                                      companyData={{
                                        companyLogo: planCompanyLogo || undefined,
                                      }}
                                      brandColor={brandColor}
                                      secondaryColor={secondaryColor}
                                      enableNavigation={false}
                                      // The team page has no header button in the
                                      // live portal — the CTA belongs to the
                                      // Benefit Hub pages.
                                      headerCta={{ mode: "none" }}
                                      // The phone draws a 390 px page inside a
                                      // desktop window: `md:` would give it the
                                      // desktop nav instead of the mobile one.
                                      mobileChrome
                                    />
                                  </div>

                                  {/* `pt-8`: the page's own heading needs room under
                                      the sticky header, as on the live team page. */}
                                  <div className="min-h-full px-4 pb-6 pt-8">
                                    <div className="text-center">
                                      <h1
                                        className="text-2xl font-semibold"
                                        style={{
                                          fontFamily: "var(--font-headline)",
                                          color: brandColor,
                                        }}
                                      >
                                        My Benefits Team
                                      </h1>
                                    </div>
                                    <div className="mt-4">
                                      {sortablePreview}
                                    </div>
                                  </div>
                                </div>
                                <div
                                  aria-hidden
                                  style={{
                                    height: PREVIEW_SAFE_AREA_BOTTOM,
                                    flexShrink: 0,
                                  }}
                                />
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="rounded-lg border border-gray-200 bg-[#F8F8F3] p-8">
                            <div className="mb-16 text-center">
                              <h1
                                className="text-4xl font-semibold"
                                style={{
                                  fontFamily: "var(--font-headline)",
                                  color: brandColor,
                                }}
                              >
                                My Benefits Team
                              </h1>
                            </div>
                            {sortablePreview}
                          </div>
                        )}
                  </CardContent>
                </Card>
              </div>
            </div>
          ) : (
            /* Skeleton preview while contacts / data load */
            <div className="w-full max-w-5xl px-8 py-8">
              <Card className="space-y-4 dark:bg-gray-800 dark:border-gray-700">
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <div className="space-y-2">
                      <Skeleton className="h-6 w-32" />
                      <Skeleton className="h-4 w-72" />
                    </div>
                    <div className="flex items-center gap-2">
                      <Skeleton className="h-9 w-20 rounded-lg" />
                      <Skeleton className="h-9 w-40 rounded-lg" />
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  {/* Skeleton: default layout — 1 primary + 4 small */}
                  <div className="bg-[#F8F8F3] rounded-lg p-8 border border-gray-200">
                    <div className="text-center mb-16">
                      <Skeleton
                        className="h-10 w-64 mx-auto"
                        style={{ fontFamily: "var(--font-headline)" }}
                      />
                    </div>
                    <div className="space-y-4">
                      <Skeleton className="h-44 w-full rounded-xl" />
                      <div className="grid grid-cols-4 gap-4">
                        <Skeleton className="h-32 rounded-xl" />
                        <Skeleton className="h-32 rounded-xl" />
                        <Skeleton className="h-32 rounded-xl" />
                        <Skeleton className="h-32 rounded-xl" />
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
              <div className="flex justify-center pt-4 pb-8">
                <Skeleton className="h-10 w-44 rounded-lg" />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
