"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { designationLabel } from "@/config/onboarding/designations";
import useSWR from "swr";
import { fetchProfileOnce } from "@/lib/fetch-profile";
import {
  fetchClientOnce,
  fetchBenefitRowsOnce,
  invalidateClientCache,
  invalidateBenefitRowsCache,
} from "@/lib/fetch-client";
import { getBenefitsHubOpenPortalUrl } from "@/lib/marketing/hub-url";
import {
  beginBenefitsSave,
  failBenefitsSave,
  finishBenefitsSave,
} from "@/lib/benefits-save-status";
import {
  BenefitsActionError,
  benefitsActionErrorFromResponse,
  benefitsTooLargeError,
  describeBenefitsActionError,
  isBenefitsPayloadTooLarge,
} from "@/lib/benefits-errors";
import {
  sanitizeBenefitsPayloadForSave,
  uploadBenefitBrandImage,
  uploadBenefitDataUrl,
} from "@/lib/benefits-payload";
import type { BrandingSlot } from "@/lib/branding-r2";
import { withCommentsRail } from "@/lib/comments/portal-surface";
import {
  BenefitsStep1Data,
  BenefitsStep3Data,
  useBenefitsWizardStore,
} from "@/lib/benefits-wizard-store";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { persistPlanSelection } from "@/lib/plan-selector-storage";
import { storePendingDraftSelection } from "@/lib/draft-utils";
import {
  BENEFIT_TITLE_MAX_LENGTH,
  isPlaceholderBenefitName,
} from "@/lib/benefit-custom-name";
import {
  buildIntroHeadline,
  buildIntroMessage,
} from "@/lib/benefit-messaging-defaults";
import { normalizeKeyContactCardStyle } from "@/lib/key-contact-card-style";
import { getDefaultLandingCardBody } from "@/lib/landing-card-defaults";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import { PlanChangeLoadingDialog } from "@/components/ui/plan-change-loading-dialog";
import {
  Activity,
  Coins,
  ShieldCheck,
  User,
  Building2,
  Image as ImageIcon,
  CheckCircle2,
  Plus,
  Pencil,
  Search,
  Check,
  ChevronsUpDown,
  FileText,
  Mail,
  Info,
  Layout,
  GalleryHorizontalEnd,
  AlertCircle,
  ExternalLink,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  BenefitsCategory,
  KeyContact,
  CompanyLogoData,
  BrandImageData,
  BrandImagesData,
} from "@/types/new-client-wizard";
import { BrandImageUpload } from "@/components/ui/brand-image-upload";
import { ModalGallery } from "@/components/ui/modalGallery";
import { SimpleImageEditorModal } from "@/components/ui/simple-image-editor-modal";
import { exportFullResolutionImage } from "@/components/wizard/new-client-steps/sections/utils/image-utils";
import { BrandImagesSection } from "@/components/wizard/new-client-steps/sections/brand-images-section";
import { BrandingImage } from "@/components/ui/branding-image";
import { toast } from "sonner";
import { AddContactModal } from "@/components/ui/add-contact-modal";
import {
  getBenefitCompleteness,
  normalizeBenefitsCategoryForCompleteness,
} from "@/lib/benefit-completeness";
import {
  BenefitCategoryCard,
  type BenefitCategoryCardState,
} from "./benefit-category-card";
import { categoryToSlug } from "@/lib/benefit-category-slug";
import { normalizePortalHeaderCta } from "@/lib/portal-header-cta";
import { convertToDocumentFormat } from "@/lib/compliance-document-utils";
import { mergeOnboardingAdvisorContactsIntoKeyContacts } from "@/lib/seed-onboarding-advisor-contacts";
import {
  canAddSupportContact,
  contactCompanyLogoForCategory,
} from "@/lib/benefit-contacts";
import { persistBenefitSupportContacts } from "@/lib/persist-benefit-support-contacts";
import { BenefitsDocumentsSection } from "./benefits-documents-section";
import {
  BENEFIT_CATEGORY_GALLERY,
  toCategoryGalleryKey,
} from "@/lib/benefit-category-gallery";
import { BenefitContactDialog } from "./benefit-contact-dialog";

/**
 * The landing page card renders at roughly 3:2, so its default-image picker
 * crops and exports to these dimensions (see the "Landing Page Card" accordion).
 */
const LANDING_CARD_IMAGE_WIDTH = 1200;
const LANDING_CARD_IMAGE_HEIGHT = 800;

/** Wizard order — matches accordion below (Branding → Messaging → Contacts → Documents). */
const BENEFIT_SETUP_SECTION_ORDER = [
  { key: "branding" as const, label: "Branding" },
  { key: "messaging" as const, label: "Messaging" },
  { key: "contacts" as const, label: "Contacts" },
  { key: "documents" as const, label: "Documents" },
];

// BENEFIT_CATEGORY_GALLERY / toCategoryGalleryKey now live in
// lib/benefit-category-gallery.ts — Step 2's editor panel offers the same gallery for
// the same `brandImages.header` slot and must not keep its own copy of the mapping.

/** The four benefit categories offered on Step 1. */
const CATEGORY_CARDS = [
  { id: "Retirement", label: "Retirement", icon: Coins },
  { id: "Group Health", label: "Group Health", icon: Activity },
  { id: "Group Life", label: "Group Life", icon: ShieldCheck },
  { id: "Custom", label: "Custom", icon: Plus },
];

export function BenefitsStep1({
  mode = "wizard",
  sections,
  hideCategoryPicker = false,
  onReady,
}: {
  /** "edit" hides the plan/category picker and the per-accordion CONTINUE
   *  buttons — used by the Edit Benefit page, which has its own tab bar. */
  mode?: "wizard" | "edit";
  /** Restrict which accordions render (e.g. ["contacts"]). Default: all four. */
  sections?: string[];
  /**
   * Hide just the "Benefit Category" card picker. The Browse Benefits page's
   * per-row "+ Add" deep links with `?planId&category`, so the category is
   * already implied and re-picking it is redundant. Entry points that arrive
   * with only a plan (sidebar "Create Benefit", right after a plan is created,
   * dashboard tasks) leave this false so a category can still be chosen.
   */
  hideCategoryPicker?: boolean;
  /**
   * Called once the plan data has settled and this component has left its skeleton state.
   *
   * The Edit Benefit page renders its own Custom Benefit Name field ABOVE this component (the
   * wizard's copy lives in the Plan & Benefit Selection card, which `mode="edit"` hides). Without
   * this signal that field appeared beside the skeleton; it must wait for the same readiness this
   * component does.
   */
  onReady?: () => void;
} = {}) {
  const isEditMode = mode === "edit";
  /** Every section shows in the wizard; `sections` narrows them when provided. */
  const showSection = (value: string) => !sections || sections.includes(value);
  const { stepData, saveStepData } = useBenefitsWizardStore();
  // Use fetchProfileOnce (single-flight + TTL) so this coalesces with the layout
  // header's profile fetch — one /api/profile request for the whole page.
  const { data: profileData } = useSWR("/api/profile", fetchProfileOnce, {
    keepPreviousData: true,
    dedupingInterval: 60_000,
    revalidateOnFocus: false,
  });
  const accordionRef = useRef<HTMLDivElement>(null);
  const [plans, setPlans] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [planLoading, setPlanLoading] = useState(false);
  const [primaryServiceCategories, setPrimaryServiceCategories] = useState<
    string[]
  >([]);
  const [selectedPlanContacts, setSelectedPlanContacts] = useState<
    KeyContact[]
  >([]);
  const [isContactModalOpen, setIsContactModalOpen] = useState(false);
  const [isFormDialogOpen, setIsFormDialogOpen] = useState(false);
  const [modalCategory, setModalCategory] =
    useState<BenefitsCategory>("Retirement");
  const [searchTerm, setSearchTerm] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeAccordions, setActiveAccordions] = useState<string[]>([]);
  // Default-image picker + cropper for the Landing Page Card. The gallery opens
  // from the upload card's "Choose Default Image" button; choosing an image
  // hands the FULL-RESOLUTION photo to the cropper, which frames it to the
  // card's 3:2 guide before anything is saved.
  const [landingGalleryOpen, setLandingGalleryOpen] = useState(false);
  const [landingPendingImage, setLandingPendingImage] =
    useState<BrandImageData | null>(null);
  // In edit mode open every rendered accordion so the sections are visible
  // without an extra click.
  useEffect(() => {
    if (!isEditMode) return;
    setActiveAccordions([
      "branding",
      "messaging",
      "landing-card",
      "contacts",
      "documents",
    ]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEditMode]);

  // Announce readiness once the plan fetch settles. The ref keeps this effect from re-running on
  // every render just because the host passed a fresh closure.
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  useEffect(() => {
    if (!loading) onReadyRef.current?.();
  }, [loading]);

  const router = useRouter();

  /**
   * Existing-category guard. Selecting a category that already has a Benefit row
   * through the wizard would prefill-and-upsert it, so surface the choice instead.
   */
  const [overwritePrompt, setOverwritePrompt] = useState<{
    categoryId: string;
    label: string;
  } | null>(null);
  const deepLinkGuardRef = useRef(false);
  const [draftDialogOpen, setDraftDialogOpen] = useState(false);
  const [draftPlanName, setDraftPlanName] = useState("");

  const currentStepData = stepData.step1 || {
    planId: "",
    benefitCategory: "",
    contactId: "",
    benefitTitle: "",
    companyLogo: null,
    brandImages: {
      header: null,
      thumbnail: null,
      secondaryBanner: null,
      favicon: null,
    },
  };

  // Fields flagged by the last failed Next validation — used to paint red
  // borders around the offending controls until the user fills them in.
  const [errorFields, setErrorFields] = useState<string[]>([]);

  const isFieldInvalid = (field: string): boolean => {
    if (!errorFields.includes(field)) return false;
    switch (field) {
      case "planId":
        return !(currentStepData.planId || "").trim();
      case "benefitCategory":
        return !(currentStepData.benefitCategory || "").trim();
      case "companyLogo":
        return !currentStepData.companyLogo?.url;
      case "landingCardImage":
        return !(currentStepData.landingCardImage?.url || "").trim();
      case "landingCardBody":
        return !(currentStepData.landingCardBody || "").trim();
      case "benefitTitle":
        return !(currentStepData.benefitTitle || "").trim();
      case "shortDescription":
        return !(currentStepData.shortDescription || "").trim();
      case "contactId":
        return !currentStepData.contactId;
      default:
        return false;
    }
  };

  /** Gallery images for the current benefit category — the "Choose a Default
   *  Image" modal shows images aligned to the selected category (via metadata)
   *  instead of the generic set. Falls back to undefined (generic gallery) when
   *  the category has no dedicated set. */
  const categoryGalleryKey = toCategoryGalleryKey(
    currentStepData.benefitCategory,
  );
  const categoryGalleryImages = categoryGalleryKey
    ? BENEFIT_CATEGORY_GALLERY[categoryGalleryKey] || undefined
    : undefined;

  /** Only a value that exists in `plans` — Radix Select shows a blank trigger if `value` has no matching item. */
  const resolvedPlanId = useMemo(() => {
    const id = (currentStepData.planId || "").trim();
    if (!id || plans.length === 0) return "";
    return plans.some((p) => p.id === id) ? id : "";
  }, [currentStepData.planId, plans]);

  /** Whether the currently selected plan is a Draft (in progress). Draft benefit hubs
   *  are forced Hidden so the advisor explicitly publishes each category from the wizard. */
  const isSelectedPlanDraft = useMemo(() => {
    const plan =
      currentStepData.selectedPlan ||
      plans.find((p) => p.id === currentStepData.planId);
    return (plan as any)?.status === "Draft";
  }, [currentStepData.selectedPlan, currentStepData.planId, plans]);

  // Show the "Draft plan" dialog whenever a Draft plan is selected (via the plan
  // picker or deep-link rehydration). Benefits cannot be created for Drafts — the
  // advisor must finish setting up the plan first.
  useEffect(() => {
    if (!isSelectedPlanDraft || !resolvedPlanId) return;
    const plan =
      currentStepData.selectedPlan ||
      plans.find((p) => p.id === resolvedPlanId);
    setDraftPlanName(((plan as any)?.companyName || "").trim() || "This");
    setDraftDialogOpen(true);
  }, [
    isSelectedPlanDraft,
    resolvedPlanId,
    currentStepData.selectedPlan,
    plans,
  ]);

  const selectedPlanName = useMemo(
    () => plans.find((p) => p.id === resolvedPlanId)?.companyName ?? "",
    [plans, resolvedPlanId],
  );

  /** Plan-Sponsor contacts show the plan's logo, not one uploaded per contact. */
  const planCompanyLogo = useMemo(() => {
    const raw = (currentStepData.selectedPlan as any)?.companyLogo;
    return raw?.url || (typeof raw === "string" ? raw : "") || "";
  }, [currentStepData.selectedPlan]);

  /**
   * "Acme Corp - Retirement" for the Create Benefit banner. Mirrors the page
   * header's subtitle mapping, where the store keeps the Custom hub under
   * "Company / Plan Sponsor".
   *
   * The Custom hub is the one category whose stored name is not a name the advisor
   * chose — it is the hub's own label, and naming the benefit is the whole point of the
   * flow. Appending it gave the banner a second, unexplained target ("Acme Corp -
   * Company / Plan Sponsor"), so the hub contributes no suffix and the banner names
   * the plan alone.
   */
  const benefitBannerTarget = useMemo(() => {
    const planName =
      selectedPlanName ||
      ((currentStepData.selectedPlan as { companyName?: string } | null)
        ?.companyName ??
        "");
    // Both labels: the deep link passes "Custom" while the store and the database
    // keep "Company / Plan Sponsor".
    const isCustomHub =
      currentStepData.benefitCategory === "Custom" ||
      currentStepData.benefitCategory === "Company / Plan Sponsor";
    const category = isCustomHub ? "" : currentStepData.benefitCategory;
    return [planName, category].filter(Boolean).join(" - ");
  }, [
    selectedPlanName,
    currentStepData.selectedPlan,
    currentStepData.benefitCategory,
  ]);

  // ── Error Validation Scroll-to ──
  // The benefits page's Next handler dispatches `benefitsStep1ValidationError`
  // with the list of missing required fields. Open the accordion that owns the
  // top-most missing field and scroll straight to that control so the advisor
  // can fix it immediately.
  const validationScrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  useEffect(() => {
    /** Resolve a `data-field` control, scroll its nearest scrollable ancestor,
     *  and focus it. Returns false when the control isn't in the DOM yet. */
    const scrollToField = (field: string): boolean => {
      const el = document.querySelector(
        `[data-field="${field}"]`,
      ) as HTMLElement | null;
      if (!el) return false;

      // The dashboard renders content inside `<main class="overflow-y-auto">`,
      // so scrolling the nearest scrollable ancestor is far more reliable than
      // relying solely on `scrollIntoView` (which can be a no-op in this layout).
      let scroller: HTMLElement | null = el.parentElement;
      while (scroller) {
        const style = window.getComputedStyle(scroller);
        const scrollableY = /(auto|scroll|overlay)/.test(style.overflowY);
        if (scrollableY && scroller.scrollHeight > scroller.clientHeight) break;
        scroller = scroller.parentElement;
      }

      const rect = el.getBoundingClientRect();
      if (scroller) {
        const scrollerRect = scroller.getBoundingClientRect();
        const target =
          scroller.scrollTop +
          (rect.top - scrollerRect.top) -
          scroller.clientHeight / 2 +
          rect.height / 2;
        scroller.scrollTo({ top: Math.max(0, target), behavior: "smooth" });
      } else {
        window.scrollTo({
          top: Math.max(
            0,
            window.scrollY +
              rect.top -
              window.innerHeight / 2 +
              rect.height / 2,
          ),
          behavior: "smooth",
        });
      }

      // Focus the first text control inside (if any) so the user can start
      // correcting immediately. `preventScroll` keeps our scroll in place.
      const focusable = el.matches("input, textarea")
        ? el
        : (el.querySelector("input, textarea") as HTMLElement | null);
      if (focusable) focusable.focus({ preventScroll: true });
      return true;
    };

    const handleValidationError = (e: Event) => {
      const fields = (e as CustomEvent<{ fields?: string[] }>).detail?.fields;
      if (!fields || fields.length === 0) return;

      // Flag the offending controls so they render with red borders.
      setErrorFields(fields);

      // Required Step 1 fields, in document order.
      const step1Fields = [
        "planId",
        "benefitCategory",
        "companyLogo",
        "benefitTitle",
        "shortDescription",
        "landingCardImage",
        "landingCardBody",
        "contactId",
      ];
      const firstMissing = step1Fields.find((f) => fields.includes(f));
      if (!firstMissing) return;

      // The accordion that owns the field (if any) must be expanded first so the
      // control is rendered and measurable when we scroll to it.
      const accordionForField: Record<string, string | undefined> = {
        companyLogo: "branding",
        benefitTitle: "messaging",
        shortDescription: "messaging",
        landingCardImage: "landing-card",
        landingCardBody: "landing-card",
        contactId: "contacts",
      };
      const accordion = accordionForField[firstMissing];
      if (accordion) {
        setActiveAccordions((prev) =>
          prev.includes(accordion) ? prev : [...prev, accordion],
        );
      }

      if (validationScrollTimerRef.current) {
        clearTimeout(validationScrollTimerRef.current);
      }

      // Accordion content mounts + animates after we open it, so retry briefly
      // until the control exists before scrolling.
      const maxAttempts = accordion ? 15 : 4;
      const attemptScroll = (attempt: number) => {
        if (scrollToField(firstMissing) || attempt >= maxAttempts) return;
        validationScrollTimerRef.current = setTimeout(
          () => attemptScroll(attempt + 1),
          100,
        );
      };
      validationScrollTimerRef.current = setTimeout(
        () => attemptScroll(0),
        accordion ? 200 : 50,
      );
    };

    // Guaranteed direct entry point (in addition to the event) so the host page
    // can invoke the scroll without depending on event-listener ordering.
    (window as any).__benefitsStep1ScrollToFields = (fields: string[]) =>
      handleValidationError(
        new CustomEvent("benefitsStep1ValidationError", {
          detail: { fields },
        }),
      );

    window.addEventListener(
      "benefitsStep1ValidationError",
      handleValidationError as EventListener,
    );
    return () => {
      window.removeEventListener(
        "benefitsStep1ValidationError",
        handleValidationError as EventListener,
      );
      delete (window as any).__benefitsStep1ScrollToFields;
      if (validationScrollTimerRef.current) {
        clearTimeout(validationScrollTimerRef.current);
        validationScrollTimerRef.current = null;
      }
    };
  }, []);

  // Filter and sort contacts for the dropdown
  const filteredContacts = useMemo(() => {
    const target = (currentStepData.benefitCategory || "").toLowerCase();

    const matchingCategory = selectedPlanContacts.filter((contact) => {
      if (!currentStepData.benefitCategory) return true;

      const cat = (contact.benefitsCategory || "").toLowerCase();
      const cats = (contact.benefitsCategories || []).map((s: string) =>
        s.toLowerCase(),
      );
      const catOther = (contact as any).benefitsCategoryOther || "";

      const matches =
        cat === target ||
        cats.includes(target) ||
        catOther.toLowerCase() === target;

      return matches;
    });

    const sorted = [...matchingCategory].sort((a, b) => {
      const nameA = (
        a.name ||
        `${a.firstName} ${a.lastName}` ||
        a.email
      ).toLowerCase();
      const nameB = (
        b.name ||
        `${b.firstName} ${b.lastName}` ||
        b.email
      ).toLowerCase();
      return nameA.localeCompare(nameB);
    });

    if (!searchTerm) return sorted;

    return sorted.filter((contact) => {
      const searchStr = searchTerm.toLowerCase();
      const name = (
        contact.name ||
        `${contact.firstName} ${contact.lastName}` ||
        ""
      ).toLowerCase();
      const email = (contact.email || "").toLowerCase();
      const company = (contact.companyName || "").toLowerCase();
      return (
        name.includes(searchStr) ||
        email.includes(searchStr) ||
        company.includes(searchStr)
      );
    });
  }, [selectedPlanContacts, currentStepData.benefitCategory, searchTerm]);

  const activeContact = selectedPlanContacts.find(
    (c) => c.id === currentStepData.contactId,
  );

  // Merged client data for completeness checks
  const getMergedClientData = useMemo(() => {
    const basePlan =
      currentStepData.selectedPlan ||
      (currentStepData.planId
        ? plans.find((p) => p.id === currentStepData.planId)
        : null);
    if (!basePlan) return null;

    const merged = { ...basePlan };

    // Base benefits come from the `Benefit` table (source of truth) once loaded, so
    // completeness + category status reflect DB truth instead of the stale legacy
    // employeePortalPreview JSON (which survives Benefit-row deletion).
    const dbBenefits =
      currentStepData.categoryBenefitByApi !== undefined
        ? Object.values(currentStepData.categoryBenefitByApi).filter(
            (b): b is any => b != null,
          )
        : null;

    // Sync current wizard state to employeePortalPreview.benefits
    if (currentStepData.benefitCategory) {
      // Always a copy: until the Benefit API responds this array belongs to `selectedPlan`
      // (Zustand store / `/api/clients` picker data), and the push below used to mutate
      // that shared array in place.
      const benefits =
        dbBenefits !== null
          ? [...dbBenefits]
          : [...(merged.employeePortalPreview?.benefits || [])];
      const canonicalCategory = normalizeBenefitsCategoryForCompleteness(
        currentStepData.benefitCategory,
      );
      const existingIdx = benefits.findIndex((b: any) => {
        const bKey = normalizeBenefitsCategoryForCompleteness(
          String(b?.category ?? ""),
        );
        return bKey === canonicalCategory;
      });

      const currentBenefitData = {
        category: canonicalCategory,
        title: currentStepData.benefitTitle || currentStepData.benefitCategory,
        shortDescription: currentStepData.shortDescription || "",
        partnerLogo: currentStepData.companyLogo?.url || "",
        image: currentStepData.brandImages?.header?.url || "",
        contactId: currentStepData.contactId || "",
      };

      if (existingIdx !== -1) {
        benefits[existingIdx] = {
          ...benefits[existingIdx],
          ...currentBenefitData,
        };
      } else {
        benefits.push(currentBenefitData);
      }

      merged.employeePortalPreview = {
        ...merged.employeePortalPreview,
        benefits,
      };
    }

    // Apply benefitVisibility to ALL benefits (including defaults) so isEnabled
    // is persisted to the API via auto-save and the portal picks it up immediately.
    const visibility = currentStepData.benefitVisibility ?? {};
    const allBenefits: any[] = merged.employeePortalPreview?.benefits ?? [];
    if (Object.keys(visibility).length > 0) {
      // Map from toggle label → benefit category/id for 4 default categories
      const categoryMap: Record<string, { category: string; id: string }> = {
        Retirement: { category: "Retirement", id: "retirement" },
        "Group Health": { category: "Group Health", id: "health" },
        "Group Life": { category: "Group Life", id: "life" },
        Custom: { category: "Company / Plan Sponsor", id: "wellness" },
      };

      if (allBenefits.length > 0) {
        merged.employeePortalPreview = {
          ...merged.employeePortalPreview,
          benefits: allBenefits.map((b: any) => {
            const bNorm = (b.category || "")
              .toLowerCase()
              .trim()
              .replace(/\s+/g, " ");
            let matchKey: string | null = null;
            for (const key of Object.keys(visibility)) {
              const keyNorm = key.toLowerCase().trim().replace(/\s+/g, " ");
              if (bNorm === keyNorm) {
                matchKey = key;
                break;
              }
              if (bNorm === "company / plan sponsor" && keyNorm === "custom") {
                matchKey = key;
                break;
              }
              if (bNorm === "custom" && keyNorm === "custom") {
                matchKey = key;
                break;
              }
            }
            if (matchKey && visibility[matchKey] !== undefined) {
              return { ...b, isEnabled: visibility[matchKey] };
            }
            return b;
          }),
        };
      } else {
        // No benefits yet — create default placeholders so isEnabled is saved
        const defaultBenefits = Object.entries(categoryMap).map(
          ([label, { category, id }]) => ({
            id,
            category,
            title: label === "Custom" ? "Wellness Programs" : label,
            isEnabled: visibility[label] !== false,
          }),
        );
        merged.employeePortalPreview = {
          ...merged.employeePortalPreview,
          benefits: defaultBenefits,
        };
      }
    }

    // Merge Step 4 documents into the client data for completeness checks
    if (stepData.step4?.documents) {
      merged.documents = stepData.step4.documents;
    }

    return merged;
  }, [currentStepData, stepData.step4, plans]);

  // Calculate completeness for current category
  const currentCompleteness = useMemo(() => {
    if (!currentStepData.benefitCategory || !getMergedClientData) return null;
    return getBenefitCompleteness(
      currentStepData.benefitCategory as BenefitsCategory,
      getMergedClientData,
    );
  }, [currentStepData.benefitCategory, getMergedClientData]);

  // Auto-expand incomplete sections (e.g. when the category changes or data loads) by adding
  // them to whatever the user already has open. Never auto-closes sections: collapsing the
  // active section (e.g. Messaging) as soon as its field becomes valid is jarring mid-edit.
  useEffect(() => {
    if (!currentCompleteness?.sections) return;

    const incomplete = Object.entries(currentCompleteness.sections)
      .filter(([_, isDone]) => !isDone)
      .map(([name]) => name);

    if (incomplete.length > 0) {
      setActiveAccordions((prev) =>
        Array.from(new Set([...prev, ...incomplete])),
      );
    }
  }, [currentStepData.benefitCategory, currentCompleteness?.isComplete]);

  // Debounced auto-save to database (also saves isEnabled from benefitVisibility toggles).
  // Only writes to the dedicated Benefit API, and only when the benefit draft fields have
  // actually changed since the last save. `categoryPortalVisibility` is intentionally NOT
  // written here — the explicit publish/hide toggle handler persists it, so merely opening
  // this page never triggers a PUT to /api/clients.
  const lastAutoSavedPayloadRef = useRef<string | null>(null);
  useEffect(() => {
    if (!getMergedClientData || !currentStepData.planId) return;

    const timer = setTimeout(async () => {
      try {
        if (!currentStepData.benefitCategory) return;

        const category =
          currentStepData.benefitCategory === "Custom"
            ? "Company / Plan Sponsor"
            : currentStepData.benefitCategory;

        const visKey =
          currentStepData.benefitCategory === "Company / Plan Sponsor"
            ? "Custom"
            : currentStepData.benefitCategory;
        const isEnabled =
          (currentStepData.benefitVisibility ?? {})[visKey] !== false;

        // The logo and header may only be written once this category's pre-fill has
        // settled. Before that they are simply not LOADED yet, so `|| null` would
        // translate "not loaded" into a destructive clear of the stored values — how a
        // logo could vanish from the row (and from the portal) merely by opening this
        // page and editing an unrelated field. Omitting the keys leaves those columns
        // untouched, because the PUT treats `undefined` as "unchanged".
        const assetsLoaded = (
          currentStepData.benefitFieldsLoadedCategories ?? []
        ).includes(currentStepData.benefitCategory);

        const payload = {
          isEnabled,
          // Persist brand logo + description so they survive page refreshes
          // and are available whenever the wizard is re-entered.
          ...(assetsLoaded
            ? { partnerLogo: currentStepData.companyLogo?.url || null }
            : {}),
          shortDescription: currentStepData.shortDescription || null,
          // Landing page card content (Benefits at a Glance). The image is an asset,
          // so it follows the same "only write once loaded" rule as the logo/header.
          ...(assetsLoaded
            ? {
                landingCardImage: currentStepData.landingCardImage?.url || null,
              }
            : {}),
          landingCardBody: currentStepData.landingCardBody || null,
          insurancePlanId: currentStepData.insurancePlanId || "",
          insuranceLoginUrl: currentStepData.insuranceLoginUrl || "",
          insuranceBackgroundImage:
            currentStepData.insuranceBackgroundImage || "",
          insuranceContainerBlockOpacity:
            currentStepData.insuranceContainerBlockOpacity ?? 0.8,
          // Header background image (uploaded in the Branding section) — the
          // Benefit row stores this as `backgroundImage` (legacy: `image`).
          ...(assetsLoaded
            ? {
                backgroundImage:
                  currentStepData.brandImages?.header?.url || null,
              }
            : {}),
          // Plan video (uploaded in Step 2 Editor Panel). Must be included
          // so the dual-write doesn't wipe the video from employeePortalPreview.
          planVideo: currentStepData.planVideo || null,
          planVideoFileName: currentStepData.planVideoFileName || null,
          planVideoLabel: currentStepData.planVideoLabel || null,
          // The no-video image is deliberately omitted for the same reason as the
          // thumbnail below: a fresh upload is a data URL here, and re-sending it
          // on every debounce would re-upload it each time. `saveBenefit()`
          // persists it on completion / edit save; the draft keeps it meanwhile.
          // "Show on page" toggle from the Video Source editor. Undefined leaves the
          // stored value alone (see the Benefit API's patch semantics).
          planVideoVisible: currentStepData.planVideoVisible,
          // The thumbnail is deliberately omitted: it can be a freshly captured
          // data URL, and re-sending it on every debounce would re-upload it each
          // time. `saveBenefit()` persists it on completion / edit save, and the
          // draft keeps it in localStorage in the meantime.
          // Journey section overrides (Section 2 & 3 in the editor panel).
          // Persist so the live portal page shows these values even before
          // the wizard is completed.
          journeyHeader: currentStepData.journeyHeader || null,
          journeySubtitle: currentStepData.journeySubtitle || null,
          journeyBodyText: currentStepData.journeyBodyText || null,
          // "How Can We Help You Today?" cards (Section 4 in the Step 2 editor).
          // Persist so the live Benefits Hub pages show the wizard's cards.
          helpCards: currentStepData.helpCards || null,
          // ...and the 3-or-4-across choice made beside them.
          helpCardColumns: currentStepData.helpCardColumns ?? null,
        };
        // Draft auto-save is PATCH-style: omit any image that is still a data URL
        // so the write stays small and the previously saved asset is left alone
        // (the final `saveBenefit()` uploads it to R2).
        const safePayload = sanitizeBenefitsPayloadForSave(payload, {
          dropInlineDataUrlFields: true,
        });
        const payloadKey = JSON.stringify(safePayload);

        // First run records the rehydration baseline WITHOUT writing; subsequent runs only
        // write when the draft actually changed. This removes the flurry of duplicate
        // auto-save PUTs that fired on page load.
        if (lastAutoSavedPayloadRef.current === null) {
          lastAutoSavedPayloadRef.current = payloadKey;
          return;
        }
        if (lastAutoSavedPayloadRef.current === payloadKey) return;
        lastAutoSavedPayloadRef.current = payloadKey;

        // NOTE: `?updateOnly=1` — this debounced draft auto-save must NEVER create
        // a Benefit row, only update one that already exists. Otherwise merely
        // opening this page would re-create Benefit rows the user deleted from the
        // database. New rows are created only by explicit actions (publish/hide
        // toggle, FAQ save, editor save).
        beginBenefitsSave();
        try {
          const body = JSON.stringify(safePayload);
          if (isBenefitsPayloadTooLarge(body)) throw benefitsTooLargeError();
          const response = await fetch(
            `/api/clients/${currentStepData.planId}/benefits/${encodeURIComponent(
              category,
            )}?updateOnly=1`,
            {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body,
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
          // This PUT writes the Benefit row and dual-writes
          // `employeePortalPreview.benefits`, so both shared caches are stale from here.
          invalidateClientCache(currentStepData.planId);
          invalidateBenefitRowsCache(currentStepData.planId);
          finishBenefitsSave();
        } catch (error) {
          const copy =
            error instanceof BenefitsActionError
              ? { title: error.title, description: error.description }
              : describeBenefitsActionError(error, {
                  title: "Your benefit changes weren’t saved",
                  description:
                    "Your edits are still on screen. Check your connection, then try again.",
                });
          failBenefitsSave(copy);
          console.error("Auto-save error:", error);
        }
      } catch (error) {
        console.error("Auto-save error:", error);
      }
    }, 500);

    return () => clearTimeout(timer);
  }, [
    getMergedClientData,
    currentStepData.planId,
    currentStepData.benefitCategory,
  ]);

  // Derive user's primary service categories from the shared /api/profile SWR fetch
  // (deduped — no separate manual fetch that would duplicate the request).
  useEffect(() => {
    const cats: string[] = (profileData as any)?.primaryServiceCategories ?? [];
    if (cats.length > 0) setPrimaryServiceCategories(cats);
  }, [profileData]);

  // Guard so React StrictMode (dev double-invoke) doesn't fetch the plans list twice.
  const plansFetchStartedRef = useRef(false);
  useEffect(() => {
    if (plansFetchStartedRef.current) return;
    plansFetchStartedRef.current = true;
    async function fetchPlans() {
      try {
        // Include Draft — most in-progress setups are not Active yet; Archived stays out of the picker.
        // `summary=1`: this picker needs only id/companyName/status (the full plan,
        // including keyContacts, is fetched separately by the full-plan effect below).
        // Without it the default response ships every plan's `keyContacts` + legacy
        // `employeePortalPreview` mirror — measured at 8.3 MB / 6.6 s for a 7-plan
        // account, because those fields carry base64 images.
        const response = await fetch(
          "/api/clients?status=all&limit=500&sortColumn=companyName&sortDirection=asc&summary=1",
          { credentials: "same-origin", cache: "no-store" },
        );
        const result = await response.json().catch(() => ({}));

        if (!response.ok) {
          const msg =
            typeof (result as { error?: string }).error === "string"
              ? (result as { error: string }).error
              : `Could not load plans (${response.status})`;
          const copy =
            msg === "Unauthorized"
              ? {
                  title: "Please sign in to load your plans",
                  description:
                    "Sign in again, then reload this page to pick a plan.",
                }
              : describeBenefitsActionError(new Error(msg), {
                  title: "Couldn’t load your plans",
                  description:
                    "Refresh the page to try again. If it keeps happening, check your connection.",
                });
          toast.error(copy.title, { description: copy.description });
          setPlans([]);
          return;
        }

        if (result.success && Array.isArray(result.data)) {
          const selectable = result.data.filter(
            (p: any) => p.status !== "Archived",
          );
          setPlans(selectable);
        } else {
          toast.error("Couldn’t load your plans", {
            description:
              "Refresh the page to try again. If it keeps happening, check your connection.",
          });
          setPlans([]);
        }
      } catch (error) {
        console.error("Error fetching plans:", error);
        toast.error("Couldn’t load your plans", {
          description:
            "Check your internet connection, then refresh the page to try again.",
        });
        setPlans([]);
      } finally {
        setLoading(false);
      }
    }
    fetchPlans();
  }, []);

  /** Drop persisted planId that isn't in the loaded list (archived, other account, stale storage). */
  useEffect(() => {
    if (loading) return;
    const pid = (currentStepData.planId || "").trim();
    if (!pid || plans.length === 0) return;
    if (plans.some((p) => p.id === pid)) return;

    const s1 = useBenefitsWizardStore.getState().stepData.step1;
    if (!s1) return;

    toast.message("Pick a plan", {
      description:
        "Your saved selection isn't in this list anymore (for example archived).",
    });

    saveStepData(1, {
      ...s1,
      planId: "",
      selectedPlan: null,
      benefitCategory: "",
      contactId: "",
      benefitTitle: "",
      shortDescription: "",
      companyLogo: null,
      landingCardImage: null,
      landingCardBody: "",
      brandImages: {
        header: null,
        thumbnail: null,
        secondaryBanner: null,
        favicon: null,
      },
    });
  }, [loading, plans, currentStepData.planId, saveStepData]);

  // Portal deep link sets planId + benefitCategory before `selectedPlan` exists — fetch full client so
  // completeness, contacts, and merged preview data work without re-picking the plan in the dropdown.
  //
  // Deliberately NOT gated on `plans.length`: that serialised this request behind the picker fetch, so
  // the plan only started loading after the picker resolved (measured ~2.5 s each on a remote cluster).
  //
  // No cleanup/`cancelled` flag. React StrictMode's double-invoke flipped it to true while the single
  // in-flight response was still arriving, discarding the result permanently — and the ref, already
  // stamped, blocked any retry. Correctness comes from the store check below (drop the response when
  // the store's planId has moved on) and the ref is cleared on failure so a retry can happen.
  const fullPlanFetchRef = useRef<string | null>(null);
  useEffect(() => {
    const planId = currentStepData.planId;
    if (!planId?.trim()) return;
    if (currentStepData.selectedPlan?.id === planId) return;
    if (fullPlanFetchRef.current === planId) return;
    // Stamped before the request so StrictMode's second invoke cannot start a duplicate.
    fullPlanFetchRef.current = planId;

    (async () => {
      try {
        // Shared single-flight cache (lib/fetch-client): Steps 2/3/5 and the publish all
        // read this same row, so none of them needs its own copy.
        const fullPlan = await fetchClientOnce(planId);
        const latest = useBenefitsWizardStore.getState().stepData.step1;
        if (!latest?.planId || latest.planId !== planId) return;

        if (fullPlan) {
          let convertedDocs: any[] = [];
          if (fullPlan.documents && Array.isArray(fullPlan.documents)) {
            convertedDocs = await Promise.all(
              fullPlan.documents.map((doc: any, index: number) =>
                convertToDocumentFormat(
                  {
                    ...doc,
                    name: doc.title,
                    fileUrl: doc.fileUrl,
                    storageKey: doc.storageKey,
                  },
                  index,
                ),
              ),
            );
          }
          // Deduplicate by (id || name) + category to allow the same document in different categories
          // while preventing duplicates within the same category.
          const dedupedInitialDocs = convertedDocs.filter(
            (doc: any, i: number, arr: any[]) =>
              arr.findIndex(
                (d: any) =>
                  (d.id || d.name) === (doc.id || doc.name) &&
                  (d.category || "") === (doc.category || ""),
              ) === i,
          );
          saveStepData(4, { documents: dedupedInitialDocs });

          const planBackground =
            fullPlan.brandImages?.secondaryBanner ||
            (fullPlan.secondaryBannerImg
              ? {
                  url: fullPlan.secondaryBannerImg,
                  fileName: fullPlan.secondaryBannerImgName || "background.png",
                  fileSize: 0,
                  width: 0,
                  height: 0,
                  recommendedSize: "1920 px—1080 px",
                  status: "ok" as const,
                  warnings: [],
                }
              : null);

          // Sync insurance fields from persisted plan data into step1Data
          const fullPlanEpp = fullPlan.employeePortalPreview || {};
          saveStepData(1, {
            ...latest,
            planId,
            selectedPlan: fullPlan,
            // Draft plans must never inherit a stale all-visible benefitVisibility (the
            // new-client wizard defaults drafts to all-visible at the API level). Default
            // every hub Hidden when a Draft is loaded so the advisor explicitly publishes
            // each category — but MERGE with the store's persisted draft instead of
            // overwriting it. `benefitVisibility` is persisted to localStorage on every
            // save (including the Portal Visibility toggles), so a refresh/re-entry that
            // re-fetches this plan must not wipe a category the advisor already explicitly
            // published back to Hidden. Active plans keep their saved visibility.
            ...((fullPlan as any)?.status === "Draft"
              ? (() => {
                  const draftHiddenDefault: Record<string, boolean> = {
                    Retirement: false,
                    "Group Health": false,
                    "Group Life": false,
                    Custom: false,
                    "Company / Plan Sponsor": false,
                  };
                  // Only true (explicitly published) selections from the persisted draft
                  // are honored; everything else stays Hidden by default for Draft plans.
                  const draftVisibility = {
                    ...draftHiddenDefault,
                    ...(latest.benefitVisibility ?? {}),
                  };
                  return { benefitVisibility: draftVisibility };
                })()
              : {}),
            insuranceBackgroundImage:
              fullPlanEpp.insuranceBackgroundImage ||
              latest.insuranceBackgroundImage ||
              "",
            insurancePlanId:
              fullPlanEpp.insurancePlanId || latest.insurancePlanId || "",
            insuranceLoginUrl:
              fullPlanEpp.insuranceLoginUrl || latest.insuranceLoginUrl || "",
            insuranceContainerBlockOpacity:
              fullPlanEpp.insuranceContainerBlockOpacity ??
              latest.insuranceContainerBlockOpacity ??
              0.8,
            brandImages: {
              ...(latest.brandImages || {
                header: null,
                thumbnail: null,
                secondaryBanner: null,
                favicon: null,
              }),
              // When a benefit category is already active, the per-category header
              // (set by the pre-fill effect from the Benefit row / User profile)
              // wins — never override it with the plan-level background, which
              // otherwise resurfaced a stale image across all categories.
              header: latest.benefitCategory
                ? latest.brandImages?.header ?? null
                : planBackground ?? latest.brandImages?.header ?? null,
            },
          });
        } else {
          const plan = plans.find((p: any) => p.id === planId);
          if (plan) {
            const latest2 = useBenefitsWizardStore.getState().stepData.step1;
            if (latest2?.planId !== planId) return;
            saveStepData(1, { ...latest2, planId, selectedPlan: plan });
          }
        }
      } catch {
        // Let a later run retry (e.g. once the picker list has arrived).
        fullPlanFetchRef.current = null;
        const plan = plans.find((p: any) => p.id === planId);
        if (plan) {
          const latest3 = useBenefitsWizardStore.getState().stepData.step1;
          if (latest3?.planId !== planId) return;
          saveStepData(1, { ...latest3, planId, selectedPlan: plan });
        }
      }
    })();
  }, [
    currentStepData.planId,
    currentStepData.selectedPlan?.id,
    plans,
    saveStepData,
  ]);

  // ── Source benefit content from the `Benefit` table (source of truth) ──
  // Fetch all Benefit rows for the selected plan and store them keyed by normalized category.
  // The pre-fill effects below and the Step 2 preview read this instead of the stale legacy
  // employeePortalPreview.benefits JSON — which survives Benefit-row deletion and would
  // otherwise resurface the last benefit the user created. A category with no row is simply
  // absent from the map, so the wizard stays blank until a benefit is explicitly created.
  const benefitApiLoadedPlanRef = useRef<string | null>(null);
  const normalizeApiCategory = (raw: string) =>
    (raw || "").toLowerCase().trim().replace(/\s+/g, " ");

  // Custom Category Name fields the advisor has typed into during this session, keyed by
  // `planId::category`. The field hides wizard-generated values until its key is present
  // (see getCustomCategoryNameValue), because a stored hub label or auto-generated intro
  // headline is not a name the advisor chose — but their own typing must never be masked.
  const customTitleEditedKeysRef = useRef<Set<string>>(new Set());

  /**
   * Is this the Custom hub's CATEGORY rather than a name the advisor gave a benefit?
   *
   * The wizard calls the hub "Custom", the portal calls it "Wellness Programs", and the
   * database stores it as "Company / Plan Sponsor" — all three are category names for the
   * same thing, so none of them is a title. Seeding the Custom Category Name field with one
   * both misleads the advisor and, because validation only requires a non-empty title, would
   * happily save the storage label as the benefit's own name.
   */
  const isCustomHubCategory = (raw: string | null | undefined) => {
    const v = (raw || "").toLowerCase().trim().replace(/\s+/g, " ");
    return v === "custom" || v === "company / plan sponsor";
  };

  /** Resolve the client/plan company name (Company / Plan Sponsor name) from the
   *  selected plan, falling back to the plans list by planId so it populates even
   *  before the full plan detail has finished loading. */
  const getSelectedCompanyName = (): string => {
    const plan =
      currentStepData?.selectedPlan ||
      plans.find((p) => p.id === currentStepData?.planId);
    return ((plan as any)?.companyName || "").trim();
  };

  /**
   * Default Intro Headline: "Welcome to <plan sponsor>!".
   *
   * The headline belongs to the plan sponsor, NOT to the advisor. It used to switch to
   * the advisor's own `organizationName` whenever the category happened to appear in
   * their Settings → service categories — so adding "Group Life" to an admin
   * preference changed whose name a participant was greeted with. `buildIntroHeadline`
   * names the plan sponsor and budget for the 35-character field; the advisor's firm is
   * named in the message below, where a participant expects it.
   */
  const getDefaultIntroHeadline = (): string =>
    buildIntroHeadline(getSelectedCompanyName());

  /**
   * Is this value NOT a real Custom Category Name, but something the wizard generated?
   *
   * `benefitTitle` doubles as the Intro Headline for the normal categories, but for the
   * Custom hub it is the advisor's own name for the benefit ("Wellness Programs"). Two
   * values can therefore land in that field that no advisor ever typed:
   *   • a hub label ("Custom" / "Company / Plan Sponsor") carried over from the category,
   *     and
   *   • the auto-generated intro headline ("Welcome to <company>!"), which the contact
   *     pre-fill used to seed before the Benefit-rows snapshot arrived — the flash that
   *     showed a headline in the Custom Category Name field until a later pass cleared it.
   * Both are wrong there: the advisor cannot tell they need replacing, and because
   * validation only requires a non-empty title, either could be saved as the benefit's
   * name. This is scoped to the Custom hub — the same headline IS the intended default
   * for every other category.
   */
  const isNonTitleCustomValue = (
    raw: string | null | undefined,
    category: string | null | undefined,
  ): boolean => {
    if (!isCustomHubCategory(category)) return false;
    if (isCustomHubCategory(raw)) return true;
    const v = (raw || "").trim();
    // Any "Welcome to …" string is one of the wizard's own headlines — including the
    // ones seeded before the headline became plan-sponsor-only. `isPlaceholderBenefitName`
    // owns that rule, so rewording the default can never resurrect an old one as a name.
    return v.length > 0 && isPlaceholderBenefitName(v);
  };

  /** Identity of the Custom Category Name field for the mask above: a mask lifted for one
   *  plan/category must not leak into another. */
  const customTitleEditKey = (): string =>
    `${resolvedPlanId ?? ""}::${currentStepData.benefitCategory ?? ""}`;

  /**
   * What the Custom Category Name input actually displays.
   *
   * Until the advisor types in this field it hides wizard-generated values, so neither a
   * hub label nor an auto-generated intro headline can sit there looking like a name the
   * advisor chose. The moment they type, the stored value is shown verbatim — the mask
   * exists to hide OUR defaults, never their input.
   */
  const getCustomCategoryNameValue = (): string => {
    const raw = currentStepData.benefitTitle ?? "";
    if (customTitleEditedKeysRef.current.has(customTitleEditKey())) return raw;
    return isNonTitleCustomValue(raw, currentStepData.benefitCategory)
      ? ""
      : raw;
  };

  /**
   * Default Intro Message: the plan sponsor (client/plan) and the advisor's firm filled
   * into copy written for THIS category. It used to be a single retirement paragraph
   * seeded into every hub, so Group Health and Group Life opened by talking about
   * "your retirement plan". Kept ≤ 450 chars (Intro Message max).
   */
  const getDefaultIntroMessage = (category: string): string =>
    buildIntroMessage({
      category,
      companyName: getSelectedCompanyName(),
      orgName:
        (profileData as any)?.organizationName ||
        (profileData as any)?.user?.organizationName ||
        "",
    });

  useEffect(() => {
    const planId = currentStepData.planId;
    if (!planId?.trim()) return;
    if (benefitApiLoadedPlanRef.current === planId) return;
    benefitApiLoadedPlanRef.current = planId;

    // Drop the PREVIOUS plan's Benefit-table snapshot before fetching this one.
    // The category / support-contact pre-fill below treats any non-undefined
    // snapshot as authoritative for the current planId, so a leftover snapshot
    // would pre-fill another plan's contacts and stamp them as this plan's draft.
    const preFetchStep1 = useBenefitsWizardStore.getState().stepData.step1;
    if (preFetchStep1 && preFetchStep1.categoryBenefitByApi !== undefined) {
      saveStepData(1, { ...preFetchStep1, categoryBenefitByApi: undefined });
    }

    // NOTE: the write is deliberately NOT gated on an effect-cleanup flag. React
    // StrictMode double-invokes this effect on mount: invoke #1 starts the fetch,
    // the cleanup sets the flag, and invoke #2 returns immediately because the ref
    // is already stamped — so a `cancelled`-gated write would throw away the only
    // response that will ever arrive and leave `categoryBenefitByApi` undefined
    // forever. Correctness is already guaranteed by the `latest.planId !== planId`
    // check below (a stale response for another plan is dropped), and the ref is
    // only stamped on SUCCESS so a failed/raced attempt can still retry.
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const load = async (attempt: number) => {
      try {
        // Shared single-flight cache (lib/fetch-client). This was the only UNCACHED
        // read on the Edit Benefit page: Radix unmounts an inactive tab's content, so
        // every tab switch destroyed and recreated Step 1 (and with it the per-mount
        // `benefitApiLoadedPlanRef` guard) and re-issued this request.
        const rows = await fetchBenefitRowsOnce(planId);
        if (!rows) throw new Error("benefits fetch failed");
        const byCategory: Record<string, any | null> = {};
        for (const row of rows) {
          const key = normalizeApiCategory(String(row?.category ?? ""));
          if (key) byCategory[key] = row;
        }
        const latest = useBenefitsWizardStore.getState().stepData.step1;
        if (!latest || latest.planId !== planId) return;
        saveStepData(1, { ...latest, categoryBenefitByApi: byCategory });
        // Mark this plan as loaded only once the snapshot is actually in the store.
        benefitApiLoadedPlanRef.current = planId;
      } catch (err) {
        console.error("Failed to load Benefit rows:", err);
        // One bounded retry: a transient failure must not leave the snapshot
        // undefined for the rest of the session.
        if (attempt < 2) {
          retryTimer = setTimeout(() => void load(attempt + 1), 800);
        }
      }
    };
    void load(0);

    return () => {
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [currentStepData.planId, saveStepData]);

  // Load persisted Step 3 support contacts (and FAQs) for the current category into the
  // wizard store when entering the flow, so previously saved selections are retained.
  // Tracks loaded categories (step3.supportContactsLoadedCategories) so this never
  // clobbers in-session edits or removals on re-render.
  useEffect(() => {
    const cat = currentStepData.benefitCategory;
    const planId = currentStepData.planId;
    if (!cat || !planId) return;

    const latest = useBenefitsWizardStore.getState().stepData.step3;

    // The wizard store is the draft source of truth (persisted to localStorage on
    // every save). Once Step 3 support contacts have been initialized for THIS
    // plan + category, never re-run: a page refresh rehydrates step3 (resetting
    // supportContactsLoadedCategories to [] via partialize) and must NOT clobber
    // the user's persisted draft with Benefit-row data — or clear it to [] when
    // the Benefit row hasn't been published yet.
    if (
      latest?.supportContactsPlanId === planId &&
      latest?.supportContactsCategory === cat
    ) {
      return;
    }

    const loadedCats = latest?.supportContactsLoadedCategories ?? [];
    // `loadedCats` alone is not enough: switching plans keeps the same category
    // NAMES, so a category already loaded under a DIFFERENT plan must be
    // re-resolved against this plan's own Benefit row. This is the cross-plan
    // bleed guard — without it the previous plan's contacts would be saved onto
    // this plan's benefit row.
    if (latest?.supportContactsPlanId === planId && loadedCats.includes(cat)) {
      return;
    }
    // Wait for the Benefit-table fetch to settle before deciding what to pre-fill.
    if (currentStepData.categoryBenefitByApi === undefined) return;

    // Source of truth is the Benefit table (categoryBenefitByApi), NOT the stale legacy
    // employeePortalPreview JSON. Missing = no row (deleted) → clear any stale persisted
    // contacts/FAQs so the wizard doesn't show the last benefit's data.
    const apiCat = cat === "Custom" ? "Company / Plan Sponsor" : cat;
    const benefit =
      currentStepData.categoryBenefitByApi[normalizeApiCategory(apiCat)] ??
      null;

    if (!benefit) {
      const cleared: BenefitsStep3Data = {
        ...(latest || {
          faqs: [],
          supportContacts: [],
          currentSubStep: "a" as const,
        }),
        faqs: [],
        faqsByCategory: {
          ...(latest?.faqsByCategory ?? {}),
          [cat]: [],
        },
        supportContacts: [],
        supportContactsLoadedCategories: [...loadedCats, cat],
        supportContactsPlanId: planId,
        supportContactsCategory: cat,
      };
      saveStepData(3, cleared);
      return;
    }

    const savedSupportContacts = Array.isArray(benefit?.supportContacts)
      ? benefit.supportContacts
      : null;
    const savedFaqs =
      Array.isArray(benefit?.faqs) && benefit.faqs.length > 0
        ? benefit.faqs
        : null;

    const next: BenefitsStep3Data = {
      ...(latest || {
        faqs: [],
        supportContacts: [],
        currentSubStep: "a" as const,
      }),
      supportContacts: savedSupportContacts ?? [],
      supportContactsLoadedCategories: [...loadedCats, cat],
      supportContactsPlanId: planId,
      supportContactsCategory: cat,
    };
    if (savedFaqs) {
      next.faqs = savedFaqs;
      next.faqsByCategory = {
        ...(latest?.faqsByCategory ?? {}),
        [cat]: savedFaqs,
      };
    }
    saveStepData(3, next);
  }, [
    currentStepData.planId,
    currentStepData.benefitCategory,
    currentStepData.categoryBenefitByApi,
    saveStepData,
  ]);

  // Load persisted Benefit Logo (partnerLogo), Benefit Description (shortDescription) and header
  // background for the current category into step1 when entering the flow, so previously saved
  // values are retained (e.g. deep-link re-entry sets planId/category but never loads the logo).
  //
  // Source of truth is the `Benefit` table (categoryBenefitByApi) — NOT the stale legacy
  // employeePortalPreview JSON. Additionally, when the category is one of the advisor's
  // primaryServiceCategories, the Benefit Logo and Hero Banner Image default from the User
  // profile (User.advisorLogoUrl → companyLogo, User.backgroundImage → brandImages.header)
  // whenever the benefit row doesn't already provide them. Runs once per category
  // (step1.benefitFieldsLoadedCategories) so in-session edits are never clobbered.
  useEffect(() => {
    const cat = currentStepData.benefitCategory;
    if (!cat) return;

    const loadedCats = currentStepData.benefitFieldsLoadedCategories ?? [];
    // Wait for the Benefit-table fetch AND the user profile to resolve so the pre-fill decision
    // (including the User-profile logo/header fallback) is final.
    if (currentStepData.categoryBenefitByApi === undefined) return;
    if (profileData === undefined) return;

    const apiCat = cat === "Custom" ? "Company / Plan Sponsor" : cat;
    const benefit =
      currentStepData.categoryBenefitByApi[normalizeApiCategory(apiCat)] ??
      null;

    // The row's own assets, and whether the draft is missing either of them. Adopting
    // the row's value when the draft holds none is always safe — there is nothing to
    // clobber — and it heals the case where this category was already marked as loaded
    // by a pass (or a previous session) that ran before the row arrived. That is how
    // Branding could sit blank beside a COMPLETED badge: the badge is read from the
    // merged row, while these controls render `companyLogo` / `brandImages` only.
    const rowLogo = benefit?.partnerLogo || null;
    const rowHeader = benefit?.backgroundImage || benefit?.image || null;
    const draftHasLogo = !!currentStepData.companyLogo?.url;
    const draftHasHeader = !!currentStepData.brandImages?.header?.url;
    const healingRowAssets =
      (!draftHasLogo && !!rowLogo) || (!draftHasHeader && !!rowHeader);

    // Landing page card content lives in its own columns. Adopt the row's values
    // when the draft is missing them, including drafts marked as "loaded" before
    // these columns existed.
    const rowLandingCardImage = benefit?.landingCardImage || "";
    const rowLandingCardBody = benefit?.landingCardBody || "";
    const defaultLandingCardBody = getDefaultLandingCardBody(cat);
    const draftHasLandingCardImage = !!currentStepData.landingCardImage?.url;
    const draftHasLandingCardBody = !!(
      currentStepData.landingCardBody || ""
    ).trim();
    // The body copy is an actual value, not a placeholder. When neither the row
    // nor the draft has one, seed the category default so the textarea renders
    // text the advisor can edit rather than an empty field.
    const needsDefaultLandingCardBody =
      !draftHasLandingCardBody &&
      !rowLandingCardBody &&
      !!defaultLandingCardBody;
    const healingLandingCard =
      (!draftHasLandingCardImage && !!rowLandingCardImage) ||
      (!draftHasLandingCardBody && !!rowLandingCardBody) ||
      needsDefaultLandingCardBody;

    // The row's `title` is the advisor's Intro Headline — or, for the Custom
    // hub, the benefit's own name. A refresh whose browser snapshot was lost
    // starts from an empty draft, so adopt the saved title (the same healing the
    // assets below get) instead of leaving the field blank. Scoped to a category
    // whose fields have never been adopted: once the draft's own values are in
    // place, clearing the input is the advisor's choice and must not be undone.
    const rowTitle = (benefit?.title || "").trim();
    const currentTitle = (currentStepData.benefitTitle || "").trim();
    const titleIsWizardGenerated =
      !currentTitle ||
      currentTitle === cat ||
      isNonTitleCustomValue(currentTitle, cat) ||
      currentTitle === getDefaultIntroHeadline();
    const healingTitle =
      !loadedCats.includes(cat) && !!rowTitle && titleIsWizardGenerated;

    // User-profile defaults for the advisor's primary service categories.
    const profile = (profileData as any) || {};
    const primaryCats: string[] = Array.isArray(
      profile.primaryServiceCategories,
    )
      ? profile.primaryServiceCategories
      : [];
    // "Other" in primaryServiceCategories maps to the "Company / Plan Sponsor" benefit hub.
    const isPrimary = primaryCats.some(
      (pc) =>
        normalizeApiCategory(String(pc)) === normalizeApiCategory(apiCat) ||
        (normalizeApiCategory(String(pc)) === "other" &&
          normalizeApiCategory(apiCat) === "company / plan sponsor"),
    );
    // Read the advisor's branding from wherever it is stored: top-level User fields
    // (advisorLogoUrl / backgroundImage) first, then the wizard branding / profile-derived
    // values (advisorLogo, advisorBackgroundImage, wizardSessions branding/userSetup).
    const wizardBranding = profile.wizardSessions?.[0]?.branding || {};
    const wizardUserSetup = profile.wizardSessions?.[0]?.userSetup || {};
    const userLogo = isPrimary
      ? profile.advisorLogoUrl ||
        profile.advisorLogo ||
        wizardBranding.logo ||
        null
      : null;
    const userHeader = isPrimary
      ? profile.backgroundImage ||
        profile.advisorBackgroundImage ||
        wizardBranding.backgroundImage ||
        wizardUserSetup.backgroundImage ||
        null
      : null;

    // A changed Organization Logo (Settings → Branding) is authoritative for this
    // benefit: it must replace the logo rather than be shadowed by the persisted
    // Benefit row's `partnerLogo`, which is usually the previous org logo written back
    // by the step-1 auto-save PUT. Compared against the snapshot stamped on the draft
    // below, so an UNCHANGED org logo still leaves a deliberately chosen provider logo
    // alone.
    const orgLogoChanged =
      !!userLogo &&
      userLogo.trim() !== (currentStepData.orgLogoSnapshot ?? "").trim();
    const applyOrgLogo = orgLogoChanged;

    // Key Contact branding. Each Key Contact created in Create Client carries the company
    // logo the advisor uploaded for that partner (carrier, recordkeeper, plan sponsor), so a
    // brand-new benefit in that category should start from ITS provider's logo instead of
    // the advisor's own organization logo (or the static hub default). Custom benefits keep
    // the "never assume a Key Contact" rule and are skipped.
    const contactLogo = isCustomHubCategory(cat)
      ? ""
      : contactCompanyLogoForCategory(selectedPlanContacts, cat, {
          primaryContactId: currentStepData.contactId,
        });
    const logoEditedForCategory = (
      currentStepData.benefitLogoEditedCategories ?? []
    ).includes(cat);
    const draftLogoUrl = currentStepData.companyLogo?.url || "";
    // A logo that merely mirrors the organization logo was auto-filled by an earlier pass
    // (possibly before the plan's contacts arrived); the contact's logo may replace it.
    // A logo the advisor uploaded or cleared for this category is never touched.
    const draftLogoIsAutoOrgLogo = !!userLogo && draftLogoUrl === userLogo;
    const contactLogoApplies =
      !!contactLogo &&
      !benefit?.partnerLogo &&
      !orgLogoChanged &&
      !logoEditedForCategory &&
      (!draftLogoUrl || draftLogoIsAutoOrgLogo);
    const healingContactLogo =
      contactLogoApplies && draftLogoUrl !== contactLogo;

    if (
      loadedCats.includes(cat) &&
      !healingRowAssets &&
      !healingContactLogo &&
      !healingLandingCard &&
      !healingTitle
    ) {
      return;
    }
    // Benefit-table row wins; the category's Key Contact logo comes next (the partner the
    // advisor configured for this benefit), then the User profile — except when the org
    // logo just changed, where it takes precedence.
    const savedLogo = orgLogoChanged
      ? userLogo
      : benefit?.partnerLogo || contactLogo || userLogo;
    const savedDescription = benefit?.shortDescription || "";
    const savedHeaderImage =
      benefit?.backgroundImage || benefit?.image || userHeader;
    // A logo the advisor set or cleared for THIS category in this session wins over
    // both sources above. Without this the pre-fill re-derived `companyLogo` from the
    // advisor's profile logo (or nulled it for a category with no Benefit row), so a
    // freshly saved logo reverted to the previous image mid-edit. An org-logo change
    // still wins over such an edit — the advisor asked for it to propagate.
    //
    // The flag lives in the persisted draft, so it can outlive the session that set
    // it. It is therefore only honoured while the draft actually HOLDS a logo: with
    // an empty draft there is nothing to protect, and suppressing the pre-fill is
    // what left Branding blank for a row that has a logo.
    const logoEditedLocally =
      (currentStepData.benefitLogoEditedCategories ?? []).includes(cat) &&
      draftHasLogo;

    const next: BenefitsStep1Data = {
      ...currentStepData,
      benefitFieldsLoadedCategories: [...loadedCats, cat],
      // Record which org logo this draft now reflects, so the NEXT change propagates.
      orgLogoSnapshot: userLogo ?? currentStepData.orgLogoSnapshot,
    };

    // When there is no Benefit row (deleted / never created), clear stale persisted content from
    // a previous benefit so it never resurfaces — the User-profile values above then re-seed the
    // logo/header for primary categories.
    if (!benefit) {
      // Default the Intro Headline to "Welcome to [Org/Company]" so Messaging is not empty.
      //
      // EXCEPT for a Custom benefit, where `benefitTitle` is not a headline at all — it is
      // the advisor's own name for the benefit ("Wellness Programs"). This branch is the
      // brand-new-benefit path, so the default had nowhere to map "Company / Plan Sponsor"
      // and handed the category label straight back, which is what pre-filled the Custom
      // Category Name field. It starts empty; the advisor names it.
      next.benefitTitle = isCustomHubCategory(cat)
        ? ""
        : getDefaultIntroHeadline();
      next.shortDescription = getDefaultIntroMessage(cat);
      next.landingCardImage = null;
      // The body copy is not a placeholder: the category's default is the actual
      // starting value, so the advisor only has to add the card image.
      next.landingCardBody = getDefaultLandingCardBody(cat);
      // NOTE: contactId (Key Contact selection) is deliberately NOT cleared here — it is
      // managed by the contact-prefill effect / prefillContact, so clearing it on a different
      // render would wipe the pre-selected Primary Contact for every category.
      // Keep a logo the advisor just set for this category — clearing it here is what
      // made a new upload vanish until the category was re-entered.
      if (!logoEditedLocally && !applyOrgLogo) next.companyLogo = null;
      next.brandImages = {
        header: null,
        thumbnail: null,
        secondaryBanner: null,
        favicon: null,
      };
      next.planVideo = undefined;
      next.planVideoFileName = undefined;
      next.planVideoFallbackImage = undefined;
      next.journeyHeader = undefined;
      next.journeySubtitle = undefined;
      next.journeyBodyText = undefined;
      next.insurancePlanId = "";
      next.insuranceLoginUrl = "";
      next.insuranceBackgroundImage = "";
      next.insuranceContainerBlockOpacity = undefined;
    }

    if (savedDescription) {
      next.shortDescription = savedDescription;
    }
    if (rowLandingCardImage) {
      next.landingCardImage = {
        url: rowLandingCardImage,
        fileName: "landing-card.png",
        fileSize: 0,
        width: 0,
        height: 0,
        hasTransparency: false,
        warnings: [],
      } as CompanyLogoData;
    }
    if (rowLandingCardBody) {
      next.landingCardBody = rowLandingCardBody;
    } else if (needsDefaultLandingCardBody) {
      next.landingCardBody = defaultLandingCardBody;
    }
    if (savedLogo && (!logoEditedLocally || applyOrgLogo)) {
      next.companyLogo = {
        url: savedLogo,
        fileName: "logo.png",
        fileSize: 0,
        width: 0,
        height: 0,
        hasTransparency: false,
        warnings: [],
      } as CompanyLogoData;
    }
    if (savedHeaderImage) {
      next.brandImages = {
        ...(next.brandImages || {
          header: null,
          thumbnail: null,
          secondaryBanner: null,
          favicon: null,
        }),
        header: {
          url: savedHeaderImage,
          fileName: "background.png",
          fileSize: 0,
          width: 0,
          height: 0,
          recommendedSize: "1920 px—1080 px",
          status: "ok" as const,
          warnings: [],
        },
      };
    } else {
      // No benefit-specific background AND no User-profile header — clear any stale
      // header that was injected earlier (e.g. the plan-level `planBackground` from
      // handlePlanChange / the full-plan-fetch effect, or a stale localStorage value)
      // so an old uploaded image never resurfaces for a category without its own.
      next.brandImages = {
        ...(next.brandImages || {
          header: null,
          thumbnail: null,
          secondaryBanner: null,
          favicon: null,
        }),
        header: null,
      };
    }

    // Provider / recordkeeper for THIS category — read from its own Benefit row so
    // the editor shows the saved provider and a later save cannot clear it.
    next.providerContact = benefit?.providerContact ?? null;

    if (healingTitle) {
      next.benefitTitle = rowTitle;
    }

    saveStepData(1, next);
  }, [
    currentStepData.benefitCategory,
    currentStepData.categoryBenefitByApi,
    currentStepData.contactId,
    profileData,
    selectedPlanContacts,
    saveStepData,
  ]);

  // Conversion helpers
  const convertBrandImageToLogo = (
    brandImage: BrandImageData | null,
  ): CompanyLogoData | null => {
    if (!brandImage) return null;
    return {
      url: brandImage.url,
      originalUrl: brandImage.originalUrl || brandImage.cropData?.originalImage,
      fileName: brandImage.fileName,
      fileSize: brandImage.fileSize,
      width: brandImage.width,
      height: brandImage.height,
      hasTransparency:
        brandImage.url.includes("data:image/png") ||
        brandImage.url.includes("data:image/svg"),
      warnings: brandImage.warnings || [],
      cropData: brandImage.cropData,
    };
  };

  const convertLogoToBrandImage = (
    logoData: CompanyLogoData | null,
  ): BrandImageData | undefined => {
    if (!logoData) return undefined;
    return {
      url: logoData.url,
      originalUrl: logoData.originalUrl || logoData.cropData?.originalImage,
      fileName: logoData.fileName,
      fileSize: logoData.fileSize,
      width: logoData.width,
      height: logoData.height,
      recommendedSize: "900 px—900 px",
      status:
        logoData.warnings && logoData.warnings.length > 0 ? "warning" : "ok",
      warnings: logoData.warnings || [],
      cropData: logoData.cropData,
    };
  };

  const convertToBrandImage = (url?: string): BrandImageData | undefined => {
    if (!url) return undefined;
    return {
      url,
      fileName: "contact-photo.png",
      fileSize: 0,
      width: 0,
      height: 0,
      recommendedSize: "900 px—900 px",
      status: "ok",
      warnings: [],
    };
  };

  const prefillFromContact = (
    contact: KeyContact,
    category: string,
    baseData: BenefitsStep1Data,
  ): BenefitsStep1Data => {
    return {
      ...baseData,
      // A Custom category's `benefitTitle` is the advisor's own name for the benefit, not
      // an intro headline. This path runs the moment the plan's key contacts land — well
      // before the Benefit-rows snapshot — so defaulting it here flashed "Welcome to
      // <company>!" into the Custom Category Name field until the no-benefit pre-fill pass
      // cleared it a few seconds later. Leave it blank for the hub; the advisor names it.
      benefitTitle:
        baseData.benefitTitle ||
        (isCustomHubCategory(category)
          ? ""
          : getDefaultIntroHeadline()),
      contactId: contact.id,
    };
  };

  useEffect(() => {
    if (currentStepData.planId) {
      // The store's `selectedPlan` is the only source of contacts. There used to be a
      // fallback to `plans.find(...).keyContacts`, but that list is now requested with
      // `summary=1` (it ships no keyContacts), and the authoritative full plan —
      // including keyContacts — is written to `selectedPlan` by the full-plan effect
      // above. `selectedPlan` is a dependency of this effect so it re-runs when that
      // lands; without that dependency the contact list would have stayed empty.
      const storePlan = currentStepData.selectedPlan;

      let contactsToSet: KeyContact[] = [];

      if (storePlan && storePlan.id === currentStepData.planId) {
        // Prioritize store plan contacts as it might contain local new contacts
        contactsToSet = Array.isArray(storePlan.keyContacts)
          ? storePlan.keyContacts
          : storePlan.keyContacts?.contacts || [];
      }

      // Ensure the advisor (User) is available as a Key Contact for EVERY primary service
      // category — even when the plan's keyContacts predate a category the user added later
      // (e.g. Group Life added via Settings after the plan was created). Without this, that
      // category has no contact to pre-select in the Primary Contact dropdown.
      if (profileData) {
        contactsToSet = mergeOnboardingAdvisorContactsIntoKeyContacts(
          contactsToSet,
          (profileData as any)?.primaryServiceCategories,
          profileData as any,
        );
      }

      if (contactsToSet.length > 0) {
        setSelectedPlanContacts(contactsToSet);

        // Always re-prefill when category changes to ensure correct primary contact is selected
        if (currentStepData.benefitCategory) {
          const newData = prefillContact(
            currentStepData.benefitCategory,
            contactsToSet,
            currentStepData,
          );
          // Only save if different to avoid cycles
          if (newData.contactId !== currentStepData.contactId) {
            saveStepData(1, newData);
          }
        }
      }
    } else {
      setSelectedPlanContacts([]);
    }
    // `selectedPlan` matters: the full-plan fetch writes it (with keyContacts) after
    // this effect first runs, and without it here the contacts would never populate.
  }, [
    currentStepData.planId,
    currentStepData.selectedPlan,
    plans,
    currentStepData.benefitCategory,
    profileData,
  ]);

  const prefillContact = (
    category: string,
    contacts: KeyContact[],
    baseData: BenefitsStep1Data,
  ): BenefitsStep1Data => {
    /**
     * The Custom hub never assumes a Key Contact.
     *
     * It is the advisor's own name for a benefit the plan sponsor offers — not one of
     * the advisor's primary service categories — so there is no contact to pre-select.
     * The category match below only ever found one by accident of filing: the plan's own
     * "Company / Plan Sponsor" contact, or the advisor's own row seeded for their
     * primary categories. Either way the wizard was answering a question the advisor had
     * not been asked, on a benefit the organization does not serve. The field starts
     * empty; the advisor picks or creates the right contact.
     *
     * Note this is a guard on the RESOLVER, not on its caller, so every path that
     * pre-fills a contact passes through it. A contact already saved on this category's
     * Benefit row is untouched — that one the advisor chose.
     */
    if (isCustomHubCategory(category)) return baseData;

    const target = (category || "").toLowerCase();

    // Helper to check if contact matches category
    const matchesCategory = (c: KeyContact) => {
      const cat = (c.benefitsCategory || "").toLowerCase();
      const cats = (c.benefitsCategories || []).map((s: string) =>
        s.toLowerCase(),
      );
      const catOther = (c as any).benefitsCategoryOther || "";
      return (
        cat === target ||
        cats.includes(target) ||
        catOther.toLowerCase() === target
      );
    };

    // 1. General primary (isPrimary or isPrimaryOverall)
    let contact = contacts.find(
      (c) => matchesCategory(c) && (c.isPrimary || c.isPrimaryOverall),
    );

    // 2. Any matching category
    if (!contact) {
      contact = contacts.find(matchesCategory);
    }

    if (contact) {
      let newData = { ...baseData, contactId: contact.id };

      // Explicitly set thumbnail if contact has a photo (check multiple possible fields)
      const photoUrl =
        (contact as any).headshot ||
        (contact as any).avatar ||
        (contact as any).photo ||
        (contact as any).teamImage;
      if (photoUrl) {
        newData.brandImages = {
          ...(newData.brandImages || {
            header: null,
            thumbnail: null,
            secondaryBanner: null,
            favicon: null,
          }),
          thumbnail: {
            url: photoUrl,
            fileName: "contact-photo.png",
            fileSize: 0,
            width: 0,
            height: 0,
            recommendedSize: "900 px—900 px",
            status: "ok" as const,
            warnings: [],
          },
        };
      }

      return prefillFromContact(contact, category, newData);
    }

    return baseData;
  };

  // Whether the currently selected benefit category is one of the advisor's primary service
  // categories — gates the "Your Designations" section so User.designations only show for
  // categories the user actually serves (pre-population by User.primaryServiceCategories).
  const isCurrentCategoryPrimary = useMemo(() => {
    const cat = currentStepData.benefitCategory;
    if (!cat) return false;
    const primaryCats: string[] = Array.isArray(
      (profileData as any)?.primaryServiceCategories,
    )
      ? (profileData as any).primaryServiceCategories
      : [];
    if (primaryCats.length === 0) return false;
    const apiCat = cat === "Custom" ? "Company / Plan Sponsor" : cat;
    return primaryCats.some(
      (pc) =>
        normalizeApiCategory(String(pc)) === normalizeApiCategory(apiCat) ||
        (normalizeApiCategory(String(pc)) === "other" &&
          normalizeApiCategory(apiCat) === "company / plan sponsor"),
    );
  }, [currentStepData.benefitCategory, profileData]);

  const getCategoryStatus = (catId: string) => {
    const selectedPlan =
      currentStepData.selectedPlan ||
      plans.find((p) => p.id === currentStepData.planId);
    if (!selectedPlan) return null;

    // Start with the raw plan data
    const mergedBaseData = { ...selectedPlan };

    // Use step 4 documents when we have any (user has been to step 4 or plan was just selected).
    // Do not overwrite with empty array — that would hide plan documents from list/fetch and show "Plan documents missing".
    if (stepData.step4?.documents?.length) {
      mergedBaseData.documents = stepData.step4.documents;
    }

    // Use merged data for the active category to account for live edits (logo, title, etc.)
    const dataForCompleteness =
      catId === currentStepData.benefitCategory && getMergedClientData
        ? getMergedClientData
        : mergedBaseData;

    // Use central completeness logic
    const completeness = getBenefitCompleteness(
      catId as BenefitsCategory,
      dataForCompleteness,
    );

    // Check if the benefit exists in the `Benefit` table (source of truth). Do NOT use the
    // stale legacy employeePortalPreview JSON, which survives Benefit-row deletion.
    const dbCat = catId === "Custom" ? "Company / Plan Sponsor" : catId;
    const existingBenefit =
      currentStepData.categoryBenefitByApi?.[normalizeApiCategory(dbCat)] ??
      null;

    // For logo, prioritize local edits if currently editing
    const isCurrentlyBeingEdited = currentStepData.benefitCategory === catId;
    const logo =
      existingBenefit?.partnerLogo ||
      (isCurrentlyBeingEdited ? currentStepData.companyLogo?.url : null);

    const pendingSectionLabels = BENEFIT_SETUP_SECTION_ORDER.filter(
      ({ key }) => !completeness.sections[key],
    ).map(({ label }) => label);

    return {
      exists: !!existingBenefit,
      missing: completeness.missingInfo,
      isComplete: completeness.isComplete,
      sections: completeness.sections,
      pendingSectionLabels,
      logo: logo,
      /** Whether the existing Benefit row is published (defaults true). */
      isEnabled: existingBenefit?.isEnabled !== false,
    };
  };

  /** "Custom" is stored as "Company / Plan Sponsor" — compare both. */
  const isCategoryActive = (id: string): boolean => {
    const stored = (currentStepData.benefitCategory || "").trim();
    if (id === "Custom") {
      return stored === "Custom" || stored === "Company / Plan Sponsor";
    }
    return stored === id;
  };

  /** Open the inline editor for an existing benefit. */
  const openEditBenefit = (dbCategory: string) => {
    if (!resolvedPlanId) return;
    router.push(
      `/edit-benefit/${encodeURIComponent(resolvedPlanId)}/${categoryToSlug(
        dbCategory,
      )}`,
    );
  };

  // Deep link / resume guard: when the benefits snapshot first loads, if the
  // already-selected category has a Benefit row, offer Edit-or-Overwrite rather
  // than silently continuing in the wizard.
  //
  // This is a CREATE-wizard guard only. It exists because the wizard would
  // prefill-and-upsert a category that already has a row, which the advisor never
  // asked for. On the Edit Benefit page the row's existence is the reason the page
  // was opened, so prompting "… benefits already exist" with an "Edit existing
  // benefit" button that navigates to the page you are already on is nonsense —
  // skip it entirely in edit mode.
  useEffect(() => {
    if (isEditMode) return;
    if (deepLinkGuardRef.current) return;
    // Read the LIVE store rather than this render's `currentStepData`.
    //
    // The Benefit-rows effect above CLEARS `categoryBenefitByApi` in the same commit
    // (before re-fetching it for the current plan), but a value captured in this
    // effect's closure is the pre-clear one. The store is a module singleton, so it
    // survives a client-side route change — after "Delete benefit → /benefits → Add"
    // that stale snapshot still held the deleted row, which is how a benefit that no
    // longer exists could raise "… benefits already exist" here. Reading through
    // `getState()` means only a snapshot that survived the clear (i.e. one actually
    // fetched for the current plan) can trigger the prompt.
    const live = useBenefitsWizardStore.getState().stepData.step1;
    if (!live?.planId) return;
    if (live.categoryBenefitByApi === undefined) return;
    deepLinkGuardRef.current = true;
    const cat = live.benefitCategory;
    if (!cat) return;
    const dbCat = cat === "Custom" ? "Company / Plan Sponsor" : cat;
    const row = live.categoryBenefitByApi[normalizeApiCategory(dbCat)];
    if (!row) return;
    setOverwritePrompt({
      categoryId: cat,
      label: CATEGORY_CARDS.find((c) => c.id === cat)?.label ?? cat,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isEditMode,
    currentStepData.categoryBenefitByApi,
    currentStepData.benefitCategory,
  ]);

  /**
   * Open the shared contact editor (see `BenefitContactDialog`) for `category`.
   *
   * The dialog owns the form, its validation, the "Topic of Interest" builder and
   * the Company / Organization prefill, so there is nothing to seed here - it is
   * the very same component the Edit Benefit Contacts tab opens, which is what
   * keeps the two from drifting apart.
   */
  const handleCreateContact = (category: BenefitsCategory) => {
    setModalCategory(category);
    setIsFormDialogOpen(true);
  };

  /**
   * Persist a contact the shared editor produced.
   *
   * Unlike the Contacts tab - which writes straight to the plan, because
   * `saveBenefit` merges `keyContacts` starting FROM the stored rows - the wizard
   * defers to its own save, so all this needs to do is put the new contact where
   * that save reads it: the local list, the `keyContacts` of the selected plan in
   * step 1, and (when the contact brought a headshot) the step thumbnail.
   */
  const handleContactSubmitted = (newContact: KeyContact) => {
    setSelectedPlanContacts((prev) => [...prev, newContact]);

    // Update selected plan in store to include this contact
    const currentPlan =
      currentStepData.selectedPlan ||
      plans.find((p) => p.id === currentStepData.planId);

    if (!currentPlan) {
      // Fallback if no plan is selected/found
      saveStepData(1, {
        ...currentStepData,
        contactId: newContact.id,
      });
      toast.success("Contact created");
      return;
    }

    const updatedPlan = {
      ...currentPlan,
      keyContacts: Array.isArray(currentPlan.keyContacts)
        ? [...currentPlan.keyContacts, newContact]
        : {
            ...(currentPlan.keyContacts || {}),
            contacts: [
              ...((currentPlan.keyContacts as any)?.contacts || []),
              newContact,
            ],
          },
    };

    const updatedData = {
      ...currentStepData,
      selectedPlan: updatedPlan,
      contactId: newContact.id,
    };

    // If new contact has a headshot, set it as the thumbnail for the step
    if (newContact.headshot) {
      updatedData.brandImages = {
        ...(updatedData.brandImages || {
          header: null,
          thumbnail: null,
          secondaryBanner: null,
          favicon: null,
        }),
        thumbnail: {
          url: newContact.headshot,
          fileName: newContact.headshotFileName || "contact-photo.png",
          fileSize: 0,
          width: 0,
          height: 0,
          recommendedSize: "900 px-900 px",
          status: "ok",
          warnings: [],
        },
      };
    }

    saveStepData(1, updatedData);

    // A person the advisor created FOR this benefit belongs on its card row too.
    //
    // The plan roster is what My Benefits Team renders, but the hub's "Have
    // Questions?" renders `Benefit.supportContacts`, which only grows when a
    // contact is selected. Creating somebody here left them on My Benefits Team
    // and off the benefit page until the advisor re-saved — and a save from a
    // step whose local list predated the creation wrote the old list straight
    // back. So select them for this benefit (the same 4-contact cap applies) and
    // persist it now. `updateOnly` inside the helper means a category with no
    // benefit page yet simply skips the write.
    const planId = currentStepData.planId;
    const category = currentStepData.benefitCategory;
    if (planId && category) {
      const liveStep3 = useBenefitsWizardStore.getState().stepData.step3 ?? {
        faqs: [],
        supportContacts: [],
        currentSubStep: "a" as const,
      };
      const selected = liveStep3.supportContacts ?? [];
      const alreadySelected = selected.some(
        (sc) => sc.contactId === newContact.id,
      );
      if (!alreadySelected && canAddSupportContact(selected.length)) {
        const nextSupportContacts = [
          ...selected,
          {
            contactId: newContact.id,
            title: newContact.title || "Support Contact",
            // No boilerplate — the card's subtitle is the person's own role.
            description: "",
            enabled: true,
          },
        ];
        saveStepData(3, {
          ...liveStep3,
          supportContactsPlanId: planId,
          supportContactsCategory: category,
          supportContacts: nextSupportContacts,
        });
        void persistBenefitSupportContacts({
          planId,
          category,
          supportContacts: nextSupportContacts,
        });
      }
    }

    toast.success("Contact created");
  };

  const handlePlanChange = async (planId: string) => {
    setPlanLoading(true);
    // Immediately save the planId so the UI updates (selected plan name, benefit cards) without waiting for the API fetch.
    persistPlanSelection("benefits", planId);
    saveStepData(1, {
      ...currentStepData,
      planId,
      selectedPlan: null,
      benefitCategory: "",
      contactId: "",
      benefitTitle: "",
      companyLogo: null,
      brandImages: {
        header: null,
        thumbnail: null,
        secondaryBanner: null,
        favicon: null,
      },
    });
    try {
      const response = await fetch(`/api/clients/${planId}`);
      const result = await response.json();

      if (result.success && result.data) {
        const fullPlan = result.data;

        // Sync documents to Step 4 storage
        let convertedDocs: any[] = [];
        if (fullPlan.documents && Array.isArray(fullPlan.documents)) {
          convertedDocs = await Promise.all(
            fullPlan.documents.map((doc: any, index: number) =>
              convertToDocumentFormat(
                {
                  ...doc,
                  name: doc.title,
                  fileUrl: doc.fileUrl,
                  storageKey: doc.storageKey,
                },
                index,
              ),
            ),
          );
        }
        // Always update step 4 to ensure we clear documents if the new plan has none
        // Deduplicate by (id || name) + category to allow the same document in different categories
        // while preventing duplicates within the same category.
        const dedupedDocs = convertedDocs.filter(
          (doc: any, i: number, arr: any[]) =>
            arr.findIndex(
              (d: any) =>
                (d.id || d.name) === (doc.id || doc.name) &&
                (d.category || "") === (doc.category || ""),
            ) === i,
        );
        saveStepData(4, { documents: dedupedDocs });

        const planBackground =
          fullPlan.brandImages?.secondaryBanner ||
          (fullPlan.secondaryBannerImg
            ? {
                url: fullPlan.secondaryBannerImg,
                fileName: fullPlan.secondaryBannerImgName || "background.png",
                fileSize: 0,
                width: 0,
                height: 0,
                recommendedSize: "1920 px—1080 px",
                status: "ok",
                warnings: [],
              }
            : null);

        // Load existing benefit visibility from plan data
        const existingBenefits = fullPlan.employeePortalPreview?.benefits ?? [];
        const visibilityFromPlan: Record<string, boolean> = {};
        // Use primaryServiceCategories as initial defaults (only those categories start Published)
        // If there are existing benefits, respect their isEnabled values instead
        const hasExistingBenefits = existingBenefits.length > 0;

        // Helper: find benefit by category label, returns isEnabled or undefined
        const findVisibility = (label: string): boolean | undefined => {
          const target = label.toLowerCase().trim().replace(/\s+/g, " ");
          const found = existingBenefits.find((b: any) => {
            const bCat = (b.category || "")
              .toLowerCase()
              .trim()
              .replace(/\s+/g, " ");
            return bCat === target;
          });
          return found !== undefined ? found.isEnabled !== false : undefined;
        };

        (
          [
            "Retirement",
            "Group Health",
            "Group Life",
            "Company / Plan Sponsor",
          ] as const
        ).forEach((cat) => {
          const foundVal = findVisibility(cat);
          if (foundVal !== undefined) {
            visibilityFromPlan[cat] = foundVal;
          } else if (hasExistingBenefits) {
            // Existing benefits exist but this category not in them — mark as hidden
            visibilityFromPlan[cat] = false;
          } else {
            // No existing benefits on a newly-created plan — start with
            // everything hidden so the advisor explicitly chooses which
            // benefits to publish.
            visibilityFromPlan[cat] = false;
          }
        });

        // Also handle "Custom" key — check for a benefit with category "Custom" first,
        // then fall back to "Company / Plan Sponsor" mapping
        const customFound = findVisibility("Custom");
        if (customFound !== undefined) {
          visibilityFromPlan["Custom"] = customFound;
        } else {
          visibilityFromPlan["Custom"] =
            visibilityFromPlan["Company / Plan Sponsor"] ?? false;
        }

        // Client-level categoryPortalVisibility is the authoritative "hidden" signal the
        // portal uses. Respect it so newly created plans (which default to all-hidden) reflect
        // as Hidden here even if their benefit rows don't carry isEnabled=false yet.
        const planCategoryVisibility = (fullPlan as any)
          ?.categoryPortalVisibility;
        if (
          planCategoryVisibility &&
          typeof planCategoryVisibility === "object" &&
          !Array.isArray(planCategoryVisibility)
        ) {
          const portalToStep1Label: Record<string, string> = {
            Retirement: "Retirement",
            "Group Health": "Group Health",
            "Group Life": "Group Life",
            Other: "Custom",
          };
          for (const [portalKey, step1Label] of Object.entries(
            portalToStep1Label,
          )) {
            const v = (planCategoryVisibility as Record<string, boolean>)[
              portalKey
            ];
            if (v !== undefined) {
              visibilityFromPlan[step1Label] = v;
            }
          }
          // Keep the "Company / Plan Sponsor" alias in sync with "Custom"
          visibilityFromPlan["Company / Plan Sponsor"] =
            visibilityFromPlan["Custom"] ?? false;
        }

        // Draft plans are still in progress — the wizard must never show their
        // benefit hubs as Published. Drafts saved from the new-client wizard can
        // carry an all-visible categoryPortalVisibility (Step 5 default), so force
        // every category Hidden until the plan is completed (status becomes Active).
        if ((fullPlan as any)?.status === "Draft") {
          visibilityFromPlan["Retirement"] = false;
          visibilityFromPlan["Group Health"] = false;
          visibilityFromPlan["Group Life"] = false;
          visibilityFromPlan["Custom"] = false;
          visibilityFromPlan["Company / Plan Sponsor"] = false;
        }

        // Sync insurance fields from the persisted plan data into step1Data
        // so that previously saved insuranceBackgroundImage, insurancePlanId,
        // and insuranceLoginUrl are available in the wizard store.
        const syncedInsuranceBg =
          fullPlan.employeePortalPreview?.insuranceBackgroundImage ||
          currentStepData.insuranceBackgroundImage ||
          "";
        const syncedInsurancePlanId =
          fullPlan.employeePortalPreview?.insurancePlanId ||
          currentStepData.insurancePlanId ||
          "";
        const syncedInsuranceLoginUrl =
          fullPlan.employeePortalPreview?.insuranceLoginUrl ||
          currentStepData.insuranceLoginUrl ||
          "";

        // Sync insurance overlay settings from persisted plan data
        const fullPlanEpp = fullPlan.employeePortalPreview || {};

        // The header CTA is plan-level (Client row), so it is read from the plan
        // blob. Recording it as the save baseline here means opening the editor
        // never writes the value it just read straight back.
        const syncedHeaderCta = normalizePortalHeaderCta(fullPlanEpp.headerCta);

        saveStepData(1, {
          ...currentStepData,
          planId,
          selectedPlan: fullPlan,
          benefitVisibility: visibilityFromPlan,
          contactId: "",
          benefitTitle: "",
          companyLogo: null,
          headerCta: syncedHeaderCta,
          insuranceBackgroundImage: syncedInsuranceBg,
          insurancePlanId: syncedInsurancePlanId,
          insuranceLoginUrl: syncedInsuranceLoginUrl,
          insuranceContainerBlockOpacity:
            fullPlanEpp.insuranceContainerBlockOpacity ??
            currentStepData.insuranceContainerBlockOpacity ??
            0.8,
          brandImages: {
            ...currentStepData.brandImages,
            header: planBackground,
            thumbnail: null,
            secondaryBanner: null,
            favicon: null,
          },
        });
      } else {
        const plan = plans.find((p) => p.id === planId);
        saveStepData(1, {
          ...currentStepData,
          planId,
          selectedPlan: plan,
          contactId: "",
          benefitTitle: "",
          companyLogo: null,
          brandImages: {
            header: null,
            thumbnail: null,
            secondaryBanner: null,
            favicon: null,
          },
        });
      }
    } catch (error) {
      console.error("Error fetching plan details:", error);
      const plan = plans.find((p) => p.id === planId);
      saveStepData(1, {
        ...currentStepData,
        planId,
        selectedPlan: plan,
        contactId: "",
        benefitTitle: "",
        companyLogo: null,
        brandImages: {
          header: null,
          thumbnail: null,
          secondaryBanner: null,
          favicon: null,
        },
      });
    } finally {
      persistPlanSelection("benefits", planId);
      setLoading(false);
      setPlanLoading(false);
    }
  };

  /** Continue the Draft setup — hands off to the new-client wizard with this draft
   *  pre-loaded so the advisor can finish configuring the plan before creating Benefits. */
  const handleDraftContinue = () => {
    setDraftDialogOpen(false);
    if (resolvedPlanId) {
      storePendingDraftSelection(resolvedPlanId);
      router.push("/new-client");
    }
  };

  /** Cancel — revert Step 1 to a clean state with no plan selected. */
  const handleDraftCancel = () => {
    setDraftDialogOpen(false);
    saveStepData(1, {
      ...currentStepData,
      planId: "",
      selectedPlan: null,
      benefitCategory: "",
      contactId: "",
      benefitTitle: "",
      shortDescription: "",
      companyLogo: null,
      landingCardImage: null,
      landingCardBody: "",
      benefitVisibility: {},
      brandImages: {
        header: null,
        thumbnail: null,
        secondaryBanner: null,
        favicon: null,
      },
    });
    setSelectedPlanContacts([]);
  };

  const handleCategoryChange = (benefitCategory: string) => {
    // Normalize "Custom" → "Company / Plan Sponsor" so it matches DB and portal
    const normalizedCategory =
      benefitCategory === "Custom" ? "Company / Plan Sponsor" : benefitCategory;
    // Pre-fill from the `Benefit` table (source of truth), NOT the stale legacy
    // employeePortalPreview JSON (which survives Benefit-row deletion).
    const existingBenefit =
      currentStepData.categoryBenefitByApi?.[
        normalizeApiCategory(normalizedCategory)
      ] ?? null;

    // User-profile branding fallback for primary service categories (row still wins).
    const profile = (profileData as any) || {};
    const primaryCats: string[] = Array.isArray(
      profile.primaryServiceCategories,
    )
      ? profile.primaryServiceCategories
      : [];
    const isPrimary = primaryCats.some(
      (pc) =>
        normalizeApiCategory(String(pc)) ===
          normalizeApiCategory(normalizedCategory) ||
        (normalizeApiCategory(String(pc)) === "other" &&
          normalizeApiCategory(normalizedCategory) ===
            "company / plan sponsor"),
    );
    const wizardBranding = profile.wizardSessions?.[0]?.branding || {};
    const wizardUserSetup = profile.wizardSessions?.[0]?.userSetup || {};
    const userLogo = isPrimary
      ? profile.advisorLogoUrl ||
        profile.advisorLogo ||
        wizardBranding.logo ||
        null
      : null;
    const userHeader = isPrimary
      ? profile.backgroundImage ||
        profile.advisorBackgroundImage ||
        wizardBranding.backgroundImage ||
        wizardUserSetup.backgroundImage ||
        null
      : null;

    // A changed Organization Logo (Settings → Branding) replaces this benefit's logo
    // rather than being shadowed by the persisted row's `partnerLogo`, which normally
    // holds the PREVIOUS org logo written back by this page's auto-save.
    const orgLogoChanged =
      !!userLogo &&
      userLogo.trim() !== (currentStepData.orgLogoSnapshot ?? "").trim();
    const nextLogo = orgLogoChanged
      ? userLogo
      : existingBenefit?.partnerLogo || userLogo;

    // Build a clean per-category state: every benefit-scoped field comes from the selected
    // category's OWN Benefit row (or is reset), so switching categories never carries over
    // another category's title/copy/images/journey/insurance/signature/video/help cards/hero
    // overlay. Logo & header fall back to the User profile for primary service categories.
    let newData: BenefitsStep1Data = {
      ...currentStepData,
      benefitCategory: normalizedCategory,
      contactId: existingBenefit?.contactId || "",
      benefitTitle:
        existingBenefit?.title ||
        // A Custom category starts with NO name: that field is where the advisor supplies
        // one. The intro-headline default is right for the other categories, whose
        // `benefitTitle` is the headline itself, and wrong here, where it would seed the
        // category label into the field meant to replace it.
        (isCustomHubCategory(normalizedCategory)
          ? ""
          : getDefaultIntroHeadline()),
      shortDescription:
        existingBenefit?.shortDescription ||
        getDefaultIntroMessage(normalizedCategory),
      landingCardImage: existingBenefit?.landingCardImage
        ? ({
            url: existingBenefit.landingCardImage,
            fileName: "landing-card.png",
            fileSize: 0,
            width: 0,
            height: 0,
            hasTransparency: false,
            warnings: [],
          } as CompanyLogoData)
        : null,
      landingCardBody:
        existingBenefit?.landingCardBody ||
        getDefaultLandingCardBody(normalizedCategory),
      planVideo: existingBenefit?.planVideo || undefined,
      planVideoFileName: existingBenefit?.planVideoFileName || undefined,
      // The category's own no-video image (or none) — so switching categories
      // never carries another benefit's default image over.
      planVideoFallbackImage:
        existingBenefit?.planVideoFallbackImage || undefined,
      planVideoRemoved: false,
      // Section 8's key contact card style, from this category's own row — and
      // narrowed on the way in, so a value from another release still renders the
      // neutral card rather than nothing.
      keyContactCardStyle: normalizeKeyContactCardStyle(
        existingBenefit?.keyContactCardStyle,
      ),
      // Provider / recordkeeper comes from THIS category's own Benefit row (or is
      // cleared), so switching categories never carries another provider over.
      providerContact: existingBenefit?.providerContact ?? null,
      // Remember the org logo this draft was built from so a later change in Settings
      // is detected here instead of only on a fresh mount.
      orgLogoSnapshot: userLogo ?? currentStepData.orgLogoSnapshot,
      companyLogo: nextLogo
        ? ({
            url: nextLogo,
            fileName: "logo.png",
            fileSize: 0,
            width: 0,
            height: 0,
            hasTransparency: false,
            warnings: [],
          } as CompanyLogoData)
        : null,
      brandImages: {
        header:
          existingBenefit?.backgroundImage ||
          existingBenefit?.image ||
          userHeader
            ? ({
                url:
                  existingBenefit?.backgroundImage ||
                  existingBenefit?.image ||
                  userHeader,
                fileName: "background.png",
                fileSize: 0,
                width: 0,
                height: 0,
                recommendedSize: "1920 px—1080 px",
                status: "ok" as const,
                warnings: [],
              } as BrandImageData)
            : null,
        thumbnail: null,
        secondaryBanner: null,
        favicon: null,
      },
      helpCards: existingBenefit?.helpCards || undefined,
      // 3 or 4 cards per row; absent means the default of 3.
      helpCardColumns: existingBenefit?.helpCardColumns ?? undefined,
      insurancePlanId: existingBenefit?.insurancePlanId || "",
      insuranceLoginUrl: existingBenefit?.insuranceLoginUrl || "",
      insuranceBackgroundImage: existingBenefit?.insuranceBackgroundImage || "",
      insuranceContainerBlockOpacity:
        existingBenefit?.insuranceContainerBlockOpacity ?? 0.8,
      journeyHeader: existingBenefit?.journeyHeader || "",
      journeySubtitle: existingBenefit?.journeySubtitle || "",
      journeyBodyText: existingBenefit?.journeyBodyText || "",
      signatureMode: existingBenefit?.signatureMode || "user",
      customClosing: existingBenefit?.customClosing || "",
      customSignatureName: existingBenefit?.customSignatureName || "",
      customSignatureCompany: existingBenefit?.customSignatureCompany || "",
      customClosingBold: existingBenefit?.customClosingBold ?? true,
      customClosingItalic: existingBenefit?.customClosingItalic ?? false,
      customSignatureNameBold:
        existingBenefit?.customSignatureNameBold ?? false,
      customSignatureNameItalic:
        existingBenefit?.customSignatureNameItalic ?? false,
      customSignatureCompanyBold:
        existingBenefit?.customSignatureCompanyBold ?? false,
      customSignatureCompanyItalic:
        existingBenefit?.customSignatureCompanyItalic ?? true,
      heroBackgroundOpacity: existingBenefit?.heroBackgroundOpacity ?? 1.0,
      heroContainerBlockOpacity:
        existingBenefit?.heroContainerBlockOpacity ?? 0.67,
      heroContainerInverted: existingBenefit?.heroContainerInverted ?? false,
      heroBackgroundInverted: existingBenefit?.heroBackgroundInverted ?? false,
      heroUseGradient: existingBenefit?.heroUseGradient ?? false,
    };

    // Always prefill contact when category changes to ensure correct primary contact is selected
    if (selectedPlanContacts.length > 0) {
      newData = prefillContact(benefitCategory, selectedPlanContacts, newData);
    }
    saveStepData(1, newData);

    // Auto-scroll and auto-open first section
    setActiveAccordions(["branding"]);
    setTimeout(() => {
      accordionRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }, 100);
  };

  const handleContinue = (nextSection: string) => {
    setActiveAccordions([nextSection]);
  };

  const handleContactChange = (contactId: string) => {
    const contact = selectedPlanContacts.find((c) => c.id === contactId);
    if (contact && currentStepData.selectedPlan) {
      // Update the plan in store to mark this contact as primary for this category
      const curContacts = Array.isArray(
        currentStepData.selectedPlan.keyContacts,
      )
        ? currentStepData.selectedPlan.keyContacts
        : currentStepData.selectedPlan.keyContacts?.contacts || [];

      const updatedContacts = curContacts.map((c: any) => {
        const contactCategories = c.benefitsCategories || [];
        const sharesCategory = (contact.benefitsCategories || []).some(
          (cat: string) => contactCategories.includes(cat),
        );

        if (c.id === contactId) {
          return {
            ...c,
            isPrimary: true,
            isPrimaryOverall: true,
          };
        } else if (sharesCategory) {
          // Unmark primary for physical others in the SAME category
          return {
            ...c,
            isPrimary: false,
            isPrimaryOverall: false,
          };
        }
        return c;
      });

      const updatedPlan = {
        ...currentStepData.selectedPlan,
        keyContacts: Array.isArray(currentStepData.selectedPlan.keyContacts)
          ? updatedContacts
          : {
              ...currentStepData.selectedPlan.keyContacts,
              contacts: updatedContacts,
            },
      };

      const newData = {
        ...currentStepData,
        contactId,
        selectedPlan: updatedPlan,
      };

      // Explicitly set thumbnail if contact has a photo (check multiple fields)
      const photoUrl =
        (contact as any).headshot ||
        (contact as any).avatar ||
        (contact as any).photo ||
        (contact as any).teamImage;
      if (photoUrl) {
        newData.brandImages = {
          ...(newData.brandImages || {
            header: null,
            thumbnail: null,
            secondaryBanner: null,
            favicon: null,
          }),
          thumbnail: {
            url: photoUrl,
            fileName: "contact-photo.png",
            fileSize: 0,
            width: 0,
            height: 0,
            recommendedSize: "900 px—900 px",
            status: "ok" as const,
            warnings: [],
          },
        };
      }

      const finalData = prefillFromContact(
        contact,
        currentStepData.benefitCategory,
        newData,
      );
      saveStepData(1, finalData);
      setSelectedPlanContacts(updatedContacts);
    } else if (contact) {
      // Fallback for missing selectedPlan (shouldn't happen)
      const newData = { ...currentStepData, contactId };
      const finalData = prefillFromContact(
        contact,
        currentStepData.benefitCategory,
        newData,
      );
      saveStepData(1, finalData);
    }
  };

  /**
   * Merge a locally edited benefit-scoped field into the two derived sources the
   * wizard reads back later:
   *
   * 1. `benefitLogoEditedCategories` — marks the logo of THIS category as locally
   *    authoritative, so the Benefit-row pre-fill effect (see "Load persisted
   *    Benefit Logo (partnerLogo)..." above) stops re-deriving `companyLogo` from
   *    the persisted row / the advisor's profile logo. That effect also nulls the
   *    logo outright for a category with no Benefit row yet, so without this the
   *    preview kept showing the previous logo until the category was re-entered.
   * 2. `categoryBenefitByApi` — the read-once Benefit-table snapshot that
   *    `handleCategoryChange` rebuilds every benefit-scoped field from. It is
   *    fetched once per plan and never invalidated after a save, so leaving the
   *    category and coming back re-read the pre-save logo.
   *
   * Only EXISTING snapshot rows are touched: inventing a row here would flip
   * `getCategoryStatus().exists` and the Completeness badges for a category that
   * has no Benefit record yet.
   */
  const withLocalBenefitEdit = (
    patch: Partial<BenefitsStep1Data>,
  ): Partial<BenefitsStep1Data> => {
    const cat = currentStepData.benefitCategory || "";
    const apiCat = normalizeApiCategory(
      cat === "Custom" ? "Company / Plan Sponsor" : cat,
    );
    const touchesLogo = "companyLogo" in patch;
    const logoCats = currentStepData.benefitLogoEditedCategories ?? [];
    const benefitLogoEditedCategories =
      touchesLogo && cat.length > 0 && !logoCats.includes(cat)
        ? [...logoCats, cat]
        : logoCats;

    const rowPatch: Record<string, unknown> = {};
    if (touchesLogo) {
      rowPatch.partnerLogo = patch.companyLogo?.url ?? null;
    }
    if ("brandImages" in patch) {
      rowPatch.backgroundImage = patch.brandImages?.header?.url ?? null;
    }

    const existingRow = apiCat
      ? currentStepData.categoryBenefitByApi?.[apiCat]
      : undefined;
    const categoryBenefitByApi =
      existingRow && Object.keys(rowPatch).length > 0
        ? {
            ...currentStepData.categoryBenefitByApi,
            [apiCat]: { ...existingRow, ...rowPatch },
          }
        : currentStepData.categoryBenefitByApi;

    return { ...patch, benefitLogoEditedCategories, categoryBenefitByApi };
  };

  const handleLogoChange = async (imageData: BrandImageData) => {
    // Upload before storing so the draft autosave and final save never carry a
    // multi-MB base64 logo — the same 413 protection Create Plan Step 1 uses.
    const uploaded = await uploadBenefitBrandImage(imageData, {
      clientId: currentStepData.planId,
      fileName: imageData.fileName || "benefit-logo.png",
      slot: "logo",
    });
    saveStepData(1, {
      ...currentStepData,
      ...withLocalBenefitEdit({
        companyLogo: convertBrandImageToLogo(uploaded),
      }),
    });
  };

  // Updates the plan's brandImages (header/hero) from the shared BrandImagesSection
  // (matching the new-client wizard Step 1 "Hero Banner Image" slot: crop + set image).
  const handleBrandImagesChange = async (brandImages: BrandImagesData) => {
    const clientId = currentStepData.planId;
    const slots: { key: keyof BrandImagesData; slot: BrandingSlot }[] = [
      { key: "header", slot: "background" },
      { key: "thumbnail", slot: "thumbnail" },
      { key: "secondaryBanner", slot: "secondaryBanner" },
      { key: "favicon", slot: "favicon" },
      { key: "employeeResourcesHero", slot: "employeeResourcesHero" },
    ];
    const next: BrandImagesData = { ...brandImages };
    for (const { key, slot } of slots) {
      const image = next[key];
      if (!image) continue;
      (next as any)[key] = await uploadBenefitBrandImage(image, {
        clientId,
        fileName: image.fileName || `${String(key)}.png`,
        slot,
      });
    }
    saveStepData(1, {
      ...currentStepData,
      ...withLocalBenefitEdit({
        brandImages: {
          ...next,
          header: next.header ?? null,
        },
      }),
    });
  };

  const handleThumbnailChange = async (brandImage: BrandImageData | null) => {
    const uploaded = brandImage
      ? await uploadBenefitBrandImage(brandImage, {
          clientId: currentStepData.planId,
          fileName: brandImage.fileName || "contact-photo.png",
          slot: "thumbnail",
        })
      : null;
    const thumbnail = uploaded
      ? {
          ...uploaded,
          status: "ok" as const,
          warnings: [],
        }
      : null;

    const updatedStepData = {
      ...currentStepData,
      brandImages: {
        ...currentStepData.brandImages,
        thumbnail,
      },
    };

    // Also update the headshot ON THE CONTACT ITSELF in selectedPlan
    if (currentStepData.contactId && currentStepData.selectedPlan) {
      const curContacts = Array.isArray(
        currentStepData.selectedPlan.keyContacts,
      )
        ? currentStepData.selectedPlan.keyContacts
        : currentStepData.selectedPlan.keyContacts?.contacts || [];

      const updatedContacts = curContacts.map((c: any) =>
        c.id === currentStepData.contactId
          ? {
              ...c,
              headshot: uploaded?.url,
              // Ensure this contact is primary for this category
              isPrimary: true,
              isPrimaryOverall: true,
            }
          : c,
      );

      updatedStepData.selectedPlan = {
        ...currentStepData.selectedPlan,
        keyContacts: Array.isArray(currentStepData.selectedPlan.keyContacts)
          ? updatedContacts
          : {
              ...currentStepData.selectedPlan.keyContacts,
              contacts: updatedContacts,
            },
      };

      // Sync local state too
      setSelectedPlanContacts(updatedContacts);
    }

    saveStepData(1, updatedStepData);
  };

  if (loading) {
    return (
      <div className="space-y-6 w-full mx-auto pb-20">
        <div className="border border-gray-200 shadow-sm bg-card dark:bg-gray-800 dark:border-gray-700 rounded-xl p-6">
          <div className="space-y-3">
            <Skeleton className="h-5 w-72" />
            <Skeleton className="h-4 w-56" />
          </div>
        </div>
      </div>
    );
  }

  // Per-category defaults for the Landing Page Card's image picker, mirroring
  // the gallery the Branding section offers for the same benefit category.
  const landingGalleryKey = toCategoryGalleryKey(
    currentStepData.benefitCategory,
  );
  const landingGalleryImages = landingGalleryKey
    ? BENEFIT_CATEGORY_GALLERY[landingGalleryKey] || undefined
    : undefined;

  // The card falls back to the category default when the field is empty, so the
  // character counter reflects the copy the card will actually render — not the
  // empty draft.
  const landingCardBodyEffective =
    (currentStepData.landingCardBody || "").trim() ||
    getDefaultLandingCardBody(currentStepData.benefitCategory);

  // The Landing Page Card is REQUIRED: the advisor must pick/upload the card
  // image and confirm the body copy. The default copy above is only a hint, not
  // a substitute for an explicit value.
  const landingCardComplete = Boolean(
    (currentStepData.landingCardImage?.url || "").trim() &&
      (currentStepData.landingCardBody || "").trim(),
  );

  /**
   * Hand a picked default photo to the cropper at its ORIGINAL resolution.
   * Nothing is applied here: the advisor frames the card's 3:2 crop first, and
   * `handleLandingCropSave` persists the result.
   */
  const handleLandingDefaultSelect = async (url: string) => {
    let dataUrl = url;
    let width = 0;
    let height = 0;
    try {
      const exported = await exportFullResolutionImage(url);
      dataUrl = exported.dataUrl;
      width = exported.width;
      height = exported.height;
    } catch (error) {
      console.error("Failed to load default landing card image:", error);
    }

    const warnings: string[] = [];
    if (
      width > 0 &&
      height > 0 &&
      (width < LANDING_CARD_IMAGE_WIDTH || height < LANDING_CARD_IMAGE_HEIGHT)
    ) {
      warnings.push(
        `Below recommended size (${LANDING_CARD_IMAGE_WIDTH}×${LANDING_CARD_IMAGE_HEIGHT}). May appear blurry.`,
      );
    }

    setLandingPendingImage({
      url: dataUrl,
      originalUrl: dataUrl,
      fileName: "landing-card.jpg",
      fileSize: 0,
      width,
      height,
      recommendedSize: `${LANDING_CARD_IMAGE_WIDTH}×${LANDING_CARD_IMAGE_HEIGHT}`,
      status: warnings.length > 0 ? "warning" : "ok",
      warnings,
    });
    setLandingGalleryOpen(false);
  };

  /** Persist the card image the cropper exported. */
  const handleLandingCropSave = async (
    croppedUrl: string,
    fileName: string,
  ) => {
    const savedUrl =
      (await uploadBenefitDataUrl({
        value: croppedUrl,
        clientId: currentStepData.planId,
        fileName: fileName || "benefit-landing-card.png",
        slot: "background",
      })) || croppedUrl;
    saveStepData(1, {
      ...currentStepData,
      landingCardImage: {
        url: savedUrl,
        fileName,
        fileSize: 0,
        width: LANDING_CARD_IMAGE_WIDTH,
        height: LANDING_CARD_IMAGE_HEIGHT,
        hasTransparency: false,
        warnings: [],
      } as CompanyLogoData,
    });
    setLandingPendingImage(null);
  };

  /** Upload a card image uploaded/replaced through the image control. */
  const handleLandingCardImageChange = async (image: BrandImageData) => {
    const uploaded = await uploadBenefitBrandImage(image, {
      clientId: currentStepData.planId,
      fileName: image.fileName || "benefit-landing-card.png",
      slot: "background",
    });
    saveStepData(1, {
      ...currentStepData,
      landingCardImage: convertBrandImageToLogo(uploaded),
    });
  };

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500 w-full mx-auto pb-20">
      {/* 1. Plan & Benefit Selection */}
      {!isEditMode && (
        <Card className="border border-gray-200 shadow-sm bg-card dark:bg-gray-800 dark:border-gray-700">
          <CardHeader className="pb-4">
            <div className="flex items-center justify-between gap-4">
              {/* Banner — the plan + category are chosen on Browse Benefits and
                arrive via `?planId&category`, so the wizard states the target
                instead of offering plan/category pickers. */}
              <div className="min-w-0">
                <CardTitle className="text-lg text-gray-900 font-bold dark:text-gray-100 truncate">
                  {resolvedPlanId
                    ? `Creating a new benefit for ${benefitBannerTarget}`
                    : "No plan selected"}
                </CardTitle>
                <CardDescription className="text-sm text-gray-600 text-muted-foreground">
                  {resolvedPlanId
                    ? "The plan and benefit category come from the Benefits page — continue below to configure this benefit."
                    : "Open Browse Benefits and use Add on a plan row to create a benefit for it."}
                </CardDescription>
              </div>
              {resolvedPlanId ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const plan = plans.find(
                      (p: any) => p.id === resolvedPlanId,
                    );
                    const slug = (plan as any)?.slug;
                    const resolvedSlug = slug || resolvedPlanId;
                    // Create Benefits: the plan root, with the Comments rail.
                    const url = withCommentsRail(
                      getBenefitsHubOpenPortalUrl(resolvedSlug),
                    );
                    window.open(url, "_blank");
                  }}
                  className="gap-1.5 shrink-0 bg-accent-blue text-white hover:bg-accent-blue/90"
                >
                  <ExternalLink className="h-4 w-4" />
                  Open Portal
                </Button>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => router.push("/benefits")}
                  className="gap-1.5 shrink-0"
                >
                  Choose a plan
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-5">
            {/* Benefit Category Cards */}
            {resolvedPlanId && (
              <div
                className={cn(
                  "space-y-3 animate-in fade-in duration-300 rounded-xl",
                  isFieldInvalid("benefitCategory") &&
                    "ring-2 ring-red-500 ring-offset-2 ring-offset-background",
                )}
                data-field="benefitCategory"
              >
                {/* Hidden when the category is pinned by the deep link — the Browse
                  Benefits per-row "+ Add" passes `?planId&category`, so re-picking
                  it here would be redundant. Entry points that arrive with only a
                  plan keep the picker so a category can still be chosen. */}
                {!hideCategoryPicker && (
                  <>
                    <Label className="text-sm font-semibold text-gray-700 dark:text-gray-100">
                      Benefit Category <span className="text-red-500">*</span>
                    </Label>

                    {planLoading ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        {[1, 2, 3, 4].map((i) => (
                          <div
                            key={i}
                            className="flex flex-col items-center gap-2 p-4 rounded-xl border-2 border-gray-200 dark:border-gray-600"
                          >
                            <Skeleton className="size-12 rounded-full" />
                            <Skeleton className="h-4 w-20" />
                            <Skeleton className="h-4 w-16 rounded-full" />
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        {CATEGORY_CARDS.map((cat) => {
                          const status = getCategoryStatus(cat.id);
                          const exists = !!status?.exists;
                          const complete = !!status?.isComplete;
                          const state: BenefitCategoryCardState = !exists
                            ? "not-created"
                            : complete
                            ? status!.isEnabled
                              ? "published"
                              : "hidden"
                            : "draft";
                          // "Custom" is stored (and deep-linked) as "Company / Plan Sponsor".
                          const dbCategory =
                            cat.id === "Custom"
                              ? "Company / Plan Sponsor"
                              : cat.id;

                          const editAction = () => openEditBenefit(dbCategory);
                          const wizardAction = () =>
                            handleCategoryChange(cat.id);

                          return (
                            <BenefitCategoryCard
                              key={cat.id}
                              label={cat.label}
                              icon={cat.icon}
                              state={state}
                              isSelected={isCategoryActive(cat.id)}
                              missingCount={status?.missing?.length ?? 0}
                              missingSections={
                                status?.pendingSectionLabels ?? []
                              }
                              logo={status?.logo ?? null}
                              primary={
                                !exists
                                  ? {
                                      label: "Create benefit",
                                      icon: "create",
                                      onClick: wizardAction,
                                    }
                                  : complete
                                  ? {
                                      label: "Edit benefit",
                                      icon: "edit",
                                      onClick: editAction,
                                    }
                                  : {
                                      label: "Finish setup",
                                      icon: "sparkles",
                                      onClick: wizardAction,
                                    }
                              }
                              secondary={
                                !exists
                                  ? undefined
                                  : complete
                                  ? {
                                      label: "Overwrite in wizard",
                                      onClick: () =>
                                        setOverwritePrompt({
                                          categoryId: cat.id,
                                          label: cat.label,
                                        }),
                                    }
                                  : {
                                      label: "Edit",
                                      icon: "edit",
                                      onClick: editAction,
                                    }
                              }
                            />
                          );
                        })}
                      </div>
                    )}
                  </>
                )}

                {/* Custom Category Title Input — the store keeps Custom as
                  "Company / Plan Sponsor", so accept both keys here. */}
                {(currentStepData.benefitCategory === "Custom" ||
                  currentStepData.benefitCategory ===
                    "Company / Plan Sponsor") && (
                  <div className="space-y-2 pt-2 animate-in slide-in-from-top-2 duration-300">
                    <Label className="text-sm font-semibold text-gray-700 dark:text-gray-100">
                      Custom Category Name{" "}
                      <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      value={getCustomCategoryNameValue()}
                      onChange={(e) => {
                        // Lift the mask for this plan + category: from now on the field shows
                        // exactly what the advisor typed. Without this the mask would fight
                        // the input — typing "custom" is itself a masked value, so the field
                        // would visibly erase the advisor's own text.
                        customTitleEditedKeysRef.current.add(
                          customTitleEditKey(),
                        );
                        saveStepData(1, {
                          ...currentStepData,
                          benefitTitle: e.target.value,
                        });
                      }}
                      data-field="benefitTitle"
                      destructive={isFieldInvalid("benefitTitle")}
                      placeholder="e.g. Disability Insurance, Wellness Program, HSA..."
                      // `Benefit.title` is the same column the Messaging Intro Headline caps at 35,
                      // so the Custom hub's name carries the identical limit.
                      maxLength={BENEFIT_TITLE_MAX_LENGTH}
                      className={cn(
                        "bg-white border-gray-200 focus-visible:ring-[#23919C] h-10 dark:bg-gray-700 dark:border-gray-600",
                        isFieldInvalid("benefitTitle") &&
                          "border-red-500 dark:border-red-500",
                      )}
                    />
                    <div className="flex justify-end">
                      <span
                        className={cn(
                          "text-[10px] font-bold",
                          getCustomCategoryNameValue().length >=
                            BENEFIT_TITLE_MAX_LENGTH
                            ? "text-red-500"
                            : getCustomCategoryNameValue().length < 10
                            ? "text-amber-500"
                            : "text-green-500",
                        )}
                      >
                        {getCustomCategoryNameValue().length} /{" "}
                        {BENEFIT_TITLE_MAX_LENGTH} characters
                      </span>
                    </div>
                  </div>
                )}

                {/* Portal Visibility moved to the Browse Benefits page (/benefits). */}
              </div>
            )}
          </CardContent>
        </Card>
      )}
      {resolvedPlanId && currentStepData.benefitCategory && (
        <div
          ref={accordionRef}
          className="space-y-6 animate-in fade-in slide-in-from-top-4 duration-500"
        >
          <Accordion
            type="multiple"
            value={activeAccordions}
            onValueChange={setActiveAccordions}
            className="space-y-4"
          >
            {/* 1. Branding Section */}
            {showSection("branding") && (
              <AccordionItem
                value="branding"
                className="border-none shadow-md overflow-hidden bg-card rounded-xl"
              >
                <AccordionTrigger className="px-6 py-4 hover:no-underline hover:bg-gray-50/50 group border-b bg-gray-50/30 dark:hover:bg-gray-700/40 dark:bg-gray-800 dark:border-gray-700">
                  <div className="flex items-center justify-between w-full pr-4 text-left">
                    <div className="flex items-center gap-3">
                      <div className="p-2 rounded-lg transition-colors bg-teal-50 text-accent-blue dark:bg-teal-900/30 dark:text-teal-400">
                        <ImageIcon className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-lg font-bold text-foreground group-hover:text-[#23919C]">
                          Branding
                        </h3>
                        <p className="text-xs text-muted-foreground font-normal">
                          Provider logos and portal header assets
                        </p>
                      </div>
                    </div>
                    {currentCompleteness?.sections.branding ? (
                      <Badge className="bg-green-100 text-green-700 hover:bg-green-100 border-none px-3 font-bold dark:bg-green-900/40 dark:text-green-400">
                        COMPLETED
                      </Badge>
                    ) : (
                      <Badge
                        variant="outline"
                        className="text-amber-600 border-amber-200 bg-amber-50 font-bold dark:text-amber-400 dark:border-amber-700 dark:bg-amber-900/30"
                      >
                        INCOMPLETE
                      </Badge>
                    )}
                  </div>
                </AccordionTrigger>
                <AccordionContent className="p-6 space-y-8">
                  <div className="flex flex-col gap-8">
                    {/* Benefit Logo — wrapped in its own Card so it gets the same
                      card background/panel as the Brand Images section below. */}
                    <Card
                      className={cn(
                        "dark:bg-gray-800",
                        isFieldInvalid("companyLogo") && "ring-2 ring-red-500",
                      )}
                      data-field="companyLogo"
                    >
                      <CardContent className="pt-4">
                        <BrandImageUpload
                          slotKey="companyLogo"
                          slot={{
                            title: "Benefit Logo",
                            description:
                              "Upload a logo for this specific benefit provider.",
                            recommendedSize: "900 px—900 px",
                            accept: ".svg,.png,.jpg,.jpeg",
                            required: true,
                            previewAspectRatio: 1,
                            previewLabel: "Logo preview",
                            defaultPhoteButton: false,
                          }}
                          currentImage={convertLogoToBrandImage(
                            currentStepData.companyLogo || null,
                          )}
                          onImageChange={handleLogoChange}
                          onImageRemove={() =>
                            saveStepData(1, {
                              ...currentStepData,
                              ...withLocalBenefitEdit({ companyLogo: null }),
                            })
                          }
                          hideButtons={true}
                          useUniversalModal={true}
                          universalModalType="normalizer"
                          // Benefit / provider logo — opt in explicitly.
                          universalModalAllowBackgroundRemoval={true}
                          universalModalNormalizeLogoForHeader={true}
                          universalModalCustomConfig={{
                            modalTitle: "Benefit Logo",
                            modalDescription:
                              "Upload a logo for this specific benefit provider.",
                          }}
                          maxFileSize={10}
                        />
                      </CardContent>
                    </Card>
                    <div className="space-y-4">
                      {/* Shared BrandImagesSection — the same component the
                        new-client wizard Step 1 uses for its "Hero Banner Image"
                        slot, so this hero field gets the identical crop + set
                        image behavior (SimpleImageEditorModal crop, default-photo
                        gallery, auto-crop on select). */}
                      <BrandImagesSection
                        brandImages={
                          currentStepData.brandImages || {
                            header: null,
                            thumbnail: null,
                            secondaryBanner: null,
                            favicon: null,
                          }
                        }
                        onBrandImagesChange={handleBrandImagesChange}
                        visibleSlots={["header"]}
                        errorFields={[]}
                        // Show default photos that match the selected benefit
                        // category (Retirement / Group Health / Group Life /
                        // Custom→Wellness) via the gallery metadata.
                        galleryImages={categoryGalleryImages}
                      />
                    </div>
                  </div>

                  {!isEditMode && (
                    <div className="flex justify-end pt-4 border-t border-gray-100 dark:border-gray-700">
                      <Button
                        onClick={() => handleContinue("messaging")}
                        className="bg-[#23919C] hover:bg-[#1b727a] text-white font-bold h-11 px-8 rounded-xl shadow-lg shadow-[#23919C]/20 transition-all duration-300"
                      >
                        CONTINUE TO MESSAGING
                      </Button>
                    </div>
                  )}
                </AccordionContent>
              </AccordionItem>
            )}

            {/* 2. Messaging Section */}
            {showSection("messaging") && (
              <AccordionItem
                value="messaging"
                className="border-none shadow-md overflow-hidden bg-card rounded-xl"
              >
                <AccordionTrigger className="px-6 py-4 hover:no-underline hover:bg-gray-50/50 group border-b bg-gray-50/30 dark:hover:bg-gray-700/40 dark:bg-gray-800 dark:border-gray-700">
                  <div className="flex items-center justify-between w-full pr-4 text-left">
                    <div className="flex items-center gap-3">
                      <div className="p-2 rounded-lg transition-colors bg-teal-50 text-accent-blue dark:bg-teal-900/30 dark:text-teal-400">
                        <Layout className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-lg font-bold text-foreground group-hover:text-[#23919C]">
                          Messaging
                        </h3>
                        <p className="text-xs text-muted-foreground font-normal">
                          Custom title and benefit description
                        </p>
                      </div>
                    </div>
                    {currentCompleteness?.sections.messaging ? (
                      <Badge className="bg-green-100 text-green-700 hover:bg-green-100 border-none px-3 font-bold dark:bg-green-900/40 dark:text-green-400">
                        COMPLETED
                      </Badge>
                    ) : (
                      <Badge
                        variant="outline"
                        className="text-amber-600 border-amber-200 bg-amber-50 font-bold dark:text-amber-400 dark:border-amber-700 dark:bg-amber-900/30"
                      >
                        INCOMPLETE
                      </Badge>
                    )}
                  </div>
                </AccordionTrigger>
                <AccordionContent className="p-6 space-y-6">
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <Label className="text-sm font-bold text-gray-700 dark:text-gray-100">
                        Intro Headline <span className="text-red-500">*</span>
                      </Label>
                      <Input
                        value={currentStepData.benefitTitle}
                        onChange={(e) =>
                          saveStepData(1, {
                            ...currentStepData,
                            benefitTitle: e.target.value,
                          })
                        }
                        data-field="benefitTitle"
                        destructive={isFieldInvalid("benefitTitle")}
                        placeholder={`e.g., 401(k) Retirement Plan`}
                        className={cn(
                          "h-11 border-gray-200 dark:border-gray-600",
                          isFieldInvalid("benefitTitle") &&
                            "border-red-500 dark:border-red-500",
                        )}
                        maxLength={35}
                      />
                      <div className="flex justify-between items-center">
                        <p className="text-[10px] text-gray-400 italic">
                          This title will override the default &ldquo;
                          {currentStepData.benefitCategory}&rdquo; label in the
                          portal.
                        </p>
                        <span
                          className={cn(
                            "text-[10px] font-bold",
                            (currentStepData.benefitTitle?.length || 0) >= 33
                              ? "text-red-500"
                              : (currentStepData.benefitTitle?.length || 0) < 10
                              ? "text-amber-500"
                              : "text-green-500",
                          )}
                        >
                          {currentStepData.benefitTitle?.length || 0} / 35
                          characters
                        </span>
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label className="text-sm font-bold text-gray-700 dark:text-gray-100">
                        Intro Message <span className="text-red-500">*</span>
                      </Label>
                      <Textarea
                        value={currentStepData.shortDescription || ""}
                        onChange={(e) =>
                          saveStepData(1, {
                            ...currentStepData,
                            shortDescription: e.target.value,
                          })
                        }
                        data-field="shortDescription"
                        destructive={isFieldInvalid("shortDescription")}
                        placeholder="Provide a high-level overview of this benefit for employees..."
                        className={cn(
                          "min-h-[120px] border-gray-200 dark:border-gray-600 resize-none",
                          isFieldInvalid("shortDescription") &&
                            "border-red-500 dark:border-red-500",
                        )}
                        maxLength={450}
                      />
                      <div className="flex justify-between items-center">
                        <p className="text-[10px] text-gray-400">
                          Briefly explain what this benefit is and why it
                          matters.
                        </p>
                        <span
                          className={cn(
                            "text-[10px] font-bold",
                            (currentStepData.shortDescription?.length || 0) >=
                              440
                              ? "text-red-500"
                              : (currentStepData.shortDescription?.length ||
                                  0) < 100
                              ? "text-amber-500"
                              : "text-green-500",
                          )}
                        >
                          {currentStepData.shortDescription?.length || 0} / 450
                          characters
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Closing & Signature */}
                  <div className="space-y-4 pt-4 border-t border-gray-100 dark:border-gray-700">
                    <div className="space-y-2">
                      <Label className="text-sm font-bold text-gray-700 dark:text-gray-100">
                        Closing & Signature
                      </Label>
                      <RadioGroup
                        value={currentStepData.signatureMode || "user"}
                        onValueChange={(v) =>
                          saveStepData(1, {
                            ...currentStepData,
                            signatureMode: v as "user" | "custom",
                          })
                        }
                        className="space-y-2"
                      >
                        <div className="flex items-center space-x-2">
                          <RadioGroupItem value="user" id="sig-user" />
                          <Label
                            htmlFor="sig-user"
                            className="text-sm font-normal cursor-pointer"
                          >
                            Use Contact&rsquo;s Name & Title
                          </Label>
                        </div>
                        <div className="flex items-center space-x-2">
                          <RadioGroupItem value="custom" id="sig-custom" />
                          <Label
                            htmlFor="sig-custom"
                            className="text-sm font-normal cursor-pointer"
                          >
                            Custom Signature
                          </Label>
                        </div>
                      </RadioGroup>
                    </div>

                    {(currentStepData.signatureMode || "user") === "custom" && (
                      <div className="space-y-3 pl-6 animate-in slide-in-from-top-2 duration-200">
                        <div className="space-y-1.5">
                          <Label className="text-xs font-semibold text-gray-600 dark:text-gray-400">
                            Closing Text
                          </Label>
                          <Input
                            value={currentStepData.customClosing || ""}
                            onChange={(e) =>
                              saveStepData(1, {
                                ...currentStepData,
                                customClosing: e.target.value,
                              })
                            }
                            placeholder='e.g. "We hope to inspire you to save!"'
                            className="h-9 border-gray-200 dark:border-gray-600 text-sm"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-xs font-semibold text-gray-600 dark:text-gray-400">
                            Signature Name & Title
                          </Label>
                          <Input
                            value={currentStepData.customSignatureName || ""}
                            onChange={(e) =>
                              saveStepData(1, {
                                ...currentStepData,
                                customSignatureName: e.target.value,
                              })
                            }
                            placeholder='e.g. "Ty G. Rogers Managing Partner"'
                            className="h-9 border-gray-200 dark:border-gray-600 text-sm"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-xs font-semibold text-gray-600 dark:text-gray-400">
                            Company Name
                          </Label>
                          <Input
                            value={currentStepData.customSignatureCompany || ""}
                            onChange={(e) =>
                              saveStepData(1, {
                                ...currentStepData,
                                customSignatureCompany: e.target.value,
                              })
                            }
                            placeholder='e.g. "Waypoint Financial Advisors"'
                            className="h-9 border-gray-200 dark:border-gray-600 text-sm"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {!isEditMode && (
                    <div className="flex justify-end pt-4 border-t border-gray-100 dark:border-gray-700">
                      <Button
                        onClick={() => handleContinue("contacts")}
                        className="bg-[#23919C] hover:bg-[#1b727a] text-white font-bold h-11 px-8 rounded-xl shadow-lg shadow-[#23919C]/20 transition-all duration-300"
                      >
                        CONTINUE TO KEY CONTACTS
                      </Button>
                    </div>
                  )}
                </AccordionContent>
              </AccordionItem>
            )}

            {/* 3. Your Benefits at a Glance Card — the image and body copy shown on
                the portal's "Your Benefits at a Glance" cards. Independent of the
                hub's key-contact portrait and Intro Message; when left empty it
                falls back to the category's stock card image and copy. */}
            {showSection("landing-card") && (
              <AccordionItem
                value="landing-card"
                className="border-none shadow-md overflow-hidden bg-card rounded-xl"
              >
                <AccordionTrigger className="px-6 py-4 hover:no-underline hover:bg-gray-50/50 group border-b bg-gray-50/30 dark:hover:bg-gray-700/40 dark:bg-gray-800 dark:border-gray-700">
                  <div className="flex items-center justify-between w-full pr-4 text-left">
                    <div className="flex items-center gap-3">
                      <div className="p-2 rounded-lg transition-colors bg-teal-50 text-accent-blue dark:bg-teal-900/30 dark:text-teal-400">
                        {/* A card/gallery glyph, distinct from Messaging's layout icon. */}
                        <GalleryHorizontalEnd className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-lg font-bold text-foreground group-hover:text-[#23919C]">
                          Your Benefits at a Glance Card
                        </h3>
                        <p className="text-xs text-muted-foreground font-normal">
                          {
                            'Image and text on the "Your Benefits at a Glance" card on the Portal Landing Page'
                          }
                        </p>
                      </div>
                    </div>
                    {landingCardComplete ? (
                      <Badge className="bg-green-100 text-green-700 hover:bg-green-100 border-none px-3 font-bold dark:bg-green-900/40 dark:text-green-400">
                        COMPLETED
                      </Badge>
                    ) : (
                      <Badge
                        variant="outline"
                        className="text-amber-600 border-amber-200 bg-amber-50 font-bold dark:text-amber-400 dark:border-amber-700 dark:bg-amber-900/30"
                      >
                        INCOMPLETE
                      </Badge>
                    )}
                  </div>
                </AccordionTrigger>
                <AccordionContent className="p-6 space-y-6">
                  <div
                    className={cn(
                      "space-y-4 rounded-xl transition-all duration-300",
                      isFieldInvalid("landingCardImage") &&
                        "ring-2 ring-red-500 ring-offset-2 ring-offset-background p-2 -m-2",
                    )}
                    data-field="landingCardImage"
                  >
                    {/* One heading for the slot: the upload card already renders
                        its own title and description, so a second Label above it
                        only repeated the same instruction. */}
                    <BrandImageUpload
                      slotKey="landingCardImage"
                      slot={{
                        title: "Card Image",
                        description:
                          "Required. Landscape image shown at the top of the Benefits at a Glance card.",
                        recommendedSize: `${LANDING_CARD_IMAGE_WIDTH}×${LANDING_CARD_IMAGE_HEIGHT} px`,
                        accept: ".png,.jpg,.jpeg,.webp",
                        required: true,
                        previewAspectRatio: 1.5,
                        previewLabel: "Card preview",
                        defaultPhoteButton: true,
                      }}
                      currentImage={convertLogoToBrandImage(
                        currentStepData.landingCardImage || null,
                      )}
                      onImageChange={(image) =>
                        void handleLandingCardImageChange(image)
                      }
                      onImageRemove={() =>
                        saveStepData(1, {
                          ...currentStepData,
                          landingCardImage: null,
                        })
                      }
                      onDefaultPhotoClick={() => setLandingGalleryOpen(true)}
                      showRequiredMark
                    />
                  </div>

                  <div
                    className={cn(
                      "space-y-2 rounded-xl transition-all duration-300",
                      isFieldInvalid("landingCardBody") &&
                        "ring-2 ring-red-500 ring-offset-2 ring-offset-background p-2 -m-2",
                    )}
                    data-field="landingCardBody"
                  >
                    <Label className="text-sm font-bold text-gray-700 dark:text-gray-100">
                      Body Text <span className="text-red-500">*</span>
                    </Label>
                    <Textarea
                      value={currentStepData.landingCardBody || ""}
                      onChange={(e) =>
                        saveStepData(1, {
                          ...currentStepData,
                          // The card renders at most 75 characters; keep the draft
                          // inside that limit so the counter is always truthful.
                          landingCardBody: e.target.value.slice(0, 75),
                        })
                      }
                      maxLength={75}
                      placeholder={
                        getDefaultLandingCardBody(
                          currentStepData.benefitCategory,
                        ) ||
                        "A short line describing this benefit on the landing page…"
                      }
                      className="min-h-[90px] border-gray-200 dark:border-gray-600 resize-none"
                    />
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-xs text-muted-foreground">
                        Required. The card shows at most 75 characters.
                      </p>
                      <span className="text-[11px] text-muted-foreground tabular-nums">
                        {landingCardBodyEffective.length}/75
                      </span>
                    </div>
                  </div>
                </AccordionContent>
              </AccordionItem>
            )}

            {/* 4. Key Contact Section */}
            {showSection("contacts") && (
              <AccordionItem
                value="contacts"
                className="border-none shadow-md overflow-hidden bg-card rounded-xl"
              >
                <AccordionTrigger className="px-6 py-4 hover:no-underline hover:bg-gray-50/50 group border-b bg-gray-50/30 dark:hover:bg-gray-700/40 dark:bg-gray-800 dark:border-gray-700">
                  <div className="flex items-center justify-between w-full pr-4 text-left">
                    <div className="flex items-center gap-3">
                      <div className="p-2 rounded-lg transition-colors bg-teal-50 text-accent-blue dark:bg-teal-900/30 dark:text-teal-400">
                        <Mail className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-lg font-bold text-foreground group-hover:text-[#23919C]">
                          Key Contact
                        </h3>
                        <p className="text-xs text-muted-foreground font-normal">
                          Assign a primary support contact
                        </p>
                      </div>
                    </div>
                    {currentCompleteness?.sections.contacts ? (
                      <Badge className="bg-green-100 text-green-700 hover:bg-green-100 border-none px-3 font-bold dark:bg-green-900/40 dark:text-green-400">
                        ASSIGNED
                      </Badge>
                    ) : (
                      <Badge
                        variant="outline"
                        className="text-amber-600 border-amber-200 bg-amber-50 font-bold dark:text-amber-400 dark:border-amber-700 dark:bg-amber-900/30"
                      >
                        UNASSIGNED
                      </Badge>
                    )}
                  </div>
                </AccordionTrigger>
                <AccordionContent className="p-6 space-y-6">
                  <div className="space-y-6">
                    <div className="space-y-4" data-field="contactId">
                      <Label className="text-sm font-bold text-gray-700 dark:text-gray-100">
                        Primary Contact <span className="text-red-500">*</span>
                      </Label>
                      <Popover open={searchOpen} onOpenChange={setSearchOpen}>
                        <PopoverTrigger asChild>
                          <Button
                            variant="outline"
                            role="combobox"
                            aria-expanded={searchOpen}
                            className={cn(
                              "w-full justify-between bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-600 h-11 px-3",
                              isFieldInvalid("contactId") &&
                                "border-red-500 dark:border-red-500",
                            )}
                          >
                            <span className="truncate">
                              {activeContact
                                ? activeContact.name ||
                                  `${activeContact.firstName} ${activeContact.lastName}` ||
                                  activeContact.email
                                : "Select a contact..."}
                            </span>
                            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent
                          className="w-[var(--radix-popover-trigger-width)] p-0"
                          align="start"
                        >
                          <div className="flex items-center border-b px-3 h-11">
                            <Search className="mr-2 h-4 w-4 shrink-0 opacity-50" />
                            <input
                              className="flex h-11 w-full rounded-md bg-transparent py-3 text-sm outline-none placeholder:text-muted-foreground"
                              placeholder="Search contacts..."
                              value={searchTerm}
                              onChange={(e) => setSearchTerm(e.target.value)}
                            />
                          </div>
                          <div className="max-h-[300px] overflow-y-auto p-1">
                            {/* +Add New Contact - always first */}
                            <button
                              onClick={() => {
                                handleCreateContact(
                                  currentStepData.benefitCategory as BenefitsCategory,
                                );
                                setSearchOpen(false);
                              }}
                              className="relative flex w-full cursor-pointer select-none items-center rounded-sm px-2 py-2.5 text-sm outline-none hover:bg-accent text-[#23919C] font-bold border-b mb-1"
                            >
                              <Plus className="mr-2 h-4 w-4" />
                              ADD NEW CONTACT
                            </button>
                            {filteredContacts.length === 0 ? (
                              <div className="py-6 text-center text-sm text-muted-foreground">
                                No contacts found.
                              </div>
                            ) : (
                              filteredContacts.map((contact) => (
                                <button
                                  key={contact.id}
                                  onClick={() => {
                                    handleContactChange(contact.id);
                                    setSearchOpen(false);
                                    setSearchTerm("");
                                  }}
                                  className="relative flex w-full cursor-pointer select-none items-center rounded-sm px-2 py-2 text-sm outline-none hover:bg-accent text-left"
                                >
                                  <Check
                                    className={cn(
                                      "mr-2 h-4 w-4",
                                      currentStepData.contactId === contact.id
                                        ? "opacity-100"
                                        : "opacity-0",
                                    )}
                                  />
                                  <div className="flex flex-col">
                                    <span className="font-medium">
                                      {contact.name ||
                                        `${contact.firstName} ${contact.lastName}`}
                                    </span>
                                    {contact.email && (
                                      <span className="text-xs text-muted-foreground">
                                        {contact.email}
                                      </span>
                                    )}
                                  </div>
                                </button>
                              ))
                            )}
                          </div>
                        </PopoverContent>
                      </Popover>
                    </div>
                    {currentStepData.contactId && (
                      <div className="pt-4 border-t border-gray-100 dark:border-gray-700 animate-in fade-in duration-300">
                        <Label className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-3 block">
                          Contact Photo
                        </Label>
                        <BrandImageUpload
                          slotKey="headshot"
                          slot={{
                            title: "Contact Photo",
                            description: "Photo for portal display.",
                            recommendedSize: "900 px—900 px",
                            defaultPhoteButton: true,
                            required: false,
                            accept: ".png,.jpg,.jpeg",
                            previewAspectRatio: 1,
                            previewLabel: "Contact Photo preview",
                          }}
                          currentImage={
                            currentStepData.brandImages?.thumbnail ||
                            convertToBrandImage(
                              (activeContact as any)?.headshot ||
                                (activeContact as any)?.avatar ||
                                (activeContact as any)?.photo ||
                                (activeContact as any)?.teamImage,
                            )
                          }
                          onImageChange={handleThumbnailChange}
                          onImageRemove={() =>
                            saveStepData(1, {
                              ...currentStepData,
                              brandImages: {
                                ...currentStepData.brandImages,
                                thumbnail: null,
                              },
                            })
                          }
                          hideButtons={true}
                          useUniversalModal={true}
                          universalModalType="headshot"
                          // Headshots must never offer background removal. The
                          // `headshot` type already excludes it; this makes the
                          // guarantee explicit at the call site.
                          universalModalAllowBackgroundRemoval={false}
                          universalModalCustomConfig={{
                            modalTitle: "Contact Photo",
                            modalDescription: "Photo for portal display.",
                          }}
                          maxFileSize={5}
                        />
                      </div>
                    )}

                    {/* User's Designations — only for the advisor's primary service categories */}
                    {isCurrentCategoryPrimary &&
                      profileData?.designations &&
                      profileData.designations.length > 0 && (
                        <div className="pt-4 border-t border-gray-100 dark:border-gray-700">
                          <Label className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 block">
                            Your Designations
                          </Label>
                          <div className="flex flex-wrap gap-1.5">
                            {profileData.designations.map(
                              (d: string, i: number) => (
                                <span
                                  key={i}
                                  className="inline-flex items-center gap-1 rounded-full bg-[#23919C]/10 px-2.5 py-1 text-xs font-medium text-[#23919C] dark:bg-[#23919C]/20 dark:text-[#23919C]"
                                >
                                  {designationLabel(d)}
                                </span>
                              ),
                            )}
                          </div>
                        </div>
                      )}
                  </div>

                  {!isEditMode && (
                    <div className="flex justify-end pt-4 border-t border-gray-100 dark:border-gray-700">
                      <Button
                        onClick={() => handleContinue("documents")}
                        className="bg-[#23919C] hover:bg-[#1b727a] text-white font-bold h-11 px-8 rounded-xl shadow-lg shadow-[#23919C]/20 transition-all duration-300"
                      >
                        CONTINUE TO DOCUMENTS
                      </Button>
                    </div>
                  )}
                </AccordionContent>
              </AccordionItem>
            )}

            {/* 4. Documents Section */}
            {showSection("documents") && (
              <AccordionItem
                value="documents"
                className="border-none shadow-md overflow-hidden bg-card rounded-xl"
              >
                <AccordionTrigger className="px-6 py-4 hover:no-underline hover:bg-gray-50/50 group border-b bg-gray-50/30 dark:hover:bg-gray-700/40 dark:bg-gray-800 dark:border-gray-700">
                  <div className="flex items-center justify-between w-full pr-4 text-left">
                    <div className="flex items-center gap-3">
                      <div className="p-2 rounded-lg transition-colors bg-teal-50 text-accent-blue dark:bg-teal-900/30 dark:text-teal-400">
                        <FileText className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-lg font-bold text-foreground group-hover:text-[#23919C]">
                          {currentStepData.benefitCategory
                            ? `${currentStepData.benefitCategory} Plan Documents`
                            : "Plan Documents"}
                        </h3>
                        <p className="text-xs text-muted-foreground font-normal">
                          Essential SPDs, SBCs, and guidebooks
                        </p>
                      </div>
                    </div>
                    {currentCompleteness?.sections.documents ? (
                      <Badge className="bg-green-100 text-green-700 hover:bg-green-100 border-none px-3 font-bold dark:bg-green-900/40 dark:text-green-400">
                        READY
                      </Badge>
                    ) : (
                      <Badge
                        variant="outline"
                        className="text-amber-600 border-amber-200 bg-amber-50 font-bold dark:text-amber-400 dark:border-amber-700 dark:bg-amber-900/30"
                      >
                        REQUIRED
                      </Badge>
                    )}
                  </div>
                </AccordionTrigger>
                <AccordionContent className="p-6">
                  <BenefitsDocumentsSection
                    clientId={resolvedPlanId || ""}
                    documents={stepData.step4?.documents || []}
                    onChange={(docs) => saveStepData(4, { documents: docs })}
                    benefitCategory={currentStepData.benefitCategory}
                    brandColor={
                      currentStepData.selectedPlan?.brandColor || "#002B5B"
                    }
                    secondaryColor={
                      currentStepData.selectedPlan?.secondaryColor || "#E6C47A"
                    }
                    companyName={selectedPlanName || "Plan"}
                  />
                </AccordionContent>
              </AccordionItem>
            )}
          </Accordion>
        </div>
      )}

      {/* Existing-benefit guard: taking a category that already has a Benefit row
          through the wizard would prefill-and-upsert it, so make the choice explicit. */}
      <Dialog
        open={overwritePrompt !== null}
        onOpenChange={(open) => {
          if (!open) setOverwritePrompt(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {overwritePrompt?.label} benefits already exist
            </DialogTitle>
            <DialogDescription>
              This plan already has a {overwritePrompt?.label} benefit. Edit it
              directly, or continue here to set it up again from scratch.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-col gap-2 sm:flex-col">
            <Button
              className="w-full"
              onClick={() => {
                const target = overwritePrompt;
                setOverwritePrompt(null);
                if (!target) return;
                openEditBenefit(
                  target.categoryId === "Custom"
                    ? "Company / Plan Sponsor"
                    : target.categoryId,
                );
              }}
            >
              Edit existing benefit
            </Button>
            <Button
              variant="outline"
              className="w-full"
              onClick={() => {
                const target = overwritePrompt;
                setOverwritePrompt(null);
                if (target) handleCategoryChange(target.categoryId);
              }}
            >
              Overwrite in wizard
            </Button>
            <Button
              variant="ghost"
              className="w-full"
              onClick={() => setOverwritePrompt(null)}
            >
              Cancel
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create New Contact: the SAME editor the Contacts tab opens for a
          contact row (see BenefitContactDialog). One form, one validation pass,
          one CTA / "Topic of Interest" builder, so the two cannot drift apart. */}
      <BenefitContactDialog
        open={isFormDialogOpen}
        onOpenChange={setIsFormDialogOpen}
        mode="create"
        existingContacts={selectedPlanContacts}
        planId={currentStepData.planId || ""}
        category={String(modalCategory)}
        planCompanyName={selectedPlanName}
        planLogoUrl={planCompanyLogo}
        brandColor={currentStepData.selectedPlan?.brandColor || "#002B5B"}
        secondaryColor={
          currentStepData.selectedPlan?.secondaryColor || "#E6C47A"
        }
        appointmentLink={
          (currentStepData.selectedPlan as any)?.appointmentLink || ""
        }
        benefitTitle={currentStepData.benefitTitle || ""}
        categoryBenefitByApi={currentStepData.categoryBenefitByApi ?? null}
        onSubmit={handleContactSubmitted}
      />

      {/* Draft plan guard — Benefits cannot be created for a plan still in Draft status. */}
      <Dialog
        open={draftDialogOpen}
        onOpenChange={(open) => {
          if (!open) handleDraftCancel();
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Draft Plan</DialogTitle>
            <DialogDescription>
              {draftPlanName} plan is still a Draft. Creating a Benefit for this
              plan isn&rsquo;t allowed for Drafts. Continue the setup to finish
              this plan first.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={handleDraftCancel}>
              Cancel
            </Button>
            <Button onClick={handleDraftContinue}>Continue Setup</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Landing Page Card: default-image gallery + 3:2 cropper. Mounted at the
          component root so a collapsing accordion cannot unmount them mid-flow. */}
      <ModalGallery
        open={landingGalleryOpen}
        onOpenChange={setLandingGalleryOpen}
        images={landingGalleryImages}
        awaitSelection
        busyLabel="Loading Preview..."
        onSelect={handleLandingDefaultSelect}
      />

      {landingPendingImage && (
        <SimpleImageEditorModal
          value={landingPendingImage.url}
          originalValue={landingPendingImage.originalUrl}
          fileName={landingPendingImage.fileName || "landing-card.jpg"}
          existingCropData={landingPendingImage.cropData}
          onChange={handleLandingCropSave}
          onRemove={() => setLandingPendingImage(null)}
          isOpen={Boolean(landingPendingImage)}
          onClose={() => setLandingPendingImage(null)}
          modalTitle="Your Benefits at a Glance Card Image"
          modalDescription={`Frame the image to the card's 3:2 shape (${LANDING_CARD_IMAGE_WIDTH}×${LANDING_CARD_IMAGE_HEIGHT} px).`}
          saveButtonText="Save Card Image"
          canvasWidth={640}
          canvasHeight={480}
          guidelineWidth={600}
          guidelineHeight={400}
          guidelinePadding={20}
          exportScale={2}
        />
      )}

      {/* Loading dialog shown while a newly selected plan's data is loading */}
      <PlanChangeLoadingDialog open={planLoading} />
    </div>
  );
}
