"use client";

import React, { useEffect, useState, useMemo, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import { usePageTitleContext } from "@/hooks/usePageTitleContext";
import type { SaveStatus } from "@/components/layout/save-status-badge";
import { SaveStatusToast } from "@/components/layout/save-status-toast";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import {
  CollaboratorCategoryAccordions,
  type CollaboratorCategoryGroup,
} from "@/components/teammates/collaborator-category-accordions";
import {
  Plus,
  Users,
  Shield,
  Heart,
  Gift,
  Monitor,
  Smartphone,
  Pencil,
  Mail,
  Phone,
  Star,
  Image as ImageIcon,
  Trash2,
  Info,
  UserRoundPlus,
  ArrowRight,
} from "lucide-react";
import {
  EditClientHeader,
  EditClientPreview,
  EditClientLoading,
  EditClientError,
} from "@/components/pages/edit-client";
// Shared with the wizard's Key Contacts step, Add/Edit Benefit and Settings → Team
// Members — one dialog, so the invite cannot mean something different here.
import {
  InviteCollaboratorDialog,
  type InviteCustomBenefitOption,
} from "@/components/teammates/invite-collaborator-dialog";
import {
  CUSTOM_BENEFIT_CATEGORY,
  isPlaceholderBenefitName,
} from "@/lib/benefit-custom-name";
import { BenefitsHeaderMenu } from "@/components/pages/edit-client/benefits-header-menu";
// "Give Team Seat" — the same seat grant the Edit Benefit Contacts tab offers, posting to the
// same endpoint with the same access picker.
import { GiveTeamSeatDialog } from "@/components/wizard/benefits-steps/give-team-seat-dialog";
import {
  CollaboratorDetailDialog,
  type CollaboratorDetailPerson,
} from "@/components/teammates/collaborator-detail-dialog";
import { useViewerAccess } from "@/hooks/useViewerAccess";
import { SaveButton } from "@/components/pages/edit-client/save-button";
import { useEditClient } from "@/hooks/useEditClient";
import { useAutosave } from "@/hooks/useAutosave";
// Import components from new-client-steps
import { UniversalImageEditorModal } from "@/components/ui/universal-image-editor-modal";
import { ContactFormFields } from "@/components/ui/contact-form-fields";
import { ContactFormPage } from "@/components/pages/contact-form-page";
import { ContactEmailConflictNotice } from "@/components/ui/contact-email-conflict-notice";
import { useContactEmailConflict } from "@/hooks/useContactEmailConflict";
import type { ContactEmailEntry } from "@/lib/contact-email-conflict";
import {
  ContactCard,
  formatContactPhone,
  type SeatStatus,
} from "@/components/contacts/contact-card";
import { buildContactFormHref } from "@/lib/contact-form-link";
import { ContactFormTopicBuilder } from "@/components/ui/contact-form-topic-builder";
import { SupportIconPicker } from "@/components/ui/support-icon-picker";
import {
  getActiveContactFormTopicLabels,
  normalizeContactTopicCategory,
  resolveContactFormTopics,
} from "@/lib/contact-form-topics";
import type { ContactFormTopic } from "@/lib/contact-form-topics";
import {
  CONTACT_METHOD_HELPER_TEXT,
  CONTACT_VISIBILITY_FIELD,
  CONTACT_VISIBILITY_HELPER_TEXT,
  hasReachableMethod,
} from "@/lib/contact-form-copy";
import {
  toContactCtaOptions,
  toStoredCtaTypes,
  type ContactCtaOption,
} from "@/lib/contact-cta";
import { ContactCtaPicker } from "@/components/ui/contact-cta-picker";
import { normalizeSupportIconId } from "@/lib/support-icons";
import type { SupportIconId } from "@/lib/support-icons";
import { SmallVerticalCard } from "@/components/pages/my-benefits-team/small-vertical-card";
import { ChipTypeahead } from "@/components/ui/chip-typeahead";
import {
  designationAcronym,
  designationLabel,
  getDesignationOptions,
} from "@/config/onboarding/designations";
import { BrandImagesSection } from "@/components/wizard/new-client-steps/sections/brand-images-section";
import { ComplianceDocumentsUpload } from "@/components/pages/documents/components/compliance-documents-upload";
import { DocumentPreviewTab } from "@/components/pages/documents/tabs/document-preview-tab";
import { DocumentListTab } from "@/components/pages/documents/tabs/document-list-tab";
import { DocumentCapacityStrip } from "@/components/pages/documents/components/document-capacity-strip";
import { DocumentPreviewModal } from "@/components/pages/documents/components/document-preview-modal";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { AlertDescription, AlertTitle } from "@/components/ui/alert";
import { DismissibleAlert } from "@/components/ui/dismissible-alert";
import { toast } from "sonner";
import {
  formatPhoneNumber,
  normalizePhoneNumber,
} from "@/components/wizard/steps/sections/user-setup-section/user-setup-section.funcs";
import { deleteFromR2 } from "@/lib/upload-to-r2";
import type {
  Document as DocumentsModuleDocument,
  SortColumn,
  SortDirection,
} from "@/components/pages/documents/types";
import { ContrastLogo } from "@/components/ui/contrast-logo";
import { Headshot } from "@/components/ui/headshot";
import type { RetirementDocumentItem } from "@/components/pages/client-portal/sections/benefit-document-section";
import { PlanMeetingsSection } from "@/components/pages/edit-client/plan-meetings-section";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import {
  HEADER_TAB_TRIGGER_CLASS,
  HEADER_TABS_LIST_CLASS,
} from "@/lib/header-tabs";
import { isLoggedInUserContact } from "@/lib/resolve-contact-company-name";
import { isOnboardingAdvisorContactId } from "@/lib/seed-onboarding-advisor-contacts";
import {
  contactCategories as contactCategoriesOf,
  mergeContactCategoryLists,
} from "@/lib/benefit-contacts";

/** Case-insensitive address used to match a contact row to a person. */
const contactEmailKey = (value: string | null | undefined): string =>
  (value || "").trim().toLowerCase();

/**
 * Write the footer-background preference into the SAME payload the portal reads.
 *
 * The portal resolves the footer colour from `Client.disclaimers` (`footerBackground`) —
 * see `app/(portal)/[id]/layout.tsx` and `ClientPortal` — never from company basics. Saving
 * the choice anywhere else is why changing it here had no effect on the live portal.
 *
 * `raw` is the current editor state: the stored JSON envelope, or plain text once the
 * advisor has typed (the textarea writes a bare string). A text edit is stored as
 * `disclosuresText` with the structured rows cleared, because the portal prefers those rows
 * over the single string — this preserves the editor's existing "one text for the plan"
 * behaviour while keeping `footerBackground` alongside it.
 */
function mergeDisclaimersEnvelope(
  // `unknown`: the API returns the stored disclaimers as an object or a string, and the
  // editor's state holds the plain text once it has been typed in.
  raw: unknown,
  patch: {
    footerBackground?: { mode: string; customColor: string };
    text?: string;
  },
): string {
  let parsed: Record<string, any> | null = null;
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    parsed = raw as Record<string, any>;
  } else if (typeof raw === "string" && raw.trim()) {
    try {
      const candidate = JSON.parse(raw);
      if (
        candidate &&
        typeof candidate === "object" &&
        !Array.isArray(candidate)
      ) {
        parsed = candidate as Record<string, any>;
      }
    } catch {
      parsed = null;
    }
  }

  const next: Record<string, any> = parsed ? { ...parsed } : {};

  if (patch.text !== undefined) {
    next.disclaimers = [];
    next.disclosuresText = patch.text;
  } else if (!parsed && typeof raw === "string" && raw.trim()) {
    // Legacy plain text with no envelope yet — keep it readable as the saved text.
    next.disclosuresText = raw;
  }

  if (patch.footerBackground) {
    next.footerBackground = patch.footerBackground;
  }

  return JSON.stringify(next);
}
import { ContactCardLayoutPreviewModal } from "@/components/pages/edit-client/contact-card-layout-preview-modal";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Building2,
  Globe,
  X,
  Loader2,
  Check,
  CheckCircle2,
  XCircle,
  AlertCircle,
} from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { PRIMARY_SERVICE_CATEGORY_OPTIONS } from "@/lib/service-categories";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { MISSION_STATEMENT_PRESETS } from "@/components/wizard/new-client-steps/constants/welcome-statements";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { TabCount } from "@/components/ui/tab-count";
import { CommentAnchor } from "@/components/comments/comment-anchor";
import { useCommentSurface } from "@/components/comments/comment-mode-provider";
import type {
  CompanyBasicsData,
  CompanyLogoData,
  BrandImagesData,
  KeyContact,
  ComplianceDocumentsData,
  BenefitsCategory,
  Document,
} from "@/types/new-client-wizard";
import { EditPlanPreviewSection } from "@/components/wizard/new-client-steps/sections/edit-plan-preview-section";
import { BrandColorsSection } from "@/components/wizard/new-client-steps/sections/brand-colors-section";
import { CardSelectionModal } from "@/components/ui/card-selection-modal";
import { PortalDisclaimers } from "@/components/pages/client-portal/sections/portal-disclaimers";
import { parseFooterBackgroundPreference } from "@/lib/portal-footer-color";
import { portalLegalHref } from "@/lib/legal/legal-config";
import { uploadBrandingToR2 } from "@/lib/branding-r2";
import { lightSurfaceTextColor } from "@/lib/color-utils";
import {
  getR2ObjectProxyUrl,
  toR2BrandingKey,
} from "@/lib/branding-image-url";
import {
  resolveDefaultDisclosuresText,
  resolveDisclaimerText,
  ensurePlanTelligenceTrademark,
  stripDisclaimerCopyright,
  stripDisclaimerCopyrightForEditing,
} from "@/lib/disclaimer-constants";
import { DisclaimerUpdateConfirmDialog } from "@/components/pages/settings/disclaimer-update-confirm-dialog";
import { fetchProfileOnce } from "@/lib/fetch-profile";
import { persistPlanSelection } from "@/lib/plan-selector-storage";
import {
  clampCompanyName,
  COMPANY_NAME_MAX_LENGTH,
} from "@/lib/company-name";

// ============================================================================
// Helper Components
// ============================================================================

// Accordion metadata for each benefit category (icons used in the trigger header).
const CATEGORY_ACCORDIONS: {
  id: BenefitsCategory;
  label: string;
  value: string;
  icon: React.ReactNode;
}[] = [
  {
    id: "Retirement" as BenefitsCategory,
    label: "Retirement",
    value: "retirement",
    icon: <Building2 className="w-5 h-5 text-accent-blue" />,
  },
  {
    id: "Group Health" as BenefitsCategory,
    label: "Group Health",
    value: "group-health",
    icon: <Shield className="w-5 h-5 text-accent-blue" />,
  },
  {
    id: "Group Life" as BenefitsCategory,
    label: "Group Life",
    value: "group-life",
    icon: <Heart className="w-5 h-5 text-accent-blue" />,
  },
  {
    id: "Other Benefits" as BenefitsCategory,
    label: "Other Benefits",
    value: "other-benefits",
    icon: <Gift className="w-5 h-5 text-accent-blue" />,
  },
];

/** The most designations one contact may carry — the same cap every other editor applies. */
const MAX_DESIGNATIONS = 5;

/**
 * The dictionary the picker offers — the same list, and the same acronym-first row
 * labels, the wizard's contact forms and the advisor's own profile use. Values are
 * ids; `designationLabel` renders them and free text passes through untouched.
 */
const DESIGNATION_OPTIONS = getDesignationOptions().map((option) => ({
  value: option.value,
  label: `${option.acronym} – ${option.label}`,
  keywords: [option.acronym, option.value, option.label],
}));

/**
 * Trim, drop blanks and cap the list — the same cleaning the other contact editors
 * apply, so no card can receive more entries (or longer ones) than they can show.
 */
const cleanDesignations = (values: string[]): string[] =>
  values
    .map((value) => value.trim().slice(0, 80))
    .filter(Boolean)
    .slice(0, MAX_DESIGNATIONS);

// Category options offered when creating a brand-new contact.
const ADD_CONTACT_CATEGORY_OPTIONS: { id: BenefitsCategory; label: string }[] = [
  { id: "Company / Plan Sponsor", label: "Company / Plan Sponsor" },
  { id: "Retirement", label: "Retirement" },
  { id: "Group Health", label: "Group Health" },
  { id: "Group Life", label: "Group Life" },
  { id: "Other Benefits", label: "Other Benefits" },
];

/** Default portal-card description for a newly created contact. */
function getDefaultContactDescription(
  orgType: string | undefined,
  companyName: string,
  recordkeeper: string,
): string {
  switch (orgType) {
    case "Advisor Firm":
      return `Your dedicated financial professional for retirement plan education, enrollment assistance, and investment guidance.`;
    case "Client":
      return "Your primary contact for enrollment questions, plan changes, and general benefits support.";
    case "Recordkeeper":
      return `For account access, contributions, or transaction assistance, please contact ${
        recordkeeper || "[Recordkeeper Name]"
      } directly.`;
    case "Partner/Custom":
      return `For questions about additional benefits such as insurance, wellness, or supplemental programs, please contact ${
        companyName || "[Company Name]"
      }.`;
    default:
      return `Your dedicated financial professional for retirement plan education, enrollment assistance, and investment guidance.`;
  }
}

// ── Compact contact row (replaces KeyContactsSection dropdown) ──
function ContactRow({
  contact,
  isPrimary,
  onTogglePrimary,
  onEdit,
  onDelete,
  onInvite,
}: {
  contact: KeyContact;
  isPrimary?: boolean;
  onTogglePrimary?: () => void;
  onEdit: () => void;
  onDelete?: () => void;
  /** Hands this contact to the invite dialog, pre-filled from their saved details. */
  onInvite?: () => void;
}) {
  const displayName =
    contact.firstName || contact.lastName
      ? `${contact.firstName || ""} ${contact.lastName || ""}`.trim()
      : contact.name || "Unnamed Contact";
  const role = contact.title || contact.customRole || contact.role || "";

  return (
    <div className="flex items-center gap-3 py-2.5 border-b border-gray-100 dark:border-gray-700 last:border-0">
      {/* Avatar aligned to the left — Team/Support Line contacts show their
          Company Logo in place of a headshot. */}
      <div className="w-10 h-10 rounded-full overflow-hidden flex-shrink-0 bg-gray-100 dark:bg-gray-700 border border-gray-200 dark:border-gray-600">
        {contact.contactType === "team_support" && contact.companyLogo ? (
          // Plate follows the logo's own colours: a white wordmark gets a dark
          // chip instead of vanishing on this light row.
          <ContrastLogo
            src={contact.companyLogo}
            alt={displayName}
            className="h-full w-full p-1"
          />
        ) : (
          <Headshot
            src={contact.headshot || undefined}
            alt={displayName}
            monogramName={displayName}
            className="w-full h-full object-cover"
          />
        )}
      </div>

      {/* All contact info on one row */}
      <div className="flex-1 min-w-0 flex items-center gap-3 overflow-hidden">
        <span className="font-medium text-sm text-gray-900 dark:text-gray-100 flex items-center gap-1.5 min-w-0">
          {isPrimary && (
            <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500 shrink-0" />
          )}
          <span className="truncate">{displayName}</span>
          {isPrimary && (
            <Badge
              variant="secondary"
              className="text-[9px] px-1.5 py-0 font-semibold shrink-0 bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500/40"
            >
              Primary
            </Badge>
          )}
        </span>
        {role && (
          <span className="text-xs text-muted-foreground truncate hidden md:inline">
            {role}
          </span>
        )}
        {contact.email && (
          <span className="text-xs text-muted-foreground flex items-center gap-1 shrink-0">
            <Mail className="w-3 h-3 shrink-0" />
            <span className="truncate max-w-[180px]">{contact.email}</span>
          </span>
        )}
        {contact.phone && (
          <span className="text-xs text-muted-foreground flex items-center gap-1 shrink-0">
            <Phone className="w-3 h-3 shrink-0" />
            <span className="truncate">{formatContactPhone(contact.phone)}</span>
          </span>
        )}
      </div>

      <div className="flex items-center gap-1 shrink-0">
        {onTogglePrimary && (
          <Button
            size="sm"
            variant="ghost"
            className={`h-8 w-8 p-0 shrink-0 ${
              isPrimary
                ? "text-amber-500 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-500/10"
                : "text-muted-foreground hover:text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-500/10"
            }`}
            onClick={onTogglePrimary}
            title={isPrimary ? "Remove as primary" : "Mark as primary"}
          >
            <Star className={cn("w-3.5 h-3.5", isPrimary && "fill-amber-500")} />
          </Button>
        )}
        {onInvite && (
          <Button
            size="sm"
            variant="ghost"
            className="h-8 w-8 p-0 shrink-0 text-muted-foreground hover:text-foreground"
            onClick={onInvite}
            title="Invite this contact to complete their sections"
          >
            <UserRoundPlus className="w-3.5 h-3.5" />
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          className="h-8 w-8 p-0 shrink-0"
          onClick={onEdit}
          title="Edit contact"
        >
          <Pencil className="w-3.5 h-3.5" />
        </Button>
        {onDelete && (
          <Button
            size="sm"
            variant="ghost"
            className="h-8 w-8 p-0 shrink-0 text-red-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10"
            onClick={onDelete}
            title="Delete contact"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * One person assigned to this plan, as `/api/teammates/plan-assignments` returns it. Mirrors
 * the same-named interface in `BenefitsStep3`, so the seat ladder below reads the same fields.
 */
interface PlanCollaboratorRow {
  assignmentId: string;
  profileId: string;
  name: string;
  email: string;
  headshot: string | null;
  /** The seat's own details, shown on the card — see `PlanAssignmentRow`. */
  jobTitle?: string | null;
  phone?: string | null;
  phoneExtension?: string | null;
  role: string;
  categoryScope: "all" | "selected";
  categories: string[];
  personType?: string;
  companyName?: string | null;
  state?: string;
  deactivatedAt?: string | null;
  inviteDueDate?: string | null;
}

// ── Edit Contact Dialog — mini contact form (mirrors the Create Key Contact
//    modal) with a live Portal Preview ──
function EditContactDialog({
  open,
  onOpenChange,
  contact,
  onSave,
  companyName = "",
  companyLogo = "",
  brandColor = "#1F3A60",
  secondaryColor = "#6B7280",
  appointmentLink = "",
  /** Plan (client) id — lets the /contact page resolve the live topic list. */
  planId = "",
  mode = "edit",
  addCategory = null,
  addContactType = "individual",
  addExternal = false,
  addDefaults,
  existingContacts,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contact: KeyContact | null;
  onSave: (updated: KeyContact) => void;
  companyName?: string;
  companyLogo?: string;
  brandColor?: string;
  secondaryColor?: string;
  appointmentLink?: string;
  /** Plan (client) id carried into the generated /contact link. */
  planId?: string;
  /** "add" turns this into a create form; the new contact is appended on save. */
  mode?: "edit" | "add";
  /** Category pre-selected when the dialog opens in add mode. */
  addCategory?: BenefitsCategory | null;
  addContactType?: "individual" | "team_support";
  /** Marks the new contact as an External HR / Administrator. */
  addExternal?: boolean;
  /** Base field values for a newly created contact (orgType, description, logo…). */
  addDefaults?: Partial<KeyContact>;
  /** The plan's other contacts, so a reused email can be named on the spot. */
  existingContacts?: ContactEmailEntry[];
}) {
  const isAddMode = mode === "add";

  const [form, setForm] = useState<{
    contactType: "individual" | "team_support";
    benefitsCategory: BenefitsCategory | null;
    firstName: string;
    lastName: string;
    title: string;
    displayName: string;
    email: string;
    phone: string;
    phoneExtension: string;
    headshot: string;
    headshotFileName: string;
    teamImage: string;
    teamImageFileName: string;
    companyName: string;
    companyLogo: string;
    companyLogoFileName: string;
    isPrimary: boolean;
    enableContactButton: boolean;
    /** The actions the card offers, in the advisor's order — up to two. */
    ctaTypes: ContactCtaOption[];
    schedulingUrl: string;
    websiteUrl: string;
    displayEmail: boolean;
    displayPhone: boolean;
    /** "Topic of Interest" choices for the Plantelligence /contact form. */
    contactFormTopics: ContactFormTopic[];
    /** Badge icon for Team / Support Line cards. */
    supportIcon: SupportIconId;
    /** Free-text designations, each rendered as an acronym pill on the card. */
    designations: string[];
  }>({
    contactType: "individual",
    benefitsCategory: null,
    firstName: "",
    lastName: "",
    title: "",
    displayName: "",
    email: "",
    phone: "",
    phoneExtension: "",
    headshot: "",
    headshotFileName: "",
    teamImage: "",
    teamImageFileName: "",
    companyName: "",
    companyLogo: "",
    companyLogoFileName: "",
    isPrimary: false,
    enableContactButton: false,
    ctaTypes: ["schedule"],
    schedulingUrl: "",
    websiteUrl: "",
    // "Show on contact card" starts unchecked — adding an email/phone must not
    // auto-enable these toggles.
    displayEmail: false,
    displayPhone: false,
    contactFormTopics: [],
    supportIcon: normalizeSupportIconId(undefined),
    designations: [],
  });
  const [errors, setErrors] = useState<string[]>([]);
  // Whether the live Plantelligence /contact page preview modal is open.
  const [contactPreviewOpen, setContactPreviewOpen] = useState(false);

  // The plan's *custom* benefit — the "Custom" benefit from the benefits wizard,
  // stored as a Benefit row under "Company / Plan Sponsor". The Company / Plan
  // Sponsor topic list names that benefit, so its topic is shown with the benefit's
  // real title. Read from the same row the participant's /contact page reads, so
  // the builder, the preview and the live form always agree.
  const { data: customBenefitResponse } = useSWR(
    planId
      ? `/api/clients/${planId}/benefits/${encodeURIComponent(
          "Company / Plan Sponsor",
        )}`
      : null,
    (url: string) => fetch(url).then((r) => r.json()),
    { revalidateOnFocus: false },
  );
  const customBenefitTitle: string =
    customBenefitResponse?.benefit?.title ?? "";

  // The category set is fixed by the contact in edit mode. In add mode the editor
  // chooses it here (seeded from `addCategory`).
  const contactCategories = useMemo(
    () =>
      contact?.benefitsCategories ||
      (contact?.benefitsCategory ? [contact.benefitsCategory] : []),
    [contact],
  );
  const isPlanSponsorContact = isAddMode
    ? form.benefitsCategory === "Company / Plan Sponsor"
    : contactCategories.includes("Company / Plan Sponsor");

  /**
   * A contact's email must be unique across the plan and must not belong to the
   * organization owner or a Team Member: the seat ladder matches contacts to seats by
   * email alone, so a shared address would mislabel this card. The hook checks the
   * roster passed in, then the owner/assignment list; `handleSave` refuses a
   * conflicted address and the notice below names the holder.
   */
  const { conflict: emailConflict } = useContactEmailConflict({
    planId,
    email: form.email,
    excludeContactId: contact?.id,
    originalEmail: contact?.email,
    contacts: existingContacts,
  });

  // Derived values used to build the first-party /contact CTA link.
  const ctaName =
    form.contactType === "individual"
      ? `${form.firstName} ${form.lastName}`.trim()
      : form.displayName;
  const ctaCompany = isPlanSponsorContact ? companyName : form.companyName;
  // Benefits category driving the contact-form CTA link and its topic choices.
  // Canonicalized so legacy/display names ("Health Insurance") still map to a
  // topic set and match what the /contact page shows.
  const rawCtaCategory = form.benefitsCategory ?? contactCategories[0] ?? null;
  const ctaCategory =
    normalizeContactTopicCategory(rawCtaCategory) ?? rawCtaCategory;
  const ctaLogo = isPlanSponsorContact ? companyLogo : form.companyLogo;
  const ctaHeadshot =
    form.contactType === "individual" ? form.headshot || "" : "";
  const ctaTitle = form.contactType === "individual" ? form.title : "";

  const firstNameRef = useRef<HTMLInputElement>(null);
  const lastNameRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const companyNameRef = useRef<HTMLInputElement>(null);
  const schedulingUrlRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;

    // Add mode — start from a blank form (seeded with the caller's preset).
    if (!contact) {
      if (!isAddMode) return;
      setForm({
        contactType: addContactType,
        benefitsCategory: addCategory,
        firstName: "",
        lastName: "",
        title: "",
        displayName: "",
        email: "",
        phone: "",
        phoneExtension: "",
        headshot: "",
        headshotFileName: "",
        teamImage: "",
        teamImageFileName: "",
        companyName: addExternal
          ? ""
          : (addDefaults?.companyName as string) || "",
        companyLogo: addExternal
          ? ""
          : (addDefaults?.companyLogo as string) || "",
        companyLogoFileName: "",
        isPrimary: false,
        enableContactButton: false,
        ctaTypes: ["schedule"],
        schedulingUrl: "",
        websiteUrl: "",
        // "Show on contact card" starts unchecked (no auto-enable on email/phone).
        displayEmail: false,
        displayPhone: false,
        // Pre-load the suggested topics for the preset category.
        contactFormTopics: resolveContactFormTopics(addCategory, undefined),
        supportIcon: normalizeSupportIconId(undefined),
        // A new contact has no designations yet; the picker below adds them.
        designations: [],
      });
      setErrors([]);
      return;
    }

    setForm({
      contactType: contact.contactType || "individual",
      benefitsCategory:
        contactCategories[0] ??
        (contact.benefitsCategory as BenefitsCategory) ??
        null,
      firstName: contact.firstName || "",
      lastName: contact.lastName || "",
      title: contact.title || contact.customRole || "",
      displayName: contact.displayName || "",
      email: contact.email || "",
      phone: contact.phone || "",
      phoneExtension: contact.phoneExtension || "",
      headshot: contact.headshot || "",
      headshotFileName: contact.headshotFileName || "",
      teamImage: contact.teamImage || "",
      teamImageFileName: contact.teamImageFileName || "",
      companyName: contact.companyName || "",
      companyLogo: contact.companyLogo || "",
      companyLogoFileName: (contact as any).companyLogoFileName || "",
      isPrimary: contact.isPrimaryOverall ?? contact.isPrimary ?? false,
      enableContactButton: contact.enableContactButton ?? false,
      // Every saved action (the array, else the legacy single value), capped at
      // two by the shared helper so re-opening the editor cannot drop a button.
      ctaTypes: toContactCtaOptions(contact),
      schedulingUrl: contact.schedulingUrl || "",
      websiteUrl: contact.websiteUrl || "",
      // Preserve an explicit saved preference, but never auto-enable based on
      // whether the contact has an email/phone.
      displayEmail: contact.displayEmail ?? false,
      displayPhone: contact.displayPhone ?? false,
      // Saved configuration wins; otherwise seed the category's suggestions.
      contactFormTopics: resolveContactFormTopics(
        contact.benefitsCategory ?? contactCategories[0] ?? null,
        (contact as any).contactFormTopics,
      ),
      supportIcon: normalizeSupportIconId((contact as any).supportIcon),
      designations: cleanDesignations(contact.designations || []),
    });
    setErrors([]);
  }, [
    contact,
    open,
    isAddMode,
    addCategory,
    addContactType,
    addExternal,
    addDefaults,
    contactCategories,
  ]);

  const updateForm = (
    patch: Partial<typeof form>,
    clearErrors: string[] = [],
  ) => {
    setForm((prev) => ({ ...prev, ...patch }));
    if (clearErrors.length > 0) {
      setErrors((prev) => prev.filter((e) => !clearErrors.includes(e)));
    }
  };

  const handleSave = () => {
    if (!contact && !isAddMode) return;
    const errors: string[] = [];

    if (form.contactType === "individual") {
      if (!form.firstName.trim()) errors.push("firstName");
      if (!form.lastName.trim()) errors.push("lastName");
      if (!form.title.trim()) errors.push("title");
    } else {
      if (!form.displayName.trim()) errors.push("displayName");
    }

    // A new contact must be assigned to a benefits category (External HR
    // contacts intentionally have no category).
    if (isAddMode && !addExternal && !form.benefitsCategory) {
      errors.push("benefitsCategory");
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const phoneDigits = (form.phone || "").replace(/\D/g, "");
    const emailValid = emailRegex.test((form.email || "").trim());
    const phoneValid = phoneDigits.length >= 10;
    if ((form.phone || "").trim() && !phoneValid) errors.push("phone");
    if ((form.email || "").trim() && !emailValid) errors.push("email");
    if (!phoneValid && !emailValid) {
      if (!phoneValid) errors.push("phone");
      if (!emailValid) errors.push("email");
    }

    if (!isPlanSponsorContact && !form.companyName.trim()) {
      errors.push("companyName");
    }
    if (
      form.enableContactButton &&
      form.ctaTypes.includes("schedule") &&
      !form.schedulingUrl.trim()
    ) {
      errors.push("schedulingUrl");
    }
    // The "Contact Form" CTA opens the Plantelligence-branded /contact page,
    // which emails the submission to this contact — so a valid email is required
    // whenever the Contact Form CTA is selected (the URL is derived from it).
    if (
      form.enableContactButton &&
      form.ctaTypes.includes("contact") &&
      !emailValid
    ) {
      if (!errors.includes("email")) errors.push("email");
    }

    // The card must surface at least one way to reach the contact — the email,
    // the phone, or the CTA button. Save is disabled until then; this is the
    // backstop for anything that bypasses it.
    if (
      !hasReachableMethod({
        displayEmail: form.displayEmail,
        displayPhone: form.displayPhone,
        // An enabled section with nothing selected draws no button, so it is
        // not a way to reach the contact.
        enableContactButton:
          form.enableContactButton && form.ctaTypes.length > 0,
      })
    ) {
      errors.push(CONTACT_VISIBILITY_FIELD);
    }

    if (errors.length > 0) {
      setErrors(errors);
      const refMap: Record<string, React.RefObject<HTMLInputElement | null>> = {
        firstName: firstNameRef,
        lastName: lastNameRef,
        title: titleRef,
        email: emailRef,
        phone: phoneRef,
        companyName: companyNameRef,
        schedulingUrl: schedulingUrlRef,
      };
      refMap[errors[0]]?.current?.focus();
      toast.error(
        isAddMode && !addExternal && !form.benefitsCategory
          ? "Choose a benefits category for this contact."
          : errors.includes(CONTACT_VISIBILITY_FIELD)
            ? CONTACT_VISIBILITY_HELPER_TEXT
            : form.enableContactButton &&
                form.ctaTypes.includes("contact") &&
                !emailValid
              ? "Selecting the Contact Form CTA requires this contact's email, since form submissions are delivered to it."
              : "Please fill out all required fields",
      );
      return;
    }

    // A reused OWNER / TEAM MEMBER address would make this contact read as that person
    // (the seat ladder matches by email), so it is a blocking error, reported at the
    // field. A duplicate CONTACT is not: that is the same person being added under another
    // category, and `handleSaveContact` folds the category into their existing row.
    if (emailConflict && emailConflict.kind !== "contact") {
      setErrors(["email"]);
      emailRef.current?.focus();
      toast.error(emailConflict.message);
      return;
    }

    // Contacts are no longer force-promoted to primary just for being a
    // Company / Plan Sponsor — the editor opts in with the primary toggle.
    const shouldBePrimary = form.isPrimary;

    // Both actions the card will draw (at most two), in the advisor's order.
    const storedCtaTypes = form.enableContactButton
      ? toStoredCtaTypes(form.ctaTypes)
      : [];

    const base: KeyContact =
      contact ??
      ({
        id: `contact-${Date.now()}`,
        contactType: form.contactType,
        benefitsCategories: [],
        benefitsCategory: undefined,
        role: "Advisor / Specialist",
        isPrimaryForCategory: false,
        companyName: "",
        companyLogo: undefined,
        firstName: "",
        lastName: "",
        title: "",
        email: "",
        phone: "",
        website: "",
        showOnPortal: true,
        enableContactButton: true,
        isPrimary: false,
        displayScope: "thisPortal",
        name: "",
      } as KeyContact);

    // Keep every category the contact already served: the dialog edits ONE category, and
    // replacing the list would silently drop the others (they used to live in separate
    // rows, so each edit only ever saw its own).
    const updatedCategories = form.benefitsCategory
      ? mergeContactCategoryLists(contactCategories, [form.benefitsCategory])
      : base.benefitsCategories;
    const updated: KeyContact = {
      ...base,
      ...(isAddMode && addDefaults ? addDefaults : {}),
      contactType: form.contactType,
      benefitsCategories: updatedCategories as BenefitsCategory[],
      benefitsCategory: (updatedCategories[0] ?? form.benefitsCategory ?? base.benefitsCategory) as any,
      role: addExternal ? "Other" : base.role,
      roleOther: addExternal ? "External HR / Administrator" : base.roleOther,
      firstName:
        form.contactType === "individual" ? form.firstName : undefined,
      lastName:
        form.contactType === "individual" ? form.lastName : undefined,
      title: form.contactType === "individual" ? form.title : undefined,
      customRole: form.contactType === "individual" ? form.title : undefined,
      displayName:
        form.contactType === "team_support" ? form.displayName : undefined,
      name:
        form.contactType === "individual"
          ? `${form.firstName} ${form.lastName}`.trim()
          : form.displayName,
      email: form.email,
      phone: form.phone,
      phoneExtension: form.phoneExtension,
      headshot:
        form.contactType === "individual"
          ? form.headshot || undefined
          : undefined,
      headshotFileName:
        form.contactType === "individual"
          ? form.headshotFileName || undefined
          : undefined,
      teamImage:
        form.contactType === "team_support"
          ? form.teamImage || undefined
          : undefined,
      teamImageFileName:
        form.contactType === "team_support"
          ? form.teamImageFileName || undefined
          : undefined,
      companyName:
        isPlanSponsorContact && isAddMode
          ? companyName || form.companyName || ""
          : form.companyName || "",
      companyLogo:
        !isPlanSponsorContact && form.companyLogo
          ? form.companyLogo
          : undefined,
      isPrimary: shouldBePrimary,
      isPrimaryOverall: shouldBePrimary,
      displayEmail: form.displayEmail,
      displayPhone: form.displayPhone,
      displayUrl: storedCtaTypes.includes("url"),
      displayScheduleAppointment: storedCtaTypes.includes("calendar"),
      enableContactButton: storedCtaTypes.length > 0,
      // The array is the source of truth; the single value keeps older readers
      // working and always mirrors the first choice (see `lib/contact-cta`).
      contactButtonType: storedCtaTypes[0],
      contactButtonTypes: storedCtaTypes,
      schedulingUrl: storedCtaTypes.includes("calendar")
        ? form.schedulingUrl || undefined
        : undefined,
      websiteUrl:
        storedCtaTypes.includes("url")
          ? buildContactFormHref(
              form.email,
              ctaCompany,
              ctaName,
              ctaHeadshot,
              ctaLogo,
              ctaTitle,
              getActiveContactFormTopicLabels(form.contactFormTopics, {
                customBenefitTitle,
              }),
              ctaCategory,
              planId,
            )
          : undefined,
      contactFormTopics: form.contactFormTopics,
      supportIcon:
        form.contactType === "team_support" ? form.supportIcon : undefined,
      // Designations are a person's credentials, so a Team / Support Line never
      // carries them (their cards hide the row too).
      designations:
        form.contactType === "individual" && form.designations.length > 0
          ? cleanDesignations(form.designations)
          : undefined,
    };

    onSave(updated);
    onOpenChange(false);
  };

  // Same two-action shape the saved contact gets, so the preview cannot show
  // one button while the card will show two.
  const previewCtaTypes = form.enableContactButton
    ? toStoredCtaTypes(form.ctaTypes)
    : [];

  const previewContact = {
    id: contact?.id || "preview",
    contactType: form.contactType,
    name:
      form.contactType === "individual"
        ? `${form.firstName} ${form.lastName}`.trim()
        : form.displayName,
    firstName: form.firstName,
    lastName: form.lastName,
    title: form.contactType === "individual" ? form.title : undefined,
    displayName:
      form.contactType === "team_support" ? form.displayName : undefined,
    email: form.email,
    phone: form.phone,
    phoneExtension: form.phoneExtension,
    headshot:
      form.contactType === "individual"
        ? form.headshot || undefined
        : undefined,
    teamImage:
      form.contactType === "team_support"
        ? form.teamImage || undefined
        : undefined,
    companyName: isPlanSponsorContact ? companyName : form.companyName,
    companyLogo: isPlanSponsorContact
      ? companyLogo || undefined
      : form.companyLogo || undefined,
    benefitsCategory:
      (form.benefitsCategory ?? contactCategories[0]) === "Group Health"
        ? "Health Insurance"
        : (form.benefitsCategory ?? contactCategories[0]) === "Group Life"
          ? "Life Insurance"
          : ((form.benefitsCategory ??
              contactCategories[0] ??
              "Retirement") as any),
    isPrimary: form.isPrimary,
    displayEmail: form.displayEmail,
    displayPhone: form.displayPhone,
    enableContactButton: previewCtaTypes.length > 0,
    contactButtonType: previewCtaTypes[0],
    contactButtonTypes: previewCtaTypes,
    schedulingUrl: previewCtaTypes.includes("calendar")
      ? form.schedulingUrl
      : undefined,
    websiteUrl:
      previewCtaTypes.includes("url")
        ? buildContactFormHref(
            form.email,
            ctaCompany,
            ctaName,
            ctaHeadshot,
            ctaLogo,
            ctaTitle,
            getActiveContactFormTopicLabels(form.contactFormTopics, {
              customBenefitTitle,
            }),
            ctaCategory,
            planId,
          )
        : undefined,
    // Carried so the card's Contact Form CTA can re-resolve the live topics.
    planId,
    // Badge icon for Team / Support Line cards.
    supportIcon: form.supportIcon,
    // The pills the preview card shows, straight from the field above.
    designations:
      form.contactType === "individual"
        ? cleanDesignations(form.designations)
        : undefined,
  };

  // Upload Contact Company Logo — non-Plan-Sponsor only. Hoisted into a variable
  // so Team/Support Line contacts can render it ABOVE the Company / Organization
  // input (Individual contacts keep it at its original position further down).
  const contactCompanyLogoInput = !isPlanSponsorContact ? (
    <div className="space-y-1.5 pt-1 border-t border-gray-100 dark:border-gray-700">
      <Label className="dark:text-gray-300 text-xs font-medium">
        Upload Contact Company Logo
      </Label>
      <p className="text-[10px] text-gray-400 dark:text-gray-500">
        Upload a logo to display on this contact&rsquo;s portal card
        instead of the plan&rsquo;s company logo.
      </p>
      <UniversalImageEditorModal
        value={form.companyLogo || ""}
        fileName={form.companyLogoFileName || ""}
        onChange={(value, fileName) =>
          updateForm({
            companyLogo: value,
            companyLogoFileName: fileName || "",
          })
        }
        onRemove={() =>
          updateForm({
            companyLogo: "",
            companyLogoFileName: "",
          })
        }
        placeholder="Upload Contact Company Logo"
        modalTitle="Contact Company Logo"
        modalDescription="Upload a logo for this contact's portal card."
        saveButtonText="Save Logo"
        type="logo"
        allowBackgroundRemoval
      />
    </div>
  ) : null;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl lg:max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        <DialogHeader className="shrink-0">
          <DialogTitle>{isAddMode ? "Add Contact" : "Edit Contact"}</DialogTitle>
        </DialogHeader>

        <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-6 py-2 items-start flex-1 min-h-0 overflow-y-auto">
          {/* Left column: form fields */}
          <div className="space-y-4 min-w-0">
            {/* Benefits category — only when creating a new contact */}
            {isAddMode && !addExternal && (
              <div className="space-y-1.5">
                <Label className="text-sm font-medium dark:text-gray-300">
                  Benefits Category <span className="text-red-500">*</span>
                </Label>
                <div className="grid grid-cols-2 gap-2">
                  {ADD_CONTACT_CATEGORY_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        updateForm(
                          {
                            benefitsCategory: opt.id,
                            // Re-seed the topic suggestions for the newly
                            // chosen category (fully editable afterwards).
                            contactFormTopics: resolveContactFormTopics(
                              opt.id,
                              undefined,
                            ),
                          },
                          ["benefitsCategory"],
                        )
                      }
                      className={cn(
                        "px-2.5 py-2 rounded-lg border-2 text-left text-xs font-medium transition-all",
                        form.benefitsCategory === opt.id
                          ? "border-[#23919C] bg-[#23919C]/5 shadow-sm"
                          : "border-gray-200 bg-white hover:border-gray-300 dark:border-gray-600 dark:bg-gray-800 dark:hover:border-gray-500",
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {errors.includes("benefitsCategory") && (
                  <p className="text-[10px] text-red-500">
                    Choose which benefits category this contact belongs to
                  </p>
                )}
              </div>
            )}

            {/* Contact Type */}
            <div className="space-y-1.5">
              <Label className="text-sm font-medium dark:text-gray-300">
                Contact Type
              </Label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => updateForm({ contactType: "individual" })}
                  className={cn(
                    "flex flex-col p-2.5 rounded-lg border-2 text-left transition-all",
                    form.contactType === "individual"
                      ? "border-[#23919C] bg-[#23919C]/5 shadow-sm"
                      : "border-gray-200 bg-white hover:border-gray-300 dark:border-gray-600 dark:bg-gray-800 dark:hover:border-gray-500",
                  )}
                >
                  <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                    Individual
                  </span>
                  <span className="text-[10px] text-gray-500 dark:text-gray-400">
                    A specific person
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => updateForm({ contactType: "team_support" })}
                  className={cn(
                    "flex flex-col p-2.5 rounded-lg border-2 text-left transition-all",
                    form.contactType === "team_support"
                      ? "border-[#23919C] bg-[#23919C]/5 shadow-sm"
                      : "border-gray-200 bg-white hover:border-gray-300 dark:border-gray-600 dark:bg-gray-800 dark:hover:border-gray-500",
                  )}
                >
                  <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                    Team / Support Line
                  </span>
                  <span className="text-[10px] text-gray-500 dark:text-gray-400">
                    A department or group
                  </span>
                </button>
              </div>
            </div>

            {/* Primary Contact Toggle — hidden for Company / Plan Sponsor */}
            {!isPlanSponsorContact && (
              <div className="flex items-center space-x-2 pb-2 border-b border-gray-100 dark:border-gray-700">
                <Checkbox
                  id="edit-contact-is-primary"
                  checked={form.isPrimary}
                  onCheckedChange={(checked) =>
                    updateForm({ isPrimary: checked === true })
                  }
                />
                <Label
                  htmlFor="edit-contact-is-primary"
                  className="text-xs font-medium cursor-pointer dark:text-gray-300"
                >
                  Mark as primary contact
                </Label>
              </div>
            )}

            {/* Name / Title / Headshot (individual) or Team fields (team_support) */}
            <ContactFormFields
              contactType={form.contactType}
              firstName={form.firstName}
              lastName={form.lastName}
              title={form.title}
              onFirstNameChange={(val) =>
                updateForm({ firstName: val }, ["firstName"])
              }
              onLastNameChange={(val) =>
                updateForm({ lastName: val }, ["lastName"])
              }
              onTitleChange={(val) =>
                updateForm({ title: val }, ["title"])
              }
              displayName={form.displayName}
              departmentLabel=""
              supportHours=""
              onDisplayNameChange={(val) =>
                updateForm({ displayName: val }, ["displayName"])
              }
              onDepartmentLabelChange={() => {}}
              onSupportHoursChange={() => {}}
              headshot={form.headshot}
              headshotFileName={form.headshotFileName}
              onHeadshotChange={(val, name) =>
                updateForm({ headshot: val, headshotFileName: name })
              }
              onHeadshotRemove={() =>
                updateForm({ headshot: "", headshotFileName: "" })
              }
              teamImage={form.teamImage}
              teamImageFileName={form.teamImageFileName}
              onTeamImageChange={(val, name) =>
                updateForm({ teamImage: val, teamImageFileName: name })
              }
              onTeamImageRemove={() =>
                updateForm({ teamImage: "", teamImageFileName: "" })
              }
              firstNameRef={firstNameRef}
              lastNameRef={lastNameRef}
              titleRef={titleRef}
              errorFields={errors}
            />

            {/* Designations — individual contacts only: a Team / Support Line's
                cards suppress the row, the same way the other editors hide the
                field for them. Same dictionary, chips and 5-item cap as Step 4's
                profile picker and the wizard's contact forms. */}
            {form.contactType === "individual" && (
              <div className="space-y-1 pt-1 border-t border-gray-100 dark:border-gray-700">
                <Label className="dark:text-gray-300 text-xs font-medium">
                  Designations (optional)
                </Label>
                <ChipTypeahead
                  options={DESIGNATION_OPTIONS}
                  selectedValues={form.designations}
                  valueLabel={designationLabel}
                  chipLabel={designationAcronym}
                  onChange={(values) =>
                    updateForm({ designations: cleanDesignations(values) })
                  }
                  placeholder="Type a designation, e.g. CFP®…"
                  allowCustom
                  customOptionLabel={(query) =>
                    `Add as custom designation: “${query}”`
                  }
                  maxSelections={MAX_DESIGNATIONS}
                  dataField="designations"
                />
                <p className="text-[10px] text-gray-400 dark:text-gray-500">
                  Up to {MAX_DESIGNATIONS}. They display in this order. Drag to
                  reorder.
                </p>
              </div>
            )}

            {/* Upload Contact Company Logo first for Team/Support Line contacts,
                above the Company / Organization input. */}
            {form.contactType === "team_support" && contactCompanyLogoInput}

            {/* Support Icon — Team/Support Line contacts only, directly under the
                Contact Company Logo section. */}
            {form.contactType === "team_support" && !isPlanSponsorContact && (
              <div className="border-t border-gray-100 dark:border-gray-700 pt-3">
                <SupportIconPicker
                  value={form.supportIcon}
                  onChange={(supportIcon) => updateForm({ supportIcon })}
                />
              </div>
            )}

            {/* Company / Organization — required for non-Plan-Sponsor contacts */}
            {!isPlanSponsorContact && (
              <div className="space-y-1.5">
                <Label className="dark:text-gray-300 text-xs font-medium">
                  Company / Organization <span className="text-red-500">*</span>
                </Label>
                <Input
                  ref={companyNameRef}
                  value={form.companyName}
                  onChange={(e) =>
                    updateForm({ companyName: e.target.value }, ["companyName"])
                  }
                  placeholder="e.g. Benefits Provider Inc."
                  className={cn(
                    "h-8 text-sm",
                    errors.includes("companyName") && "border-red-500",
                  )}
                />
                {errors.includes("companyName") && (
                  <p className="text-[10px] text-red-500">
                    Company / Organization is required
                  </p>
                )}
              </div>
            )}

            {/* Phone / Email — one of them must exist on the contact itself */}
            <div className="space-y-1.5">
              <p className="text-[10px] text-gray-400 dark:text-gray-500">
                {CONTACT_METHOD_HELPER_TEXT}
              </p>
              <div className="space-y-1">
                <Label className="dark:text-gray-300 text-xs font-medium">
                  Phone
                </Label>
                <div className="flex gap-2">
                  <div className="flex-1">
                    <Input
                      ref={phoneRef}
                      type="tel"
                      value={formatPhoneNumber(form.phone)}
                      onChange={(e) => {
                        const digits = normalizePhoneNumber(e.target.value);
                        if (digits.length <= 11) {
                          updateForm({ phone: digits }, ["phone", "email"]);
                        }
                      }}
                      placeholder="(555) 123-4567"
                      className={cn(
                        "h-8 text-sm",
                        errors.includes("phone") && "border-red-500",
                      )}
                    />
                  </div>
                  <div className="w-20">
                    <Input
                      type="text"
                      maxLength={6}
                      value={form.phoneExtension}
                      onChange={(e) => {
                        const val = e.target.value.replace(/\D/g, "");
                        if (val.length <= 6) {
                          updateForm({ phoneExtension: val });
                        }
                      }}
                      placeholder="Ext."
                      className="h-8 text-sm text-center"
                    />
                  </div>
                </div>
                {errors.includes("phone") && (
                  <p className="text-[10px] text-red-500">
                    Enter a valid phone number (or provide an email)
                  </p>
                )}
              </div>
              <div className="space-y-1">
                <Label className="dark:text-gray-300 text-xs font-medium">
                  Email
                </Label>
                <Input
                  ref={emailRef}
                  type="email"
                  value={form.email}
                  onChange={(e) =>
                    updateForm({ email: e.target.value }, ["email", "phone"])
                  }
                  placeholder="e.g. john@company.com"
                  className={cn(
                    "h-8 text-sm",
                    (errors.includes("email") ||
                      (emailConflict && emailConflict.kind !== "contact")) &&
                      "border-red-500",
                  )}
                />
                {errors.includes("email") && (
                  <p className="text-[10px] text-red-500">
                    Please enter a valid email address (or provide a phone)
                  </p>
                )}
                {emailConflict && emailConflict.kind !== "contact" ? (
                  <ContactEmailConflictNotice conflict={emailConflict} />
                ) : null}
              </div>
            </div>

            {/* Contact Company Logo — Individual contacts. Team/Support Line
                contacts render it earlier (above Company / Organization). */}
            {form.contactType !== "team_support" && contactCompanyLogoInput}

            {/* Call-to-Action Button */}
            <div className="border-t border-gray-100 dark:border-gray-700 pt-3 space-y-2.5">
              <div className="flex items-center space-x-2">
                <Checkbox
                  id="edit-contact-cta"
                  checked={form.enableContactButton}
                  onCheckedChange={(checked) => {
                    const enabled = checked === true;
                    updateForm({
                      enableContactButton: enabled,
                      // Re-opening the section with nothing chosen starts from
                      // the familiar action rather than an empty button row.
                      ...(enabled && form.ctaTypes.length === 0
                        ? { ctaTypes: ["schedule" as const] }
                        : {}),
                    });
                  }}
                />
                <Label
                  htmlFor="edit-contact-cta"
                  className="text-xs font-medium cursor-pointer dark:text-gray-300"
                >
                  Add a call to action button
                </Label>
              </div>

              {form.enableContactButton && (
                <>
                  {/* The shared two-CTA control — the same rule and wording as
                      every other contact editor. The first pick is the card's
                      primary button. */}
                  <ContactCtaPicker
                    value={form.ctaTypes}
                    onChange={(next) => updateForm({ ctaTypes: next })}
                  />

                  {form.ctaTypes.includes("schedule") && (
                    <div className="space-y-1">
                      <Label className="dark:text-gray-300 text-xs font-medium">
                        Scheduling URL <span className="text-red-500">*</span>
                      </Label>
                      <Input
                        ref={schedulingUrlRef}
                        value={form.schedulingUrl}
                        onChange={(e) =>
                          updateForm({ schedulingUrl: e.target.value }, [
                            "schedulingUrl",
                          ])
                        }
                        placeholder="https://calendly.com/..."
                        className={cn(
                          "h-8 text-sm",
                          errors.includes("schedulingUrl") &&
                            "border-red-500",
                        )}
                      />
                      {errors.includes("schedulingUrl") && (
                        <p className="text-[10px] text-red-500">
                          Scheduling URL is required when &ldquo;Schedule
                          Appt.&rdquo; is enabled
                        </p>
                      )}
                    </div>
                  )}

                  {form.ctaTypes.includes("contact") && (
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <Label className="dark:text-gray-300 text-xs font-medium">
                          Plantelligence Contact Form
                        </Label>
                        <button
                          type="button"
                          onClick={() => setContactPreviewOpen(true)}
                          className="flex-shrink-0 w-5 h-5 rounded-full border border-gray-300 dark:border-gray-600 flex items-center justify-center hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
                          aria-label="Preview the Contact Form page"
                          title="Preview the Contact Form page"
                        >
                          <Info className="w-3 h-3 text-gray-400" />
                        </button>
                      </div>
                      <p className="text-[11px] text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-gray-700/50 rounded px-2.5 py-1.5 leading-relaxed">
                        This CTA opens a Plantelligence-branded contact form on
                        the /contact page. Submissions are delivered to this
                        contact&rsquo;s email.
                        {form.email
                          ? ` Incoming messages will be sent to ${form.email}.`
                          : " Enter this contact's email above to receive incoming messages."}
                      </p>

                      {/* Participant-facing "Topic of Interest" choices. The
                          category's suggestions are pre-loaded; the advisor
                          decides which ones participants actually see. */}
                      <div className="border-t border-gray-100 dark:border-gray-700 pt-3 mt-1">
                        <ContactFormTopicBuilder
                          category={ctaCategory}
                          customBenefitTitle={customBenefitTitle}
                          topics={form.contactFormTopics}
                          onChange={(topics) =>
                            updateForm({ contactFormTopics: topics })
                          }
                        />
                      </div>
                    </div>
                  )}

                  {form.ctaTypes.includes("call") && (
                    <p className="text-[11px] text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-gray-700/50 rounded px-2.5 py-1.5">
                      {form.phone
                        ? `${formatPhoneNumber(form.phone)}${
                            form.phoneExtension
                              ? ` ext. ${form.phoneExtension}`
                              : ""
                          }`
                        : "Complete the Phone field above first"}
                    </p>
                  )}

                  {form.ctaTypes.includes("email") && (
                    <p className="text-[11px] text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-gray-700/50 rounded px-2.5 py-1.5">
                      {form.email || "Complete the Email field above first"}
                    </p>
                  )}
                </>
              )}
            </div>

            {/* Email / Phone Visibility Toggles */}
            <div className="border-t border-gray-100 dark:border-gray-700 pt-3 space-y-2">
              <Label className="dark:text-gray-300 text-xs font-medium">
                Show on contact card
              </Label>
              <p
                className={cn(
                  "text-[10px]",
                  errors.includes(CONTACT_VISIBILITY_FIELD)
                    ? "text-red-500"
                    : "text-gray-400 dark:text-gray-500",
                )}
              >
                {CONTACT_VISIBILITY_HELPER_TEXT}
              </p>
              <div className="flex items-center space-x-2">
                <Checkbox
                  id="edit-contact-display-email"
                  checked={form.displayEmail}
                  onCheckedChange={(checked) =>
                    updateForm({ displayEmail: checked === true })
                  }
                />
                <Label
                  htmlFor="edit-contact-display-email"
                  className="text-xs font-medium cursor-pointer dark:text-gray-300"
                >
                  Email
                </Label>
              </div>
              <div className="flex items-center space-x-2">
                <Checkbox
                  id="edit-contact-display-phone"
                  checked={form.displayPhone}
                  onCheckedChange={(checked) =>
                    updateForm({ displayPhone: checked === true })
                  }
                />
                <Label
                  htmlFor="edit-contact-display-phone"
                  className="text-xs font-medium cursor-pointer dark:text-gray-300"
                >
                  Phone
                </Label>
              </div>
            </div>
          </div>

          {/* Right column: Live Portal Preview */}
          <div className="flex flex-col items-center gap-2 lg:sticky lg:top-0 self-start w-full">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-accent-blue text-center">
              Portal Preview
            </span>
            <SmallVerticalCard
              contact={previewContact}
              brandColor={brandColor}
              secondaryColor={secondaryColor}
              appointmentLink={appointmentLink}
              companyName={isPlanSponsorContact ? companyName : form.companyName}
              index={0}
              disableAnimation={true}
              baselineBackgroundColor="#ffffff"
              compact
              previewPlaceholders
              disableContactFormButton
            />
          </div>
        </div>

        <DialogFooter className="shrink-0 border-t border-gray-100 dark:border-gray-700 pt-4 mt-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            onClick={handleSave}
            disabled={
              !hasReachableMethod({
                displayEmail: form.displayEmail,
                displayPhone: form.displayPhone,
                enableContactButton: form.enableContactButton,
              })
            }
          >
            {isAddMode ? "Add Contact" : "Save Changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
      </Dialog>

      {/* Contact Form preview modal — renders the live Plantelligence-branded
          /contact page so the editor can see what employees will get. */}
      <Dialog open={contactPreviewOpen} onOpenChange={setContactPreviewOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto dark:bg-gray-800 dark:border-gray-700">
          <DialogHeader>
            <DialogTitle>Contact Form Preview</DialogTitle>
          </DialogHeader>
          <div className="overflow-hidden rounded-xl border border-gray-200 dark:border-gray-700">
            <ContactFormPage
              to={form.email}
              company={ctaCompany}
              contactName={ctaName}
              contactTitle={ctaTitle}
              avatar={ctaHeadshot}
              companyLogo={ctaLogo}
              topics={getActiveContactFormTopicLabels(form.contactFormTopics, {
                customBenefitTitle,
              })}
              category={ctaCategory || ""}
              embedded
              preview
            />
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

// Edit Key Contacts Section (no accordion wrapper - controlled by parent tab)
function EditKeyContactsSection({
  contacts,
  companyData,
  documentsData,
  onContactsChange,
  onHeadshotUpload,
  onHeadshotRemove,
  validationErrors = {},
  onAddContact,
  onInviteContact,
  planId = "",
}: {
  contacts: KeyContact[];
  companyData: CompanyBasicsData;
  documentsData: ComplianceDocumentsData;
  onContactsChange: (contacts: KeyContact[]) => void;
  onHeadshotUpload?: (index: number, file: File) => void;
  onHeadshotRemove?: (index: number) => void;
  validationErrors?: Record<string, string[]>;
  /** Opens the Add Contact dialog, optionally pre-seeding the category/type. */
  onAddContact: (
    category: BenefitsCategory | null,
    options?: {
      contactType?: "individual" | "team_support";
      external?: boolean;
    },
  ) => void;
  /** Plan (client) id passed to the contact editor so /contact links resolve. */
  planId?: string;
  /**
   * Hands an existing contact to the invite dialog — the same T5 action the Create
   * Plan wizard raises, re-hosted on a saved plan. Optional so the section still
   * renders anywhere that has no invite host.
   */
  onInviteContact?: (contact: KeyContact) => void;
}) {
  const [editingContact, setEditingContact] = useState<KeyContact | null>(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  // Contact pending deletion (awaiting confirmation dialog)
  const [deleteContact, setDeleteContact] = useState<KeyContact | null>(null);

  /* ── Seats (T3/T4) ──────────────────────────────────────────────
     The same read the Edit Benefit Contacts tab makes, so a contact's seat status here matches
     what that tab shows: the plan's assignments (looked up by email) plus the organization
     owner's addresses — the owner is deliberately NOT a teammate, so they appear only in the
     latter. `teammateByEmail` reads the unfiltered list on purpose: it answers "does this
     contact already hold a seat or an invitation", which is exactly what the card reports. */
  const [contactPendingSeat, setContactPendingSeat] = useState<KeyContact | null>(null);
  const [seatRefreshKey, setSeatRefreshKey] = useState(0);

  /* ── The plan's Custom benefit name ─────────────────────────────
     "Other Benefits" is where a Custom benefit's people live: the benefit itself is stored
     as a Benefit row under the "Company / Plan Sponsor" key, and the advisor named it on
     Create Benefit. That name — not the generic category label — is what the row should say,
     so this is the same read the Add/Edit Contact dialog makes (which names the benefit in
     the Contact Form topic list). `isPlaceholderBenefitName` drops a stored hub label or a
     generated headline, which are not names anybody chose. */
  const { data: customBenefitResponse } = useSWR(
    planId
      ? `/api/clients/${planId}/benefits/${encodeURIComponent(
          CUSTOM_BENEFIT_CATEGORY,
        )}`
      : null,
    (url: string) => fetch(url).then((r) => r.json()),
    { revalidateOnFocus: false },
  );
  const customBenefitName = (() => {
    const title = String(customBenefitResponse?.benefit?.title ?? "").trim();
    return title && !isPlaceholderBenefitName(title) ? title : "";
  })();

  /**
   * The plan's contacts in the SAME order the public hub renders them.
   *
   * "Main Contact" is not a stored flag — My Benefits Team features the FIRST card
   * of the rebuilt list (teammate profile + plan assignment, oldest first). This
   * editor used to guess from `isPrimaryOverall` on the authoring blob, which is
   * why it could name a different person than the portal. Reading the portal's own
   * order keeps the two surfaces in step.
   */
  const { data: portalContactsResponse } = useSWR(
    planId ? `/api/clients/${planId}/portal-contacts` : null,
    (url: string) => fetch(url, { cache: "no-store" }).then((r) => r.json()),
    { revalidateOnFocus: false },
  );
  const portalMainContact = (
    portalContactsResponse as
      | { contacts?: { id?: string; email?: string }[] }
      | undefined
  )?.contacts?.[0];

  /**
   * What a category row is called.
   *
   * Every category names itself except "Other Benefits", which is the Custom benefit's
   * home: it reads the advisor's own name for that benefit, falling back to the category
   * label while the plan has no named Custom benefit yet.
   */
  const categoryDisplayLabel = (category: {
    id: BenefitsCategory;
    label: string;
  }): string =>
    category.id === "Other Benefits" && customBenefitName
      ? customBenefitName
      : category.label;
  const [seatCollaborators, setSeatCollaborators] = useState<PlanCollaboratorRow[]>([]);
  const [seatOwnerEmails, setSeatOwnerEmails] = useState<string[]>([]);
  const [seatStatusResolved, setSeatStatusResolved] = useState(false);

  useEffect(() => {
    if (!planId) {
      setSeatCollaborators([]);
      setSeatOwnerEmails([]);
      // Nothing to wait for: without a plan there are no seats to look up.
      setSeatStatusResolved(true);
      return;
    }

    let cancelled = false;
    // Back to "unknown" on every run, including the refresh that follows a grant: the seat that
    // grant just created is exactly what the card is about to report.
    setSeatStatusResolved(false);

    (async () => {
      try {
        const response = await fetch(
          `/api/teammates/plan-assignments?planId=${encodeURIComponent(planId)}`,
          { cache: "no-store" },
        );
        if (!response.ok) {
          // No access to the plan (or it is gone): show nobody rather than an error state.
          if (!cancelled) {
            setSeatCollaborators([]);
            setSeatOwnerEmails([]);
          }
          return;
        }
        const body = (await response.json().catch(() => ({}))) as {
          assignments?: PlanCollaboratorRow[];
          ownerEmails?: string[];
        };
        if (!cancelled) {
          setSeatCollaborators(body.assignments ?? []);
          setSeatOwnerEmails(body.ownerEmails ?? []);
        }
      } catch {
        if (!cancelled) {
          setSeatCollaborators([]);
          setSeatOwnerEmails([]);
        }
      } finally {
        // Every path settles: a failed read falls back to the button rather than spinning.
        if (!cancelled) setSeatStatusResolved(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [planId, seatRefreshKey]);

  const seatOwnerEmailSet = useMemo(
    () => new Set(seatOwnerEmails.map((address) => address.trim().toLowerCase())),
    [seatOwnerEmails],
  );
  const seatTeammateByEmail = useMemo(() => {
    const map = new Map<string, PlanCollaboratorRow>();
    for (const person of seatCollaborators) {
      const address = person.email?.trim().toLowerCase();
      // First wins: `listPlanAssignments` orders by createdAt, so the earliest assignment is
      // the one the invitation was raised against.
      if (address && !map.has(address)) map.set(address, person);
    }
    return map;
  }, [seatCollaborators]);

  /** What the seat control on a contact card should show. */
  const seatForContact = (
    contact: KeyContact,
  ): { status: SeatStatus; inviteDueDate: string | null } => {
    const email = (contact.email || "").trim().toLowerCase();
    if (!email) return { status: null, inviteDueDate: null };
    if (seatOwnerEmailSet.has(email)) return { status: "owner", inviteDueDate: null };
    const teammate = seatTeammateByEmail.get(email);
    if (teammate?.deactivatedAt) return { status: "deactivated", inviteDueDate: null };
    if (teammate?.state === "invited") {
      return {
        status: "invited",
        inviteDueDate: teammate.inviteDueDate
          ? new Date(teammate.inviteDueDate).toLocaleDateString()
          : null,
      };
    }
    if (teammate?.state === "active") return { status: "active", inviteDueDate: null };
    return { status: null, inviteDueDate: null };
  };

  // Company / Plan Sponsor contacts — listed in their own accordion. The primary
  // contact populates this section whenever it's a Company / Plan Sponsor contact.
  const companyPlanSponsorContacts = contacts.filter((c) =>
    c.benefitsCategories?.includes("Company / Plan Sponsor") ||
    c.benefitsCategory === "Company / Plan Sponsor"
  );

  // Determine which contacts are External HR / Administrator contacts.
  //
  // A contact is external when it carries the External HR role markers, OR it is
  // a legacy Team/Support contact that has NO benefits category (External HR
  // contacts intentionally live outside the category accordions). A Team/Support
  // contact that IS assigned to a benefits category belongs to that category and
  // must NOT be treated as external — previously every `team_support` contact
  // was, so e.g. a Retirement Team/Support contact also showed under External HR.
  const isExternalContact = (c: KeyContact) => {
    if (
      (c.role === "Other" && c.roleOther === "External HR / Administrator") ||
      (c.role as string) === "External HR / Administrator"
    ) {
      return true;
    }
    const hasBenefitsCategory =
      (c.benefitsCategories?.length ?? 0) > 0 || !!c.benefitsCategory;
    return c.contactType === "team_support" && !hasBenefitsCategory;
  };

  const externalContacts = contacts.filter(isExternalContact);

  // Accordions that have at least one contact are open by default — applied once
  // when the contacts data finishes loading, then left to the user to manage.
  const [openAccordions, setOpenAccordions] = useState<string[]>([]);
  const accordionsInitializedRef = useRef(false);
  useEffect(() => {
    if (accordionsInitializedRef.current) return;
    if (contacts.length === 0) return;
    accordionsInitializedRef.current = true;
    const hasCategory = (id: BenefitsCategory) =>
      contacts.some(
        (c) => c.benefitsCategories?.includes(id) || c.benefitsCategory === id
      );
    const defaults: string[] = [];
    if (hasCategory("Company / Plan Sponsor")) defaults.push("company-plan-sponsor");
    CATEGORY_ACCORDIONS.forEach((cat) => {
      if (hasCategory(cat.id)) defaults.push(cat.value);
    });
    const hasExternal = contacts.some(isExternalContact);
    if (hasExternal) defaults.push("external-hr");
    setOpenAccordions(defaults);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contacts]);

  // Re-open the relevant accordion whenever a contact is added so the user
  // immediately sees the contact they just created.
  const prevContactCountRef = useRef(contacts.length);
  useEffect(() => {
    if (contacts.length > prevContactCountRef.current) {
      const added = contacts[contacts.length - 1];
      const cats: BenefitsCategory[] = added?.benefitsCategories?.length
        ? added.benefitsCategories
        : added?.benefitsCategory
          ? [added.benefitsCategory]
          : [];
      setOpenAccordions((prev) => {
        const next = new Set(prev);
        if (added && isExternalContact(added)) next.add("external-hr");
        cats.forEach((cat) => {
          if (cat === "Company / Plan Sponsor") {
            next.add("company-plan-sponsor");
            return;
          }
          const meta = CATEGORY_ACCORDIONS.find((c) => c.id === cat);
          if (meta) next.add(meta.value);
        });
        return Array.from(next);
      });
    }
    prevContactCountRef.current = contacts.length;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contacts]);

  // The overall primary contact. `isPrimaryOverall` takes precedence over the
  // legacy `isPrimary` flag — advisor-seeded per-category contacts carry
  // `isPrimary: true` (but not `isPrimaryOverall`), so a plain `||` search would
  // let an advisor Retirement row shadow the Company / Plan Sponsor the user
  // actually promoted as primary. Fall back to the first contact so the section
  // always has something to show.
  // Match the portal's Main Contact first (by id, then by email — a mirrored card
  // keeps the contact id, but an older row may only share its address). The flag
  // and first-row fallbacks stay for plans the portal list has not answered for
  // yet.
  const portalMainMatches = (c: KeyContact): boolean => {
    if (!portalMainContact) return false;
    const id = portalMainContact.id ? String(portalMainContact.id) : "";
    if (id && String(c.id) === id) return true;
    const email = contactEmailKey(portalMainContact.email);
    return !!email && contactEmailKey(c.email) === email;
  };
  const primaryContact =
    contacts.find(portalMainMatches) ||
    contacts.find((c) => c.isPrimaryOverall) ||
    contacts.find((c) => c.isPrimary) ||
    contacts[0] ||
    null;

  // Classify the primary contact so the UI can emphasize whether it represents
  // the Company / Plan Sponsor or an External Admin.
  const isPrimaryExternalAdmin =
    !!primaryContact && isExternalContact(primaryContact);
  const primaryContactLabel = (() => {
    if (!primaryContact) return null;
    if (isExternalContact(primaryContact)) return "External Admin";
    const cats = primaryContact.benefitsCategories || [];
    if (
      cats.includes("Company / Plan Sponsor") ||
      primaryContact.benefitsCategory === "Company / Plan Sponsor"
    ) {
      return "Company / Plan Sponsor";
    }
    if (cats.length > 0) return cats[0];
    return "Key Contact";
  })();

  const handleOpenEdit = (contact: KeyContact) => {
    setEditingContact(contact);
    setIsEditModalOpen(true);
  };

  const handleSaveContact = (updated: KeyContact) => {
    // A NEW row whose address already belongs to a contact is the same PERSON being added
    // under another category: fold the category into that row instead of appending a
    // second card for them.
    const samePerson = contacts.find(
      (c) =>
        c.id !== updated.id &&
        contactEmailKey(updated.email) !== "" &&
        contactEmailKey(c.email) === contactEmailKey(updated.email),
    );
    if (samePerson && !contacts.some((c) => c.id === updated.id)) {
      const mergedCategories = mergeContactCategoryLists(
        contactCategoriesOf(samePerson),
        contactCategoriesOf(updated),
      );
      onContactsChange(
        contacts.map((c) =>
          c.id === samePerson.id
            ? {
                ...samePerson,
                benefitsCategories: mergedCategories as BenefitsCategory[],
                benefitsCategory: (mergedCategories[0] ??
                  samePerson.benefitsCategory) as BenefitsCategory,
              }
            : c,
        ),
      );
      return;
    }
    onContactsChange(
      contacts.map((c) => (c.id === updated.id ? updated : c))
    );
  };

  const handleDeleteContact = (contact: KeyContact) => {
    setDeleteContact(contact);
  };

  const confirmDeleteContact = () => {
    if (!deleteContact) return;
    const displayName =
      deleteContact.firstName || deleteContact.lastName
        ? `${deleteContact.firstName || ""} ${deleteContact.lastName || ""}`.trim()
        : deleteContact.name || "Unnamed Contact";
    onContactsChange(contacts.filter((c) => c.id !== deleteContact.id));
    toast.success(`"${displayName}" deleted`);
    setDeleteContact(null);
  };

  // Toggle a contact as the primary for its category(ies) — one primary per
  // category. Clicking the star on an already-primary contact unselects it,
  // and promoting a contact demotes any other contacts sharing a category.
  const handleTogglePrimary = (contact: KeyContact) => {
    const wasAlreadyPrimary = !!(contact.isPrimaryOverall || contact.isPrimary);
    const promotedCats: BenefitsCategory[] =
      contact.benefitsCategories ||
      (contact.benefitsCategory ? [contact.benefitsCategory] : []);
    const isExternal = isExternalContact(contact);

    const updatedContacts = contacts.map((c) => {
      if (c.id === contact.id) {
        return {
          ...c,
          isPrimaryOverall: !wasAlreadyPrimary,
          isPrimary: !wasAlreadyPrimary,
          isPrimaryForCategory: !wasAlreadyPrimary,
          isPrimaryByCategory: promotedCats.length
            ? promotedCats.reduce((acc, cat) => {
                acc[cat] = !wasAlreadyPrimary;
                return acc;
              }, {} as Record<BenefitsCategory, boolean>)
            : c.isPrimaryByCategory,
        };
      }
      const cCats: BenefitsCategory[] =
        c.benefitsCategories ||
        (c.benefitsCategory ? [c.benefitsCategory] : []);
      const sharesCategory =
        (!isExternal && promotedCats.some((cat) => cCats.includes(cat))) ||
        (isExternal && isExternalContact(c));
      if (sharesCategory && !wasAlreadyPrimary) {
        const sharedCats = cCats.filter((cat) => promotedCats.includes(cat));
        return {
          ...c,
          isPrimaryOverall: false,
          isPrimary: false,
          isPrimaryForCategory: false,
          isPrimaryByCategory: c.isPrimaryByCategory
            ? {
                ...c.isPrimaryByCategory,
                ...sharedCats.reduce((acc, cat) => {
                  acc[cat] = false;
                  return acc;
                }, {} as Record<BenefitsCategory, boolean>),
              }
            : c.isPrimaryByCategory,
        };
      }
      return c;
    });

    onContactsChange(updatedContacts);
    const displayName =
      contact.firstName || contact.lastName
        ? `${contact.firstName || ""} ${contact.lastName || ""}`.trim()
        : contact.name || "Unnamed Contact";
    toast.success(
      wasAlreadyPrimary
        ? `"${displayName}" removed as primary`
        : `"${displayName}" set as primary`
    );
  };

  return (
    <div className="space-y-6">
      {/* Main Contact — always visible (no accordion) */}
      <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4">
        <div className="flex items-center gap-2 mb-2 flex-wrap">
          <Star className="w-4 h-4 text-amber-500" />
          <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
            Main Contact
          </h3>
          {primaryContactLabel && (
            <Badge
              variant="secondary"
              className={`text-[10px] px-2 py-0.5 font-medium ${
                isPrimaryExternalAdmin
                  ? "bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500/40"
                  : "bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-500/20 dark:text-teal-300 dark:border-teal-500/40"
              }`}
            >
              {primaryContactLabel}
            </Badge>
          )}
        </div>
        {primaryContact ? (
          <ContactRow
            contact={primaryContact}
            isPrimary
            onEdit={() => handleOpenEdit(primaryContact)}
            onDelete={() => handleDeleteContact(primaryContact)}
            onInvite={
              onInviteContact
                ? () => onInviteContact(primaryContact)
                : undefined
            }
          />
        ) : (
          <p className="text-xs text-muted-foreground text-center py-4">
            No main contact set yet. Add a contact and mark it as primary.
          </p>
        )}
      </div>

      {/* Per-category accordions */}
      <Accordion
        type="multiple"
        className="space-y-3"
        value={openAccordions}
        onValueChange={setOpenAccordions}
      >
        {/* Company / Plan Sponsor accordion — lists its contacts (the primary
            contact populates this section when it's a Company / Plan Sponsor). */}
        <AccordionItem
          value="company-plan-sponsor"
          className="border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800 overflow-hidden"
        >
          <AccordionTrigger className="px-4 py-3 hover:no-underline bg-gray-50/80 dark:bg-gray-800/80 data-[state=open]:bg-gray-50/80 dark:data-[state=open]:bg-gray-800/80">
            <div className="flex items-center gap-2 flex-1 min-w-0">
              {companyData.companyLogo?.url ? (
                // Same contrast plate as the Plans table: the header sits on a
                // light grey wash, so a white logo needs a dark chip behind it.
                <ContrastLogo
                  src={companyData.companyLogo.url}
                  alt="Company logo"
                  className="h-7 w-7 rounded-sm p-0.5"
                />
              ) : (
                <Building2 className="w-5 h-5 text-accent-blue shrink-0" />
              )}
              <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                {companyPlanSponsorContacts.length}
              </Badge>
              <span className="text-base font-semibold truncate">Company / Plan Sponsor</span>
            </div>
            <Button
              size="sm"
              variant="ghost"
              className="mr-2"
              onClick={(e) => {
                e.stopPropagation();
                onAddContact("Company / Plan Sponsor");
              }}
            >
              <Plus className="w-3.5 h-3.5 mr-1" />
              Add
            </Button>
          </AccordionTrigger>
          <AccordionContent className="px-4 pt-2 pb-3">
            {companyPlanSponsorContacts.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-4">
                No Company / Plan Sponsor contacts assigned. Click &ldquo;Add&rdquo; to create one.
              </p>
            ) : (
              <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {companyPlanSponsorContacts.map((contact) => {
                  const seat = seatForContact(contact);
                  return (
                    <ContactCard
                      key={contact.id}
                      contact={contact}
                      isPrimary={!!(contact.isPrimaryOverall || contact.isPrimary)}
                      seatStatus={seat.status}
                      seatStatusResolved={seatStatusResolved}
                      inviteDueDate={seat.inviteDueDate}
                      onTogglePrimary={() => handleTogglePrimary(contact)}
                      onEdit={() => handleOpenEdit(contact)}
                      onDelete={() => handleDeleteContact(contact)}
                      onInvite={
                        onInviteContact ? () => onInviteContact(contact) : undefined
                      }
                      onGiveSeat={() => setContactPendingSeat(contact)}
                    />
                  );
                })}
              </div>
            )}
          </AccordionContent>
        </AccordionItem>
        {CATEGORY_ACCORDIONS.map((category) => {
          const categoryContacts = contacts.filter((c) =>
            c.benefitsCategories?.includes(category.id) ||
            c.benefitsCategory === category.id
          );
          return (
            <AccordionItem
              key={category.value}
              value={category.value}
              className="border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800 overflow-hidden"
            >
              <AccordionTrigger className="px-4 py-3 hover:no-underline bg-gray-50/80 dark:bg-gray-800/80 data-[state=open]:bg-gray-50/80 dark:data-[state=open]:bg-gray-800/80">
                <div className="flex items-center gap-2 flex-1">
                  {category.icon}
                  <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                    {categoryContacts.length}
                  </Badge>
                  <span className="text-base font-semibold">
                    {categoryDisplayLabel(category)}
                  </span>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  className="mr-2"
                  onClick={(e) => {
                    e.stopPropagation();
                    onAddContact(category.id);
                  }}
                >
                  <Plus className="w-3.5 h-3.5 mr-1" />
                  Add
                </Button>
              </AccordionTrigger>
              <AccordionContent className="px-4 pt-2 pb-3">
                {categoryContacts.length === 0 ? (
                  <p className="text-xs text-muted-foreground text-center py-4">
                    No contacts assigned to {category.label}. Click &ldquo;Add&rdquo; to create one.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {categoryContacts.map((contact) => {
                      const seat = seatForContact(contact);
                      return (
                        <ContactCard
                          key={contact.id}
                          contact={contact}
                          isPrimary={!!(contact.isPrimaryOverall || contact.isPrimary)}
                          seatStatus={seat.status}
                          seatStatusResolved={seatStatusResolved}
                          inviteDueDate={seat.inviteDueDate}
                          onTogglePrimary={() => handleTogglePrimary(contact)}
                          onEdit={() => handleOpenEdit(contact)}
                          onDelete={() => handleDeleteContact(contact)}
                          onInvite={
                            onInviteContact
                              ? () => onInviteContact(contact)
                              : undefined
                          }
                          onGiveSeat={() => setContactPendingSeat(contact)}
                        />
                      );
                    })}
                  </div>
                )}
              </AccordionContent>
            </AccordionItem>
          );
        })}

        {/* External HR / Administrator accordion */}
        <AccordionItem
          value="external-hr"
          className="border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800 overflow-hidden"
        >
          <AccordionTrigger className="px-4 py-3 hover:no-underline bg-gray-50/80 dark:bg-gray-800/80 data-[state=open]:bg-gray-50/80 dark:data-[state=open]:bg-gray-800/80">
            <div className="flex items-center gap-2 flex-1">
              <Users className="w-5 h-5 text-amber-500" />
              <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                {externalContacts.length}
              </Badge>
              <span className="text-base font-semibold">External HR / Administrator</span>
            </div>
            <Button
              size="sm"
              variant="ghost"
              className="mr-2"
              onClick={(e) => {
                e.stopPropagation();
                onAddContact(null, {
                  contactType: "team_support",
                  external: true,
                });
              }}
            >
              <Plus className="w-3.5 h-3.5 mr-1" />
              Add
            </Button>
          </AccordionTrigger>
          <AccordionContent className="px-4 pt-2 pb-3">
            {externalContacts.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-4">
                No external HR contacts. Click &ldquo;Add&rdquo; to create one.
              </p>
            ) : (
              <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {externalContacts.map((contact) => {
                  const seat = seatForContact(contact);
                  return (
                    <ContactCard
                      key={contact.id}
                      contact={contact}
                      isPrimary={!!(contact.isPrimaryOverall || contact.isPrimary)}
                      seatStatus={seat.status}
                      seatStatusResolved={seatStatusResolved}
                      inviteDueDate={seat.inviteDueDate}
                      onTogglePrimary={() => handleTogglePrimary(contact)}
                      onEdit={() => handleOpenEdit(contact)}
                      onDelete={() => handleDeleteContact(contact)}
                      onInvite={
                        onInviteContact ? () => onInviteContact(contact) : undefined
                      }
                      onGiveSeat={() => setContactPendingSeat(contact)}
                    />
                  );
                })}
              </div>
            )}
          </AccordionContent>
        </AccordionItem>
      </Accordion>

      {/* Edit Contact Dialog */}
      <EditContactDialog
        open={isEditModalOpen}
        onOpenChange={setIsEditModalOpen}
        contact={editingContact}
        existingContacts={contacts}
        onSave={handleSaveContact}
        companyName={companyData.companyName || ""}
        companyLogo={companyData.companyLogo?.url || ""}
        brandColor={companyData.primaryColor || "#1F3A60"}
        secondaryColor={companyData.secondaryColor || "#6B7280"}
        appointmentLink={companyData.appointmentLink || ""}
        planId={planId}
      />

      {/* "Give Team Seat" — promotes a Key Contact into a paid Team Member seat. The same dialog
          and endpoint the Edit Benefit Contacts tab uses, so a person added here and a person
          added there are granted identically. */}
      <GiveTeamSeatDialog
        contact={contactPendingSeat}
        onOpenChange={(open) => {
          if (!open) setContactPendingSeat(null);
        }}
        onGranted={() => setSeatRefreshKey((key) => key + 1)}
        planId={planId}
      />

      {/* Delete Contact confirmation dialog */}
      <ConfirmDialog
        open={!!deleteContact}
        onOpenChange={(open) => {
          if (!open) setDeleteContact(null);
        }}
        onConfirm={confirmDeleteContact}
        title="Delete contact?"
        description={
          deleteContact
            ? `Are you sure you want to delete "${
                deleteContact.firstName || deleteContact.lastName
                  ? `${deleteContact.firstName || ""} ${deleteContact.lastName || ""}`.trim()
                  : deleteContact.name || "Unnamed Contact"
              }"? This action cannot be undone.`
            : ""
        }
        confirmText="Delete"
        variant="destructive"
      />
    </div>
  );
}

// Edit Compliance Documents Section (no accordion wrapper - controlled by parent tab)
// Mirrors the wizard Step 4 compliance documents UI (Upload / List / Preview tabs),
// wired to the edit-client's documentsData + onDocumentsChange.
function EditComplianceDocumentsSection({
  documentsData,
  companyData,
  onDocumentsChange,
  validationErrors = {},
  clientId,
  onPendingReviewCountChange,
}: {
  documentsData: ComplianceDocumentsData;
  companyData: CompanyBasicsData;
  onDocumentsChange: (field: keyof ComplianceDocumentsData, value: any) => void;
  validationErrors?: Record<string, string[]>;
  clientId?: string;
  /** Reports how many newly-uploaded documents are still awaiting the
   *  confirmation checkbox in the review step (0 = none pending). */
  onPendingReviewCountChange?: (count: number) => void;
}) {
  const retirementPlanDocuments = documentsData.retirementPlanDocuments || [];
  const primaryColor = companyData.primaryColor || "#002B5B";
  const secondaryColor = companyData.secondaryColor || "#E6C47A";
  const companyName = companyData.companyName || "Plan";

  // Latest documents ref — always apply edits to the freshest state (avoids stale
  // closures when saving from the Preview tab after a tab switch).
  const retirementPlanDocumentsRef = useRef(retirementPlanDocuments);
  retirementPlanDocumentsRef.current = retirementPlanDocuments;

  /** Remove duplicate documents by id (keep first occurrence). */
  const dedupeDocumentsById = (docs: Document[]): Document[] =>
    docs.filter(
      (doc, index, self) => index === self.findIndex((d) => d.id === doc.id),
    );

  // Track whether documents are currently being uploaded (disable tab switching)
  const [isUploading, setIsUploading] = useState(false);

  // Pending document deletion (awaiting confirmation dialog)
  const [deleteConfirm, setDeleteConfirm] = useState<{
    id: string;
    title: string;
  } | null>(null);

  // Store selected language to persist during re-renders (controlled state)
  const [selectedLanguage, setSelectedLanguage] = useState<"EN" | "ES">("EN");

  // Tabs state — "upload" is the first (default) tab
  const [activeTab, setActiveTab] = useState("upload");
  const [sortColumn, setSortColumn] = useState<SortColumn>("uploadedAt");
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewDocument, setPreviewDocument] = useState<{
    id: string;
    title: string;
    blobUrl?: string;
  } | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  // Language state for Document Preview
  const [previewLanguage, setPreviewLanguage] = useState<"EN" | "ES">("EN");
  const [activeCategory, setActiveCategory] =
    useState<BenefitsCategory>("Retirement");

  // Ref for the preview cards container — used to replay the fade/slide animation
  // in place when the active category changes (no remount, so DocumentPreviewTab
  // keeps its state like the dismissed overview banner).
  const previewCardsRef = useRef<HTMLDivElement>(null);
  const lastAnimatedCategoryRef = useRef(activeCategory);

  // Replay the fade + slide-up animation on inner category switches.
  useEffect(() => {
    if (activeCategory === lastAnimatedCategoryRef.current) return;
    lastAnimatedCategoryRef.current = activeCategory;
    const el = previewCardsRef.current;
    if (!el) return;
    el.animate(
      [
        { opacity: 0, transform: "translateY(12px)" },
        { opacity: 1, transform: "translateY(0)" },
      ],
      { duration: 350, easing: "ease-out", fill: "both" },
    );
  }, [activeCategory]);

  // Preview tab: only benefit categories (no "All Docs" - hub preview shows by category)
  const benefitCategories: BenefitsCategory[] = [
    "Retirement",
    "Group Health",
    "Group Life",
    "Other Benefits",
  ];

  // Get available languages from documents
  const availableLanguages = useMemo<("EN" | "ES")[]>(() => {
    const languages = new Set<"EN" | "ES">();
    retirementPlanDocuments.forEach((doc) => {
      const lang = (doc.language as "EN" | "ES") || "EN";
      languages.add(lang);
    });
    return Array.from(languages).sort((a, b) => {
      // EN first, then ES (preview toggle order)
      if (a === "EN" && b === "ES") return -1;
      if (a === "ES" && b === "EN") return 1;
      return 0;
    });
  }, [retirementPlanDocuments]);

  // Sync previewLanguage with available languages
  // If current language is not available, switch to first available language
  useEffect(() => {
    if (availableLanguages.length > 0) {
      // If current previewLanguage is not in availableLanguages, switch to first available
      if (!availableLanguages.includes(previewLanguage)) {
        setPreviewLanguage(availableLanguages[0]);
      }
    }
  }, [availableLanguages, previewLanguage]);

  // Convert documents to RetirementDocumentItem format for DocumentPreviewTab
  const retirementDocs = useMemo<RetirementDocumentItem[]>(() => {
    const mappedDocs = retirementPlanDocuments.map((doc) => {
      const isDatabaseId =
        typeof doc.id === "string" &&
        /^[0-9a-fA-F]{24}$/.test(doc.id) &&
        !doc.id.startsWith("doc-") &&
        !doc.id.startsWith("plan-doc-") &&
        !doc.id.startsWith("optional-doc-") &&
        !doc.id.startsWith("temp-");

      let href: string;
      if (isDatabaseId) {
        href = `/api/documents/${doc.id}/view`;
      } else if ((doc as any).storageKey) {
        href = `/api/r2/signed-url?key=${encodeURIComponent((doc as any).storageKey)}&redirect=1`;
      } else {
        href = doc.file || "";
      }

      return {
        id: doc.id,
        title: doc.name,
        description: doc.shortDescription || doc.name,
        href: href,
        language: (doc.language as "EN" | "ES") || "EN",
        category: doc.category,
        categorySuggested: doc.categorySuggested,
        categoryConfidence: doc.categoryConfidence,
        meta: {
          id: doc.id,
          type: "Document",
          uploadedAt: (doc as any).uploadedAt || new Date().toISOString(),
        },
        onDelete: () => {
          handleDeleteClick(doc.id, doc.name);
        },
        onDownload: () => {
          handleDownload(doc.id, doc.originalFileName || doc.name);
        },
      };
    });

    // Filter by current language (single language per preview; order EN before ES when both exist in data)
    const filteredByLang = mappedDocs
      .filter((doc) => doc.language === previewLanguage)
      .sort((a, b) => {
        if (a.language === "EN" && b.language === "ES") return -1;
        if (a.language === "ES" && b.language === "EN") return 1;
        return 0;
      });

    // Filter by active category (Preview mimics hub - no "All Docs")
    return filteredByLang.filter((doc) => {
      // Find the original doc to check its category
      const originalDoc = retirementPlanDocuments.find((d) => d.id === doc.id);
      return originalDoc?.category === activeCategory;
    });
  }, [retirementPlanDocuments, previewLanguage, activeCategory]);

  // Preview: show all benefit categories (even if empty) so the filter bar is always visible
  const previewCategories = useMemo<BenefitsCategory[]>(() => {
    return benefitCategories;
  }, []);

  // When switching to Preview tab: default to Retirement or first category with docs
  // Also reset if current category no longer has docs
  useEffect(() => {
    if (activeTab === "preview" && previewCategories.length > 0) {
      const defaultCat = previewCategories.includes("Retirement")
        ? "Retirement"
        : previewCategories[0];
      setActiveCategory((prev) =>
        previewCategories.includes(prev) ? prev : defaultCat,
      );
    }
  }, [activeTab, previewCategories]);

  // Convert documents to DocumentsModuleDocument format for DocumentListTab
  const documentsForList = useMemo<DocumentsModuleDocument[]>(() => {
    return retirementPlanDocuments.map((doc) => ({
      id: doc.id,
      title: doc.name,
      fileName: doc.originalFileName || doc.name,
      type: "Document",
      uploadedAt: (doc as any).uploadedAt || new Date().toISOString(),
      client: {
        id: "current-plan",
        companyName: companyName,
      },
      category: doc.category,
      categorySuggested: doc.categorySuggested,
      categoryConfidence: doc.categoryConfidence,
      expirationDate: doc.expirationDate,
      language: doc.language === "ES" ? "ES" : "EN",
    }));
  }, [retirementPlanDocuments, companyName]);

  // Sort documents for list view
  const sortedDocuments = useMemo(() => {
    return [...documentsForList].sort((a, b) => {
      let aValue: any = a[sortColumn];
      let bValue: any = b[sortColumn];

      if (sortColumn === "uploadedAt" || sortColumn === "expirationDate") {
        aValue = aValue ? new Date(aValue).getTime() : 0;
        bValue = bValue ? new Date(bValue).getTime() : 0;
      } else if (sortColumn === "client") {
        aValue = a.client.companyName?.toLowerCase() || "";
        bValue = b.client.companyName?.toLowerCase() || "";
      } else {
        aValue = aValue?.toString().toLowerCase() || "";
        bValue = bValue?.toString().toLowerCase() || "";
      }

      if (sortDirection === "asc") {
        return aValue > bValue ? 1 : -1;
      } else {
        return aValue < bValue ? 1 : -1;
      }
    });
  }, [documentsForList, sortColumn, sortDirection]);

  const handleSort = (column: SortColumn) => {
    if (sortColumn === column) {
      setSortDirection(sortDirection === "asc" ? "desc" : "asc");
    } else {
      setSortColumn(column);
      setSortDirection("asc");
    }
  };

  // Open the "Are you sure?" confirmation dialog before deleting.
  const handleDeleteClick = (documentId: string, documentTitle: string) => {
    setDeleteConfirm({ id: documentId, title: documentTitle });
  };

  // Perform the actual deletion after the user confirms.
  const confirmDelete = async () => {
    const pending = deleteConfirm;
    if (!pending) return;
    const currentDocs = retirementPlanDocumentsRef.current;
    const doc = currentDocs.find((d) => d.id === pending.id);
    if (doc?.storageKey) {
      await deleteFromR2(doc.storageKey);
    }
    onDocumentsChange(
      "retirementPlanDocuments",
      currentDocs.filter((d) => d.id !== pending.id),
    );
    toast.success(`"${pending.title}" deleted`);
  };

  const handleSaveEdit = async (
    docId: string,
    title: string,
    description: string,
    file?: File,
    category?: BenefitsCategory,
  ) => {
    const currentDocs = retirementPlanDocumentsRef.current;
    const targetDoc = currentDocs.find((d) => d.id === docId);

    // Detect a benefit category change so we can hop the Preview tab to the new
    // category's inner tab and confirm the move with a success toast.
    const categoryChanged =
      category !== undefined && category !== targetDoc?.category;
    const validTabCategory =
      categoryChanged &&
      benefitCategories.includes(category as BenefitsCategory);

    // Replacement file: prefer R2 (mirrors compliance-documents-upload), falling
    // back to base64 so the preview still works when R2 isn't configured.
    let fileData: string | undefined;
    let originalFileName: string | undefined;
    let storageKey: string | undefined;

    if (file) {
      if (clientId) {
        try {
          const { uploadFileToR2 } = await import("@/lib/upload-to-r2");
          const key = await uploadFileToR2({
            file,
            purpose: "document",
            clientId,
            fileName: file.name,
            category: category ?? targetDoc?.category ?? undefined,
          });
          if (key) {
            storageKey = key;
            fileData = "r2:stored";
            originalFileName = file.name;
          }
        } catch (err) {
          console.error("R2 upload failed, falling back to base64:", err);
        }
      }
      if (!storageKey) {
        try {
          const reader = new FileReader();
          fileData = await new Promise<string>((resolve, reject) => {
            reader.onload = (e) => {
              const result = e.target?.result as string;
              resolve(result);
            };
            reader.onerror = reject;
            reader.readAsDataURL(file);
          });
          originalFileName = file.name;
        } catch (error) {
          console.error("Error reading file:", error);
          toast.error("Failed to read file");
          return;
        }
      }
    }

    // Use ref so we always apply to the latest state (avoids stale closure when
    // saving from the Preview tab after a tab switch)
    const updatedDocuments = currentDocs.map((doc) =>
      doc.id === docId
        ? {
            ...doc,
            name: title,
            shortDescription: description,
            ...(fileData !== undefined && { file: fileData }),
            ...(originalFileName !== undefined && { originalFileName }),
            ...(storageKey !== undefined && { storageKey }),
            ...(category !== undefined && { category: category as BenefitsCategory }),
          }
        : doc,
    );

    // Persist to the server so the edit survives a page refresh. Only persisted
    // (Mongo) documents can be PATCHed individually; temp documents (doc-*,
    // plan-doc-*, etc.) are saved when the client is saved via Save Changes.
    const isPersistedMongoId =
      typeof docId === "string" &&
      /^[0-9a-fA-F]{24}$/.test(docId) &&
      !docId.startsWith("doc-") &&
      !docId.startsWith("plan-doc-") &&
      !docId.startsWith("optional-doc-") &&
      !docId.startsWith("temp-");

    if (isPersistedMongoId) {
      try {
        const body: Record<string, unknown> = {
          title,
          shortDescription: description,
        };
        if (category !== undefined) {
          body.category = category;
        }
        if (storageKey) {
          body.storageKey = storageKey;
          body.fileName = originalFileName;
        }
        const res = await fetch(`/api/documents/${docId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          console.error("Failed to persist document edit:", err);
          toast.error("Failed to save document to the server");
          return;
        }
      } catch (err) {
        console.error("Failed to persist document edit:", err);
        toast.error("Failed to save document to the server");
        return;
      }
    }

    // Apply the edit locally + Preview-tab navigation + success toast only AFTER
    // the server save has completed. This keeps the card (and its Save spinner)
    // visible in its current category until the save finishes — otherwise the doc
    // moves categories in local state while the tab is still on the old category,
    // producing a brief empty Preview list and hiding the spinner.
    onDocumentsChange("retirementPlanDocuments", updatedDocuments);
    if (validTabCategory && category) {
      setActiveCategory(category as BenefitsCategory);
    }
    toast.success(
      validTabCategory
        ? `Document updated & moved to ${category}`
        : "Document updated successfully",
    );
  };

  const handleDownload = async (documentId: string, fileName: string) => {
    const doc = retirementPlanDocumentsRef.current.find(
      (d) => d.id === documentId,
    );
    if (!doc || !doc.file) {
      toast.error("Document not found or file is missing");
      return;
    }

    try {
      if (doc.file.startsWith("data:")) {
        const response = await fetch(doc.file);
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download =
          fileName || doc.originalFileName || doc.name || "document";
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        window.URL.revokeObjectURL(url);
      } else if (doc.file.startsWith("/api/")) {
        const response = await fetch(doc.file);
        if (!response.ok) {
          toast.error("Failed to download document");
          return;
        }
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download =
          fileName || doc.originalFileName || doc.name || "document";
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        window.URL.revokeObjectURL(url);
      } else {
        const link = document.createElement("a");
        link.href = doc.file;
        link.download =
          fileName || doc.originalFileName || doc.name || "document";
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      }
    } catch (error) {
      console.error("Error downloading document:", error);
      toast.error("An error occurred while downloading the document");
    }
  };

  const handlePreview = async (
    documentIdOrDoc: string | RetirementDocumentItem,
    title?: string,
  ) => {
    let documentId: string;
    let documentTitle: string;

    if (typeof documentIdOrDoc === "string") {
      documentId = documentIdOrDoc;
      documentTitle = title || "Document";
    } else {
      documentId = documentIdOrDoc.meta?.id || documentIdOrDoc.id;
      documentTitle = documentIdOrDoc.title;
    }

    setIsLoadingPreview(true);
    setPreviewOpen(true);

    try {
      const doc = retirementPlanDocumentsRef.current.find(
        (d) => d.id === documentId,
      );
      if (!doc || !doc.file) {
        toast.error("Document not found");
        setPreviewOpen(false);
        return;
      }

      let blob: Blob;
      if (doc.file.startsWith("data:")) {
        const response = await fetch(doc.file);
        blob = await response.blob();
      } else if (doc.file.startsWith("/api/")) {
        const response = await fetch(doc.file);
        if (!response.ok) {
          toast.error("Failed to load document preview");
          setPreviewOpen(false);
          return;
        }
        blob = await response.blob();
      } else {
        const response = await fetch(doc.file);
        blob = await response.blob();
      }

      const blobUrl = URL.createObjectURL(blob);
      setPreviewDocument({ id: documentId, title: documentTitle, blobUrl });
    } catch (error) {
      console.error("Preview error:", error);
      toast.error("Failed to load document preview");
      setPreviewOpen(false);
    } finally {
      setIsLoadingPreview(false);
    }
  };

  const getDocumentType = (doc: DocumentsModuleDocument) => {
    return doc.type || "Document";
  };

  const refreshDocuments = () => {
    // Force re-render by updating state
    onDocumentsChange("retirementPlanDocuments", [
      ...retirementPlanDocumentsRef.current,
    ]);
  };

  const handleEditFromList = (documentId: string, title: string) => {
    // Switch to preview tab and trigger edit for the document
    setActiveTab("preview");
    // The edit will be triggered automatically when the document is rendered in preview mode
    setTimeout(() => {
      window.dispatchEvent(
        new CustomEvent("editDocument", {
          detail: { documentId },
        }),
      );
    }, 100);
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      {/* Where this plan stands against the 9-per-benefit, per-language cap — the
          same strip the Documents page and Create Client's Step 4 show, so the limit
          is visible here too and not discovered on the tenth upload. */}
      <DocumentCapacityStrip documents={retirementPlanDocuments} />
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList>
          <TabsTrigger value="upload">Upload</TabsTrigger>
          <TabsTrigger value="list" disabled={isUploading}>
            List
            <TabCount count={sortedDocuments.length} />
          </TabsTrigger>
          <TabsTrigger value="preview" disabled={isUploading}>Preview</TabsTrigger>
        </TabsList>

        <TabsContent value="upload" className="mt-4">
          <ComplianceDocumentsUpload
            clientId={clientId}
            hideCategoryReview
            initialDocuments={retirementPlanDocuments}
            onDocumentsChange={(docs) => {
              const deduped = dedupeDocumentsById(docs);
              if (deduped.length > retirementPlanDocuments.length) {
                setActiveTab("list");
              }
              onDocumentsChange("retirementPlanDocuments", deduped);
            }}
            onUploadingChange={setIsUploading}
            brandColor={primaryColor}
            accentColor={secondaryColor}
            showPreview={false}
            showInfoCard={true}
            language={selectedLanguage}
            onLanguageChange={setSelectedLanguage}
            compact={true}
            onPendingReviewCountChange={onPendingReviewCountChange}
            // Edit Client autosaves the plan and reports that save through its
            // own autosave toast; the review confirm must not fire a premature
            // "N document(s) added" success before the save completes.
            suppressReviewConfirmToast
          />
        </TabsContent>

        <TabsContent value="list" className="mt-6">
          <DismissibleAlert
            alertKey="plan-documents-overview-edit-client-list"
            className="mb-6 border-blue-200 bg-blue-50 dark:border-blue-800 dark:bg-blue-950/30"
          >
            <AlertTitle className="text-sm font-semibold text-blue-800 dark:text-blue-300">
              Plan Documents Overview
            </AlertTitle>
            <AlertDescription className="text-xs text-blue-700 dark:text-blue-400">
              Review all uploaded plan documents, forms, and notices below. Use the column headers to sort, and expand rows to preview or edit. Documents with missing categories will need to be assigned before proceeding.
            </AlertDescription>
          </DismissibleAlert>
          <DocumentListTab
            selectedPlan="current-plan"
            isLoading={false}
            documents={sortedDocuments}
            sortColumn={sortColumn}
            sortDirection={sortDirection}
            onSort={handleSort}
            onPreview={(id, title) => handleEditFromList(id, title)}
            getDocumentType={getDocumentType}
            onDelete={(id, name) => handleDeleteClick(id, name)}
            onDownload={(id, name) => handleDownload(id, name)}
            compact
            hideUploadedTime
            showActionTooltips
            showDirectEditDelete
            // The tab already frames the list: no "Document List" heading and
            // no border around it.
            embedded
            onEdit={(id, title, updates) => {
              if (updates?.category !== undefined) {
                const docIndex = retirementPlanDocumentsRef.current.findIndex(
                  (d) => d.id === id,
                );
                if (docIndex !== -1) {
                  const newDocs = [...retirementPlanDocumentsRef.current];
                  newDocs[docIndex] = {
                    ...newDocs[docIndex],
                    category: updates.category as BenefitsCategory,
                  };
                  onDocumentsChange("retirementPlanDocuments", newDocs);
                  const isPersistedMongoId =
                    typeof id === "string" && /^[0-9a-fA-F]{24}$/.test(id);
                  if (isPersistedMongoId && clientId) {
                    void fetch(`/api/documents/${id}`, {
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ category: updates.category }),
                    }).then(async (res) => {
                      if (!res.ok) {
                        const err = await res.json().catch(() => ({}));
                        console.error("Failed to persist document category:", err);
                        toast.error("Could not save category to server");
                      }
                    });
                  }
                  toast.success("Category updated");
                }
              } else {
                handleEditFromList(id, title);
              }
            }}
            availableCategories={[
              "Retirement",
              "Group Health",
              "Group Life",
              "Other Benefits",
            ]}
          />
        </TabsContent>

        <TabsContent value="preview" className="mt-6 pb-24 animate-fade-in-up">
          {/* Language Switcher */}
          {availableLanguages.length > 1 && (
            <div className="mb-6 flex flex-wrap gap-2">
              {availableLanguages.map((lang) => {
                const isActive = previewLanguage === lang;
                return (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => {
                      setPreviewLanguage(lang);
                    }}
                    aria-pressed={isActive}
                    className={`inline-flex items-center gap-1.5 rounded-full px-5 py-2 text-[16px] leading-tight font-red-hat font-semibold border-2 transition-colors ${
                      isActive
                        ? "bg-accent-blue text-white border-accent-blue shadow-sm"
                        : "bg-white text-[#002B5B] border-[#D1D5DB] hover:bg-gray-50 dark:bg-transparent dark:text-gray-300 dark:border-gray-600 dark:hover:bg-white/10"
                    }`}
                  >
                    {isActive && (
                      <Check className="w-4 h-4" strokeWidth={3} aria-hidden="true" />
                    )}
                    {lang === "EN" ? "ENGLISH" : "ESPAÑOL"}
                  </button>
                );
              })}
            </div>
          )}

          {/* Category Filter Tabs - only benefit categories (no All Docs as category; Preview mimics hub) */}
          <div className="mb-8 flex flex-wrap gap-2 border-b pb-4">
            {previewCategories.map((cat) => {
              const isActive = activeCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setActiveCategory(cat)}
                  className={`px-4 py-2 text-[14px] font-semibold transition-all relative ${
                    isActive
                      ? "text-accent-blue dark:text-accent-blue"
                      : "text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
                  }`}
                >
                  {cat === "Other Benefits" ? "Other" : cat}
                  {isActive && (
                    <div className="absolute bottom-[-17px] left-0 right-0 h-[3px] rounded-t-full bg-accent-blue" />
                  )}
                </button>
              );
            })}
          </div>

          <div ref={previewCardsRef}>
            {retirementDocs.length === 0 ? (
              <div className="flex items-center justify-center py-20">
                <p className="text-gray-600 text-lg dark:text-gray-400">
                  No documents found.
                </p>
              </div>
            ) : (
              <DocumentPreviewTab
                selectedPlan="current-plan"
                isLoading={false}
                documents={retirementDocs}
                onDelete={handleDeleteClick}
                onDownload={handleDownload}
                onDocumentsChange={refreshDocuments}
                showWizardNextHint={true}
                onSaveEdit={handleSaveEdit}
                brandColor={primaryColor}
                accentColor={secondaryColor}
              />
            )}
          </div>
        </TabsContent>
      </Tabs>

      {/* Document Preview Modal */}
      <DocumentPreviewModal
        isOpen={previewOpen}
        onClose={() => {
          setPreviewOpen(false);
          setPreviewDocument(null);
        }}
        document={previewDocument}
        isLoading={isLoadingPreview}
      />

      {/* Delete confirmation dialog */}
      <ConfirmDialog
        open={!!deleteConfirm}
        onOpenChange={(open) => {
          if (!open) setDeleteConfirm(null);
        }}
        onConfirm={confirmDelete}
        title="Delete document?"
        description={
          deleteConfirm
            ? `Are you sure you want to delete "${deleteConfirm.title}"? This action cannot be undone.`
            : ""
        }
        confirmText="Delete"
        variant="destructive"
      />
    </div>
  );
}

// ============================================================================
// Main Page Component
// ============================================================================

const EDIT_TABS = [
  { id: "company", label: "Branding" },
  { id: "preview", label: "Preview" },
  { id: "contacts", label: "Key Contacts" },
  { id: "documents", label: "Documents" },
  { id: "disclaimers", label: "Disclosures" },
] as const;

type EditTabId = (typeof EDIT_TABS)[number]["id"];

export default function EditClientPage() {
  const router = useRouter();
  const { setTitle } = usePageTitleContext();

  const {
    client,
    clientId,
    loading,
    saving,
    error,
    showPreview,
    companyData,
    clientStatus,
    keyContacts,
    keyContactsDisplayStyle,
    keyContactsMobileDisplayStyle,
    welcomeData,
    documentsData,
    disclaimers,
    setShowPreview,
    setClientStatus,
    setKeyContacts,
    setKeyContactsDisplayStyle,
    setKeyContactsMobileDisplayStyle,
    setDisclaimers,
    handleInputChange,
    handleWelcomeChange,
    handleDocumentsChange,
    handleHeadshotUpload,
    handleHeadshotRemove,
    handleFileUpload,
    handleFileRemove,
    handleSave,
    isFormValid,
    getValidationErrors,
    categoryPortalVisibility,
    setCategoryPortalVisibility,
  } = useEditClient();

  // Owner/Admin only: the seat grant is offered only to a viewer who may manage the team.
  // The API refuses anyone else regardless of what is rendered.
  const { canManageTeam } = useViewerAccess();

  // Comments: the whole plan is a comment surface, anchored per tab (see the
  // CommentAnchor around <Tabs> below). A saved plan — including a Draft — always exists.
  useCommentSurface({
    clientId: clientId || "",
    targetType: "plan",
    persisted: true,
  });

  // Cross-page plan selection: opening a plan's Edit Plan page records it as
  // the dashboard-wide selection, so navigating to Documents, Marketing,
  // Meetings, Benefits, etc. opens on this same plan.
  useEffect(() => {
    if (!client || !clientId || loading || error) return;
    persistPlanSelection("plans", clientId);
  }, [client, clientId, loading, error]);

  const [activeTab, setActiveTab] = useState<EditTabId>("company");
  // Deep links may target a tab, e.g. "/edit-client/<id>?tab=disclaimers" from the
  // dashboard's Needs Attention panel, or "?tab=contacts" from the client list. Read via
  // window.location rather than useSearchParams so the page needs no Suspense boundary,
  // matching how the Documents page reads its own `tab` param. Unknown values are ignored
  // and leave the default "company" tab in place.
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("tab");
    if (!requested) return;
    if (EDIT_TABS.some((tab) => tab.id === requested)) {
      setActiveTab(requested as EditTabId);
    }
  }, []);
  // True while the Preview tab inline Editing Panel is open (dispatched as
  // step5EditorStateChange). Used to right-align the Edit Page tabs.
  const [planEditorOpen, setPlanEditorOpen] = useState(false);
  useEffect(() => {
    const handler = (e: any) => setPlanEditorOpen(!!e?.detail?.isOpen);
    window.addEventListener("step5EditorStateChange" as any, handler);
    return () =>
      window.removeEventListener("step5EditorStateChange" as any, handler);
  }, []);
  const [isLogoModalOpen, setIsLogoModalOpen] = useState(false);
  const [isNewModalOpen, setIsNewModalOpen] = useState(false);
  const [isPreviewLayoutModalOpen, setIsPreviewLayoutModalOpen] =
    useState(false);
  // Number of newly-uploaded documents still awaiting the "I confirm these
  // documents are accurate..." checkbox. Blocks Save Changes until confirmed.
  const [pendingDocumentUploads, setPendingDocumentUploads] = useState(0);
  // In-flight brand-image uploads (crop → R2). Autosave and explicit saves wait
  // for these so the PUT carries the R2 key rather than the editor's
  // multi-megabyte data URL, which Vercel rejects with a 413 before the route
  // even runs.
  const [pendingBrandImageUploads, setPendingBrandImageUploads] = useState(0);
  const pendingBrandImageUploadsRef = useRef<Promise<void>>(Promise.resolve());
  // Step 1 (Company Basics) error scroll-to target. Set when Save finds missing
  // required fields; the effect below switches to the Company tab and scrolls.
  const [step1ScrollTarget, setStep1ScrollTarget] = useState<string | null>(null);
  // Tab 2 (Preview) field to scroll to after a failed Save.
  const [tab2ScrollField, setTab2ScrollField] = useState<string | null>(null);

  // Invite Collaborator (T5's action, hosted on the saved plan). The tab header opens
  // it empty; a contact's own row opens it pre-filled from what that contact already
  // covers, so the invite starts where the advisor was looking.
  const [isInviteOpen, setIsInviteOpen] = useState(false);
  const [invitePrefill, setInvitePrefill] = useState<{
    name?: string | null;
    email?: string | null;
    categories?: string[];
  } | null>(null);

  const openInviteForContact = useCallback((contact: KeyContact) => {
    // A contact can carry several categories; both spellings are read because older
    // rows only ever set the singular field.
    const categories =
      (contact.benefitsCategories ?? []).length > 0
        ? (contact.benefitsCategories as string[])
        : contact.benefitsCategory
          ? [contact.benefitsCategory as string]
          : [];
    setInvitePrefill({
      name:
        [contact.firstName, contact.lastName].filter(Boolean).join(" ").trim() ||
        contact.name ||
        null,
      email: contact.email ?? null,
      categories,
    });
    setIsInviteOpen(true);
  }, []);

  /**
   * The plan's Custom benefit, as the Invite dialog's "Which sections may they complete?"
   * list offers it.
   *
   * A Custom benefit is a `Benefit` row stored under "Company / Plan Sponsor" and named by
   * the advisor, so it is read from that same row — the source `listPlanCustomBenefits`
   * feeds the Manage Access picker, which is the list this one is meant to match.
   * `isPlaceholderBenefitName` keeps the hub's storage label and its generated
   * "Welcome to …" headline out of the list: neither is a name an advisor would recognise,
   * and a plan with no Custom benefit simply offers the canonical categories.
   */
  const { data: inviteCustomBenefitResponse } = useSWR(
    clientId
      ? `/api/clients/${clientId}/benefits/${encodeURIComponent(
          "Company / Plan Sponsor",
        )}`
      : null,
    (url: string) => fetch(url).then((r) => r.json()),
    { revalidateOnFocus: false },
  );
  const inviteCustomBenefitOptions = useMemo<
    InviteCustomBenefitOption[] | undefined
  >(() => {
    const title = String(
      inviteCustomBenefitResponse?.benefit?.title ?? "",
    ).trim();
    if (!clientId || !title || isPlaceholderBenefitName(title)) return undefined;
    return [
      {
        planId: clientId,
        planName: companyData.companyName || "this plan",
        title,
      },
    ];
  }, [clientId, inviteCustomBenefitResponse, companyData.companyName]);

  /**
   * The plan's Collaborators — the free external people assigned to it.
   *
   * Listed in the Collaborators section so an invite is visible after it is sent: until
   * it is accepted the person reads "Invite Pending". Team Members are filtered out —
   * their home is Settings → People & Access, and a seat holder is not what this section
   * is about (the same rule Edit Benefit's Contacts step applies).
   *
   * The key is STABLE, and refreshes go through `mutate` rather than a cache-busting
   * parameter. A changing key leaves `data` undefined for the duration of the fetch,
   * which blanks the list — and, because the header action and the full-width card branch
   * on the count, flashes the invite card back in for a few seconds mid-resend.
   */
  const collaboratorAssignmentsKey = clientId
    ? `/api/teammates/plan-assignments?planId=${encodeURIComponent(clientId)}`
    : null;
  const {
    data: collaboratorAssignmentsData,
    mutate: refreshCollaborators,
  } = useSWR(
    collaboratorAssignmentsKey,
    (url: string) =>
      fetch(url, { cache: "no-store" }).then((response) =>
        response.ok ? response.json() : { assignments: [] },
      ),
    { revalidateOnFocus: false },
  );
  const planCollaborators = useMemo<PlanCollaboratorRow[]>(
    () =>
      (
        (collaboratorAssignmentsData?.assignments ?? []) as PlanCollaboratorRow[]
      ).filter((person) => person.personType !== "team_member"),
    [collaboratorAssignmentsData],
  );

  /**
   * The Collaborators accordion set: the categories the Contacts above use, minus
   * "External HR / Administrator" and minus "Company / Plan Sponsor".
   *
   * Nobody is invited to collaborate on the plan-sponsor contact itself. A Custom benefit,
   * however, is STORED under the "Company / Plan Sponsor" key — the Custom hub's — with
   * the advisor's own name for the benefit written beside it, so its people get a group of
   * their own, labelled with that name, instead of a "Company / Plan Sponsor" header.
   */
  const collaboratorCategoryGroups = useMemo<CollaboratorCategoryGroup[]>(() => {
    const groups: CollaboratorCategoryGroup[] = CATEGORY_ACCORDIONS.filter(
      // "Other Benefits" is not one a collaborator is scoped in here, so it is left out —
      // the Contacts accordions above still show it.
      (category) => String(category.id) !== "Other Benefits",
    ).map((category) => ({
      id: String(category.id),
      label: category.label,
      icon: category.icon,
    }));

    const customTitle = (inviteCustomBenefitOptions?.[0]?.title ?? "").trim();
    const hasCustomKey = planCollaborators.some((person) =>
      person.categories.some(
        (category) =>
          category.trim().toLowerCase() ===
          CUSTOM_BENEFIT_CATEGORY.toLowerCase(),
      ),
    );
    if (customTitle || hasCustomKey) {
      groups.push({
        id: "custom",
        label: customTitle || "Custom Benefits",
        icon: <Gift className="w-5 h-5 text-accent-blue" />,
        match: [CUSTOM_BENEFIT_CATEGORY],
        prefill: customTitle || CUSTOM_BENEFIT_CATEGORY,
      });
    }
    return groups;
  }, [planCollaborators, inviteCustomBenefitOptions]);

  // The collaborator whose "Resend Request" is in flight, so only that row shows a wait.
  const [resendingProfileId, setResendingProfileId] = useState<string | null>(
    null,
  );

  // The Collaborator whose detail modal is open (opened by clicking their row).
  const [selectedCollaborator, setSelectedCollaborator] =
    useState<CollaboratorDetailPerson | null>(null);

  // The Collaborator whose removal is awaiting confirmation, and whether it is in flight.
  const [pendingDeleteCollaborator, setPendingDeleteCollaborator] =
    useState<PlanCollaboratorRow | null>(null);
  const [deletingCollaborator, setDeletingCollaborator] = useState(false);

  /**
   * Re-deliver a pending collaborator's invitation.
   *
   * The same `resend_invite` action Settings → People & Access uses: a delivery retry, not a
   * new grant, so the link and the assignment are unchanged. A mail failure is reported
   * rather than treated as a failed action (the invitation is still open), and the list is
   * re-read on success so a refreshed window shows its new expiry date.
   */
  const resendCollaboratorInvite = useCallback(
    async (person: PlanCollaboratorRow) => {
      setResendingProfileId(person.profileId);
      try {
        const response = await fetch(
          `/api/teammates/team/${encodeURIComponent(person.profileId)}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "resend_invite" }),
          },
        );
        const body = (await response.json().catch(() => ({}))) as {
          error?: string;
          emailSent?: boolean;
          emailError?: string | null;
          member?: { expiresInDays?: number; refreshedWindow?: boolean };
        };
        if (!response.ok) {
          toast.error(body.error ?? "Could not resend the invitation");
          return;
        }
        const days = body.member?.expiresInDays;
        const windowNote =
          typeof days === "number"
            ? body.member?.refreshedWindow
              ? ` A fresh invitation was issued and expires in ${days} day${
                  days === 1 ? "" : "s"
                }.`
              : ` Their invitation has ${days} day${days === 1 ? "" : "s"} left.`
            : "";
        if (body.emailSent) {
          toast.success(`Invitation re-sent to ${person.email}.${windowNote}`);
          // Re-read in place — not by changing the key — so the list never blanks.
          void refreshCollaborators();
        } else {
          toast.warning(
            body.emailError
              ? `Could not send the invitation: ${body.emailError}`
              : "The invitation was not sent.",
          );
        }
      } catch {
        toast.error("Could not resend the invitation");
      } finally {
        setResendingProfileId(null);
      }
    },
    [refreshCollaborators],
  );

  /**
   * Remove a Collaborator from THIS plan.
   *
   * `DELETE /api/teammates/assignments/:id` is the module's own writer (spec T6 item 1),
   * so access to the plan and its categories ends immediately and the change is audited.
   * The person's profile survives — they may collaborate on another plan, or be invited
   * again later — which is why this is not `removePersonFromOrganization`.
   */
  const confirmDeleteCollaborator = useCallback(async () => {
    const person = pendingDeleteCollaborator;
    if (!person) return;
    setDeletingCollaborator(true);
    try {
      const response = await fetch(
        `/api/teammates/assignments/${encodeURIComponent(person.assignmentId)}`,
        { method: "DELETE" },
      );
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        toast.error(body.error ?? "Could not remove the collaborator");
        return;
      }
      toast.success(`${person.name} was removed from this plan.`);
      // Re-read in place — not by changing the key — so the list never blanks.
      void refreshCollaborators();
    } catch {
      toast.error("Could not remove the collaborator");
    } finally {
      setDeletingCollaborator(false);
    }
  }, [pendingDeleteCollaborator, refreshCollaborators]);

  // Preset for the Add Contact dialog. Entry points just open the dialog with a
  // pre-seeded category/type — the contact is created only when the user saves.
  const [addContactPreset, setAddContactPreset] = useState<{
    open: boolean;
    category: BenefitsCategory | null;
    contactType: "individual" | "team_support";
    external: boolean;
    defaults: Partial<KeyContact>;
  }>({
    open: false,
    category: null,
    contactType: "individual",
    external: false,
    defaults: {},
  });

  const openAddContact = useCallback(
    (
      category: BenefitsCategory | null,
      options?: {
        contactType?: "individual" | "team_support";
        external?: boolean;
      },
    ) => {
      const planOrganizationType =
        (companyData.organizationType as
          | "Advisor Firm"
          | "Client"
          | "Recordkeeper"
          | "Partner/Custom") || "Advisor Firm";

      const description = options?.external
        ? "External HR or administrator contact for benefits support."
        : getDefaultContactDescription(
            planOrganizationType,
            companyData.companyName || "",
            documentsData.recordkeeper || "",
          );

      setAddContactPreset({
        open: true,
        category,
        contactType: options?.contactType ?? "individual",
        external: !!options?.external,
        defaults: {
          orgType: planOrganizationType,
          organization: companyData.companyName || "",
          companyName: companyData.companyName || "",
          companyLogo: companyData.companyLogo?.url || undefined,
          description,
        },
      });
    },
    [companyData, documentsData],
  );

  const handleAddContactSave = useCallback(
    (created: KeyContact) => {
      setKeyContacts([...keyContacts, created]);
    },
    [keyContacts, setKeyContacts],
  );

  // Portal target for the tabs bar – the Header renders <div id="header-tabs-portal" />
  // and we portal the TabsList into it so it appears inside the fixed header while
  // staying within the <Tabs> React context.
  const [headerPortalTarget, setHeaderPortalTarget] =
    useState<HTMLElement | null>(null);
  useEffect(() => {
    setHeaderPortalTarget(document.getElementById("header-tabs-portal"));
  }, []);

  // ── Footer background color state ──
  // Read from the disclaimers envelope first — that is where the portal reads it — with
  // the SAME parser the portal uses, and fall back to company basics for a preference
  // saved by an older build.
  const storedFooterBg = (() => {
    const fromCompany = (companyData as any)?.footerBackground as
      | { mode?: string; customColor?: string }
      | undefined;
    if (fromCompany?.mode) return fromCompany;
    return (
      parseFooterBackgroundPreference((client as any)?.disclaimers) ?? ({} as {
        mode?: string;
        customColor?: string;
      })
    );
  })();
  const [footerBgMode, setFooterBgMode] = useState<
    "primary" | "secondary" | "custom"
  >(storedFooterBg.mode === "secondary" || storedFooterBg.mode === "custom"
    ? storedFooterBg.mode
    : "primary");
  const [footerBgCustomColor, setFooterBgCustomColor] = useState(
    // Never start blank: selecting "Custom" without touching the picker used to persist
    // `{ mode: "custom", customColor: "" }`, which the portal reads as "no custom colour"
    // and falls back to the primary — so the choice looked like it did nothing. Seeding it
    // with the current primary keeps the stored value valid from the first click.
    storedFooterBg.customColor || companyData.primaryColor || "",
  );
  const resolvedFooterBgColor =
    footerBgMode === "secondary"
      ? companyData.secondaryColor
      : footerBgMode === "custom" && footerBgCustomColor.trim()
        ? footerBgCustomColor.trim()
        : companyData.primaryColor;
  // The disclosure editor now sits INSIDE the footer, so every line of it has to stay
  // readable on whatever background the colour controls above select: a light background
  // (white, off-white) takes dark text, while dark and coloured backgrounds keep white.
  // `lightSurfaceTextColor` encodes exactly that rule and falls back safely while a custom
  // hex is still being typed.
  const footerTextColor = lightSurfaceTextColor(resolvedFooterBgColor);

  const persistFooterBg = useCallback(
    (mode: string, customColor: string) => {
      // Saved inside the disclaimers payload, which is what the portal reads. Company
      // basics never persisted this key, so the choice used to be lost on save.
      setDisclaimers((prev) =>
        mergeDisclaimersEnvelope(prev, {
          footerBackground: { mode, customColor },
        }),
      );
    },
    [setDisclaimers],
  );

  /**
   * The textarea's writer: replace the text while keeping the disclaimers envelope.
   *
   * Writing a bare string here (the old behaviour) dropped both the structured rows and
   * `footerBackground`, so a colour choice was lost the moment the advisor typed — and the
   * portal fell back to the primary colour.
   */
  const setDisclaimerText = useCallback(
    (text: string) => {
      setDisclaimers((prev) => mergeDisclaimersEnvelope(prev, { text }));
    },
    [setDisclaimers],
  );

  // Mission Statement fields
  const missionHeadline = (companyData as any).missionHeadline || "";
  const missionBody = (companyData as any).missionBody || "";

  const defaultWelcomeMessage =
    MISSION_STATEMENT_PRESETS[0]?.bodyText ||
    "This website was created as your central source for exploring and taking advantage of your company benefits. Our goal is to make it easy for you to stay informed, engaged, and confident in the resources available to you.\n\nWhether you're just getting started or continuing your journey, this site is here to help you make the most of everything our company has to offer.";

  const [useDefaultWelcomeMessage, setUseDefaultWelcomeMessage] = useState(
    !(companyData as any).heroDescription ||
    (companyData as any).heroDescription === defaultWelcomeMessage,
  );

  const defaultBodyText =
    MISSION_STATEMENT_PRESETS[0]?.bodyText ||
    "When people are supported, great things happen. This hub was created to help you understand and take advantage of the opportunities available to you as a team member. From everyday resources to long-term planning tools, everything you need is right here.";

  const [useDefaultBody, setUseDefaultBody] = useState(
    !missionBody || missionBody === defaultBodyText,
  );
  const [userAvatar, setUserAvatar] = useState<string | null>(null);

  // Current user's identity — used to show the user's Organization Name on
  // their own contact card in the Contact Card Layout Preview, and to populate
  // the [Organization Name] placeholder in the disclaimer text.
  const [userEmail, setUserEmail] = useState<string>("");
  const [userOrgName, setUserOrgName] = useState<string>("");
  // Seeded advisor contacts store the *organization* email, so matching the
  // logged-in user needs both the login and the organization email.
  const [userOrgEmail, setUserOrgEmail] = useState<string>("");
  /** Current Organization Logo (`User.advisorLogoUrl`) — the Company Logo the
   *  logged-in user's own contact carries, so a Settings change reaches it. */
  const [userOrgLogo, setUserOrgLogo] = useState<string>("");
  const portalRootDomain = (
    process.env.NEXT_PUBLIC_ROOT_DOMAIN || "plantel.pro"
  ).replace(/^\./, "");

  // Portal URL availability check
  type PortalUrlAvailability = "idle" | "checking" | "available" | "taken";
  const [portalUrlAvailability, setPortalUrlAvailability] =
    useState<PortalUrlAvailability>("idle");
  const [checkedPortalUrl, setCheckedPortalUrl] = useState<string>("");
  const portalUrlTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastPortalUrlCheckedRef = useRef<string>("");
  // Only run the availability check after the user has actually edited the
  // Portal URL. On initial load the value is this client's own slug (which is
  // always excluded from the check), so querying it would be a pointless
  // network request.
  const portalUrlManuallyEditedRef = useRef(false);

  // Previous portal URLs (retired aliases) for this plan — shown in the Portal
  // URL card with a Release action. Loaded from the slug registry.
  const [portalSlugs, setPortalSlugs] = useState<
    {
      slug: string;
      isCurrent: boolean;
      retiredAt: string | null;
      replacedBy: string | null;
    }[]
  >([]);
  const [releaseSlug, setReleaseSlug] = useState<string | null>(null);
  const [isReleasingSlug, setIsReleasingSlug] = useState(false);
  // "How portal URLs work" explainer — opened from the info button and
  // automatically the first time the advisor focuses the URL field.
  const [portalUrlInfoOpen, setPortalUrlInfoOpen] = useState(false);
  // "info" = opened from the info icon / field focus; "confirmSave" = the URL
  // changed and we're pausing the save to explain renaming first.
  const [portalUrlInfoMode, setPortalUrlInfoMode] = useState<
    "info" | "confirmSave"
  >("info");
  const portalUrlSaveAcknowledgedRef = useRef(false);
  // The slug currently persisted for this plan (kept in sync after each save).
  // Used to detect a pending rename for the Previous URLs list.
  const [savedPortalSlug, setSavedPortalSlug] = useState<string>("");
  useEffect(() => {
    const s = ((client as any)?.slug as string) || "";
    if (s && !savedPortalSlug) setSavedPortalSlug(s);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client]);

  const loadPortalSlugs = useCallback(async () => {
    if (!clientId) return;
    try {
      const res = await fetch(`/api/clients/${clientId}/slugs`);
      if (!res.ok) return;
      const json = await res.json();
      if (Array.isArray(json?.slugs)) setPortalSlugs(json.slugs);
    } catch {
      /* non-blocking */
    }
  }, [clientId]);

  useEffect(() => {
    void loadPortalSlugs();
  }, [loadPortalSlugs]);

  const retiredSlugs = useMemo(
    () => portalSlugs.filter((s) => !s.isCurrent),
    [portalSlugs],
  );

  const handleReleaseSlug = useCallback(async () => {
    if (!releaseSlug || !clientId) return;
    setIsReleasingSlug(true);
    try {
      const res = await fetch(
        `/api/clients/${clientId}/slugs?slug=${encodeURIComponent(releaseSlug)}`,
        { method: "DELETE" },
      );
      if (res.ok) {
        toast.success(`Released "${releaseSlug}"`);
        setReleaseSlug(null);
        await loadPortalSlugs();
        // Freed a slug — reflect it in the availability check.
        lastPortalUrlCheckedRef.current = "";
        portalUrlManuallyEditedRef.current = true;
      } else {
        const body = await res.json().catch(() => ({}));
        toast.error(body?.error || "Failed to release URL");
      }
    } finally {
      setIsReleasingSlug(false);
    }
  }, [releaseSlug, clientId, loadPortalSlugs]);

  /** Set the Portal URL field back to a previously used slug (restore). */
  const handleRestoreSlug = (slug: string) => {
    portalUrlManuallyEditedRef.current = true;
    handleInputChange("portalUrl", slug);
  };

  // Debounced Portal URL availability check
  useEffect(() => {
    if (portalUrlTimerRef.current) {
      clearTimeout(portalUrlTimerRef.current);
    }

    // Skip the check until the user edits the field — the initial value is
    // this client's own slug, so checking it is redundant.
    if (!portalUrlManuallyEditedRef.current) {
      setPortalUrlAvailability("idle");
      setCheckedPortalUrl("");
      lastPortalUrlCheckedRef.current = "";
      return;
    }

    const slug = (companyData.portalUrl || "").trim();
    if (!slug || slug.length < 2) {
      setPortalUrlAvailability("idle");
      setCheckedPortalUrl("");
      lastPortalUrlCheckedRef.current = "";
      return;
    }

    if (slug === lastPortalUrlCheckedRef.current) {
      return;
    }

    portalUrlTimerRef.current = setTimeout(async () => {
      lastPortalUrlCheckedRef.current = slug;
      setPortalUrlAvailability("checking");
      setCheckedPortalUrl(slug);
      try {
        const params = new URLSearchParams({ slug });
        if (clientId) params.set("clientId", clientId);
        const res = await fetch(`/api/check-portal-url?${params.toString()}`);
        if (!res.ok) {
          setPortalUrlAvailability("available");
          return;
        }
        const data = await res.json();
        setPortalUrlAvailability(data.available ? "available" : "taken");
      } catch {
        setPortalUrlAvailability("available");
      }
    }, 600);

    return () => {
      if (portalUrlTimerRef.current) {
        clearTimeout(portalUrlTimerRef.current);
      }
    };
  }, [companyData.portalUrl, clientId]);

  // Tracks whether the user has edited the disclaimer so the editor Textarea
  // uses the editable state (including an intentionally cleared value) instead
  // of re-deriving from the stored client disclaimers on every keystroke.
  const disclaimerEditedRef = useRef(false);
  // "Use Default" / "Add my own" choice for the disclosure editor. It is held
  // separately from the text because right after choosing "Add my own" the field
  // still contains the default copy — deriving the radio from text equality
  // alone would snap the selection back to "Use Default".
  const [customDisclaimerChosen, setCustomDisclaimerChosen] = useState(false);
  /** The advisor's own copy, kept while they peek at "Use Default". */
  const customDisclaimerDraftRef = useRef("");
  const disclaimersTextareaRef = useRef<HTMLTextAreaElement>(null);

  // Disclaimer update confirmation dialog state (mirrors the Settings page flow).
  const [showDisclaimerConfirmDialog, setShowDisclaimerConfirmDialog] =
    useState(false);
  const [isSavingDisclaimer, setIsSavingDisclaimer] = useState(false);

  // ── Autosave ───────────────────────────────────────────────────────────────
  // The plan form writes itself a beat after the last edit (see
  // [`useAutosave`](../../../../hooks/useAutosave.ts:1)). The footer keeps an
  // explicit Save ONLY for the changes the page has always made the advisor
  // confirm — a Portal URL rename, unconfirmed document uploads and an edited
  // disclosure — plus an Active plan that is missing a required field.
  //
  // Mirrors `disclaimerEditedRef` for the gate: a ref cannot schedule a render,
  // and "paused" is something the footer has to show.
  const [disclaimerEdited, setDisclaimerEdited] = useState(false);

  /**
   * One string that changes whenever anything this page writes changes.
   *
   * Files and data URLs are reduced to something short and stable: serialising a
   * multi-megabyte logo or document on every keystroke would make typing lag.
   */
  const draftSignature = useMemo(
    () =>
      JSON.stringify(
        {
          companyData,
          keyContacts,
          keyContactsDisplayStyle,
          keyContactsMobileDisplayStyle,
          welcomeData,
          documentsData,
          disclaimers,
          clientStatus,
          categoryPortalVisibility,
        },
        (_key, value) => {
          if (typeof File !== "undefined" && value instanceof File) {
            return `file:${value.name}:${value.size}:${value.lastModified}`;
          }
          if (
            typeof value === "string" &&
            value.length > 512 &&
            value.startsWith("data:")
          ) {
            return `data:${value.length}:${value.slice(0, 512)}`;
          }
          return value;
        },
      ),
    [
      companyData,
      keyContacts,
      keyContactsDisplayStyle,
      keyContactsMobileDisplayStyle,
      welcomeData,
      documentsData,
      disclaimers,
      clientStatus,
      categoryPortalVisibility,
    ],
  );

  /**
   * The state the last write committed. `null` until the plan has loaded, so an
   * empty form is never mistaken for an edit.
   */
  const [savedSignature, setSavedSignature] = useState<string | null>(null);
  useEffect(() => {
    if (!client || savedSignature !== null) return;
    setSavedSignature(draftSignature);
  }, [client, savedSignature, draftSignature]);

  const currentPortalUrl = (companyData.portalUrl || "").trim();
  const urlRenamePending = Boolean(
    savedPortalSlug && currentPortalUrl && currentPortalUrl !== savedPortalSlug,
  );

  /** Why the autosave is holding off, in the footer's own words. */
  const autosavePauseReason = pendingDocumentUploads > 0
    ? "Confirm your document uploads to save"
    : disclaimerEdited
      ? "Confirm the disclosure change to save"
      : urlRenamePending
        ? "Confirm the Portal URL change to save"
        : clientStatus === "Active" && !isFormValid()
          ? "Complete the required fields to save"
          : null;
  /** A crop is still being uploaded to R2 — don't write the inline data URL. */
  const isUploadingBrandImages = pendingBrandImageUploads > 0;

  const hasUnsavedChanges =
    savedSignature !== null && savedSignature !== draftSignature;

  /** The last automatic write failed. The draft is kept; the bar says so. */
  const [autosaveFailed, setAutosaveFailed] = useState(false);
  // A new edit is a new attempt, so the message clears as soon as they type.
  useEffect(() => {
    setAutosaveFailed(false);
  }, [draftSignature]);

  /** The write committed: everything on screen is what the server now holds. */
  const markSaved = useCallback(() => {
    setSavedSignature(draftSignature);
    if (disclaimerEditedRef.current) {
      // The advisor saw the confirmation and the plan now carries the text, so
      // the next save must not ask again.
      disclaimerEditedRef.current = false;
      setDisclaimerEdited(false);
    }
  }, [draftSignature]);

  /**
   * Persist through the hook, first waiting for any brand-image upload that is
   * still turning a data URL into an R2 key. Every save path uses this: the
   * autosave, the explicit Save button, the disclaimer confirmation dialog and
   * the Preview overlay's Save.
   */
  const persistClient = useCallback(
    async (options?: { silent?: boolean }) => {
      await pendingBrandImageUploadsRef.current;
      return handleSave(options);
    },
    [handleSave],
  );

  /**
   * The autosave's write. Silent on purpose — the autosave status toast reports
   * the outcome — and it moves the baseline only to the state it actually SENT,
   * so an edit made while the request was in flight stays dirty and goes out on
   * the next pass.
   */
  const autosavePlan = useCallback(async (): Promise<boolean> => {
    if (autosavePauseReason) return true;
    const sentSignature = draftSignature;
    const ok = await persistClient({ silent: true });
    if (!ok) {
      setAutosaveFailed(true);
      return false;
    }
    setSavedSignature(sentSignature);
    return true;
  }, [autosavePauseReason, draftSignature, persistClient]);

  useAutosave({
    isDirty: hasUnsavedChanges && !autosavePauseReason && !isUploadingBrandImages,
    version: draftSignature,
    save: autosavePlan,
  });

  const headlineRef = useRef<HTMLInputElement>(null);
  const bodyTextRef = useRef<HTMLTextAreaElement>(null);

  const headlineCharCount = missionHeadline?.length || 0;
  const bodyCharCount = missionBody?.length || 0;
  const isHeadlineValid = headlineCharCount <= 60;
  const isBodyValid = bodyCharCount >= 250 && bodyCharCount <= 2000;

  const errorFields = useMemo(() => {
    const errors = getValidationErrors();
    const fields: string[] = [];
    if (errors.heroTitle) fields.push("heroTitle");
    if (errors.heroDescription) fields.push("heroDescription");
    if (errors.missionHeadline) fields.push("missionHeadline");
    if (errors.missionBody) fields.push("missionBody");
    return fields;
  }, [getValidationErrors]);

  // Map the Tab 2 (Preview) validation errors to the field names the shared
  // editor inputs use, so red borders + error scroll-to work like the
  // new-client wizard Step 2.
  const tab2ErrorFields = useMemo(() => {
    const fields: string[] = [];
    if (errorFields.includes("heroTitle")) fields.push("headline");
    if (errorFields.includes("heroDescription")) fields.push("bodyText");
    if (errorFields.includes("missionHeadline")) fields.push("missionHeadline");
    if (errorFields.includes("missionBody")) fields.push("missionBody");
    return fields;
  }, [errorFields]);

  // ── Step 1 (Company Basics & Branding): required fields ──
  // Mirrors the new-client wizard Step 1 — the red-asterisk fields are Plan
  // Type, Company Name, Portal URL, Company Logo, and the two brand colors.
  // Company Name / Company Logo / Portal URL come from getValidationErrors();
  // The brand colors also carry red asterisks, so an empty value counts
  // as missing here.
  const step1MissingFields = useMemo(() => {
    // Draft / Archived clients skip validation entirely (matches isFormValid).
    if (clientStatus === "Draft" || clientStatus === "Archived") return [];
    const errors = getValidationErrors();
    const fields: string[] = [];
    if (!(companyData.planType || "client").trim())
      fields.push("planType");
    if (errors.companyName?.length) fields.push("companyName");
    if (!companyData.companyLogo) fields.push("companyLogo");
    if (errors.portalUrl?.length) fields.push("portalUrl");
    if (!companyData.primaryColor || !String(companyData.primaryColor).trim())
      fields.push("primaryColor");
    if (
      !companyData.secondaryColor ||
      !String(companyData.secondaryColor).trim()
    )
      fields.push("secondaryColor");
    return fields;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    clientStatus,
    getValidationErrors,
    companyData.planType,
    companyData.companyLogo,
    companyData.primaryColor,
    companyData.secondaryColor,
  ]);

  const isStep1Invalid = (field: string) => step1MissingFields.includes(field);
  const step1ColorFields = step1MissingFields.filter(
    (f) => f === "primaryColor" || f === "secondaryColor",
  );

  /**
   * Where the advisor clears an autosave hold. The warning toast carries it as
   * a button so a paused save is one click away from the tab that blocked it.
   */
  const autosavePauseAction: { label: string; onClick: () => void } | undefined =
    pendingDocumentUploads > 0
      ? { label: "Open Documents", onClick: () => setActiveTab("documents") }
      : disclaimerEdited
        ? { label: "Open Disclosures", onClick: () => setActiveTab("disclaimers") }
        : urlRenamePending
          ? { label: "Open Branding", onClick: () => setActiveTab("company") }
          : clientStatus === "Active" && !isFormValid()
            ? {
                label: "Open Branding",
                onClick: () => {
                  setActiveTab("company");
                  if (step1MissingFields[0]) {
                    setStep1ScrollTarget(step1MissingFields[0]);
                  }
                },
              }
            : undefined;

  /**
   * What this page is doing with the draft, so the advisor never has to wonder
   * whether their edit was kept. Reported as a toast so the header's action
   * cluster keeps its spacing; the footer bar keeps only Cancel/Save actions.
   */
  const autosaveStatus: {
    status: SaveStatus;
    label: string;
    action?: { label: string; onClick: () => void };
  } = isUploadingBrandImages
    ? { status: "saving", label: "Uploading image…" }
    : autosavePauseReason
      ? {
          status: "paused",
          label: autosavePauseReason,
          action: autosavePauseAction,
        }
      : autosaveFailed
        ? { status: "error", label: "Couldn’t save — your changes are kept" }
        : saving
          ? { status: "saving", label: "Saving…" }
          : hasUnsavedChanges
            ? { status: "pending", label: "Saving automatically…" }
            : { status: "saved", label: "All changes saved" };

  // Scroll the page to the requested Step 1 field (switching to the Company tab
  // first so it is mounted). Uses the nearest scrollable ancestor — the
  // dashboard renders content inside <main class="overflow-y-auto">.
  useEffect(() => {
    if (!step1ScrollTarget) return;
    setActiveTab("company");

    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const go = () => {
      const el = document.querySelector(
        `[data-field="${step1ScrollTarget}"]`,
      ) as HTMLElement | null;
      if (!el) {
        if (attempts < 15) {
          attempts += 1;
          timer = setTimeout(go, 100);
        }
        return;
      }

      let scroller: HTMLElement | null = el.parentElement;
      while (scroller) {
        const style = window.getComputedStyle(scroller);
        if (
          /(auto|scroll|overlay)/.test(style.overflowY) &&
          scroller.scrollHeight > scroller.clientHeight
        ) {
          break;
        }
        scroller = scroller.parentElement;
      }

      const rect = el.getBoundingClientRect();
      if (scroller) {
        const scrollerRect = scroller.getBoundingClientRect();
        scroller.scrollTo({
          top: Math.max(
            0,
            scroller.scrollTop +
              (rect.top - scrollerRect.top) -
              scroller.clientHeight / 2 +
              rect.height / 2,
          ),
          behavior: "smooth",
        });
      } else {
        window.scrollTo({
          top: Math.max(
            0,
            window.scrollY + rect.top - window.innerHeight / 2 + rect.height / 2,
          ),
          behavior: "smooth",
        });
      }

      const focusable = el.matches("input, textarea")
        ? el
        : (el.querySelector("input, textarea") as HTMLElement | null);
      if (focusable) focusable.focus({ preventScroll: true });

      setStep1ScrollTarget(null);
    };

    timer = setTimeout(go, 150);
    return () => {
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step1ScrollTarget]);

  const updateField = (field: "headline" | "bodyText", value: string) => {
    handleWelcomeChange(field, value);
  };

  const handleUseDefaultBody = (checked: boolean) => {
    setUseDefaultBody(checked);
    if (checked) {
      handleInputChange("missionBody", defaultBodyText);
    }
  };

  const handleHeadshotChange = (newHeadshot: string) => {
    setUserAvatar(newHeadshot);
  };

  const handleBackgroundChange = (newBackground: string) => {
    if (!newBackground) {
      handleInputChange("brandImages", {
        ...companyData.brandImages,
        header: null,
      });
      return;
    }
    handleInputChange("brandImages", {
      ...companyData.brandImages,
      header: companyData.brandImages?.header
        ? {
          ...companyData.brandImages.header,
          url: newBackground,
        }
        : { url: newBackground, fileName: "header", fileSize: 0, warnings: [] },
    });
  };

  const handleLogoChange = (logoData: CompanyLogoData | null) => {
    if (logoData === null) {
      handleInputChange("companyLogo", null);
      return;
    }
    handleInputChange("companyLogo", logoData);
  };

  /**
   * Persist brand images.
   *
   * Two phases, deliberately: the state with the editor's data URLs is applied FIRST,
   * so the card paints the crop the moment Save is pressed, and the R2 keys are
   * swapped in when the uploads land. Applying only the final value (which is what
   * this used to do) left the previous image on screen — under a busy overlay —
   * while the new crop, already handed over in full, waited on the network. Because
   * each swapped entry keeps its `previewUrl`, the preview stays inline throughout,
   * which is also what tells `BrandImageUpload` it has nothing to wait for.
   *
   * Returns the R2 upload's promise so callers can await the stored value.
   */
  const handleBrandImagesChange = (
    brandImages: BrandImagesData,
  ): void | Promise<void> => {
    if (!clientId) {
      handleInputChange("brandImages", brandImages);
      return;
    }
    const slots: { key: keyof BrandImagesData; r2Slot: "background" | "thumbnail" | "secondaryBanner" | "favicon" }[] = [
      { key: "header", r2Slot: "background" },
      { key: "thumbnail", r2Slot: "thumbnail" },
      { key: "secondaryBanner", r2Slot: "secondaryBanner" },
      { key: "favicon", r2Slot: "favicon" },
    ];
    const hasDataUrl = slots.some(({ key }) => brandImages[key]?.url?.startsWith?.("data:"));
    if (!hasDataUrl) {
      handleInputChange("brandImages", brandImages);
      return;
    }

    // Phase 1 — show the crop now. The state carries the inline data URLs so the
    // card paints immediately; `useEditClient.handleSave` strips them from the
    // request body and autosave waits for the R2 keys below before writing.
    handleInputChange("brandImages", brandImages);

    setPendingBrandImageUploads((count) => count + 1);

    const updated = { ...brandImages };
    const uploads = Promise.all(
      slots.map(async ({ key, r2Slot }) => {
        const img = updated[key];
        if (img?.url?.startsWith?.("data:")) {
          try {
            const keyResult = await uploadBrandingToR2({
              dataUrlOrFile: img.url,
              fileName: img.fileName || key,
              clientId,
              slot: r2Slot,
            });
            if (keyResult) {
              (updated as Record<string, unknown>)[key] = { ...img, url: keyResult };
            }
          } catch (error) {
            // Keep the inline crop on screen; the save path strips it rather
            // than blowing the request limit, and the advisor is told why.
            console.error(
              `[edit-client] failed to upload ${String(key)} branding image:`,
              error,
            );
            toast.error(
              "We couldn’t upload that image to storage. Try again, or use a smaller image.",
            );
          }
        }
      }),
    ).then(() => {
      handleInputChange("brandImages", updated);
    });

    const tracked = uploads
      .catch(() => {
        // Individual upload failures are reported above; never reject the
        // caller's await on one slot.
      })
      .finally(() => {
        setPendingBrandImageUploads((count) => Math.max(0, count - 1));
      });

    // Chain so a save started during any upload waits for all of them.
    pendingBrandImageUploadsRef.current = pendingBrandImageUploadsRef.current.then(
      () => tracked,
    );
    return tracked;
  };

  useEffect(() => {
    const currentHeroTitle = ((companyData as any).heroTitle || "") as string;
    const expectedHeroTitle =
      companyData.companyName?.trim().length > 0
        ? `Welcome to the ${companyData.companyName} Benefits Hub!`
        : "Welcome to the Company Name Benefits Hub!";

    if (!currentHeroTitle || currentHeroTitle.trim() === "") {
      handleInputChange("heroTitle", expectedHeroTitle);
    }

    const currentHeroDescription = ((companyData as any).heroDescription ||
      "") as string;
    if (!currentHeroDescription || currentHeroDescription.trim() === "") {
      handleInputChange("heroDescription", defaultWelcomeMessage);
      setUseDefaultWelcomeMessage(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyData.companyName]);

  const handleHeadlineChange = (value: string) => {
    handleInputChange("missionHeadline", value);
  };

  const handleBodyChange = (value: string) => {
    handleInputChange("missionBody", value);
    if (useDefaultBody && value !== defaultBodyText) {
      setUseDefaultBody(false);
    }
  };

  // AI Generation handlers for Mission Statement
  const handleGenerateMissionHeadline = () => {
    const availableIndexes = MISSION_STATEMENT_PRESETS.map((_, i) => i);
    const randomIndex = Math.floor(Math.random() * availableIndexes.length);
    const preset = MISSION_STATEMENT_PRESETS[randomIndex];
    if (preset) {
      handleInputChange("missionHeadline", preset.headline);
    }
  };

  const handleGenerateMissionBody = () => {
    const availableIndexes = MISSION_STATEMENT_PRESETS.map((_, i) => i);
    const randomIndex = Math.floor(Math.random() * availableIndexes.length);
    const preset = MISSION_STATEMENT_PRESETS[randomIndex];
    if (preset) {
      handleInputChange("missionBody", preset.bodyText);
      if (useDefaultBody) {
        setUseDefaultBody(false);
      }
    }
  };

  useEffect(() => {
    // Hide the page title on the Preview tab.
    // (The editing panel provides its own surrounding context.)
    if (activeTab === "preview") {
      setTitle("");
      return;
    }
    const companyName = companyData.companyName?.trim();
    setTitle(companyName ? `Edit Plan - ${companyName}` : "Edit Plan");
  }, [setTitle, companyData.companyName, activeTab]);

  // Fetch the current user's email + organization name. Used to show the
  // user's Organization Name on their own contact card in the Contact Card
  // Layout Preview (same behavior as step-3d), and to populate the
  // [Organization Name] placeholder in the disclaimer text.
  useEffect(() => {
    let cancelled = false;
    const loadUserOrgName = async () => {
      try {
        // Single-flight + TTL (lib/fetch-profile) — shares the layout header's request
        // instead of issuing a second full GET /api/profile.
        const profile = await fetchProfileOnce();
        if (!profile) return;
        const orgName =
          profile?.organizationName ||
          profile?.wizardSessions?.[0]?.branding?.organizationName ||
          profile?.organizationType ||
          "";
        const email =
          profile?.email || profile?.advisorEmail || "";
        const orgEmail = profile?.organizationEmail || "";
        const logo =
          profile?.advisorLogoUrl ||
          profile?.advisorLogo ||
          profile?.wizardSessions?.[0]?.branding?.logo ||
          "";
        if (!cancelled) {
          setUserOrgName(orgName);
          setUserEmail(email);
          setUserOrgEmail(orgEmail);
          setUserOrgLogo(logo ? String(logo) : "");
        }
      } catch {
        // Silent — best-effort fetch for the organization name.
      }
    };
    loadUserOrgName();
    return () => {
      cancelled = true;
    };
  }, []);

  // Keep the logged-in user's own contact in step with their Organization Logo.
  //
  // That contact's Company Logo was seeded from the profile
  // (`seed-onboarding-advisor-contacts` writes `companyLogo: profile.advisorLogo ||
  // profile.advisorLogoUrl`), so a logo changed in Settings would otherwise stay
  // stale on the Key Contacts tab — the row avatar, the Edit Contact dialog and its
  // live portal preview — and in whatever this page saves.
  //
  // Company / Plan Sponsor contacts are skipped on purpose: that card represents the
  // plan's company and must keep that company's logo, matching the portal.
  useEffect(() => {
    if (!userOrgLogo) return;
    const userEmails = [userEmail, userOrgEmail].filter(Boolean);

    let matched = 0;
    let changed = false;
    const next = keyContacts.map((contact) => {
      // Two signals, because either alone is unreliable:
      //  - the stable id prefix on the rows seeded from the advisor's
      //    `primaryServiceCategories`, which survives an edited email; and
      //  - the email match, which covers contacts created/edited through the
      //    wizard's own "same company" pre-fill.
      // The seeded row's email is only a snapshot of `User.organizationEmail`, so
      // changing that in Settings would break an email-only match.
      const isOwnContact =
        isOnboardingAdvisorContactId(contact.id) ||
        (userEmails.length > 0 &&
          isLoggedInUserContact(contact, userEmails));
      if (!isOwnContact) return contact;

      matched += 1;

      const categories =
        contact.benefitsCategories ??
        (contact.benefitsCategory ? [contact.benefitsCategory] : []);
      if (categories.includes("Company / Plan Sponsor")) return contact;
      if ((contact.companyLogo || "") === userOrgLogo) return contact;

      changed = true;
      return { ...contact, companyLogo: userOrgLogo };
    });

    if (process.env.NODE_ENV !== "production") {
      console.debug("[edit-client] organization logo → key contacts", {
        orgLogo: userOrgLogo,
        userEmails,
        contacts: keyContacts.length,
        matched,
        updated: changed,
      });
    }

    // Only write when something actually changed — `keyContacts` identity feeds the
    // unsaved-changes detection behind the Save button.
    if (changed) setKeyContacts(next);
  }, [userOrgLogo, userEmail, userOrgEmail, keyContacts, setKeyContacts]);

  const handleSaveClick = async () => {
    // The explicit path exists for the confirmation-gated changes; it commits the
    // same way the autosave does.
    // When the Portal URL changed, explain renaming/releasing before we persist
    // it. Acknowledging re-enters this handler so the normal guards still run.
    const originalSlug = savedPortalSlug;
    const currentSlug = (companyData.portalUrl || "").trim();
    if (
      !portalUrlSaveAcknowledgedRef.current &&
      originalSlug &&
      currentSlug &&
      currentSlug !== originalSlug
    ) {
      setPortalUrlInfoMode("confirmSave");
      setPortalUrlInfoOpen(true);
      return;
    }
    portalUrlSaveAcknowledgedRef.current = false;

    // Block saving while newly-uploaded documents haven't been confirmed via
    // the "I confirm these documents are accurate..." checkbox in the
    // Documents tab.
    if (pendingDocumentUploads > 0) {
      toast.error("Confirm your document uploads before saving.", {
        description:
          "Please check the \u201cI confirm these documents are accurate, authorized for use, and ready to publish to this Benefits Hub.\u201d checkbox in the Documents tab, then add the documents before saving.",
        action: {
          label: "Open Documents",
          onClick: () => setActiveTab("documents"),
        },
      });
      return;
    }
    // If the disclaimer was edited, require confirmation before saving so the
    // user can confirm the Client/Plan disclaimer will be updated.
    if (disclaimerEditedRef.current) {
      setShowDisclaimerConfirmDialog(true);
      return;
    }
    // Surface Step 1 errors first: jump to the Company tab and scroll to the
    // first missing required field (mirrors the new-client wizard Step 1) so the
    // advisor lands directly on the offending control.
    if (step1MissingFields.length > 0) {
      setActiveTab("company");
      setStep1ScrollTarget(step1MissingFields[0]);
    }
    // Tab 2 (Preview) errors: open the Preview tab and scroll its editor to the first one.
    if (tab2ErrorFields.length > 0) {
      setActiveTab("preview");
      setTab2ScrollField(tab2ErrorFields[0]);
    }
    const ok = await persistClient();
    // The rename creates a new alias — record the newly saved slug and refresh
    // the Previous URLs list so the old slug shows as a saved alias (with a
    // Release action) instead of "Pending save".
    if (ok) {
      markSaved();
      setSavedPortalSlug((companyData.portalUrl || "").trim());
      await loadPortalSlugs();
      // The URL is now saved — clear the stale "<url> is available" indicator.
      portalUrlManuallyEditedRef.current = false;
      lastPortalUrlCheckedRef.current = "";
      setCheckedPortalUrl("");
      setPortalUrlAvailability("idle");
    }
  };

  // The Save button is disabled for an invalid Active client, so the "Complete
  // all required fields to activate" indicator invokes this to jump straight to
  // the first missing Step 1 field.
  const handleShowStep1Errors = () => {
    if (step1MissingFields.length > 0) {
      setActiveTab("company");
      setStep1ScrollTarget(step1MissingFields[0]);
    }
  };

  const handleConfirmDisclaimerSave = async () => {
    // Same guard as handleSaveClick — the disclaimer confirmation dialog can
    // otherwise bypass the document-confirmation requirement.
    if (pendingDocumentUploads > 0) {
      toast.error("Confirm your document uploads before saving.", {
        description:
          "Please check the \u201cI confirm these documents are accurate, authorized for use, and ready to publish to this Benefits Hub.\u201d checkbox in the Documents tab, then add the documents before saving.",
        action: {
          label: "Open Documents",
          onClick: () => setActiveTab("documents"),
        },
      });
      return;
    }
    setIsSavingDisclaimer(true);
    try {
      const ok = await persistClient();
      // Only close the dialog once the save succeeds (the success toast is
      // shown by handleSave). On failure it stays open so the user can retry.
      if (ok) {
        markSaved();
        setShowDisclaimerConfirmDialog(false);
        setSavedPortalSlug((companyData.portalUrl || "").trim());
        await loadPortalSlugs();
        // The URL is now saved — clear the stale "<url> is available" indicator.
        portalUrlManuallyEditedRef.current = false;
        lastPortalUrlCheckedRef.current = "";
        setCheckedPortalUrl("");
        setPortalUrlAvailability("idle");
      }
    } finally {
      setIsSavingDisclaimer(false);
    }
  };

  // ── Disclaimer text resolution ──
  // Resolve [Organization Name] with the current user's organization name and
  // [Company Name] with the client's company name so placeholders never render
  // literally in the editor or the footer preview.
  const disclaimerOrgName =
    userOrgName || companyData.companyName || "[Organization Name]";
  const disclaimerCompName = companyData.companyName || "[Company Name]";

  // Once the user has edited the disclaimer, use the editable `disclaimers`
  // state as the source of truth so the Textarea reflects keystrokes (and can
  // be cleared). Otherwise fall back to the stored client disclaimers.
  const getRawDisclaimerText = (): string =>
    // Handles plain text, the JSON envelope (structured rows + `disclosuresText`, which is
    // what the editor itself writes), and a stringified envelope left by an older save.
    resolveDisclaimerText(
      disclaimerEditedRef.current
        ? disclaimers
        : (client as any)?.disclaimers ?? disclaimers,
    );

  // Editor text: falls back to the default disclosures (org name resolved) when
  // no disclaimer text exists yet.
  const getResolvedDisclaimerText = (): string => {
    const rawText = getRawDisclaimerText();
    const base = rawText
      ? rawText
      : resolveDefaultDisclosuresText(disclaimerOrgName);
    // The editor never shows the copyright footer — it is appended only to the
    // rendered output (PortalDisclaimers / the portal Footer). The
    // whitespace-preserving strip matters: this is the textarea's value on every
    // keystroke, and the trimming form deleted the space as it was typed.
    return stripDisclaimerCopyrightForEditing(
      base
        .replace(/\[Organization Name\]/g, disclaimerOrgName)
        .replace(/\[Company Name\]/g, disclaimerCompName),
    );
  };

  // The copy "Use Default" inserts — resolved exactly as the editor's own fallback.
  const defaultDisclaimerText = stripDisclaimerCopyright(
    resolveDefaultDisclosuresText(disclaimerOrgName)
      .replace(/\[Organization Name\]/g, disclaimerOrgName)
      .replace(/\[Company Name\]/g, disclaimerCompName),
  );
  const disclaimerMode: "default" | "custom" =
    customDisclaimerChosen ||
    getResolvedDisclaimerText().trim() !== defaultDisclaimerText.trim()
      ? "custom"
      : "default";

  /**
   * The two choices Settings and Onboarding offer, applied to this one editor:
   * "Use Default" writes the platform copy back in; "Add my own" puts the advisor's
   * own words back — a round trip through the other radio must not destroy them.
   * When there is no copy of theirs yet the field is left ready to type in, with
   * the default text selected so the first keystroke replaces it.
   */
  const handleDisclaimerModeChange = (value: string) => {
    if (value === "default") {
      // Their copy goes into the field — remember it before it is replaced.
      const current = getResolvedDisclaimerText();
      if (current.trim() && current.trim() !== defaultDisclaimerText.trim()) {
        customDisclaimerDraftRef.current = current;
      }
      setCustomDisclaimerChosen(false);
      disclaimerEditedRef.current = true;
      setDisclaimerEdited(true);
      setDisclaimerText(defaultDisclaimerText);
      return;
    }

    const returningFromDefault =
      !customDisclaimerChosen ||
      getResolvedDisclaimerText().trim() === defaultDisclaimerText.trim();
    const draft = customDisclaimerDraftRef.current;
    setCustomDisclaimerChosen(true);
    if (returningFromDefault && draft) {
      disclaimerEditedRef.current = true;
      setDisclaimerEdited(true);
      setDisclaimerText(draft);
    }
    requestAnimationFrame(() => {
      const el = disclaimersTextareaRef.current;
      if (!el) return;
      el.focus();
      // No copy of theirs to put back: park the caret on the default text.
      if (!draft) el.select();
    });
  };

  if (loading) {
    return (
      <EditClientLoading onBackClick={() => router.push("/clients")} />
    );
  }

  if (error || !client) {
    return (
      <EditClientError
        error={error || "Client not found"}
        onBackClick={() => router.push("/clients")}
      />
    );
  }

  if (showPreview && client) {
    return (
      <EditClientPreview
        client={client}
        companyData={companyData}
        welcomeData={welcomeData}
        keyContacts={keyContacts}
        onBackClick={() => setShowPreview(false)}
        onSave={persistClient}
        saving={saving}
      />
    );
  }

  return (
    <TooltipProvider>
      <div className="flex-1 space-y-6 py-4 pb-24">
        {/* EditClientHeader - hidden on Preview tab */}
        {activeTab !== "preview" && (
          <EditClientHeader
            clientStatus={clientStatus}
            onStatusChange={setClientStatus}
            onBackClick={() => router.push("/clients")}
            hasClient={!!client}
            isFormValid={isFormValid()}
            clientId={clientId}
            slug={(client as any)?.slug}
            // The same name the sticky header shows, and the same fallback: the band's title
            // beside the back button. `client` is read as a secondary source so the name appears
            // as soon as the row loads, before the wizard-shaped `companyData` is populated.
            planName={
              companyData.companyName?.trim() ||
              (client as any)?.companyName?.trim() ||
              "Edit Plan"
            }
          />
        )}

        {/* Tab Content */}
        <div className="mx-auto max-w-5xl px-4">
          {/* One anchor keyed to the active tab: section-level comments are per tab. */}
          <CommentAnchor
            sectionKey={activeTab}
            label={EDIT_TABS.find((tab) => tab.id === activeTab)?.label}
          >
          <Tabs
            value={activeTab}
            onValueChange={(val) => setActiveTab(val as EditTabId)}
          >
            {/* Tab bar renders inside the fixed header via portal so it stays
                visible when scrolling. The portal target <div id="header-tabs-portal" />
                is rendered by the Header component. */}
            {headerPortalTarget &&
              createPortal(
                <TabsList
                  // Shared with Settings and Edit Benefit: no outline, transparent
                  // (the header background shows through), one line, and the
                  // responsive step-down below `xl`/`2xl` (see lib/header-tabs.ts).
                  className={cn(
                    HEADER_TABS_LIST_CLASS,
                    planEditorOpen ? "justify-start" : "justify-center",
                  )}
                >
                  {EDIT_TABS.map((tab) => (
                    <TabsTrigger
                      key={tab.id}
                      value={tab.id}
                      className={HEADER_TAB_TRIGGER_CLASS}
                    >
                      {tab.label}
                    </TabsTrigger>
                  ))}
                  {/* Add / edit any of the plan's benefits from the header nav
                      bar, immediately to the right of the Disclosures tab. */}
                  <BenefitsHeaderMenu planId={clientId} />
                </TabsList>,
                headerPortalTarget,
              )}

            {/* ── Tab 1: Company Basics & Branding ── */}
            <TabsContent value="company" className="space-y-6 mt-0">
              {/* Plan Type */}
              <Card
                className={cn(
                  "dark:bg-gray-800",
                  isStep1Invalid("planType") && "ring-2 ring-red-500",
                )}
                data-field="planType"
              >
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Building2 className="w-5 h-5 text-accent-blue" />
                    Plan Type <span className="text-red-500">*</span>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <RadioGroup
                    value={companyData.planType || "client"}
                    onValueChange={(value) =>
                      handleInputChange("planType", value)
                    }
                    className="grid gap-3"
                  >
                    <div
                      className={`p-3 border rounded-lg cursor-pointer transition-colors ${companyData.planType === "client" ||
                        !companyData.planType
                        ? "border-primary bg-[#23919C]/10"
                        : "hover:bg-muted/50"
                        }`}
                      onClick={() => handleInputChange("planType", "client")}
                    >
                      <div className="flex items-center space-x-3">
                        <RadioGroupItem value="client" id="plan-client" />
                        <div>
                          <Label
                            htmlFor="plan-client"
                            className="cursor-pointer font-medium"
                          >
                            <p className="text-sm font-medium">Client</p>
                          </Label>
                          <div className="text-xs text-muted-foreground">
                            Active plan for real clients
                          </div>
                        </div>
                      </div>
                    </div>
                    <div
                      className={`p-3 border rounded-lg cursor-pointer transition-colors ${companyData.planType === "prospect"
                        ? "border-primary bg-[#23919C]/10"
                        : "hover:bg-muted/50"
                        }`}
                      onClick={() =>
                        handleInputChange("planType", "prospect")
                      }
                    >
                      <div className="flex items-center space-x-3">
                        <RadioGroupItem value="prospect" id="plan-prospect" />
                        <div>
                          <Label
                            htmlFor="plan-prospect"
                            className="cursor-pointer font-medium"
                          >
                            <p className="text-sm font-medium">Prospect</p>
                          </Label>
                          <div className="text-xs text-muted-foreground">
                            Draft plan for demos & presentations
                          </div>
                        </div>
                      </div>
                    </div>
                  </RadioGroup>
                </CardContent>
              </Card>

              {/* Company Information */}
              <Card className="dark:bg-gray-800">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Building2 className="w-5 h-5 text-accent-blue" />
                    Company Information
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="companyName">
                        Company Name <span className="text-red-500">*</span>
                      </Label>
                      <Input
                        icon={<Building2 className="h-4 w-4" />}
                        id="companyName"
                        data-field="companyName"
                        value={companyData.companyName}
                        onChange={(e) => {
                          const value = clampCompanyName(e.target.value);
                          handleInputChange("companyName", value);
                        }}
                        placeholder="Enter company name"
                        maxLength={COMPANY_NAME_MAX_LENGTH}
                        required
                        destructive={
                          getValidationErrors().companyName?.length > 0
                        }
                      />
                      {companyData.companyName.length >= 45 && (
                        <p
                          className={cn(
                            "text-right text-xs",
                            companyData.companyName.length >=
                              COMPANY_NAME_MAX_LENGTH
                              ? "text-red-500"
                              : "text-muted-foreground",
                          )}
                        >
                          {companyData.companyName.length}/
                          {COMPANY_NAME_MAX_LENGTH} characters
                        </p>
                      )}
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="companyWebsite">Company Website</Label>
                      <Input
                        icon={<Globe className="h-4 w-4" />}
                        id="companyWebsite"
                        value={companyData.companyWebsite || ""}
                        onChange={(e) =>
                          handleInputChange("companyWebsite", e.target.value)
                        }
                        placeholder="example.com"
                        type="url"
                        destructive={
                          getValidationErrors().companyWebsite?.length > 0
                        }
                      />
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Portal URL */}
              <Card className="dark:bg-gray-800">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 dark:text-gray-100">
                    <Globe className="w-5 h-5 text-accent-blue" />
                    Portal URL <span className="text-red-500">*</span>
                    <button
                      type="button"
                      onClick={() => {
                        setPortalUrlInfoMode("info");
                        setPortalUrlInfoOpen(true);
                      }}
                      className="inline-flex items-center justify-center text-gray-400 hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300 transition-colors"
                      aria-label="How portal URLs work"
                      title="How portal URLs work"
                    >
                      <Info className="h-4 w-4" />
                    </button>
                  </CardTitle>
                  <p className="text-sm text-muted-foreground dark:text-gray-400">
                    Customize the URL where employees will access your
                    benefits portal.
                  </p>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex items-center gap-2 text-sm text-muted-foreground dark:text-gray-400 bg-muted/50 dark:bg-gray-900/50 rounded-lg px-3 py-2">
                    <span className="shrink-0">https://</span>
                    <span className="shrink-0">{portalRootDomain}/</span>
                    <span className="font-medium text-foreground dark:text-gray-200">
                      {companyData.portalUrl ||
                        companyData.companyName
                          .toLowerCase()
                          .replace(/[^a-z0-9-]/g, "-")
                          .replace(/-+/g, "-")
                          .replace(/^-+|-+$/g, "") ||
                        "your-plan"}
                    </span>
                  </div>
                  <div className="relative">
                    <Input
                      id="portalUrl"
                      name="portalUrl"
                      data-field="portalUrl"
                      value={companyData.portalUrl || (client as any)?.slug || ""}
                      onChange={(e) => {
                        portalUrlManuallyEditedRef.current = true;
                        const value = e.target.value
                          .toLowerCase()
                          .replace(/[^a-z0-9-]/g, "-")
                          .replace(/-+/g, "-")
                          .slice(0, 30);
                        handleInputChange("portalUrl", value);
                      }}
                      placeholder={companyData.companyName
                        ? companyData.companyName
                            .toLowerCase()
                            .replace(/[^a-z0-9-]/g, "-")
                            .replace(/-+/g, "-")
                            .replace(/^-+|-+$/g, "")
                            .slice(0, 30)
                        : "your-plan"}
                      maxLength={30}
                      required
                      destructive={
                        getValidationErrors().portalUrl?.length > 0
                      }
                    />
                    <div
                      className={`absolute -top-8 right-0 flex items-center gap-2 transition-all duration-500 ease-out ${(companyData.portalUrl || "").length >= 15
                        ? "opacity-100 translate-y-0"
                        : "opacity-0 translate-y-2 pointer-events-none"
                        }`}
                    >
                      <span
                        className={`text-xs transition-colors duration-300 ${(companyData.portalUrl || "").length >= 30
                          ? "text-red-500 dark:text-red-400"
                          : "text-muted-foreground dark:text-gray-400"
                          }`}
                      >
                        {(companyData.portalUrl || "").length}/30 characters
                      </span>
                      {(companyData.portalUrl || "").length >= 30 && (
                        <Badge
                          variant="destructive"
                          className="text-xs animate-in fade-in slide-in-from-right-2 duration-500"
                        >
                          Limit reached
                        </Badge>
                      )}
                    </div>
                  </div>
                  {/* Restore hint / Portal URL availability indicator */}
                  {(() => {
                    const currentPortalUrlValue = (
                      companyData.portalUrl || ""
                    ).trim();
                    const restoringPreviousUrl =
                      !!currentPortalUrlValue &&
                      currentPortalUrlValue !== savedPortalSlug &&
                      retiredSlugs.some(
                        (s) => s.slug === currentPortalUrlValue,
                      );

                    if (restoringPreviousUrl) {
                      return (
                        <div className="flex items-center gap-1.5 mt-1.5">
                          <Info className="h-3.5 w-3.5 text-accent-blue shrink-0" />
                          <span className="text-xs text-accent-blue">
                            Restoring a previous URL - it becomes your active
                            portal URL, and your current URL is kept as a
                            redirect.
                          </span>
                        </div>
                      );
                    }

                    if (
                      portalUrlAvailability === "idle" ||
                      currentPortalUrlValue.length < 2
                    ) {
                      return null;
                    }

                    return (
                      <div className="flex items-center gap-1.5 mt-1.5">
                        {portalUrlAvailability === "checking" ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
                            <span className="text-xs text-muted-foreground">
                              Checking availability...
                            </span>
                          </>
                        ) : portalUrlAvailability === "available" ? (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5 text-green-500" />
                            <span className="text-xs text-green-600 dark:text-green-400">
                              &ldquo;{checkedPortalUrl}&rdquo; is available
                            </span>
                          </>
                        ) : portalUrlAvailability === "taken" ? (
                          <>
                            <XCircle className="h-3.5 w-3.5 text-red-500" />
                            <span className="text-xs text-red-600 dark:text-red-400">
                              &ldquo;{checkedPortalUrl}&rdquo; is already taken
                            </span>
                          </>
                        ) : null}
                      </div>
                    );
                  })()}
                  <p className="text-xs text-muted-foreground dark:text-gray-400">
                    Only lowercase letters, numbers, and hyphens allowed. Max
                    30 characters.
                  </p>
                  {(() => {
                    // The saved current slug — if the field now differs, that old
                    // slug will become a redirect alias as soon as the user saves,
                    // so surface it here immediately.
                    const originalSlug = savedPortalSlug;
                    const currentSlug = (companyData.portalUrl || "").trim();
                    const pendingOriginalSlug =
                      originalSlug &&
                      currentSlug &&
                      currentSlug !== originalSlug &&
                      !retiredSlugs.some((s) => s.slug === originalSlug)
                        ? originalSlug
                        : "";
                    const rows = [
                      ...(pendingOriginalSlug
                        ? [{ slug: pendingOriginalSlug, pending: true }]
                        : []),
                      ...retiredSlugs.map((s) => ({
                        slug: s.slug,
                        pending: false,
                      })),
                    ];
                    if (rows.length === 0) return null;
                    return (
                      <div className="mt-3 border-t border-gray-100 dark:border-gray-700 pt-3 space-y-2">
                        <p className="text-xs font-medium text-gray-600 dark:text-gray-300">
                          Previous URLs
                        </p>
                        <p className="text-[11px] text-gray-400 dark:text-gray-500">
                          These old links still redirect to this plan. Restore
                          one to make it your active URL again, or Release it to
                          free it for other plans - released links stop working.
                        </p>
                        {rows.map((row) => (
                          <div
                            key={row.slug}
                            className="flex items-center justify-between gap-2 text-xs bg-muted/50 dark:bg-gray-900/50 rounded px-2.5 py-1.5"
                          >
                            <span className="truncate text-gray-700 dark:text-gray-200">
                              https://{portalRootDomain}/{row.slug}
                            </span>
                            {row.pending ? (
                              <span className="shrink-0 text-[10px] font-medium text-amber-600 dark:text-amber-400">
                                Pending save
                              </span>
                            ) : row.slug === currentSlug ? (
                              <span className="shrink-0 text-[10px] font-medium text-accent-blue">
                                Restoring
                              </span>
                            ) : (
                              <div className="flex items-center gap-1.5 shrink-0">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 px-2 text-[11px] text-accent-blue hover:bg-accent-blue/10"
                                  onClick={() => handleRestoreSlug(row.slug)}
                                >
                                  Restore
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="h-7 px-2 text-[11px]"
                                  onClick={() => setReleaseSlug(row.slug)}
                                >
                                  Release
                                </Button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </CardContent>
                <ConfirmDialog
                  open={!!releaseSlug}
                  onOpenChange={(open) => {
                    if (!open) setReleaseSlug(null);
                  }}
                  onConfirm={handleReleaseSlug}
                  title="Release this old URL?"
                  description={`Releasing "${releaseSlug ?? ""}" frees it so another plan can use it. Any printed, emailed, or shared links to this URL will stop working. This cannot be undone.`}
                  confirmText={isReleasingSlug ? "Releasing..." : "Release"}
                  variant="destructive"
                />
                <Dialog
                  open={portalUrlInfoOpen}
                  onOpenChange={setPortalUrlInfoOpen}
                >
                  <DialogContent className="sm:max-w-[520px] dark:bg-gray-800 dark:border-gray-700">
                    <DialogHeader>
                      <DialogTitle className="flex items-center gap-2">
                        {portalUrlInfoMode === "confirmSave" ? (
                          <AlertCircle className="w-5 h-5 text-red-500 dark:text-red-400" />
                        ) : (
                          <Globe className="w-5 h-5 text-accent-blue" />
                        )}
                        {portalUrlInfoMode === "confirmSave"
                          ? "Save with a new Portal URL?"
                          : "About your Portal URL"}
                      </DialogTitle>
                    </DialogHeader>
                    <div className="space-y-4 text-sm text-gray-600 dark:text-gray-300">
                      {portalUrlInfoMode === "confirmSave" && (
                        <div className="rounded-lg border border-gray-200 dark:border-gray-700 divide-y divide-gray-100 dark:divide-gray-700 text-xs">
                          <div className="flex items-center justify-between gap-3 px-3 py-2">
                            <span className="text-gray-500 dark:text-gray-400 shrink-0">
                              Old URL
                            </span>
                            <span className="truncate font-medium text-gray-700 dark:text-gray-200">
                              https://{portalRootDomain}/{savedPortalSlug}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-3 px-3 py-2">
                            <span className="text-gray-500 dark:text-gray-400 shrink-0">
                              New URL
                            </span>
                            <span className="truncate font-medium text-accent-blue">
                              https://{portalRootDomain}/
                              {(companyData.portalUrl || "").trim()}
                            </span>
                          </div>
                        </div>
                      )}
                      <p>
                        This URL is where employees open your benefits portal. It
                        is unique across Plantelligence - no two plans can share
                        one.
                      </p>
                      <div>
                        <p className="font-medium text-gray-900 dark:text-gray-100">
                          If you change it
                        </p>
                        <ul className="list-disc pl-5 space-y-1 mt-1">
                          <li>The new URL becomes your portal right away.</li>
                          <li>
                            Your <strong>old URL keeps working</strong> - we
                            automatically redirect it to the new one, so printed
                            QR codes, emails, and shared links do not break.
                          </li>
                          <li>
                            The old URL stays{" "}
                            <strong>reserved to this plan</strong>, so no other
                            plan can claim it.
                          </li>
                        </ul>
                      </div>
                      <div className="rounded-lg border border-red-200 bg-red-50/70 px-3 py-2.5 dark:border-red-900/60 dark:bg-red-950/30">
                        <p className="font-medium text-red-900 dark:text-red-200">
                          Releasing an old URL
                        </p>
                        <p className="mt-1 text-red-800/90 dark:text-red-200/80">
                          If you need to free a previous URL (for example, it was
                          never shared), use <strong>Release</strong> in the
                          Previous URLs list. Released URLs become available to
                          other plans, and any printed, emailed, or shared links
                          to them <strong>will stop working</strong>. Releasing
                          cannot be undone.
                        </p>
                      </div>
                      {(() => {
                        const currentPortalUrlValue = (
                          companyData.portalUrl || ""
                        ).trim();
                        const restoringPreviousUrl =
                          !!currentPortalUrlValue &&
                          currentPortalUrlValue !== savedPortalSlug &&
                          retiredSlugs.some(
                            (s) => s.slug === currentPortalUrlValue,
                          );
                        if (!restoringPreviousUrl) return null;
                        return (
                          <p className="text-xs text-accent-blue bg-accent-blue/5 rounded px-2.5 py-2">
                            You are restoring a previous URL. It becomes your
                            active portal URL, and your current URL is kept as a
                            redirect - so nothing that links to either one breaks.
                          </p>
                        );
                      })()}
                      <div className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2.5 text-xs text-gray-500 dark:border-gray-700 dark:bg-gray-700/40 dark:text-gray-400">
                        Renaming only changes the portal web address. It does not
                        affect your plan, benefits, contacts, or documents.
                      </div>
                    </div>
                    <DialogFooter className="gap-2">
                      {portalUrlInfoMode === "confirmSave" ? (
                        <>
                          <Button
                            variant="outline"
                            onClick={() => {
                              setPortalUrlInfoOpen(false);
                              setPortalUrlInfoMode("info");
                            }}
                          >
                            Back
                          </Button>
                          <Button
                            onClick={async () => {
                              portalUrlSaveAcknowledgedRef.current = true;
                              setPortalUrlInfoOpen(false);
                              setPortalUrlInfoMode("info");
                              await handleSaveClick();
                            }}
                          >
                            Save changes
                          </Button>
                        </>
                      ) : (
                        <Button
                          onClick={() => {
                            setPortalUrlInfoOpen(false);
                            setPortalUrlInfoMode("info");
                          }}
                        >
                          Got it
                        </Button>
                      )}
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
              </Card>

              {/* Company Logo */}
              <Card className="dark:bg-gray-800" data-field="companyLogo">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <ImageIcon className="w-5 h-5 text-accent-blue" />
                    Company Logo <span className="text-red-500">*</span>
                  </CardTitle>
                  <p className="text-sm text-muted-foreground">
                    Upload your company logo. Recommended size: 300×250px.
                    Accepted formats: PNG, JPG, WebP, SVG. Max file size: 15 MB.
                  </p>
                </CardHeader>
                <CardContent>
                  <UniversalImageEditorModal
                    type="logo"
                    allowBackgroundRemoval
                    // The plan owns the logo upload (plans/{planId}/branding/logo/…):
                    // the modal's own upload targets the advisor folder and used to
                    // fire a second onChange that overwrote this plan-scoped key.
                    uploadToR2={false}
                    icon={<ImageIcon className="w-4 h-4" />}
                    value={companyData.companyLogo?.url || ""}
                    fileName={companyData.companyLogo?.fileName || ""}
                    isOpen={isLogoModalOpen}
                    onClose={() => setIsLogoModalOpen(false)}
                    onChange={async (value, fileName) => {
                      let url = value;
                      if (clientId && value.startsWith("data:")) {
                        try {
                          const key = await uploadBrandingToR2({
                            dataUrlOrFile: value,
                            fileName: fileName || "logo.png",
                            clientId,
                            slot: "logo",
                          });
                          if (key) url = key;
                        } catch (_) {
                          // keep data URL
                        }
                      }
                      const logoData: CompanyLogoData = {
                        url,
                        fileName,
                        fileSize: 0,
                        width: 0,
                        height: 0,
                        hasTransparency:
                          value.includes("data:image/png") ||
                          value.includes("data:image/svg"),
                        warnings: [],
                      };
                      handleLogoChange(logoData);
                      setIsLogoModalOpen(false);
                    }}
                    onRemove={async () => {
                      const currentLogoUrl = companyData.companyLogo?.url;
                      if (
                        typeof currentLogoUrl === "string" &&
                        currentLogoUrl.startsWith("org/")
                      ) {
                        const { deleteFromR2 } = await import(
                          "@/lib/upload-to-r2"
                        );
                        await deleteFromR2(currentLogoUrl);
                      }
                      handleLogoChange(null);
                      setIsLogoModalOpen(false);
                    }}
                    placeholder="Upload Logo"
                    destructive={
                      getValidationErrors().companyLogo?.length > 0
                    }
                  />
                </CardContent>
              </Card>

              {/* Brand Colors */}
              <BrandColorsSection
                primaryColor={companyData.primaryColor}
                secondaryColor={companyData.secondaryColor}
                onPrimaryChange={(color) =>
                  handleInputChange("primaryColor", color)
                }
                onSecondaryChange={(color) =>
                  handleInputChange("secondaryColor", color)
                }
                isPrimaryPickerOpen={
                  companyData.isPrimaryColorPickerOpen || false
                }
                isSecondaryPickerOpen={
                  companyData.isSecondaryColorPickerOpen || false
                }
                onPrimaryPickerOpenChange={(open) =>
                  handleInputChange(
                    "isPrimaryColorPickerOpen",
                    open || false,
                  )
                }
                onSecondaryPickerOpenChange={(open) =>
                  handleInputChange(
                    "isSecondaryColorPickerOpen",
                    open || false,
                  )
                }
                logoDataUrl={
                  (() => {
                    const url = companyData.companyLogo?.url;
                    if (!url) return undefined;
                    // Inline base64 logo → canvas extraction can read it directly.
                    if (url.startsWith("data:")) return url;
                    // R2 branding key (org/...) → resolve to the same-origin proxy
                    // so the canvas pixel analysis works without CORS issues.
                    const r2Key = toR2BrandingKey(url);
                    if (r2Key) return getR2ObjectProxyUrl(r2Key) || undefined;
                    // Root-relative or absolute URL → use as-is.
                    if (url.startsWith("/") || /^https?:\/\//i.test(url)) {
                      return url;
                    }
                    return undefined;
                  })()
                }
                websiteUrl={companyData.companyWebsite}
                organizationName={companyData.companyName}
                errorFields={step1ColorFields}
              />

              {/* Brand Images. The Employee Resources header slot is intentionally
                  left out here: that hub is published and edited from the
                  Employee Resources page, so its header image is redundant in
                  plan branding. */}
              <BrandImagesSection
                brandImages={companyData.brandImages}
                onBrandImagesChange={handleBrandImagesChange}
                errorFields={[]}
                visibleSlots={["header", "thumbnail", "secondaryBanner"]}
              />
            </TabsContent>

            {/* ── Tab 2: Preview ── */}
            <TabsContent value="preview" className="mt-0">
              {/* The EditClientHeader is hidden on the Preview tab, so the
                  preview's fixed toolbar/panel must sit directly below the 64px
                  fixed app header instead of clearing the removed header. */}
              <EditPlanPreviewSection
                companyData={companyData}
                onCompanyDataChange={handleInputChange}
                onWelcomeChange={handleWelcomeChange}
                welcomeData={welcomeData}
                onHeadshotChange={handleHeadshotChange}
                onBackgroundChange={handleBackgroundChange}
                onLogoChange={handleLogoChange}
                // Featured Image changes in the preview panel go through the same
                // R2-aware handler the Company tab's Brand Images area uses, so the
                // crop lands in `brandImages.thumbnail` once, not twice.
                onBrandImagesChange={handleBrandImagesChange}
                defaultWelcomeMessage={defaultWelcomeMessage}
                useDefaultWelcomeMessage={useDefaultWelcomeMessage}
                setUseDefaultWelcomeMessage={setUseDefaultWelcomeMessage}
                clientId={clientId}
                missionHeadline={missionHeadline}
                missionBody={missionBody}
                defaultBodyText={defaultBodyText}
                useDefaultBody={useDefaultBody}
                headlineRef={headlineRef}
                bodyTextRef={bodyTextRef}
                handleHeadlineChange={handleHeadlineChange}
                handleBodyChange={handleBodyChange}
                handleUseDefaultBody={handleUseDefaultBody}
                handleGenerateMissionHeadline={handleGenerateMissionHeadline}
                handleGenerateMissionBody={handleGenerateMissionBody}
                headlineCharCount={headlineCharCount}
                bodyCharCount={bodyCharCount}
                isHeadlineValid={isHeadlineValid}
                isBodyValid={isBodyValid}
                errorFields={tab2ErrorFields}
                scrollToField={tab2ScrollField}
                onScrollToFieldHandled={() => setTab2ScrollField(null)}
                topOffset={64}
              />
            </TabsContent>

            {/* ── Tab 3: Key Contacts ── */}
            <TabsContent value="contacts" className="mt-0">
              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <CardTitle className="text-xl">Key Contacts</CardTitle>
                      <Button
                        onClick={() => openAddContact(null)}
                        variant="outline"
                        size="sm"
                        className="text-sm"
                      >
                        <Plus className="w-4 h-4 mr-2" />
                        Add Contact ({keyContacts.length})
                      </Button>
                      <Button
                        onClick={() => {
                          setInvitePrefill(null);
                          setIsInviteOpen(true);
                        }}
                        variant="outline"
                        size="sm"
                        className="text-sm"
                        disabled={!clientId}
                        title={
                          clientId
                            ? "Invite someone to complete this plan's benefit sections"
                            : "Save this plan before inviting"
                        }
                      >
                        <UserRoundPlus className="w-4 h-4 mr-2" />
                        Add Collaborator
                      </Button>
                    </div>
                    <div className="flex items-center gap-3">
                      {/* Layout Indicator */}
                      <div className="flex items-center gap-3 text-xs text-muted-foreground bg-gray-50 dark:bg-gray-800 rounded-lg px-3 py-1.5 border border-gray-200 dark:border-gray-700">
                        <span className="flex items-center gap-1.5">
                          <Monitor className="w-3.5 h-3.5" />
                          <span className="font-medium text-gray-700 dark:text-gray-300">
                            {keyContactsDisplayStyle === 0
                              ? "Default"
                              : keyContactsDisplayStyle === 2
                                ? "Layout 2"
                                : keyContactsDisplayStyle === 3
                                  ? "Layout 3"
                                  : keyContactsDisplayStyle === 4
                                    ? "Layout 4"
                                    : "None"}
                          </span>
                        </span>
                        <span className="text-gray-300 dark:text-gray-600">|</span>
                        <span className="flex items-center gap-1.5">
                          <Smartphone className="w-3.5 h-3.5" />
                          <span className="font-medium text-gray-700 dark:text-gray-300">
                            {keyContactsMobileDisplayStyle === 0
                              ? "Stacked"
                              : keyContactsMobileDisplayStyle === 1
                                ? "2-Col"
                                : keyContactsMobileDisplayStyle === 2
                                  ? "Hero"
                                  : "None"}
                          </span>
                        </span>
                      </div>
                      <Button
                        onClick={() => setIsPreviewLayoutModalOpen(true)}
                        variant="outline"
                        size="sm"
                        className="text-sm"
                      >
                        <Monitor className="w-4 h-4 mr-2" />
                        Preview / Modify Card Layout
                      </Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  <EditKeyContactsSection
                    contacts={keyContacts}
                    companyData={companyData}
                    documentsData={documentsData}
                    onContactsChange={setKeyContacts}
                    onHeadshotUpload={handleHeadshotUpload}
                    onHeadshotRemove={handleHeadshotRemove}
                    validationErrors={getValidationErrors()}
                    onAddContact={openAddContact}
                    onInviteContact={openInviteForContact}
                    planId={clientId || ""}
                  />

                  {/* ── Collaborators ──────────────────────────────────────────
                      Matches the Create Plan Category Explorer: a plan-level invite that
                      hands someone access so they can complete their own profile. No seat is
                      used. Grouped by the same benefit categories the Contacts above use —
                      everything except External HR, which is not a place a collaborator works. */}
                  <div className="mt-6 border-t border-gray-100 dark:border-gray-700 pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <UserRoundPlus className="w-5 h-5 shrink-0 text-accent-blue" />
                        <span className="text-sm font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                          Collaborators
                        </span>
                        <Badge variant="secondary" className="font-medium">
                          {planCollaborators.length}
                        </Badge>
                      </span>
                      {/* Once there is a list, the invite sits beside the header — the
                          full-width card below is retired for that case. */}
                      {planCollaborators.length > 0 ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 shrink-0 gap-1.5 px-3 text-xs font-semibold"
                          onClick={() => {
                            setInvitePrefill(null);
                            setIsInviteOpen(true);
                          }}
                          disabled={!clientId}
                          title={
                            clientId
                              ? "Invite someone to complete this plan's benefit sections"
                              : "Save this plan before inviting"
                          }
                        >
                          <UserRoundPlus className="h-4 w-4" />
                          Add Collaborator
                        </Button>
                      ) : null}
                    </div>
                    <p className="text-xs text-gray-400 dark:text-gray-500 mb-3">
                      Give someone access to this plan so they can fill in their own
                      details. No seat is used.
                    </p>
                    {planCollaborators.length > 0 ? (
                      <CollaboratorCategoryAccordions
                        collaborators={planCollaborators}
                        categories={collaboratorCategoryGroups}
                        onAddToCategory={(categoryId) => {
                          setInvitePrefill({ categories: [categoryId] });
                          setIsInviteOpen(true);
                        }}
                        onOpen={(person) => setSelectedCollaborator(person)}
                        onEdit={(person) => setSelectedCollaborator(person)}
                        onDelete={
                          canManageTeam
                            ? (person) => setPendingDeleteCollaborator(person)
                            : undefined
                        }
                        onResendInvite={
                          canManageTeam
                            ? (person) => void resendCollaboratorInvite(person)
                            : undefined
                        }
                        resendingProfileId={resendingProfileId}
                      />
                    ) : null}
                    {/* Below zero collaborators only — the invite lives in the header row
                        once there is a list to sit beneath (see `planCollaborators.length === 0`). */}
                    {planCollaborators.length === 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          setInvitePrefill(null);
                          setIsInviteOpen(true);
                        }}
                        disabled={!clientId}
                        title={
                          clientId
                            ? "Invite someone to complete this plan's benefit sections"
                            : "Save this plan before inviting"
                        }
                        className="group w-full flex items-center justify-between gap-3 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-4 py-3 text-left transition-colors hover:border-accent-blue hover:bg-accent-blue/5 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-gray-700/50"
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <span className="w-10 h-10 rounded-full bg-gray-100 dark:bg-gray-700 flex items-center justify-center flex-shrink-0">
                            <UserRoundPlus className="w-5 h-5 text-accent-blue" />
                          </span>
                          <span className="flex flex-col min-w-0">
                            <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                              Invite Collaborator to Complete Profile
                            </span>
                            <span className="text-xs text-muted-foreground">
                              They fill in their own details — free, and no seat used
                            </span>
                          </span>
                        </span>
                        <ArrowRight className="w-4 h-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-1" />
                      </button>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            {/* ── Tab 4: Documents ── */}
            <TabsContent value="documents" className="space-y-6 mt-0">
              <EditComplianceDocumentsSection
                documentsData={documentsData}
                companyData={companyData}
                onDocumentsChange={handleDocumentsChange}
                validationErrors={getValidationErrors()}
                clientId={clientId}
                onPendingReviewCountChange={setPendingDocumentUploads}
              />
            </TabsContent>

            {/* ── Tab 5: Disclosures ── */}
            <TabsContent value="disclaimers" className="mt-0">
              <Card className="dark:bg-gray-800">
                <CardHeader>
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <CardTitle className="text-xl dark:text-gray-100">
                        Edit Disclosure
                      </CardTitle>
                      <p className="text-sm text-muted-foreground dark:text-gray-400 font-normal mt-1">
                        Manage disclosure text displayed in the employee portal
                        footer.
                      </p>
                    </div>

                    {/* Footer background colour. The footer preview below repaints as
                        this changes, so the choice and its result are on one screen. */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0 pt-1">
                      <span className="mr-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                        Select Background Color
                      </span>
                      {(["primary", "secondary", "custom"] as const).map(
                        (mode) => {
                          const label =
                            mode === "primary"
                              ? "Primary"
                              : mode === "secondary"
                                ? "Secondary"
                                : "Custom";
                          const colorVal =
                            mode === "primary"
                              ? companyData.primaryColor
                              : mode === "secondary"
                                ? companyData.secondaryColor
                                : footerBgCustomColor || "#888888";
                          const isActive = footerBgMode === mode;
                          return (
                            <button
                              key={mode}
                              type="button"
                              onClick={() => {
                                setFooterBgMode(mode);
                                persistFooterBg(mode, footerBgCustomColor);
                              }}
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border transition-all whitespace-nowrap ${
                                isActive
                                  ? "border-accent-blue ring-1 ring-accent-blue bg-accent-blue/5 dark:bg-accent-blue/10"
                                  : "border-gray-200 dark:border-gray-600 hover:border-gray-300 dark:hover:border-gray-500"
                              }`}
                            >
                              <span
                                className="w-3 h-3 rounded-full border border-gray-300 shrink-0"
                                style={{ background: colorVal }}
                              />
                              {label}
                            </button>
                          );
                        },
                      )}
                      {footerBgMode === "custom" && (
                        <>
                          <input
                            type="color"
                            value={
                              footerBgCustomColor || companyData.primaryColor
                            }
                            onChange={(e) => {
                              const v = e.target.value;
                              setFooterBgCustomColor(v);
                              persistFooterBg("custom", v);
                            }}
                            className="w-6 h-6 rounded cursor-pointer border border-gray-300 p-0.5"
                          />
                          <input
                            type="text"
                            value={footerBgCustomColor}
                            onChange={(e) => {
                              const v = e.target.value;
                              setFooterBgCustomColor(v);
                              persistFooterBg("custom", v);
                            }}
                            placeholder="#HEX"
                            className="w-20 text-[11px] border border-gray-200 dark:border-gray-600 rounded px-1.5 py-1 bg-transparent dark:text-gray-200"
                          />
                        </>
                      )}
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  {/* The editor lives INSIDE the REAL footer: `PortalDisclaimers` renders
                      its own sections — the Benefits Hub tagline, Quick Links, Contact
                      Information and the copyright row — and the editable disclosure takes
                      the place of its text. The color buttons above repaint this whole
                      footer, so the typography/contrast is judged exactly as employees will
                      read it. No second column, no Preview dialog. */}
                  <div className="overflow-hidden rounded-xl border border-gray-200 dark:border-gray-700">
                    <PortalDisclaimers
                      companyData={{
                        companyName: companyData.companyName,
                        brandColor: resolvedFooterBgColor,
                      }}
                      brandColor={resolvedFooterBgColor}
                      // The preview footer links at the plan's live legal pages,
                      // the same destinations the participant sees.
                      privacyHref={portalLegalHref(companyData.portalUrl, "privacy")}
                      termsHref={portalLegalHref(companyData.portalUrl, "terms")}
                      // Light background → dark copy; dark/coloured → white. Every line of
                      // the footer follows the colour controls above, not just the editor.
                      textColor={footerTextColor}
                      disclosureNode={
                        <div className="space-y-2">
                          <Label
                            htmlFor="disclaimers-text"
                            className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide"
                            style={{ color: footerTextColor, opacity: 0.85 }}
                          >
                            <Pencil className="h-3 w-3" />
                            Disclosure Text
                          </Label>
                          {/* The same two choices Settings → Organization › Disclosures and
                              Onboarding Step 5b offer: keep the platform copy or write your
                              own. Both act on the one editor below. */}
                          <RadioGroup
                            value={disclaimerMode}
                            onValueChange={handleDisclaimerModeChange}
                            className="flex items-center gap-6"
                          >
                            <div className="flex items-center space-x-2">
                              <RadioGroupItem
                                value="default"
                                id="disclaimer-mode-default"
                              />
                              <Label
                                htmlFor="disclaimer-mode-default"
                                className="cursor-pointer text-sm font-normal"
                                style={{ color: footerTextColor }}
                              >
                                Use Default
                              </Label>
                            </div>
                            <div className="flex items-center space-x-2">
                              <RadioGroupItem
                                value="custom"
                                id="disclaimer-mode-custom"
                              />
                              <Label
                                htmlFor="disclaimer-mode-custom"
                                className="cursor-pointer text-sm font-normal"
                                style={{ color: footerTextColor }}
                              >
                                Add my own
                              </Label>
                            </div>
                          </RadioGroup>
                          {/* The border says "this is editable" inside a footer that is
                              otherwise presentation-only. It is drawn in the text colour
                              (with a light wash behind the field), so it stays visible on
                              both a dark primary footer and a light custom one. Focus is
                              shown on THIS border — the textarea itself has no ring. */}
                          <div
                            className="rounded-md border p-2 transition-shadow focus-within:ring-2 focus-within:ring-current focus-within:ring-offset-0"
                            style={{
                              borderColor: `${footerTextColor}66`,
                              backgroundColor: `${footerTextColor}0D`,
                              color: footerTextColor,
                            }}
                          >
                            <Textarea
                              ref={disclaimersTextareaRef}
                              id="disclaimers-text"
                              value={getResolvedDisclaimerText()}
                              onChange={(e) => {
                                disclaimerEditedRef.current = true;
                                setDisclaimerEdited(true);
                                setCustomDisclaimerChosen(true);
                                setDisclaimerText(
                                  ensurePlanTelligenceTrademark(e.target.value),
                                );
                              }}
                              placeholder="Enter legal disclosures to display in the portal footer..."
                              rows={14}
                              className="min-h-[220px] resize-y border-0 bg-transparent p-1 text-[13px] leading-relaxed shadow-none focus:border-0 focus:ring-0 focus-visible:outline-none dark:bg-transparent dark:text-inherit"
                              style={{
                                color: footerTextColor,
                                caretColor: footerTextColor,
                              }}
                            />
                          </div>
                          <p
                            className="text-[11px]"
                            style={{ color: footerTextColor, opacity: 0.7 }}
                          >
                            This text renders exactly as employees will read it in the
                            portal footer. The color buttons above repaint this footer.
                          </p>
                        </div>
                      }
                    />
                  </div>
                </CardContent>
              </Card>

            </TabsContent>
          </Tabs>
          </CommentAnchor>
        </div>

        {/* Invite Collaborator — the same dialog the Create Plan wizard, Add/Edit
            Benefit and Settings use. Scoped to this saved plan, so no draft handling
            is needed here: `planId` is always known. */}
        <InviteCollaboratorDialog
          open={isInviteOpen}
          onOpenChange={setIsInviteOpen}
          planId={clientId || ""}
          planName={companyData.companyName || "this plan"}
          customBenefitOptions={inviteCustomBenefitOptions}
          // This surface opens the invite from the contact it is about, so the
          // "Add Existing Contact / Collaborator" search is redundant here.
          showExistingContactSearch={false}
          prefill={invitePrefill}
          source="edit_client"
          // Re-read the list so the person just invited appears as "Invite Pending".
          onInvited={() => void refreshCollaborators()}
        />

        {/* A Collaborator row opens this: who they are, plus — for an Owner or Admin —
            the ability to give them a Team seat on this organization. */}
        <CollaboratorDetailDialog
          person={selectedCollaborator}
          onOpenChange={(open) => {
            if (!open) setSelectedCollaborator(null);
          }}
          planId={clientId || ""}
          canManageSeats={canManageTeam}
          onGranted={() => void refreshCollaborators()}
        />

        {/* Removing a Collaborator from the plan. Confirmed first because it revokes
            access immediately and is not undone by re-inviting (that issues a new,
            unrelated assignment). */}
        <ConfirmDialog
          open={!!pendingDeleteCollaborator}
          onOpenChange={(open) => {
            if (!open && !deletingCollaborator) setPendingDeleteCollaborator(null);
          }}
          onConfirm={confirmDeleteCollaborator}
          title="Remove this collaborator?"
          description={
            pendingDeleteCollaborator
              ? `${pendingDeleteCollaborator.name} will lose access to this plan and its benefit categories right away. You can invite them again later.`
              : ""
          }
          confirmText="Yes, remove"
          cancelText="No, keep"
          variant="destructive"
          isLoading={deletingCollaborator}
          loadingText="Removing..."
        />

        {/* Add Contact Modal — same form as the Edit Contact dialog. The contact
            is only created once the user saves, so no blank "Unnamed Contact"
            rows are ever added up front. */}
        {addContactPreset.open && (
          <EditContactDialog
            open={addContactPreset.open}
            onOpenChange={(open) =>
              setAddContactPreset((prev) => ({ ...prev, open }))
            }
            contact={null}
            mode="add"
            addCategory={addContactPreset.category}
            addContactType={addContactPreset.contactType}
            addExternal={addContactPreset.external}
            addDefaults={addContactPreset.defaults}
            existingContacts={keyContacts}
            onSave={handleAddContactSave}
            companyName={companyData.companyName || ""}
            companyLogo={companyData.companyLogo?.url || ""}
            brandColor={companyData.primaryColor || "#1F3A60"}
            secondaryColor={companyData.secondaryColor || "#6B7280"}
            appointmentLink={companyData.appointmentLink || ""}
            planId={clientId || ""}
          />
        )}

        {/* Card Selection Modal */}
        <CardSelectionModal
          isOpen={isNewModalOpen}
          onClose={() => setIsNewModalOpen(false)}
          onConfirm={(selectedIndex) => {
            setKeyContactsDisplayStyle(selectedIndex);
          }}
          initialSelectedIndex={keyContactsDisplayStyle ?? null}
        />

        {/* Contact Card Layout Preview Modal */}
        <ContactCardLayoutPreviewModal
          isOpen={isPreviewLayoutModalOpen}
          onClose={() => setIsPreviewLayoutModalOpen(false)}
          currentDisplayStyle={keyContactsDisplayStyle}
          mobileDisplayStyle={keyContactsMobileDisplayStyle}
          onConfirm={(displayStyle, mobileDisplayStyle) => {
            setKeyContactsDisplayStyle(displayStyle);
            setKeyContactsMobileDisplayStyle(mobileDisplayStyle);
          }}
          contacts={keyContacts}
          brandColor={companyData.primaryColor}
          secondaryColor={companyData.secondaryColor}
          companyName={companyData.companyName}
          currentUserEmail={userEmail || null}
          currentUserOrgName={userOrgName || null}
          // The plan's logo, so a card with no company logo of its own still shows
          // one — the same fallback My Benefits Team renders.
          planLogoUrl={companyData.companyLogo?.url || ""}
        />

        {/* Disclaimer Update Confirmation Dialog */}
        <DisclaimerUpdateConfirmDialog
          open={showDisclaimerConfirmDialog}
          onOpenChange={setShowDisclaimerConfirmDialog}
          onConfirm={handleConfirmDisclaimerSave}
          submitting={isSavingDisclaimer}
        />
      </div>

      {/* Fixed Save Button Bar — `right` clears whichever rail is open, so Save can never end up
          behind it. `max` rather than the Comments inset alone, for the same reason Edit Benefit's
          bar uses it: the two rails share this column, and these buttons are right-aligned. */}
      <div
        className="fixed bottom-0 left-0 right-0 z-50 border-t bg-background shadow-lg"
        style={{
          right: "max(var(--comments-inset, 0px), var(--messages-inset, 0px))",
        }}
      >
        <div
          className={cn(
            "px-4 py-4 flex justify-end gap-3 transition-all duration-200",
            // Default: center the actions in the same max-width column the page
            // content uses. While the Editing Panel is open, the preview shifts
            // right past the rail-collapsed sidebar *and* the panel, so align the
            // actions to the right of the bar instead of centering them.
            !planEditorOpen && "mx-auto max-w-5xl",
          )}
          style={
            planEditorOpen
              ? {
                  marginLeft:
                    "calc(var(--sidebar-width, 18rem) + var(--editor-inset, 0px))",
                }
              : undefined
          }
        >
          {/* The draft's state is reported as a toast; only the actions stay in
              this bar. `SaveStatusToast` owns when it is visible (nothing on
              arrival, a short confirmation after a save). */}
          <SaveStatusToast
            status={autosaveStatus.status}
            label={autosaveStatus.label}
            action={autosaveStatus.action}
          />
          <Button
            variant="outline"
            onClick={() => router.push("/clients")}
            disabled={saving}
          >
            Cancel
          </Button>
          {/* The Save button survives only for what the autosave cannot finish
              alone: a rename, unconfirmed uploads, an edited disclosure, an
              Active plan that is not valid yet — or a write that was refused,
              which the hook latches instead of retrying. */}
          {autosavePauseReason || autosaveFailed ? (
            <SaveButton
              onSave={handleSaveClick}
              onInvalidClick={handleShowStep1Errors}
              saving={saving}
              clientStatus={clientStatus}
              isFormValid={isFormValid()}
            />
          ) : null}
        </div>
      </div>
    </TooltipProvider>
  );
}
