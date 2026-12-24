"use client";

import { useEffect, useMemo, useState, useRef } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import {
  Download,
  FileText,
  Minus,
  Plus,
  Pencil,
  Loader2,
  GripVertical,
  Building,
  Calendar,
  Trash2,
  MoreHorizontal,
  X,
  Save,
  XCircle,
  ChevronDown,
} from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { BenefitsCategory } from "@/types/new-client-wizard";
import { formatUsDate } from "@/lib/date";
import { onBrandTextColor } from "@/lib/color-utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  DragOverlay,
  DragStartEvent,
  DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  arrayMove,
  rectSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { normalizePortalDocumentLanguage } from "@/lib/portal-document-language";
import { portalRadiusValue } from "@/lib/typography-themes";
import {
  canPreviewDocumentInline,
  documentDownloadFileName,
  documentFileExtension,
  resolveDocumentSourceUrl,
  withDocumentDownloadFlag,
} from "@/lib/portal-document-url";
import { isPersistedDocumentId } from "@/lib/document-id";
import { useHoldPortalModal } from "@/lib/portal-modal-flag";
import { useMediaQuery } from "@/hooks/useMediaQuery";

/**
 * Derive a user-facing accordion header title from a benefit category.
 */
function deriveAccordionHeaderTitle(category?: string): string {
  switch (category) {
    case "Group Health":
      return "Health Plan Documents";
    case "Group Life":
      return "Life Insurance Documents";
    case "Company / Plan Sponsor":
      return "Wellness Program Documents";
    default:
      return "Retirement Plan Documents";
  }
}

/**
 * How long the Download button stays busy.
 *
 * A same-origin download gives the page no event for "the file has started": the
 * click begins a navigation whose body is streamed as an attachment, and the
 * document never leaves the page. The button therefore holds its spinner for this
 * long — or until the window regains focus, which happens as soon as the browser's
 * save dialog is dismissed.
 */
const DOWNLOAD_FEEDBACK_MS = 4000;

/**
 * How long the preview waits for the iframe's `load` before it stops claiming to
 * be loading.
 *
 * `onLoad` is the only signal a frame gives, and on a phone it frequently never
 * arrives: iOS Safari paints at most the first page of a PDF in a frame, and
 * Android Chrome hands the file to a download instead of rendering it. Waiting on
 * `load` alone left the modal under its spinner indefinitely. Once this grace
 * period passes the spinner steps aside and a "open in a new tab" fallback
 * appears — the one thing every phone can always do with the file.
 */
const PREVIEW_LOAD_GRACE_MS = 8000;

export type RetirementDocumentLanguage = "EN" | "ES";

export type RetirementDocumentItem = {
  id: string;
  title: string;
  description: string;
  href: string;
  /** The stored file's own name — the only reliable hint at its type, because
   *  a `/api/documents/{id}/view` href ends in `/view`, not an extension. */
  fileName?: string;
  language: RetirementDocumentLanguage;
  meta?: {
    source?: string;
    id?: string;
    type?: string;
    client?: {
      id: string;
      companyName: string;
    };
    uploadedAt?: string;
  };
  category?: BenefitsCategory;
  categorySuggested?: BenefitsCategory;
  categoryConfidence?: number;
  onEdit?: () => void;
  onDelete?: () => void;
  onDownload?: () => void;
  onArchive?: () => void;
};

interface BenefitDocumentSectionProps {
  brandColor?: string;
  accentColor?: string;
  /**
   * The plan's slug/ObjectId — the portal URL's own `[id]` segment.
   *
   * Required for a document to open on the anonymous portal:
   * `GET /api/documents/{id}/view` resolves the owning advisor from
   * `?clientSlug=` and answers 401 without it, which is what a preview modal
   * with "nothing in it" actually was. Optional on the dashboard, where the
   * session identifies the caller instead.
   */
  portalClientId?: string;
  retirementDocs?: RetirementDocumentItem[];
  mode?: "page" | "embedded" | "editable";
  className?: string;
  onEdit?: (doc: RetirementDocumentItem) => void;
  onOrderChange?: (docs: RetirementDocumentItem[]) => void;
  showMetadata?: boolean;
  hideHeader?: boolean;
  title?: string;
  description?: string;
  editingDocId?: string | null;
  onStartEdit?: (docId: string) => void;
  onSaveEdit?: (
    docId: string,
    title: string,
    description: string,
    file?: File,
    category?: BenefitsCategory,
  ) => void | Promise<void>;
  onCancelEdit?: () => void;
  // Language selection (controlled from parent)
  language?: RetirementDocumentLanguage;
  onLanguageChange?: (language: RetirementDocumentLanguage) => void;
  /** Custom title for the accordion toggle header (defaults to "Retirement Plan Documents") */
  accordionHeaderTitle?: string;
  /** When true, shows skeleton placeholders while documents are being fetched */
  loading?: boolean;
  /** When true, document cards are draggable/reorderable (same drag-and-drop UI as
   *  editable mode) and `onOrderChange` is called after each reorder. */
  reorderable?: boolean;
  /** When true, cards do not render their category badge. Used by the Create
   *  Benefits / Edit Benefit Branding preview, whose cards are already scoped to the
   *  benefit category being configured, so the badge only repeated it. */
  hideCategoryBadge?: boolean;
  /**
   * When true, the inline editor does not offer a Category select and never sends
   * one. Used where the category is IMPLIED by the surrounding flow — Create/Edit
   * Benefit Step 4 edits one benefit, so every document there belongs to it.
   */
  hideCategoryEdit?: boolean;
}

const defaultRetirementDocs: RetirementDocumentItem[] = [
  {
    id: "enrollment-booklet",
    title: "Enrollment Booklet",
    description: "Complete guide to your retirement plan options",
    href: "#",
    language: "EN",
  },
  {
    id: "qdia-notice",
    title: "QDIA Notice",
    description: "Qualified Default Investment Alternative information",
    href: "#",
    language: "EN",
  },
  {
    id: "auto-enrollment",
    title: "Auto Enrollment Notice",
    description: "Complete guide to your retirement plan options",
    href: "#",
    language: "EN",
  },
  {
    id: "summary-plan",
    title: "Summary Plan Description",
    description: "Comprehensive plan benefits and features",
    href: "#",
    language: "EN",
  },
  {
    id: "participant-fee",
    title: "Participant Fee Disclosure",
    description: "Complete guide to your retirement plan options",
    href: "#",
    language: "EN",
  },
  {
    id: "beneficiary-form",
    title: "Beneficiary Form",
    description: "Complete guide to your retirement plan options",
    href: "#",
    language: "EN",
  },
  {
    id: "rollover-form",
    title: "Rollover Form",
    description: "Complete guide to your retirement plan options",
    href: "#",
    language: "EN",
  },
  {
    id: "annual-report",
    title: "Annual Report",
    description: "Year-end plan performance and financial summary",
    href: "#",
    language: "EN",
  },
  {
    id: "enrollment-booklet-es",
    title: "Folleto de Inscripción",
    description: "Guía completa de las opciones de su plan de jubilación",
    href: "#",
    language: "ES",
  },
];

export function BenefitDocumentSection({
  brandColor = "#002B5B",
  accentColor = "#E6C47A",
  portalClientId,
  retirementDocs,
  mode = "page",
  className = "",
  onEdit,
  onOrderChange,
  showMetadata = false,
  hideHeader = false,
  title,
  description,
  editingDocId,
  onStartEdit,
  onSaveEdit,
  onCancelEdit,
  language: controlledLanguage,
  onLanguageChange,
  accordionHeaderTitle: explicitAccordionTitle,
  loading = false,
  reorderable = false,
  hideCategoryBadge = false,
  hideCategoryEdit = false,
}: BenefitDocumentSectionProps) {
  // Use provided retirementDocs or default, but prefer provided (even if empty)
  const actualRetirementDocs =
    retirementDocs !== undefined ? retirementDocs : defaultRetirementDocs;

  /**
   * Skeleton only for the FIRST read.
   *
   * Every later read is a reconcile — the panel already handed this page the row it
   * just uploaded, and the hub must keep showing it. Letting `loading` swap the grid
   * for a skeleton turns that into a card that vanishes and comes back a beat
   * later, which reads as "the upload did not work yet".
   */
  const showSkeleton = loading && actualRetirementDocs.length === 0;

  // Derive accordion header title from the documents' category when not explicitly provided.
  // This ensures the accordion header matches the Benefit Hub page without callers needing
  // to manually map categories to titles.
  const accordionHeaderTitle = useMemo(() => {
    if (explicitAccordionTitle !== undefined) return explicitAccordionTitle;

    // Collect unique categories from the documents (skip undefined)
    const categories = new Set(
      actualRetirementDocs
        .map((d) => d.category)
        .filter((c): c is BenefitsCategory => !!c),
    );

    // If all documents share a single category, derive the title from it
    if (categories.size === 1) {
      return deriveAccordionHeaderTitle(categories.values().next().value);
    }

    return "Retirement Plan Documents";
  }, [explicitAccordionTitle, actualRetirementDocs]);

  // Use controlled language if provided, otherwise fallback to internal state
  const [internalLanguage, setInternalLanguage] =
    useState<RetirementDocumentLanguage>("EN");

  // Determine which language to use - prefer controlled, fallback to internal
  const language: RetirementDocumentLanguage =
    controlledLanguage !== undefined ? controlledLanguage : internalLanguage;

  const setLanguage = (lang: RetirementDocumentLanguage) => {
    if (onLanguageChange) {
      // Controlled: notify parent
      onLanguageChange(lang);
    } else {
      // Uncontrolled: update internal state
      setInternalLanguage(lang);
    }
  };

  const [openRetirement, setOpenRetirement] = useState(true);
  /**
   * A phone cannot draw a PDF inside a frame, so it gets the file's own card.
   *
   * iOS Safari paints at most the first page of a PDF in an iframe (usually just
   * white) and Android Chrome hands it to a download — which is why the modal
   * either spun forever or went blank. `serverFallback: false` keeps the server
   * render and the first client paint on the framed view, so a desktop visitor
   * never sees the card flash before the real measurement arrives.
   */
  const isPhone = useMediaQuery("(max-width: 767px)", false);
  const [previewDoc, setPreviewDoc] = useState<RetirementDocumentItem | null>(
    null,
  );
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  /** The frame never reported a load — offer the file itself. */
  const [isPreviewStalled, setIsPreviewStalled] = useState(false);
  const [isDownloadStarting, setIsDownloadStarting] = useState(false);
  const [orderedDocs, setOrderedDocs] =
    useState<RetirementDocumentItem[]>(actualRetirementDocs);

  // Draggable/reorderable when mode is "editable" (full editing) OR when the parent
  // opts into `reorderable` (drag-to-reorder only, e.g. the benefits wizard Preview).
  const isEditable = mode === "editable" || reorderable === true;

  // Debug: Log when retirementDocs change

  // Language is now controlled from parent, no need for ref sync

  // Update orderedDocs when actualRetirementDocs changes
  useEffect(() => {
    if (!isEditable) {
      setOrderedDocs(actualRetirementDocs);
      return;
    }

    // For editable mode, check if we need to update
    if (orderedDocs.length === 0) {
      setOrderedDocs(actualRetirementDocs);
      return;
    }

    const existingIds = new Set(orderedDocs.map((d) => d.id));
    const newDocIds = new Set(actualRetirementDocs.map((d) => d.id));

    // Check for added/removed documents
    const hasStructuralChanges =
      actualRetirementDocs.length !== orderedDocs.length ||
      actualRetirementDocs.some((d) => !existingIds.has(d.id)) ||
      orderedDocs.some((d) => !newDocIds.has(d.id));

    // Check for data changes in existing documents
    const hasDataChanges = actualRetirementDocs.some((newDoc) => {
      const existingDoc = orderedDocs.find((d) => d.id === newDoc.id);
      if (!existingDoc) return false;
      return (
        existingDoc.title !== newDoc.title ||
        existingDoc.description !== newDoc.description ||
        existingDoc.href !== newDoc.href
      );
    });

    if (hasStructuralChanges || hasDataChanges) {
      const orderedMap = new Map(orderedDocs.map((d) => [d.id, d]));
      const result: RetirementDocumentItem[] = [];

      // Preserve order from orderedDocs, but update with new data
      orderedDocs.forEach((doc) => {
        const updated = actualRetirementDocs.find((d) => d.id === doc.id);
        if (updated) {
          result.push(updated);
        }
      });

      // Add any new documents that weren't in orderedDocs
      actualRetirementDocs.forEach((doc) => {
        if (!orderedMap.has(doc.id)) {
          result.push(doc);
        }
      });

      setOrderedDocs(result);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actualRetirementDocs, isEditable]);

  // Use orderedDocs for available languages calculation in editable mode to prevent language switching during drag
  const docsForLanguageCalculation = isEditable
    ? orderedDocs
    : actualRetirementDocs;

  const availableLanguages = useMemo<RetirementDocumentLanguage[]>(
    () =>
      (["EN", "ES"] as RetirementDocumentLanguage[]).filter((lang) =>
        docsForLanguageCalculation.some(
          (doc) =>
            normalizePortalDocumentLanguage(doc.language, "EN") === lang,
        ),
      ),
    [docsForLanguageCalculation],
  );

  // Number of documents per language, shown on the ENGLISH / ESPAÑOL buttons.
  const languageCounts = useMemo(() => {
    const counts: Record<RetirementDocumentLanguage, number> = { EN: 0, ES: 0 };
    for (const doc of docsForLanguageCalculation) {
      const lang = normalizePortalDocumentLanguage(doc.language, "EN");
      counts[lang] += 1;
    }
    return counts;
  }, [docsForLanguageCalculation]);

  // Store the previous available languages to prevent language switching during drag operations
  const prevAvailableLanguagesRef = useRef<RetirementDocumentLanguage[]>([]);

  // Auto-switch language only if current language is not available (and not controlled)
  useEffect(() => {
    if (controlledLanguage !== undefined) {
      // Language is controlled from parent, don't auto-switch
      return;
    }

    const currentLang = language;

    // Check if current language is still available
    const currentLangAvailable = docsForLanguageCalculation.some(
      (doc) =>
        normalizePortalDocumentLanguage(doc.language, "EN") === currentLang,
    );

    // Only change language if current language is not available
    if (
      availableLanguages.length > 0 &&
      !availableLanguages.includes(currentLang) &&
      !currentLangAvailable
    ) {
      const newLang = availableLanguages[0];
      setInternalLanguage(newLang);
    }
  }, [
    language,
    availableLanguages,
    docsForLanguageCalculation,
    controlledLanguage,
  ]);

  const currentLanguage = language;

  const filteredRetirementDocs = (
    isEditable ? orderedDocs : actualRetirementDocs
  ).filter(
    (doc) =>
      normalizePortalDocumentLanguage(doc.language, "EN") === currentLanguage,
  );

  const handleSortChange = (newOrder: RetirementDocumentItem[]) => {
    if (!isEditable) return;

    // Use current language value
    const currentLang = language;

    // Get all docs of current language and other languages
    const docsSameLang = orderedDocs.filter(
      (d) => normalizePortalDocumentLanguage(d.language, "EN") === currentLang,
    );
    const otherDocs = orderedDocs.filter(
      (d) => normalizePortalDocumentLanguage(d.language, "EN") !== currentLang,
    );

    // Create a map of new order by id for quick lookup
    const newOrderMap = new Map(newOrder.map((doc) => [doc.id, doc]));

    // Update docs of current language with new order, preserving data
    const reorderedLangDocs = newOrder.map((doc) => {
      const existing = docsSameLang.find((d) => d.id === doc.id);
      return existing || doc;
    });

    // Combine: other language docs first, then reordered current language docs
    const updated = [...otherDocs, ...reorderedLangDocs];

    setOrderedDocs(updated);
    onOrderChange?.(updated);
  };

  // ── Document preview ────────────────────────────────────────────────────────
  /**
   * Open the preview and hold the spinner until the iframe reports the file has
   * loaded. `/api/documents/{id}/view` streams the signed R2 object through the
   * app, so a PDF takes a beat (and a cold object a few seconds) — an empty
   * white pane in the meantime reads as "the modal is broken".
   */
  const openPreview = (doc: RetirementDocumentItem) => {
    if (isPhone) {
      const url = resolveDocumentSourceUrl(doc.href, portalClientId);
      // A phone has its own document viewer, and it cannot draw a PDF inside a
      // frame at all — so the modal added nothing but a blank pane. Hand the file
      // straight to the browser. A document with no stored file has no URL to
      // open, and falls through to the modal, which says so.
      if (url) {
        window.open(url, "_blank", "noopener,noreferrer");
        return;
      }
    }
    setPreviewDoc(doc);
    setIsPreviewLoading(true);
    setIsPreviewStalled(false);
    setIsPreviewOpen(true);
  };

  // The iframe and the download share ONE resolved URL. The view route needs the
  // plan's slug on the anonymous portal (without it, it answers 401 and the modal
  // looks empty), and hub items with no stored file carry `href: "#"`, which is
  // not something to hand an iframe.
  // The floating "Ask a question" pill lives in the portal layout, not in this
  // tree, so the open dialog publishes itself on a shared flag instead.
  useHoldPortalModal(isPreviewOpen);

  const previewSrc = previewDoc
    ? resolveDocumentSourceUrl(previewDoc.href, portalClientId)
    : "";
  const previewExtension = previewDoc ? documentFileExtension(previewDoc) : "";
  const previewInline = canPreviewDocumentInline(previewExtension);

  // Release the spinner even when the frame never says it has loaded — see
  // PREVIEW_LOAD_GRACE_MS for why a phone often stays silent.
  useEffect(() => {
    if (!isPreviewOpen || !isPreviewLoading || !previewSrc) return;
    const timer = window.setTimeout(() => {
      setIsPreviewLoading(false);
      setIsPreviewStalled(true);
    }, PREVIEW_LOAD_GRACE_MS);
    return () => window.clearTimeout(timer);
  }, [isPreviewOpen, isPreviewLoading, previewSrc]);

  /**
   * The download is a LINK, not a `fetch`.
   *
   * Following a same-origin link is not subject to CORS at all, and
   * `?download=1` makes the view route stream the object with
   * `Content-Disposition: attachment`, so the browser saves it instead of
   * opening a tab. `download` on the anchor is the filename hint for browsers
   * that ignore the header.
   */
  const handleDownloadPreview = () => {
    if (!previewDoc || !previewSrc) return;

    const link = window.document.createElement("a");
    link.href = withDocumentDownloadFlag(previewSrc);
    link.download = documentDownloadFileName(previewDoc.title, previewExtension);
    link.rel = "noopener";
    window.document.body.appendChild(link);
    link.click();
    link.remove();

    // The press has been handed to the browser; show it until the download is
    // under way (see DOWNLOAD_FEEDBACK_MS).
    setIsDownloadStarting(true);
  };

  // Release the busy button once the browser has the file — early on `focus`
  // (the save dialog closed), and on a timer for browsers that never blur.
  useEffect(() => {
    if (!isDownloadStarting) return;

    const release = () => setIsDownloadStarting(false);
    const timer = window.setTimeout(release, DOWNLOAD_FEEDBACK_MS);
    window.addEventListener("focus", release);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", release);
    };
  }, [isDownloadStarting]);

  const outerClasses =
    mode === "page" ? `py-8 sm:py-16 bg-white ${className}` : className;
  const containerClasses =
    mode === "page" ? "mx-auto max-w-6xl px-4 sm:px-6 lg:px-8" : "space-y-6";

  /** The modal's actions row — shared by the framed preview and the phone card. */
  const previewActions = (
    <div className="flex shrink-0 flex-wrap justify-end gap-2">
      {/* Closing is the safe way out — same as Escape or the overlay, but a
          visible target beside the download. */}
      <Button
        type="button"
        variant="outline"
        onClick={() => setIsPreviewOpen(false)}
      >
        Cancel
      </Button>
      <Button
        type="button"
        onClick={handleDownloadPreview}
        disabled={isDownloadStarting}
        // A phone has no use for the download once it can open the document in
        // its own viewer — and the sheet's action bar stays a single button.
        className="hidden sm:inline-flex"
      >
        {isDownloadStarting ? (
          <Loader2
            className="mr-2 h-4 w-4 animate-spin"
            data-testid="document-download-spinner"
          />
        ) : (
          <Download className="mr-2 h-4 w-4" />
        )}
        {isDownloadStarting
          ? "Preparing…"
          : `Download ${(previewExtension || "pdf").toUpperCase()}`}
      </Button>
    </div>
  );

  return (
    <div className="portal-root">
      {title && (
        <div className="text-center bg-white pt-12 border-b-0">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <h2 className="mb-4 font-dm-serif text-3xl leading-tight text-gray-900 sm:text-4xl lg:text-[40px]">
              {title}
            </h2>
            {description && (
              <p className="text-base font-red-hat leading-relaxed text-gray-600">
                {description}
              </p>
            )}
          </div>
        </div>
      )}
      <section className={outerClasses}>
        <div className={containerClasses}>
          {showSkeleton ? (
            <DocsGridSkeleton brandColor={brandColor} />
          ) : hideHeader ? (
            // Simple grid view without accordion wrapper
            <DocsGrid
              docs={filteredRetirementDocs}
              brandColor={brandColor}
              accentColor={accentColor}
              onPreview={openPreview}
              onEdit={onEdit}
              isDraggable={isEditable}
              onSortChange={isEditable ? handleSortChange : undefined}
              showMetadata={showMetadata}
              hideCategoryBadge={hideCategoryBadge}
              hideCategoryEdit={hideCategoryEdit}
              editingDocId={editingDocId}
              onStartEdit={onStartEdit}
              onSaveEdit={onSaveEdit}
              onCancelEdit={onCancelEdit}
            />
          ) : (
            <div className="overflow-hidden rounded-md border border-gray-200 bg-white shadow-sm">
              {/* RETIREMENT SECTION HEADER */}
              <button
                type="button"
                className="flex w-full items-center justify-between px-6 py-4 text-left transition-colors duration-200"
                onClick={() => setOpenRetirement((prev) => !prev)}
                style={{
                  borderColor: `${brandColor}80`,
                  backgroundColor: "white",
                }}
              >
                <span
                  className="text-xl leading-tight font-dm-serif font-semibold text-gray-900 transition-colors duration-200 sm:text-[24px]"
                  // Hover keeps the plan's accent colour; clearing the inline colour
                  // on leave hands the text back to the `text-gray-900` class.
                  onMouseEnter={(e) => {
                    e.currentTarget.style.color = accentColor;
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.color = "";
                  }}
                >
                  {accordionHeaderTitle}
                </span>
                {openRetirement ? (
                  <Minus className="h-4 w-4" style={{ color: brandColor }} />
                ) : (
                  <Plus className="h-4 w-4" style={{ color: brandColor }} />
                )}
              </button>

              <div
                className={`overflow-hidden transition-all duration-300 ${openRetirement
                  ? "max-h-[2000px] opacity-100"
                  : "max-h-0 opacity-0"
                  }`}
              >
                <div className="px-6 pb-8 pt-4">
                  {/* LANGUAGE SWITCHER */}
                  {availableLanguages.length > 1 && (
                    <div className="mb-6 flex flex-wrap gap-2">
                      {availableLanguages.map((lang) => {
                        const isActive = currentLanguage === lang;
                        return (
                          <button
                            key={lang}
                            type="button"
                            onClick={() => {
                              setLanguage(lang);
                            }}
                            // The selected language wears the plan's primary colour with
                            // the on-brand label (white on a coloured fill), the others
                            // stay white with a brand-coloured label — like every other
                            // button in the hub.
                            className={`rounded-full px-5 py-2 text-[16px] leading-tight font-red-hat font-semibold border ${isActive
                              ? ""
                              : "bg-white border-[#D1D5DB]"
                              }`}
                            style={
                              isActive
                                ? {
                                    backgroundColor: brandColor,
                                    borderColor: brandColor,
                                    color: onBrandTextColor(brandColor),
                                  }
                                : { color: brandColor }
                            }
                          >
                            {lang === "EN"
                              ? `ENGLISH (${languageCounts.EN})`
                              : `ESPAÑOL (${languageCounts.ES})`}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {showSkeleton ? (
                    <DocsGridSkeleton brandColor={brandColor} />
                  ) : (
                    <DocsGrid
                      docs={filteredRetirementDocs}
                      brandColor={brandColor}
                      accentColor={accentColor}
                      onPreview={openPreview}
                      onEdit={onEdit}
                      isDraggable={isEditable}
                      onSortChange={isEditable ? handleSortChange : undefined}
                      showMetadata={showMetadata}
                      hideCategoryBadge={hideCategoryBadge}
                      hideCategoryEdit={hideCategoryEdit}
                      editingDocId={editingDocId}
                      onStartEdit={onStartEdit}
                      onSaveEdit={onSaveEdit}
                      onCancelEdit={onCancelEdit}
                    />
                  )}
                </div>
              </div>

            </div>
          )}
        </div>
      </section>

      <Dialog
        open={isPreviewOpen}
        onOpenChange={(open) => {
          setIsPreviewOpen(open);
          if (!open) {
            setPreviewDoc(null);
            setIsPreviewLoading(false);
            setIsPreviewStalled(false);
            setIsDownloadStarting(false);
          }
        }}
      >
        {/* Full screen everywhere: a plan document is unreadable inside any boxed
            dialog. From `sm` up the dialog is pinned to all four viewport edges
            (`inset-0` + zeroed offsets/transform, square corners); on a phone it
            is a sheet exactly as tall as the viewport (`100dvh`, which follows
            mobile browser chrome). Either way it is a column whose preview frame
            takes the leftover height (`flex-1`). */}
        <DialogContent className="portal-root flex h-[100dvh] max-h-[100dvh] w-[96vw] max-w-[1400px] flex-col gap-3 overflow-hidden bg-white p-4 sm:inset-0 sm:h-auto sm:max-h-none sm:w-auto sm:max-w-none sm:translate-x-0 sm:translate-y-0 sm:rounded-none sm:p-6">
          <DialogHeader>
            <DialogTitle className="text-gray-900">{previewDoc?.title || "Document preview"}</DialogTitle>
            <DialogDescription className="text-gray-600">
              {previewDoc?.description ||
                "Preview the document or download it for offline use."}
            </DialogDescription>
          </DialogHeader>

          {!previewSrc ? (
            <p className="text-sm text-gray-600">
              Preview not available for this document.
            </p>
          ) : previewInline && !isPhone ? (
            <div className="flex min-h-0 flex-1 flex-col gap-3">
              <div className="relative min-h-[200px] w-full flex-1 overflow-hidden rounded-xl border border-gray-200 bg-white">
                {/* The viewer's own chrome appears only once the file has
                    arrived; until then the frame is blank white. */}
                {isPreviewLoading && (
                  <div
                    data-testid="document-preview-spinner"
                    className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-white"
                    role="status"
                    aria-live="polite"
                  >
                    <Loader2
                      className="h-9 w-9 animate-spin"
                      style={{ color: brandColor }}
                    />
                    <span className="text-sm font-red-hat text-gray-600">
                      Loading document…
                    </span>
                  </div>
                )}
                <iframe
                  src={previewSrc}
                  className="h-full w-full"
                  title={previewDoc?.title || "Document preview"}
                  onLoad={() => setIsPreviewLoading(false)}
                />
              </div>
              {/* If the frame still has not reported a load, hand the reader the
                  file itself rather than leaving a blank pane behind a spinner. */}
              {isPreviewStalled && (
                <p
                  data-testid="document-preview-fallback"
                  className="shrink-0 text-xs text-gray-600"
                >
                  Taking a while?{" "}
                  <a
                    href={previewSrc}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold underline"
                    style={{ color: brandColor }}
                  >
                    Open the document in a new tab
                  </a>
                  .
                </p>
              )}
              {previewActions}
            </div>
          ) : (
            // A phone, or a file the browser cannot draw. No frame: iOS Safari
            // paints a PDF frame blank and Android Chrome downloads it, so the
            // reader gets the document's own card and a link to its viewer.
            <div className="flex min-h-0 flex-1 flex-col gap-3">
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-y-auto rounded-xl border border-dashed border-gray-300 bg-gray-50 px-6 py-8 text-center">
                <FileText className="h-8 w-8 text-gray-400" />
                <p className="max-w-full break-words text-sm font-medium text-gray-700">
                  {previewDoc?.title || "Document"}
                </p>
                {previewInline ? (
                  <>
                    <p className="text-sm text-gray-600">
                      A phone opens the document in its own viewer.
                    </p>
                    <a
                      href={previewSrc}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-10 items-center justify-center rounded-md px-5 text-sm font-semibold transition-opacity hover:opacity-90"
                      style={{
                        backgroundColor: brandColor,
                        color: onBrandTextColor(brandColor),
                      }}
                    >
                      Open document
                    </a>
                  </>
                ) : (
                  <>
                    <p className="text-sm font-medium text-gray-700">
                      This {previewExtension.toUpperCase()} file can&rsquo;t be
                      previewed in the browser.
                    </p>
                    <p className="text-sm text-gray-600">
                      Download it to open it on your device.
                    </p>
                  </>
                )}
              </div>
              {previewActions}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SortableCard({
  doc,
  brandColor,
  accentColor,
  onPreview,
  onEdit,
  showMetadata = false,
  hideCategoryBadge = false,
  editingDocId,
  onStartEdit,
  onSaveEdit,
  onCancelEdit,
}: {
  doc: RetirementDocumentItem;
  brandColor: string;
  accentColor: string;
  onPreview: (doc: RetirementDocumentItem) => void;
  onEdit?: (doc: RetirementDocumentItem) => void;
  showMetadata?: boolean;
  hideCategoryBadge?: boolean;
  editingDocId?: string | null;
  onStartEdit?: (docId: string) => void;
  onSaveEdit?: (
    docId: string,
    title: string,
    description: string,
    file?: File,
    category?: BenefitsCategory,
  ) => void | Promise<void>;
  onCancelEdit?: () => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: doc.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  const isEditing = editingDocId === doc.id;
  const [editTitle, setEditTitle] = useState(doc.title);
  const [editDescription, setEditDescription] = useState(doc.description);
  const [editCategory, setEditCategory] = useState<BenefitsCategory | undefined>(doc.category);
  const [editFile, setEditFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const wasEditingRef = useRef(false);
  const [isSaving, setIsSaving] = useState(false);
  // A cuid row is persisted too — the old check only accepted a MongoDB ObjectId.
  const isPersisted = isPersistedDocumentId(doc.id);

  useEffect(() => {
    if (isEditing) {
      if (!wasEditingRef.current) {
        wasEditingRef.current = true;
        setEditTitle(doc.title);
        setEditDescription(doc.description);
        setEditCategory(doc.category);
        setEditFile(null);
      }
    } else {
      wasEditingRef.current = false;
    }
  }, [isEditing, doc.title, doc.description, doc.category]);

  const handleStartEdit = () => {
    if (onStartEdit) {
      onStartEdit(doc.id);
    } else if (onEdit) {
      onEdit(doc);
    }
  };

  const handleSave = async () => {
    if (onSaveEdit) {
      if (editTitle.trim().length === 0) {
        toast.error("Title cannot be empty");
        return;
      }
      if (editTitle.length > 85) {
        toast.error("Title cannot exceed 85 characters");
        return;
      }
      if (editDescription.length > 200) {
        toast.error("Description cannot exceed 200 characters");
        return;
      }

      setIsSaving(true);
      try {
        await onSaveEdit(
          doc.id,
          editTitle.trim(),
          editDescription.trim(),
          editFile || undefined,
          editCategory,
        );
      } catch (err) {
        console.error("Error saving document:", err);
      } finally {
        setIsSaving(false);
      }
    }
  };

  const handleCancel = () => {
    setEditTitle(doc.title);
    setEditDescription(doc.description);
    setEditFile(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
    if (onCancelEdit) {
      onCancelEdit();
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.type !== "application/pdf") {
        toast.error("Please upload a PDF file");
        return;
      }
      setEditFile(file);
    }
  };

  return (
    <div ref={setNodeRef} className="h-full" style={style}>
      <Card
        className={`h-full shadow-sm transition-transform hover:-translate-y-1 hover:shadow-md ${
          isDragging ? "bg-gray-100" : "bg-white"
        }`}
        // Document cards wear the typography theme's corner treatment (square
        // for a sharp theme) instead of the utility's fixed radius.
        style={{
          borderColor: `${brandColor}26`,
          borderWidth: 1,
          borderRadius: portalRadiusValue(1.5),
        }}
      >
        <CardContent className="flex min-h-[320px] h-full flex-col items-center px-6 pt-1 pb-8 text-center relative overflow-hidden">
          {/* Top row — drag handle, category badge right next to it (left-aligned),
              and Edit/Delete actions pushed to the right. */}
          <div className="w-full mt-2 mb-5 flex items-center gap-2 min-w-0">
            <div
              {...listeners}
              {...attributes}
              className="cursor-grab active:cursor-grabbing text-gray-400 hover:text-gray-600 flex-shrink-0"
            >
              <GripVertical className="h-5 w-5" />
            </div>
            {!hideCategoryBadge && doc.category && (
              <Badge
                variant="outline"
                className="text-[11px] font-bold px-2 py-0 h-5 bg-white shadow-sm whitespace-nowrap flex-shrink-0"
                style={{ color: brandColor, borderColor: `${brandColor}40` }}
              >
                {doc.category}
              </Badge>
            )}
            <div className="ml-auto flex items-center gap-1 flex-shrink-0">
              {isEditing ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleCancel();
                  }}
                  className="h-7 w-7 rounded-full flex items-center justify-center text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors"
                  aria-label="Cancel editing"
                  title="Cancel editing"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : (onEdit || onStartEdit) ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleStartEdit();
                  }}
                  className="h-7 w-7 rounded-full flex items-center justify-center text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors"
                  aria-label="Edit document"
                  title="Edit document"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              ) : null}
              {doc.onDelete && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    doc.onDelete?.();
                  }}
                  className="h-7 w-7 rounded-full flex items-center justify-center text-red-600 hover:text-red-700 hover:bg-red-50 transition-colors"
                  aria-label="Delete document"
                  title="Delete document"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {isEditing ? (
            <>
              <div className="w-full mb-4">
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs text-gray-600 font-bold">
                    Category
                  </label>
                </div>
                <Select
                  value={editCategory}
                  onValueChange={(value) => setEditCategory(value as BenefitsCategory)}
                >
                  <SelectTrigger className="w-full h-8 text-xs !bg-white !text-gray-900 !border-gray-300">
                    <SelectValue placeholder="Select category" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Retirement">Retirement</SelectItem>
                    <SelectItem value="Group Health">Group Health</SelectItem>
                    <SelectItem value="Group Life">Group Life</SelectItem>
                    <SelectItem value="Multiple">Multiple</SelectItem>
                    <SelectItem value="Other Benefits">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="w-full mb-2">
                <div className="mb-1 text-left">
                  <label className="text-xs text-gray-600 font-bold">
                    Title
                  </label>
                </div>
                <Input
                  value={editTitle}
                  onChange={(e) => {
                    if (e.target.value.length <= 85) {
                      setEditTitle(e.target.value);
                    }
                  }}
                  maxLength={85}
                  className={`text-xs !bg-white !text-gray-900 !border-gray-300 ${editTitle.length > 85
                    ? "border-red-500 focus:border-red-500"
                    : ""
                    }`}
                />
                <span
                  className={`mt-1 block text-right text-xs ${editTitle.length > 85
                    ? "text-red-500"
                    : editTitle.length > 75
                      ? "text-amber-500"
                      : "text-gray-500"
                    }`}
                >
                  {editTitle.length}/85
                </span>
              </div>
              <div className="w-full mb-4">
                <div className="mb-1 text-left">
                  <label className="text-xs text-gray-600 font-bold">
                    Description
                  </label>
                </div>
                <Textarea
                  value={editDescription}
                  onChange={(e) => {
                    if (e.target.value.length <= 160) {
                      setEditDescription(e.target.value);
                    }
                  }}
                  maxLength={160}
                  rows={2}
                  className={`text-xs !bg-white !text-gray-900 !border-gray-300 ${editDescription.length > 160
                    ? "border-red-500 focus:border-red-500"
                    : ""
                    }`}
                />
                <span
                  className={`mt-1 block text-right text-xs ${editDescription.length > 160
                    ? "text-red-500"
                    : editDescription.length > 150
                      ? "text-amber-500"
                      : "text-gray-500"
                    }`}
                >
                  {editDescription.length}/160
                </span>
              </div>
            </>
          ) : (
            <>
              <div
                className="mb-4 flex h-12 w-12 items-center justify-center rounded-md"
                style={{ backgroundColor: `${accentColor}1F` }}
              >
                <FileText className="h-6 w-6" style={{ color: accentColor }} />
              </div>
              <h4
                className="mb-2 text-base font-semibold line-clamp-2 break-words"
                style={{ color: brandColor, fontFamily: "var(--font-headline)" }}
                title={doc.title}
              >
                {doc.title}
              </h4>

              <p
                className="mb-4 text-xs text-[#6B6B6B] line-clamp-3 break-words"
                title={doc.description}
              >
                {doc.description}
              </p>
            </>
          )}

          {/* Metadata section */}
          {showMetadata && (
            <div className="w-full mb-4 space-y-2 text-left">
              {doc.meta?.client && (
                <div className="flex items-center gap-1 text-xs text-gray-600">
                  <Building className="h-3 w-3" />
                  <span>{doc.meta.client.companyName}</span>
                </div>
              )}
              {doc.meta?.uploadedAt && (
                <div className="flex items-center gap-1 text-xs text-gray-600">
                  <Calendar className="h-3 w-3" />
                  <span>
                    {formatUsDate(doc.meta.uploadedAt)}
                  </span>
                </div>
              )}
            </div>
          )}

          <div className="mt-auto flex w-full gap-2 min-w-0">
            {!isEditing && (
              <Button
                className="flex-1 flex items-center justify-center gap-2 text-xs font-semibold transition-all duration-200 hover:scale-105 min-w-0 overflow-hidden"
                // View/Document CTA uses the brand's primary color, with the on-brand
                // label (white on a coloured fill) rather than a hard-coded white.
                style={{
                  backgroundColor: brandColor,
                  borderColor: brandColor,
                  color: onBrandTextColor(brandColor),
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = accentColor;
                  e.currentTarget.style.borderColor = accentColor;
                  e.currentTarget.style.color = onBrandTextColor(accentColor);
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = brandColor;
                  e.currentTarget.style.borderColor = brandColor;
                  e.currentTarget.style.color = onBrandTextColor(brandColor);
                }}
                onClick={() => onPreview(doc)}
              >
                <Download className="h-3 w-3 flex-shrink-0" />
                <span className="truncate">VIEW</span>
              </Button>
            )}

            {showMetadata &&
              !isEditing &&
              (onEdit ||
                onStartEdit ||
                doc.onEdit ||
                doc.onDelete ||
                doc.onArchive) && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="outline"
                      className="h-8 w-8 p-0"
                      style={{ borderColor: brandColor }}
                    >
                      <MoreHorizontal
                        className="h-4 w-4"
                        style={{ color: brandColor }}
                      />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {(onEdit || onStartEdit || doc.onEdit) && (
                      <DropdownMenuItem
                        onClick={() => {
                          if (doc.onEdit) {
                            doc.onEdit();
                          } else if (onStartEdit) {
                            onStartEdit(doc.id);
                          } else if (onEdit) {
                            onEdit(doc);
                          }
                        }}
                      >
                        <Pencil className="h-4 w-4 mr-2" />
                        Edit/Update
                      </DropdownMenuItem>
                    )}
                    {doc.onArchive && isPersisted && (
                      <DropdownMenuItem onClick={doc.onArchive}>
                        <Minus className="h-4 w-4 mr-2" />
                        Archive
                      </DropdownMenuItem>
                    )}
                    {doc.onDelete && (
                      <DropdownMenuItem
                        onClick={doc.onDelete}
                        className="text-destructive"
                      >
                        <Trash2 className="h-4 w-4 mr-2" />
                        Delete
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            {isEditing && (
              <>
                <Button
                  className="flex-1 flex items-center justify-center gap-2 text-xs font-semibold transition-all duration-200 hover:scale-105 min-w-0 overflow-hidden"
                  style={{
                    backgroundColor: brandColor,
                    borderColor: brandColor,
                    color: onBrandTextColor(brandColor),
                    borderRadius: portalRadiusValue(),
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = accentColor;
                    e.currentTarget.style.borderColor = accentColor;
                    e.currentTarget.style.color = onBrandTextColor(accentColor);
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = brandColor;
                    e.currentTarget.style.borderColor = brandColor;
                    e.currentTarget.style.color = onBrandTextColor(brandColor);
                  }}
                  onClick={handleSave}
                  disabled={
                    isSaving ||
                    !editTitle.trim() ||
                    editTitle.length > 85 ||
                    editDescription.length > 160
                  }
                >
                  {isSaving ? (
                    <Loader2 className="h-3 w-3 flex-shrink-0 animate-spin" />
                  ) : (
                    <Save className="h-3 w-3 flex-shrink-0" />
                  )}
                  <span className="truncate">{isSaving ? "SAVING..." : "SAVE"}</span>
                </Button>
                <Button
                  variant="outline"
                  className="bg-gray-200 flex-1 flex items-center justify-center gap-2 text-xs font-semibold transition-all duration-200 hover:scale-105 min-w-0 overflow-hidden"
                  style={{ borderRadius: portalRadiusValue() }}
                  onClick={handleCancel}
                  disabled={isSaving}
                >
                  <XCircle className="h-3 w-3 flex-shrink-0" />
                  <span className="truncate">CANCEL</span>
                </Button>
              </>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function DocsGridSkeleton({ brandColor }: { brandColor: string }) {
  return (
    <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: 3 }).map((_, i) => (
        <Card
          key={i}
          className="bg-white shadow-sm"
          style={{
            borderColor: `${brandColor}26`,
            borderWidth: 1,
            borderRadius: portalRadiusValue(1.5),
          }}
        >
          <CardContent className="flex min-h-[320px] h-full flex-col items-center px-6 py-8 text-center relative overflow-hidden">
            <Skeleton className="mb-4 h-12 w-12 rounded-md" />
            <Skeleton className="mb-2 h-5 w-3/4" />
            <Skeleton className="mb-6 h-4 w-full" />
            <Skeleton className="mt-auto h-9 w-full rounded-md" />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

interface DocsGridProps {
  docs: RetirementDocumentItem[];
  brandColor: string;
  accentColor: string;
  onPreview: (doc: RetirementDocumentItem) => void;
  onEdit?: (doc: RetirementDocumentItem) => void;
  isDraggable?: boolean;
  onSortChange?: (docs: RetirementDocumentItem[]) => void;
  showMetadata?: boolean;
  hideCategoryBadge?: boolean;
  /** Hides the Category select in the inline editor (the category is implied). */
  hideCategoryEdit?: boolean;
  editingDocId?: string | null;
  onStartEdit?: (docId: string) => void;
  onSaveEdit?: (
    docId: string,
    title: string,
    description: string,
    file?: File,
    category?: BenefitsCategory,
  ) => void | Promise<void>;
  onCancelEdit?: () => void;
}

export function DocsGrid({
  docs,
  brandColor,
  accentColor,
  onPreview,
  onEdit,
  isDraggable = false,
  onSortChange,
  showMetadata = false,
  hideCategoryBadge = false,
  hideCategoryEdit = false,
  editingDocId,
  onStartEdit,
  onSaveEdit,
  onCancelEdit,
}: DocsGridProps) {
  // All hooks must be called before any conditional returns
  const [activeId, setActiveId] = useState<string | null>(null);
  const sensors = useSensors(useSensor(PointerSensor));
  const [localEditingDocId, setLocalEditingDocId] = useState<string | null>(
    editingDocId || null,
  );
  const [editTitles, setEditTitles] = useState<Map<string, string>>(new Map());
  const [editDescriptions, setEditDescriptions] = useState<Map<string, string>>(
    new Map(),
  );
  const [editFiles, setEditFiles] = useState<Map<string, File>>(new Map());
  const [editCategories, setEditCategories] = useState<Map<string, BenefitsCategory>>(new Map());
  const fileInputRefs = useRef<Map<string, HTMLInputElement>>(new Map());

  useEffect(() => {
    setLocalEditingDocId(editingDocId || null);
    if (!editingDocId) {
      setEditFiles(new Map());
      setEditTitles(new Map());
      setEditDescriptions(new Map());
      setEditCategories(new Map());
      fileInputRefs.current.forEach((ref) => {
        if (ref) ref.value = "";
      });
      return;
    }
    // When an external editingDocId is provided (e.g. wizard preview),
    // ensure we initialize title/description for that specific document
    const doc = docs.find((d) => d.id === editingDocId);
    if (doc) {
      setEditTitles((prev) => {
        const newMap = new Map(prev);
        if (!newMap.has(editingDocId)) {
          newMap.set(editingDocId, doc.title);
        }
        return newMap;
      });
      setEditDescriptions((prev) => {
        const newMap = new Map(prev);
        if (!newMap.has(editingDocId)) {
          newMap.set(editingDocId, doc.description);
        }
        return newMap;
      });
      setEditCategories((prev) => {
        const newMap = new Map(prev);
        if (!newMap.has(editingDocId) && doc.category) {
          newMap.set(editingDocId, doc.category);
        }
        return newMap;
      });
    }
  }, [editingDocId, docs]);

  if (!docs.length) {
    return (
      <p className="text-sm text-[#6B6B6B]">
        No documents available in this language yet.
      </p>
    );
  }

  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(event.active.id as string);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!active || !over || !onSortChange) return;

    if (active.id !== over.id) {
      const oldIndex = docs.findIndex((doc) => doc.id === active.id);
      const newIndex = docs.findIndex((doc) => doc.id === over.id);

      if (oldIndex !== -1 && newIndex !== -1) {
        const newOrder = arrayMove(docs, oldIndex, newIndex);
        onSortChange(newOrder);
      }
    }

    setActiveId(null);
  };

  const activeDoc = docs.find((d) => d.id === activeId);

  const handleStartEdit = (docId: string) => {
    const doc = docs.find((d) => d.id === docId);
    if (doc) {
      setLocalEditingDocId(docId);
      setEditTitles((prev) => {
        const newMap = new Map(prev);
        newMap.set(docId, doc.title);
        return newMap;
      });
      setEditDescriptions((prev) => {
        const newMap = new Map(prev);
        newMap.set(docId, doc.description);
        return newMap;
      });
      setEditCategories((prev) => {
        const newMap = new Map(prev);
        if (doc.category) {
          newMap.set(docId, doc.category);
        }
        return newMap;
      });
      setEditFiles((prev) => {
        const newMap = new Map(prev);
        newMap.delete(docId);
        return newMap;
      });
      const inputRef = fileInputRefs.current.get(docId);
      if (inputRef) {
        inputRef.value = "";
      }
      if (onStartEdit) {
        onStartEdit(docId);
      }
    }
  };

  const handleSaveEdit = async (
    docId: string,
    title: string,
    description: string,
    file: File | undefined,
    category?: BenefitsCategory,
  ) => {
    if (title.trim().length === 0) {
      toast.error("Title cannot be empty");
      return;
    }
    if (title.length > 85) {
      toast.error("Title cannot exceed 85 characters");
      return;
    }
    if (description.length > 160) {
      toast.error("Description cannot exceed 160 characters");
      return;
    }
    if (onSaveEdit) {
      // Use the file parameter if provided, otherwise get from editFiles Map.
      // Await so the card stays in edit mode (Save spinner visible) until the
      // underlying save completes.
      const fileToSave = file || editFiles.get(docId);
      try {
        await onSaveEdit(
          docId,
          title.trim(),
          description.trim(),
          fileToSave || undefined,
          category,
        );
      } catch (err) {
        console.error("Error saving document:", err);
      }
    }
    setLocalEditingDocId(null);
    setEditFiles((prev) => {
      const newMap = new Map(prev);
      newMap.delete(docId);
      return newMap;
    });
    setEditTitles((prev) => {
      const newMap = new Map(prev);
      newMap.delete(docId);
      return newMap;
    });
    setEditDescriptions((prev) => {
      const newMap = new Map(prev);
      newMap.delete(docId);
      return newMap;
    });
    setEditCategories((prev) => {
      const newMap = new Map(prev);
      newMap.delete(docId);
      return newMap;
    });
    const inputRef = fileInputRefs.current.get(docId);
    if (inputRef) {
      inputRef.value = "";
    }
  };

  const handleCancelEdit = () => {
    setLocalEditingDocId(null);
    setEditFiles(new Map());
    setEditTitles(new Map());
    setEditDescriptions(new Map());
    setEditCategories(new Map());
    fileInputRefs.current.forEach((ref) => {
      if (ref) ref.value = "";
    });
    if (onCancelEdit) {
      onCancelEdit();
    }
  };

  const handleFileSelect =
    (docId: string) => (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) {
        if (file.type !== "application/pdf") {
          toast.error("Please upload a PDF file");
          return;
        }
        setEditFiles((prev) => {
          const newMap = new Map(prev);
          newMap.set(docId, file);
          return newMap;
        });
      }
    };

  const setFileInputRef = (docId: string) => (el: HTMLInputElement | null) => {
    if (el) {
      fileInputRefs.current.set(docId, el);
    } else {
      fileInputRefs.current.delete(docId);
    }
  };

  const gridContent = (
    <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
      {docs.map((doc) => {
        const isEditing = localEditingDocId === doc.id;
        const cardContent = (
          <Card
            data-testid="document-card"
            className="bg-white shadow-sm transition-transform duration-200 hover:-translate-y-1 hover:shadow-md"
            style={{
              borderColor: `${brandColor}26`,
              borderWidth: 1,
              borderRadius: portalRadiusValue(1.5),
            }}
          >
            <CardContent className="flex min-h-[320px] h-full flex-col items-center px-6 py-8 text-center relative overflow-hidden">
              {/* Delete button - top right corner */}
              {doc.onDelete && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    doc.onDelete?.();
                  }}
                  className="absolute top-2 right-2 p-1 rounded-full hover:bg-red-50 text-red-600 hover:text-red-700 transition-colors"
                  aria-label="Delete document"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
              {isDraggable && (
                <div
                  className="mb-2 self-start cursor-grab active:cursor-grabbing text-gray-400 hover:text-gray-600"
                  style={{ touchAction: "none" }}
                >
                  <GripVertical className="h-5 w-5" />
                </div>
              )}
              {isEditing ? (
                <>
                  {/* The Category select is only drawn where a document can genuinely
                      belong to several categories. In Create/Edit Benefit Step 4 the
                      benefit supplies it, so `hideCategoryEdit` removes the control. */}
                  {!hideCategoryEdit && (
                    <div className="w-full mb-4">
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs text-gray-600 font-medium">
                          Category
                        </label>
                      </div>
                      <Select
                        value={editCategories.get(doc.id) || doc.category || undefined}
                        onValueChange={(value) => {
                          setEditCategories((prev) => {
                            const newMap = new Map(prev);
                            newMap.set(doc.id, value as BenefitsCategory);
                            return newMap;
                          });
                        }}
                      >
                        <SelectTrigger className="w-full h-8 text-xs !bg-white !text-gray-900 !border-gray-300">
                          <SelectValue placeholder="Select category" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Retirement">Retirement</SelectItem>
                          <SelectItem value="Group Health">Group Health</SelectItem>
                          <SelectItem value="Group Life">Group Life</SelectItem>
                          <SelectItem value="Multiple">Multiple</SelectItem>
                          <SelectItem value="Other Benefits">Other</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                  <div className="w-full mb-2">
                    <div className="mb-1 text-left">
                      <label className="text-xs text-gray-600 font-medium">
                        Title
                      </label>
                    </div>
                    <Input
                      value={editTitles.get(doc.id) || ""}
                      onChange={(e) => {
                        if (e.target.value.length <= 85) {
                          setEditTitles((prev) => {
                            const newMap = new Map(prev);
                            newMap.set(doc.id, e.target.value);
                            return newMap;
                          });
                        }
                      }}
                      maxLength={85}
                      className={`text-center text-sm font-semibold !bg-white !text-gray-900 !border-gray-300 ${(editTitles.get(doc.id) || "").length > 85
                        ? "border-red-500 focus:border-red-500"
                        : ""
                        }`}
                      style={{ fontFamily: "var(--font-headline)" }}
                    />
                    <span
                      className={`mt-1 block text-right text-xs ${(editTitles.get(doc.id) || "").length > 85
                        ? "text-red-500"
                        : (editTitles.get(doc.id) || "").length > 75
                          ? "text-amber-500"
                          : "text-gray-500"
                        }`}
                    >
                      {(editTitles.get(doc.id) || "").length}/85
                    </span>
                  </div>
                  <div className="w-full mb-4">
                    <div className="mb-1 text-left">
                      <label className="text-xs text-gray-600 font-semibold">
                        Description
                      </label>
                    </div>
                    <Textarea
                      value={editDescriptions.get(doc.id) || ""}
                      onChange={(e) => {
                        if (e.target.value.length <= 200) {
                          setEditDescriptions((prev) => {
                            const newMap = new Map(prev);
                            newMap.set(doc.id, e.target.value);
                            return newMap;
                          });
                        }
                      }}
                      maxLength={200}
                      rows={2}
                      className={`text-center text-xs !bg-white !text-gray-900 !border-gray-300 ${(editDescriptions.get(doc.id) || "").length > 200
                        ? "border-red-500 focus:border-red-500"
                        : ""
                        }`}
                    />
                    <span
                      className={`mt-1 block text-right text-xs ${(editDescriptions.get(doc.id) || "").length > 200
                        ? "text-red-500"
                        : (editDescriptions.get(doc.id) || "").length > 180
                          ? "text-amber-500"
                          : "text-gray-500"
                        }`}
                    >
                      {(editDescriptions.get(doc.id) || "").length}/200
                    </span>
                  </div>
                </>
              ) : (
                <>
                  <div
                    className="mb-4 flex h-12 w-12 items-center justify-center rounded-md transition-transform duration-200"
                    style={{
                      backgroundColor: `${accentColor}1F`,
                    }}
                  >
                    <span className="text-xl" style={{ color: accentColor }}>
                      <FileText
                        className="h-6 w-6"
                        style={{ color: accentColor }}
                      />
                    </span>
                  </div>
                  <h4
                    className="mb-2 text-[20px] leading-tight font-dm-serif font-semibold line-clamp-2 break-words text-gray-900"
                    title={doc.title}
                  >
                    {doc.title}
                  </h4>
                  <p
                    className={`text-[14px] leading-tight font-red-hat line-clamp-3 break-words text-gray-600 ${showMetadata ? "mb-4" : "mb-6"
                      }`}
                    title={doc.description}
                  >
                    {doc.description}
                  </p>
                </>
              )}

              {!hideCategoryBadge && doc.category && (
                <div className={`absolute top-4 ${isDraggable ? "left-11" : "left-4"} flex flex-col gap-1 items-start z-10`}>
                  <Badge
                    variant="outline"
                    className="text-[11px] font-bold px-2 py-0 h-5 border-gray-200 text-gray-500 bg-white shadow-sm"
                  >
                    {doc.category}
                  </Badge>
                </div>
              )}
              {/* Metadata section */}
              {showMetadata && (
                <div className="w-full mb-4 space-y-2 text-left">
                  {doc.meta?.client && (
                    <div className="flex items-center gap-1 text-xs text-gray-600">
                      <Building className="h-3 w-3 text-gray-500" />
                      <span>{doc.meta.client.companyName}</span>
                    </div>
                  )}
                  {doc.meta?.uploadedAt && (
                    <div className="flex items-center gap-1 text-xs text-gray-600">
                      <Calendar className="h-3 w-3 text-gray-500" />
                      <span>
                        {formatUsDate(doc.meta.uploadedAt)}
                      </span>
                    </div>
                  )}
                </div>
              )}

              <div className="mt-auto flex w-full gap-2 min-w-0">
                {!isEditing && (
                  <Button
                    className="flex-1 flex items-center justify-center gap-2 text-[14px] leading-tight font-red-hat font-semibold tracking-wide transition-all duration-200 hover:scale-105 min-w-0 overflow-hidden"
                    // View/Document CTA uses the brand's primary color.
                    // Its corners follow the typography theme, like the card's.
                    style={{
                      backgroundColor: brandColor,
                      borderColor: brandColor,
                      color: onBrandTextColor(brandColor),
                      borderRadius: portalRadiusValue(),
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.backgroundColor = accentColor;
                      e.currentTarget.style.borderColor = accentColor;
                      e.currentTarget.style.color = onBrandTextColor(accentColor);
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.backgroundColor = brandColor;
                      e.currentTarget.style.borderColor = brandColor;
                      e.currentTarget.style.color = onBrandTextColor(brandColor);
                    }}
                    onClick={() => onPreview(doc)}
                  >
                    <Download className="h-3 w-3" />
                    VIEW/DOWNLOAD
                  </Button>
                )}
                {showMetadata &&
                  !isEditing &&
                  (onEdit || onStartEdit || doc.onEdit || doc.onDelete) && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="outline"
                          className="h-8 w-8 p-0"
                          style={{ borderColor: brandColor }}
                        >
                          <MoreHorizontal
                            className="h-4 w-4"
                            style={{ color: brandColor }}
                          />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {(onEdit || onStartEdit || doc.onEdit) && (
                          <DropdownMenuItem
                            onClick={() => {
                              if (doc.onEdit) {
                                doc.onEdit();
                              } else if (onStartEdit) {
                                onStartEdit(doc.id);
                              } else if (onEdit) {
                                onEdit(doc);
                              }
                            }}
                          >
                            <Pencil className="h-4 w-4 mr-2" />
                            Edit/Update
                          </DropdownMenuItem>
                        )}
                        {doc.onDelete && (
                          <DropdownMenuItem
                            onClick={doc.onDelete}
                            className="text-destructive"
                          >
                            <Trash2 className="h-4 w-4 mr-2" />
                            Delete
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                {isEditing ? (
                  <>
                    <Button
                      className="flex-1 flex items-center justify-center gap-2 text-xs font-semibold transition-all duration-200 hover:scale-105 min-w-0 overflow-hidden"
                      style={{
                        backgroundColor: brandColor,
                        borderColor: brandColor,
                        color: onBrandTextColor(brandColor),
                        borderRadius: portalRadiusValue(),
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.backgroundColor = accentColor;
                        e.currentTarget.style.borderColor = accentColor;
                        e.currentTarget.style.color = onBrandTextColor(accentColor);
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.backgroundColor = brandColor;
                        e.currentTarget.style.borderColor = brandColor;
                        e.currentTarget.style.color = onBrandTextColor(brandColor);
                      }}
                      onClick={() => {
                        const title = editTitles.get(doc.id) || "";
                        const description = editDescriptions.get(doc.id) || "";
                        const file = editFiles.get(doc.id) || undefined;
                        // With the category implied there is nothing to send, so a save
                        // can never reclassify the document.
                        const category = hideCategoryEdit
                          ? undefined
                          : editCategories.get(doc.id) || doc.category;
                        handleSaveEdit(doc.id, title, description, file, category);
                      }}
                      disabled={
                        !(editTitles.get(doc.id) || "").trim() ||
                        (editTitles.get(doc.id) || "").length > 85 ||
                        (editDescriptions.get(doc.id) || "").length > 200
                      }
                    >
                      <Save className="h-3 w-3 flex-shrink-0" />
                      <span className="truncate">SAVE</span>
                    </Button>
                    <Button
                      variant="outline"
                      className="flex-1 flex items-center justify-center gap-2 text-xs font-semibold transition-all duration-200 hover:scale-105 min-w-0 overflow-hidden"
                      style={{ borderRadius: portalRadiusValue() }}
                      onClick={handleCancelEdit}
                    >
                      <XCircle className="h-3 w-3 flex-shrink-0" />
                      <span className="truncate">CANCEL</span>
                    </Button>
                  </>
                ) : (
                  !showMetadata &&
                  (onEdit || onStartEdit) && (
                    <Button
                      variant="outline"
                      className="flex-1 flex items-center justify-center gap-2 text-xs font-semibold tracking-wide transition-all duration-200 hover:scale-105 min-w-0 overflow-hidden"
                      style={{
                        borderColor: brandColor,
                        color: brandColor,
                        borderRadius: portalRadiusValue(),
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.backgroundColor = accentColor;
                        e.currentTarget.style.borderColor = accentColor;
                        e.currentTarget.style.color = onBrandTextColor(accentColor);
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.backgroundColor = "transparent";
                        e.currentTarget.style.borderColor = brandColor;
                        e.currentTarget.style.color = brandColor;
                      }}
                      onClick={() => {
                        if (onStartEdit) {
                          handleStartEdit(doc.id);
                        } else if (onEdit) {
                          onEdit(doc);
                        }
                      }}
                    >
                      <Pencil className="h-3 w-3 flex-shrink-0" />
                      <span className="truncate">Edit/Update</span>
                    </Button>
                  )
                )}
              </div>
            </CardContent>
          </Card>
        );

        if (isDraggable) {
          return (
            <SortableCard
              key={doc.id}
              doc={doc}
              brandColor={brandColor}
              accentColor={accentColor}
              onPreview={onPreview}
              onEdit={onEdit}
              showMetadata={showMetadata}
              hideCategoryBadge={hideCategoryBadge}
              editingDocId={localEditingDocId}
              onStartEdit={handleStartEdit}
              onSaveEdit={handleSaveEdit}
              onCancelEdit={handleCancelEdit}
            />
          );
        }

        return <div key={doc.id}>{cardContent}</div>;
      })}
    </div>
  );

  if (isDraggable && onSortChange) {
    return (
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
      >
        <SortableContext items={docs} strategy={rectSortingStrategy}>
          {gridContent}
        </SortableContext>

        <DragOverlay>
          {activeDoc ? (
            <Card
              className="bg-white shadow-xl scale-105 opacity-90"
              style={{
                borderColor: `${brandColor}40`,
                borderWidth: 1,
                borderRadius: portalRadiusValue(1.5),
              }}
            >
              <CardContent className="flex flex-col items-center px-6 py-8 text-center">
                <div
                  className="mb-4 flex h-12 w-12 items-center justify-center rounded-md"
                  style={{ backgroundColor: `${accentColor}1F` }}
                >
                  <FileText
                    className="h-6 w-6"
                    style={{ color: accentColor }}
                  />
                </div>

                <h4
                  className="mb-2 text-base font-semibold line-clamp-2 break-words"
                  style={{ fontFamily: "var(--font-headline)" }}
                  title={activeDoc.title}
                >
                  {activeDoc.title}
                </h4>

                <p
                  className="mb-6 text-xs text-[#6B6B6B] line-clamp-3 break-words"
                  title={activeDoc.description}
                >
                  {activeDoc.description}
                </p>
              </CardContent>
            </Card>
          ) : null}
        </DragOverlay>
      </DndContext>
    );
  }

  return gridContent;
}
