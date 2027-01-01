"use client";

import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import useSWR from "swr";
import { useRouter } from "next/navigation";
import { useBrandingImageUrl } from "@/hooks/useBrandingImageUrl";
import { formatPhoneInput, normalizePhoneNumber } from "@/lib/phone-utils";
import { downloadFlyerPdf } from "@/lib/marketing/flyer-pdf";
import {
  PORTAL_ASSET_BODY_MAX,
  PORTAL_ASSET_CTA_MAX,
  PORTAL_ASSET_HEADLINE_MAX,
  PORTAL_ASSET_SUBTITLE_MAX,
  PORTAL_BANNER_HEADLINE_MAX,
  clampAssetText,
} from "@/lib/marketing/asset-limits";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogClose,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  X,
  Eye,
  Calendar,
  Clock,
  MapPin,
  QrCode,
  Loader2,
  Image as ImageIcon,
  GalleryHorizontalEnd,
  Maximize2,
  Minimize2,
  Pencil,
  Palette,
} from "lucide-react";
import { ModalGallery } from "@/components/ui/modalGallery";
import homepageBackgrounds from "@/data/gallery-homepage-backgrounds.json";
import { useToast } from "@/components/ui/use-toast";
import { formatUsDate, todayScheduleDayKey } from "@/lib/date";
import { isPastMeeting } from "@/lib/meetings/meeting-status";
import { meetingPlaceLine } from "@/lib/meetings/meeting-location";
import { getFlyerCategoryDisclaimer } from "@/lib/disclaimer-constants";
import { flyerSupportsColoredText } from "@/lib/marketing/flyer-color-fields";
import { flyerHeadlineAccentColor } from "@/lib/marketing/flyer-headline-color";
import { cn } from "@/lib/utils";
import { getPortalThemeCssVars } from "@/lib/typography-themes";
import {
  FlyerPreview,
  FLYER_TEMPLATE_BENEFITS_CATEGORY,
  FLYER_TEMPLATE_CHAR_LIMITS,
  FLYER_TEMPLATES_WITH_HEADER_LOGOS,
  FLYER_TEMPLATES_WITH_HELP_LINE,
  clampFlyerText,
  flyerTextLength,
  TopicalTemplate1,
  TopicalTemplate2,
  TopicalTemplate3,
  TopicalTemplate4,
  TopicalTemplate5,
  type FlyerTemplateId,
  type FlyerEditableField,
  type FlyerImagePosition,
  type FlyerMeetingSession,
} from "./flyer-templates";
import { FlyerImagePositionEditor } from "./flyer-image-position-editor";
import { FlyerBodyEditor } from "./flyer-body-editor";
import {
  FlyerHeadlineInput,
  type FlyerHeadlineInputHandle,
} from "./flyer-headline-input";

export type AssetType = "flyer" | "portal-notice" | "pop-up" | "news-post";

export type PortalNoticeElement = "top-banner" | "pop-up" | "news-post";

/** Four available background images for News Post assets — each can only be used once per client. */
export const NEWS_POST_BG_IMAGES = [
  { id: "bg_01", src: "/news-post-bg-images/news_post_bg_image_01.webp", alt: "Background 1" },
  { id: "bg_02", src: "/news-post-bg-images/news_post_bg_image_02.webp", alt: "Background 2" },
  { id: "bg_03", src: "/news-post-bg-images/news_post_bg_image_03.webp", alt: "Background 3" },
  { id: "bg_04", src: "/news-post-bg-images/news_post_bg_image_04.webp", alt: "Background 4" },
] as const;

export interface QrCodeResult {
  dataUrl: string;
  source: "qrio" | "local";
  qrIoId?: string;
  name?: string;
}

/** Keep a data URL from dominating the dirty signature; its length still changes. */
const shortenDataUrl = (value: string): string =>
  typeof value === "string" && value.length > 512 && value.startsWith("data:")
    ? `data:${value.length}:${value.slice(-48)}`
    : value;

export type MarketingAssetStatus =
  | "Draft"
  | "Ready for Review"
  | "Published"
  | "Scheduled"
  | "Hidden"
  | "Archived";

export interface FlyerSaveData {
  headline: string;
  body: string;
  startDate: string;
  bgColor: string;
  planName: string;
  planLogo?: string;
  flyerSubtitle?: string;
  flyerImage?: string;
  flyerQrUrl?: string;
  /** Whether the QR destination URL prints in the footer. */
  flyerShowQrLink?: boolean;
  /** Advisor-editable large scan call-to-action in the QR footer. */
  flyerScanText?: string;
  disclaimerText?: string;
  meetingTime?: string;
  meetingLocation?: string;
  /** Footer contact number; an empty string clears it from the footer. */
  contactPhone?: string;
  /** Footer contact email; phone and email can be used alone, together, or not at all. */
  contactEmail?: string;
  status: MarketingAssetStatus;
}

interface MarketingAssetModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  assetType: AssetType;
  planName: string;
  planId: string;
  /**
   * Called after a successful save, with the server's own record.
   *
   * The host list used to refetch `/api/marketing/assets` and wait for it, and that
   * payload is heavy enough (flyer QR + image blobs inside `data`) to take seconds —
   * so a newly created asset was missing from the accordions for ~6s. Passing the
   * record lets the host insert the row immediately and reconcile in the background.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onSave?: (asset?: any) => void;
  /** When editing an existing flyer, start at the template/details step */
  initialFlyerStep?: number;
  /** When editing an existing portal-notice (top banner), skip the element picker */
  initialPortalElement?: PortalNoticeElement | null;
  /**
   * Meeting a Meetings-page card is creating this flyer from.
   *
   * Meeting Based flyers start with this meeting ticked on the picker step and
   * Topical flyers start with its benefit category pre-selected. Ignored while
   * editing an existing asset.
   */
  initialMeeting?: Meeting | null;
  /**
   * When a Meetings card's Flyer button asks for a meeting that already has
   * saved flyers, the modal first offers to open one of them. The host owns
   * `editingAsset` / `previewOnly`, so these callbacks are how the chooser's
   * View and Edit actions hand the chosen asset back.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onViewMeetingFlyer?: (asset: any) => void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onEditMeetingFlyer?: (asset: any) => void;
  /** When editing an existing asset, pass its full data to pre-populate the form */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  editingAsset?: any;
  /** When true, shows only the preview pane — hides the form and save controls */
  previewOnly?: boolean;
  /** Called when the Edit button is clicked in preview-only mode */
  onEditFromPreview?: () => void;
  /**
   * Stacking tier for this modal AND the compliance attestation it opens.
   *
   * The default is the app's dialog tier (`z-50`), which is right on the
   * dashboard. The portal's inline Editing Panel sits at `z-[51]` — above that
   * tier — with the floating controls at `z-50` and the chat pill at `z-[60]`,
   * so a host rendering this over that panel passes `z-[70]`. The attestation
   * inherits the same tier and still wins on mount order, exactly as it does
   * today one tier down.
   */
  dialogZClass?: string;
}

interface Meeting {
  id: string;
  meeting: string;
  meetingType: string;
  client: string;
  clientId?: string | null;
  date: string;
  time: string;
  timezone?: string;
  duration: string;
  format: string;
  status?: string | null;
  platform?: string;
  meetingLink?: string;
  benefitsCategory?: string | null;
  customBenefitsCategory?: string | null;
  hubLocation?: string | null;
  address?: string;
  city?: string;
  state?: string;
  description?: string;
}

const jsonFetcher = (url: string) => fetch(url).then((r) => r.json());

/** Format a meeting's "HH:mm" time as "h:mm AM/PM". */
function formatMeetingTime12h(value: string): string {
  if (!value) return "";
  const [h, m] = value.split(":").map(Number);
  if (isNaN(h) || isNaN(m)) return value;
  const ampm = h >= 12 ? "PM" : "AM";
  const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return `${h12}:${m.toString().padStart(2, "0")} ${ampm}`;
}

/**
 * The Topical flow's "Select a benefit category" option a meeting maps to.
 *
 * The select only offers the standard categories, so the Custom hub (stored as
 * "Custom" or "Other") lands on "Other" rather than leaving the picker blank.
 */
function meetingCategoryOption(meeting: Meeting): string {
  const raw = (meeting.benefitsCategory || "").trim();
  if (
    raw === "Retirement" ||
    raw === "Group Health" ||
    raw === "Group Life" ||
    raw === "Other"
  ) {
    return raw;
  }
  if (raw === "Custom") return "Other";
  return "";
}

/**
 * Strip flyer text-formatting markers from a string for plain-text display
 * (e.g. toasts). Removes color codes like `{#ffcb0a}gold{/}` → `gold`.
 */
function stripColorMarkers(text: string): string {
  return (text || "")
    .replace(/\{#([0-9a-fA-F]{6}|accent)\}/g, "")
    .replace(/\{\/\}/g, "");
}

const ASSET_META: Record<AssetType, { label: string; icon: string }> = {
  "flyer": { label: "Flyer", icon: "📄" },
  "portal-notice": { label: "Portal Notice", icon: "📢" },
  "pop-up": { label: "Pop-Up Message", icon: "💬" },
  "news-post": { label: "News & Events Post", icon: "📰" },
};

// ── Text modifiers available in MEETING_TEMPLATE_DEFAULTS (and _ES) ──
//   /n       → newline (line break)
//   /n/n     → double newline (paragraph break)
//   **text** → bold text
//   {#hex}text{/} → colored text (e.g. {#ffcb0a}gold{/})
//   - at line start → bullet point (triangle ▸, uses brand color)
interface FlyerTemplateDefaults {
  headline: string;
  subtitle: string;
  body: string;
  topic?: string;
  category: string;
}

/** Expand the `/n` markers the template defaults use into real line breaks. */
function processDefaultText(text: string): string {
  return text.replace(/\/n\/n/g, "\n\n").replace(/\/n/g, "\n");
}

const MEETING_TEMPLATE_DEFAULTS: Record<string, FlyerTemplateDefaults> = {
  "MeetingTemplate1": {
    headline: "Transform Your Tomorrow: {#ffcb0a}Unlock the Full Potential of your 401(k)!{/}",
    subtitle: "Join Our Retirement Plan Advisory Team To Discover How To Maximize Your Retirement Benefits",
    body: "Mark your calendar for this upcoming benefits event.",
    category: "Retirement" },
  // The headline reads the way the flyer prints it (these templates show the
  // "Join Us for" label themselves; they strip a leading copy so it never doubles).
  "MeetingTemplate2": {
    headline: "Join Us for Open Enrollment",
    subtitle: "Join us for this important session",
    body: "Learn about your plan options, important deadlines, and how to make your elections.",
    topic: "Open Enrollment Meeting",
    category: "Retirement" },
  "MeetingTemplate3": {
    headline: "Join Us for Open Enrollment",
    subtitle: "Join us for this important session",
    body: "Learn about your plan options, important deadlines, and how to make your elections.",
    topic: "Open Enrollment Meeting",
    category: "Retirement" },
};

const MEETING_TEMPLATE_DEFAULTS_ES: Record<string, FlyerTemplateDefaults> = {
  "MeetingTemplate1": {
    headline: "Transforme Su Mañana: {#ffcb0a}Descubra Cómo Maximizar Sus Beneficios de Jubilación!{/}",
    subtitle: "Únase a Nuestro Equipo de Asesoría de Planes de Jubilación para Descubrir Cómo Maximizar Sus Beneficios de Jubilación",
    body: "Marque su calendario para este próximo evento de beneficios.",
    category: "Retirement" },
  "MeetingTemplate2": {
    headline: "Acompáñenos a Inscripción Abierta",
    subtitle: "Acompáñenos a esta importante sesión",
    body: "Conozca las opciones de su plan, fechas límite importantes y cómo hacer sus elecciones.",
    topic: "Reunión de Inscripción Abierta",
    category: "Retirement" },
  "MeetingTemplate3": {
    headline: "Acompáñenos a Inscripción Abierta",
    subtitle: "Acompáñenos a esta importante sesión",
    body: "Conozca las opciones de su plan, fechas límite importantes y cómo hacer sus elecciones.",
    topic: "Reunión de Inscripción Abierta",
    category: "Retirement" },
};

const TOPICAL_TEMPLATE_DEFAULTS: Record<string, FlyerTemplateDefaults> = {
  "TopicalTemplate1": {
    // The space before the break keeps the single-line Headline input reading
    headline: "All Your Benefits./nOne Place.",
    subtitle: "Retirement \u00b7 Health \u00b7 Life",
    body: "Explore your benefits, discover helpful resources, and access plan documents and important contacts whenever you need them.",
    topic: "All Your Benefits, One Place",
    category: "Retirement" },
  "TopicalTemplate2": { 
    headline: "MISSING", 
    subtitle: "Retirement Savings From Former Employer", 
    body: "Whether you've moved to a new job or are between opportunities, how you manage your savings now will shape your future retirement. /n **PLEASE CONTACT US TO BE RE-UNITED WITH YOUR MONEY**", 
    topic: "Retirement Savings From Former Employer",
    category: "Retirement" },
  "TopicalTemplate3": { 
    headline: "Don't Leave This Unfinished.", 
    subtitle: "Do you have a beneficiary listed for your retirement account?",
    body: "People often forget to:/n- Add a beneficiary/n- Update an existing one/n- Review after major life events", 
    topic: "Beneficiary Designation",
    category: "Retirement" },
  "TopicalTemplate4": {
    headline: "Invest in Yourself: /n Start Your Retirement Journey Today!",
    subtitle: "Whether you're just starting your journey or looking to enhance your existing retirement strategy, every contribution counts.",
    body: "- **It's Easy & Convenient**. Your contribution is automatically deducted from your pay and deposited into your account./n- **Employer Matching Contributions.** Take advantage of potential employer matching contributions\u2014it's like getting free money to boost your retirement savings even further.*/n- **Tax-Deferred Savings.** Money is put into your retirement account before federal (and most state) taxes. That means you don't pay taxes on it until you take the money out./n- **You're in Control.** Decide your contribution amount and investment strategy. Not sure how to invest? Our team at Waypoint Financial Advisors is here for you./n/n If you have any questions regarding your retirement future or how to get started in the plan, visit us by scanning the QR code below or call us at 877-757-3263. Para ayuda en español acerca del plan 401k, por favor llame al 877-757-3263",
    topic: "Start Your Retirement Journey",
    category: "Retirement" },
  "TopicalTemplate5": {
    headline: "All Your Benefits./nOne Place.",
    subtitle: "Retirement \u00b7 Health \u00b7 Life",
    body: "Explore your benefits, discover helpful resources, and access plan documents and important contacts whenever you need them.",
    topic: "Benefits Hub Overview",
    category: "Retirement" },
};

const TOPICAL_TEMPLATE_DEFAULTS_ES: Record<string, FlyerTemplateDefaults> = {
  "TopicalTemplate1": {
    headline: "Todos Sus Beneficios./nUn Solo Lugar.",
    subtitle: "Jubilación \u00b7 Salud \u00b7 Vida",
    body: "Explore sus beneficios, descubra recursos útiles y acceda a documentos del plan y contactos importantes cuando los necesite.",
    topic: "Todos Sus Beneficios en Un Solo Lugar",
    category: "Retirement" },
  "TopicalTemplate2": { 
    headline: "FALTANTE", 
    subtitle: "Ahorros para la Jubilación de Su ex Empleador", 
    body: "Ya sea que haya cambiado de trabajo o se encuentre entre oportunidades, la manera en que administre sus ahorros hoy definira su jubilación futura. /n **POR FAVOR, CONTÁCTENOS PARA RECUPERAR SU DINERO**", 
    topic: "Ahorros para la Jubilación de Su Ex Empleador",
    category: "Retirement" },
  "TopicalTemplate3": { 
    headline: "No Dejes Esto Sin Terminar.", 
    subtitle: "¿Tiene un beneficiario designado para su cuenta de jubilación?", 
    body: "Las personas a menudo olvidan:/n- Agregar un beneficiario/n- Actualizar uno existente/n- Revisar después de eventos importantes de la vida", 
    topic: "Designación de Beneficiario",
    category: "Retirement" },
  "TopicalTemplate4": {
    headline: "Invierta en Usted Mismo: /n ¡Comience Hoy Su Viaje de Jubilación!",
    subtitle: "Ya sea que recién esté comenzando su viaje o buscando mejorar su estrategia de jubilación existente, cada contribución cuenta.",
    body: "- Es Fácil y Conveniente. Su contribución se deduce automáticamente de su pago y se deposita en su cuenta./n- Contribuciones de Igualación del Empleador. Aproveche las posibles contribuciones de igualación del empleador\u2014es como obtener dinero gratis para impulsar aún más sus ahorros de jubilación.*/n- Ahorros con Impuestos Diferidos. El dinero se coloca en su cuenta de jubilación antes de los impuestos federales (y la mayoría estatales). Eso significa que no paga impuestos hasta que retire el dinero./n- Usted Tiene el Control. Decida su monto de contribución y estrategia de inversión. ¿No sabe cómo invertir? Nuestro equipo en Waypoint Financial Advisors está aquí para usted./nSi tiene alguna pregunta sobre su futuro de jubilación o cómo comenzar en el plan, visítenos escaneando el código QR a continuación o llámenos al 877-757-3263.",
    topic: "Comience Su Viaje de Jubilación",
    category: "Retirement" },
  "TopicalTemplate5": {
    headline: "Todos Sus Beneficios./nUn Solo Lugar.",
    subtitle: "Jubilación \u00b7 Salud \u00b7 Vida",
    body: "Explore sus beneficios, descubra recursos útiles y acceda a documentos del plan y contactos importantes cuando los necesite.",
    topic: "Resumen del Centro de Beneficios",
    category: "Retirement" },
};

/** Flyer templates that support an optional custom header image. */
const CUSTOM_FLYER_IMAGE_TEMPLATES = ["TopicalTemplate1", "TopicalTemplate2", "TopicalTemplate3", "TopicalTemplate4", "TopicalTemplate5", "MeetingTemplate1", "MeetingTemplate2", "MeetingTemplate3"];

/** Step 4 control id for each clickable region of the flyer preview. */
const FLYER_FIELD_INPUT_IDS: Record<FlyerEditableField, string> = {
  headline: "headline",
  subtitle: "subtitle",
  body: "body",
  contactPhone: "flyerContactPhone",
  contactEmail: "flyerContactEmail",
  scanText: "flyerScanText",
  qrLink: "flyerQrUrl",
  headerImage: "flyer-image",
  headerLogos: "flyer-header-logos",
  disclaimer: "disclaimer",
};

/** Blue pencil affordance shown while hovering each editable flyer region. */
const FLYER_FIELD_EDIT_LABELS: Record<FlyerEditableField, string> = {
  headline: "Edit headline",
  subtitle: "Edit subtitle",
  body: "Edit body",
  contactPhone: "Edit phone number",
  contactEmail: "Edit email address",
  scanText: "Edit scan text",
  qrLink: "Edit QR code link",
  headerImage: "Edit header image",
  headerLogos: "Edit header logos",
  disclaimer: "Edit disclosure",
};

/** MeetingTemplate2 shows at most four session cards, so a flyer can pick four meetings. */
const MAX_FLYER_MEETINGS = 4;

/**
 * Calendar day of a meeting's date (drops any time component). A meeting flyer
 * prints ONE date, so every session it lists must land on this same day.
 */
function meetingDateKey(value?: string): string {
  return (value || "").split("T")[0].trim();
}

/**
 * Trim flyer copy to `max` visible characters — the formatting markers (`**`,
 * `{#hex}…{/}`, a bullet's leading `-`) are not counted as content.
 */
function clampFlyerField(value: string, max: number | undefined): string {
  if (max == null) return value;
  return flyerTextLength(value) > max ? clampFlyerText(value, max) : value;
}

/** Default footer contact number (digits); clearing the field hides the line. */
const DEFAULT_CONTACT_PHONE = "8777573263";

/** Default and cap for the QR footer's large scan call-to-action. */
const FLYER_SCAN_TEXT_DEFAULT = "Scan to save your seat";
const FLYER_SCAN_TEXT_DEFAULT_ES = "Escanee para reservar su lugar";
const FLYER_SCAN_TEXT_MAX = 80;
/**
 * Longest footer email the QR footer's contact line can print legibly.
 *
 * The band shares its width with the help-line badge, so a longer address would
 * shrink below the readable floor or ellipsize mid-domain; cap the field at
 * what the footer is designed to hold.
 */
const FLYER_CONTACT_EMAIL_MAX = 40;
const defaultFlyerScanText = (language: string): string =>
  language === "es" ? FLYER_SCAN_TEXT_DEFAULT_ES : FLYER_SCAN_TEXT_DEFAULT;

/**
 * The themes a flyer can wear — the plan's two brand colours, light, dark, or
 * any colour the advisor picks themselves.
 */
type FlyerThemeId = "primary" | "secondary" | "light" | "dark" | "custom";

/** The neutral presets; Custom is rendered separately with its own picker. */
const FLYER_THEME_PRESETS: { id: FlyerThemeId; label: string; value: string }[] = [
  { id: "primary", label: "Primary", value: "" },
  { id: "secondary", label: "Secondary", value: "" },
  { id: "light", label: "Light", value: "#f3f3f3" },
  { id: "dark", label: "Dark", value: "#111111" },
  { id: "custom", label: "Custom", value: "" },
];

/** A sensible starting point for the Custom picker — the product teal. */
const DEFAULT_CUSTOM_THEME = "#23919c";

/**
 * The theme options, resolved against the plan's brand colours.
 *
 * Primary / Secondary paint the flyer with the plan's own palette; Light and
 * Dark are the neutral surfaces the templates were designed around; Custom
 * carries whatever hex the advisor picked. A plan with no brand colour still
 * gets a usable swatch rather than a disabled button.
 */
function flyerThemeOptions(
  primary?: string,
  secondary?: string,
  custom?: string,
) {
  return FLYER_THEME_PRESETS.map((preset) => ({
    ...preset,
    value:
      preset.id === "primary"
        ? primary || DEFAULT_CUSTOM_THEME
        : preset.id === "secondary"
          ? secondary || "#6b7280"
          : preset.id === "custom"
            ? custom || DEFAULT_CUSTOM_THEME
            : preset.value,
  }));
}

/**
 * Which theme a flyer was built with.
 *
 * Rows saved before themes existed only carry `bgColor`, so the choice is
 * recovered by matching that colour against the plan's palette. Anything else
 * (including a template's own navy default) reads as Dark.
 */
function deriveFlyerTheme(
  theme: unknown,
  color: string,
  primary?: string,
  secondary?: string,
): FlyerThemeId {
  if (
    theme === "primary" ||
    theme === "secondary" ||
    theme === "light" ||
    theme === "dark" ||
    theme === "custom"
  ) {
    return theme;
  }
  const value = (color || "").toLowerCase();
  if (value === "#f3f3f3") return "light";
  if (primary && value === primary.toLowerCase()) return "primary";
  if (secondary && value === secondary.toLowerCase()) return "secondary";
  return "dark";
}

/** Destination image region (width × height) for each template's custom flyer image. */
const FLYER_IMAGE_REGIONS: Record<string, { width: number; height: number }> = {
  TopicalTemplate1: { width: 262, height: 382 },
  TopicalTemplate2: { width: 247.5, height: 270 },
  TopicalTemplate3: { width: 612, height: 400 },
  TopicalTemplate4: { width: 612, height: 240 },
  TopicalTemplate5: { width: 612, height: 216 },
  MeetingTemplate1: { width: 612, height: 260 },
  MeetingTemplate2: { width: 612, height: 253 },
  MeetingTemplate3: { width: 612, height: 156 },
};

/**
 * The Start date field every portal notice opens with, plus a "Today" tick.
 *
 * A notice almost always starts the day the advisor is writing it, and the native date
 * input made that three taps (open the picker, find today, confirm) to say what the
 * browser already knows. The tick sits on the label's own row, at its end, so it reads
 * as a property OF the date rather than another control beside it — and it is a
 * checkbox because it states a fact ("this starts today"), not an action: it is checked
 * exactly when the field already holds today, and unticking it clears the date again.
 *
 * It uses `todayScheduleDayKey()` — the app's US scheduling day, the same key the rest
 * of the app validates a date against — so "today" is the day the notice goes live for
 * its participants, never the viewer's own midnight.
 */
function StartDateField({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const today = todayScheduleDayKey();
  const isToday = Boolean(value) && value === today;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id}>
          Start date
          <span className="text-red-500 ml-0.5">*</span>
        </Label>
        <label className="flex cursor-pointer select-none items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
          <Checkbox
            checked={isToday}
            onCheckedChange={(checked) => onChange(checked === true ? today : "")}
          />
          Today
        </label>
      </div>
      <Input
        id={id}
        type="date"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

export default function MarketingAssetModal({
  open,
  onOpenChange,
  assetType,
  planName,
  planId,
  onSave,
  initialFlyerStep,
  initialPortalElement,
  initialMeeting,
  onViewMeetingFlyer,
  onEditMeetingFlyer,
  editingAsset,
  previewOnly,
  onEditFromPreview,
  dialogZClass,
}: MarketingAssetModalProps) {
  const router = useRouter();
  const { toast } = useToast();
  const meta = ASSET_META[assetType];

  const { data: meetingsData } = useSWR(
    assetType === "flyer" && planId ? `/api/meetings?clientId=${planId}` : null,
    jsonFetcher,
    { dedupingInterval: 30_000, revalidateOnFocus: false },
  );
  const meetings: Meeting[] = useMemo(() => meetingsData?.data ?? [], [meetingsData]);
  /**
   * Only meetings that have not happened yet can seed a new flyer. Past and
   * cancelled rows stay on the meetings page but are hidden from this picker.
   */
  const selectableMeetings = useMemo(
    () => meetings.filter((m) => !isPastMeeting(m)),
    [meetings],
  );

  /**
   * Saved flyers that already feature the meeting a Meetings card started from.
   * The entry chooser offers to view or edit one of them instead of always
   * starting a brand-new flyer.
   */
  const { data: meetingFlyersData } = useSWR(
    assetType === "flyer" && !editingAsset && initialMeeting
      ? `/api/marketing/assets?clientId=${planId}&type=flyer`
      : null,
    jsonFetcher,
    { revalidateOnFocus: false },
  );
  const meetingFlyers: any[] = useMemo(() => {
    if (!initialMeeting) return [];
    const rows: any[] = Array.isArray(meetingFlyersData?.data)
      ? meetingFlyersData.data
      : [];
    return rows.filter((asset: any) => {
      if (asset?.type && asset.type !== "flyer") return false;
      const ids = asset?.data?.meetingIds;
      return Array.isArray(ids) && ids.includes(initialMeeting.id);
    });
  }, [meetingFlyersData, initialMeeting]);

  const { data: planData } = useSWR(
    planId ? `/api/clients/${planId}` : null,
    jsonFetcher,
    { dedupingInterval: 60_000, revalidateOnFocus: false },
  );
  const { data: profileData } = useSWR(
    "/api/profile",
    jsonFetcher,
    { dedupingInterval: 60_000, revalidateOnFocus: false },
  );
  const planLogo: string | undefined = useMemo(
    () => (planData?.data as { companyLogo?: string })?.companyLogo,
    [planData],
  );
  const organizationLogo: string | undefined = useMemo(
    () => (profileData as { advisorLogoUrl?: string })?.advisorLogoUrl,
    [profileData],
  );
  const organizationName: string | undefined = useMemo(
    () => (profileData as { organizationName?: string })?.organizationName,
    [profileData],
  );
  const planBrandColor: string | undefined = useMemo(
    () => (planData?.data as { brandColor?: string })?.brandColor,
    [planData],
  );
  const planSecondaryColor: string | undefined = useMemo(
    () => (planData?.data as { secondaryColor?: string })?.secondaryColor,
    [planData],
  );
  /**
   * The plan's typography theme. The portal publishes it on `.portal-root` as
   * `--font-headline` / `--font-body` / `--font-ui`; here in the dashboard those
   * variables still hold the legacy `:root` stacks, so the news-post preview has
   * to scope the theme itself or it prints in fonts the participant never sees.
   */
  const planTypographyTheme: string | undefined = useMemo(
    () => (planData?.data as { typographyTheme?: string })?.typographyTheme,
    [planData],
  );

  // Shared fields
  const [headline, setHeadline] = useState("");
  const [body, setBody] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [bgColor, setBgColor] = useState("#23919c");
  /** The flyer theme: its colour drives every themed band (header and footer). */
  const [flyerTheme, setFlyerTheme] = useState<FlyerThemeId>("dark");
  /**
   * Latest theme for one-off seeding effects: reading it through a ref keeps a
   * theme change from re-running the template-defaults effect (which used to
   * reset an edited headline back to the sample copy).
   */
  const flyerThemeRef = useRef(flyerTheme);
  flyerThemeRef.current = flyerTheme;
  /** The hex behind the Custom theme, kept while the advisor previews others. */
  const [flyerCustomTheme, setFlyerCustomTheme] = useState(DEFAULT_CUSTOM_THEME);
  const [ctaText, setCtaText] = useState("");

  // Flyer-specific
  const [flyerStep, setFlyerStep] = useState(0);
  const [flyerMode, setFlyerMode] = useState<"meeting" | "topical" | null>(null);
  /**
   * A Meetings-card Flyer click first asks whether to open an existing flyer
   * (when the meeting has any) or start a new one. "pending" waits for the
   * saved-flyer list; "create" is the normal stepper flow.
   */
  const [flyerEntry, setFlyerEntry] = useState<"pending" | "chooser" | "create">("create");
  const showMeetingFlyerChooser =
    flyerEntry === "chooser" &&
    assetType === "flyer" &&
    !editingAsset &&
    !previewOnly &&
    !!initialMeeting;
  /**
   * The chooser's "Create a New Flyer" path keeps a way back to the meeting's
   * saved flyers on the first step, even after stepping back from a later one.
   */
  const canReturnToMeetingFlyers =
    flyerEntry === "create" &&
    assetType === "flyer" &&
    !editingAsset &&
    !previewOnly &&
    !!initialMeeting &&
    meetingFlyers.length > 0 &&
    flyerStep === 0;
  const [flyerTopic, setFlyerTopic] = useState("");
  const [flyerSubtitle, setFlyerSubtitle] = useState("");
  const [meetingTime, setMeetingTime] = useState("");
  const [meetingPlatform, setMeetingPlatform] = useState("");
  const [meetingLocation, setMeetingLocation] = useState("");
  const [meetingType, setMeetingType] = useState("");
  const [selectedMeetingIds, setSelectedMeetingIds] = useState<string[]>([]);
  const [flyerImage, setFlyerImage] = useState<string>("");
  const [flyerImageLoading, setFlyerImageLoading] = useState(false);
  /** Default Image Library picker for the custom header image. */
  const [flyerGalleryOpen, setFlyerGalleryOpen] = useState(false);
  // Extra header logos for templates with a logo band (TopicalTemplate1), max 3.
  const [additionalLogos, setAdditionalLogos] = useState<string[]>([]);
  const [flyerImagePosition, setFlyerImagePosition] = useState<FlyerImagePosition>({ x: 50, y: 50 });
  const [flyerImageWidth, setFlyerImageWidth] = useState<number | null>(null);
  const [flyerImageHeight, setFlyerImageHeight] = useState<number | null>(null);
  const [flyerQrUrl, setFlyerQrUrl] = useState("");
  /** Whether the QR destination URL prints on the footer band (default true). */
  const [flyerShowQrLink, setFlyerShowQrLink] = useState(true);
  const [flyerScanText, setFlyerScanText] = useState(FLYER_SCAN_TEXT_DEFAULT);
  const [flyerQrDataUrl, setFlyerQrDataUrl] = useState<string>("");
  /** Footer contact line. Empty phone/email hides that channel from the footer. */
  const [contactPhone, setContactPhone] = useState(DEFAULT_CONTACT_PHONE);
  const [contactEmail, setContactEmail] = useState("");
  const [qrGenerating, setQrGenerating] = useState(false);
  const [qrResult, setQrResult] = useState<QrCodeResult | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  /** "Discard unsaved changes?" — shown when a close would drop the editor. */
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);
  // Compliance attestation — required before a flyer can be saved/published.
  const [showAttestation, setShowAttestation] = useState(false);
  const [attestationChecked, setAttestationChecked] = useState({
    accuracy: false,
    compliance: false,
    authorization: false,
  });
  const attestationConfirmedRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const addLogoInputRef = useRef<HTMLInputElement>(null);
  const flyerPreviewRef = useRef<HTMLDivElement>(null);
  const headlineInputRef = useRef<FlyerHeadlineInputHandle>(null);
  const subtitleInputRef = useRef<FlyerHeadlineInputHandle>(null);
  const [assetStatus, setAssetStatus] = useState<MarketingAssetStatus>("Draft");
  const [flyerCategory, setFlyerCategory] = useState("");
  const [flyerTemplate, setFlyerTemplate] = useState<string>("MeetingTemplate1");
  const [flyerLanguage, setFlyerLanguage] = useState<"en" | "es">("en");
  /**
   * Color button under the Headline input. On by default — including for
   * TopicalTemplate1, whose closing line wears the flyer theme's accent. Off
   * prints the whole headline in the template's plain ink.
   */
  const [flyerHeadlineColor, setFlyerHeadlineColor] = useState(true);
  const [flyerSubtitleColor, setFlyerSubtitleColor] = useState(true);
  /** Body Text has no designed colored portion — starts off until text is colored. */
  const [flyerBodyColor, setFlyerBodyColor] = useState(false);
  /** Last template whose defaults were seeded, so Color only resets on a template change. */
  const seedHeadlineColorRef = useRef<string | null>(null);
  /**
   * Meeting id handed over by a Meetings-page card, selected once the advisor
   * picks the Meeting Based flow (null once applied or abandoned).
   */
  const pendingInitialMeetingRef = useRef<string | null>(null);
  /**
   * Prints "Ayuda en español" in the footer (`QRFooter`) without switching
   * the flyer's own copy — `flyerLanguage` does that. Offered only for the
   * templates whose footer has room for the line.
   */
  const [flyerSpanishHelp, setFlyerSpanishHelp] = useState(false);
  const DEFAULT_DISCLAIMER = useMemo(
    () =>
      organizationName
        ? `Securities and advisory services offered through ${organizationName}, a registered investment advisor, Member FINRA/SIPC.`
        : "Securities and advisory services offered through [Organization Name], a registered investment advisor, Member FINRA/SIPC.",
    [organizationName],
  );
  const [disclaimerText, setDisclaimerText] = useState(DEFAULT_DISCLAIMER);

  // Portal-notice specific
  const [portalElement, setPortalElement] = useState<PortalNoticeElement | null>(null);
  const [noticeType, setNoticeType] = useState<"text" | "countdown">("text");
  const [countdownTarget, setCountdownTarget] = useState("");
  /**
   * The countdown target WE derived from the End date (see the effect below), kept so a
   * time the advisor picked themselves — or one loaded from a saved notice — is never
   * overwritten.
   */
  const autoCountdownTargetRef = useRef("");
  const [portalCtaUrl, setPortalCtaUrl] = useState("");
  const [buttonColor, setButtonColor] = useState(planSecondaryColor || "#ffffff");

  // Pop-up specific
  const [showEveryVisit, setShowEveryVisit] = useState(false);
  const [popupCtaUrl, setPopupCtaUrl] = useState("");
  const POPUP_PAGES = [
    { id: "all", label: "All Pages" },
    { id: "home", label: "Home Page" },
    { id: "benefits", label: "Benefits" },
    { id: "news-events", label: "News & Events" },
    { id: "my-benefits-team", label: "My Benefits Team" },
  ] as const;
  const [popupPages, setPopupPages] = useState<string[]>(["all"]);

  // Preview mode toggle
  const [previewMode, setPreviewMode] = useState<"desktop" | "mobile">("desktop");
  /**
   * Widen the preview to the whole modal by folding the form away.
   *
   * A half-width column still shows the card as the page draws it, just small;
   * checking a long headline or a wrapped subtitle against the real thing is much
   * easier with the form out of the way, so this is an explicit opt-in rather
   * than the default (editing needs both halves side by side).
   */
  const [previewExpanded, setPreviewExpanded] = useState(false);

  // News post specific
  const [postCategory, setPostCategory] = useState("Retirement");
  const [selectedBgImage, setSelectedBgImage] = useState<string>("");
  const [existingNewsPosts, setExistingNewsPosts] = useState<any[]>([]);
  /** False until the plan's posts have been read — see the picker's guard. */
  const [bgImagesChecked, setBgImagesChecked] = useState(false);
  const [newsPostLimitReached, setNewsPostLimitReached] = useState(false);
  const [newsPostCtaUrl, setNewsPostCtaUrl] = useState("");

  /**
   * The plan's other news posts — two rules read this list: the four-posts-per-plan
   * cap, and the one-post-per-default-background rule (there are only four images,
   * so the artwork must not repeat across a plan's posts).
   *
   * The plan's OWN list is read first. The public endpoint only carries PUBLISHED
   * rows, so a Draft's artwork did not reserve its image and a second post could be
   * saved with the same background. That endpoint stays as the fallback for a
   * viewer without a session (a public portal preview).
   */
  useEffect(() => {
    // `open` is a dependency, not just a guard: this modal stays mounted between
    // opens, and the create-mode reset empties the list. Without `open` here the
    // list was never re-read on the second and later creations — so every image
    // looked free again even though another post already wore it.
    if (!open || !planId) return;
    // Only fetch when the news-post form is visible (either direct or via portal-notice sub-element)
    if (assetType !== "news-post" && !(assetType === "portal-notice" && portalElement === "news-post")) return;

    let cancelled = false;
    setBgImagesChecked(false);

    const load = async (): Promise<any[] | null> => {
      const own = await fetch(`/api/marketing/assets?clientId=${planId}`)
        .then((response) => (response.ok ? response.json() : null))
        .catch(() => null);
      if (own && Array.isArray(own.data)) {
        return (own.data as any[]).filter((row) => row?.type === "news-post");
      }

      // No session (or an older endpoint) — fall back to what the portal can read.
      const published = await fetch(
        `/api/marketing/assets/public?clientId=${planId}&type=news-post`,
      )
        .then((response) => (response.ok ? response.json() : null))
        .catch(() => null);
      return published && Array.isArray(published.data) ? published.data : null;
    };

    void load().then((rows) => {
      if (cancelled) return;
      // Even a failed read counts as "checked": the save guard still refuses a
      // reserved image, and leaving the picker locked would be worse.
      setBgImagesChecked(true);
      if (!rows) return;
      setExistingNewsPosts(rows);
      // If creating (not editing) and already have 4, block creation
      if (!editingAsset && rows.length >= 4) {
        setNewsPostLimitReached(true);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [open, planId, editingAsset, assetType, portalElement]);

  /**
   * Background images another news post of this plan already wears.
   *
   * The post being edited is excluded, so its own artwork stays selectable.
   */
  const usedBgImageIds: string[] = useMemo(
    () =>
      existingNewsPosts
        .filter((post: any) => post.id !== editingAsset?.id)
        .map(
          (post: any) =>
            ((post.data as Record<string, unknown>) ?? {}).bgImage,
        )
        .filter((id): id is string => typeof id === "string" && id.length > 0),
    [existingNewsPosts, editingAsset],
  );

  /** Resolve the effective asset type — when Portal Notice picks a sub-element,
   *  "pop-up" and "news-post" map to their own types, while "top-banner" stays as "portal-notice". */
  const resolvedType: AssetType = useMemo(() => {
    if (assetType !== "portal-notice" || !portalElement) return assetType;
    if (portalElement === "top-banner") return "portal-notice";
    return portalElement; // "pop-up" | "news-post"
  }, [assetType, portalElement]);

  /**
   * The headline cap for what is being written.
   *
   * A top banner is one truncated line of portal chrome, so it is capped tighter
   * than a card headline — see PORTAL_BANNER_HEADLINE_MAX. Everything else keeps
   * the shared cap.
   */
  const headlineMax =
    resolvedType === "portal-notice"
      ? PORTAL_BANNER_HEADLINE_MAX
      : PORTAL_ASSET_HEADLINE_MAX;

  // Switching a Portal Notice to the Top Banner form with a long headline already
  // typed must not leave more characters in the field than the banner may hold.
  useEffect(() => {
    setHeadline((current) =>
      current.length > headlineMax ? current.slice(0, headlineMax) : current,
    );
  }, [headlineMax]);

  /**
   * Both modes now share a four-step rhythm:
   *   1 Kind → 2 Meetings / Category → 3 Template → 4 Editor.
   * Meeting flyers pick their template on step 2 (after meetings), so the
   * editor always lives on step 3.
   */
  const isMeetingFlyer = resolvedType === "flyer" && flyerMode === "meeting";
  const atMeetingTemplateStep = isMeetingFlyer && flyerStep === 2;
  const atEditorStep = resolvedType === "flyer" && flyerStep === 3;
  /** The chosen template's footer (`QRFooter`) can carry the help-line badge. */
  const supportsHelpLine = FLYER_TEMPLATES_WITH_HELP_LINE.includes(
    flyerTemplate as FlyerTemplateId,
  );
  /** Per-field Color conditionals for the chosen template. */
  const flyerSupportsHeadlineColor = flyerSupportsColoredText(
    flyerTemplate,
    "headline",
  );
  const flyerSupportsSubtitleColor = flyerSupportsColoredText(
    flyerTemplate,
    "subtitle",
  );
  const flyerSupportsBodyColor = flyerSupportsColoredText(flyerTemplate, "body");
  /** The flyer's own copy is Spanish, so the badge offers English instead. */
  const isFlyerSpanish = flyerLanguage === "es";
  /** Primary / Secondary / Light / Dark / Custom, resolved for this plan. */
  const themeOptions = useMemo(
    () => flyerThemeOptions(planBrandColor, planSecondaryColor, flyerCustomTheme),
    [planBrandColor, planSecondaryColor, flyerCustomTheme],
  );
  /**
   * The colour the headline and subtitle accents wear. Only the brand themes
   * supply one — Light and Dark keep the templates' own gold.
   */
  const themeAccent = useMemo(() => {
    if (flyerTheme === "primary") return themeOptions[0].value;
    if (flyerTheme === "secondary") return themeOptions[1].value;
    if (flyerTheme === "custom") return flyerCustomTheme;
    return undefined;
  }, [flyerTheme, themeOptions, flyerCustomTheme]);
  /** The actual accent the headline wears in the current theme (Light/Dark keep the preset). */
  const headlineAccentPreview = flyerHeadlineAccentColor(
    flyerTemplate,
    themeAccent,
  );

  // Per-template copy limits (TopicalTemplate1 starts with 30/30/125).
  const flyerCharLimits =
    resolvedType === "flyer"
      ? FLYER_TEMPLATE_CHAR_LIMITS[flyerTemplate as FlyerTemplateId]
      : undefined;
  const flyerHeadlineMax = flyerCharLimits?.headline;
  const flyerSubtitleMax = flyerCharLimits?.subtitle;
  const flyerBodyMax = flyerCharLimits?.body ?? 1200;
  const flyerDisclaimerMax = flyerCharLimits?.disclaimer ?? 250;
  /**
   * MeetingTemplate2/3 only print body copy for a single meeting: two or more
   * selected meetings replace it with the session grid, so the field (and its
   * validation) only applies when the flyer can actually show it.
   */
  const flyerShowsBody =
    !(
      isMeetingFlyer &&
      (flyerTemplate === "MeetingTemplate2" || flyerTemplate === "MeetingTemplate3") &&
      selectedMeetingIds.length > 1
    );
  /**
   * MeetingTemplate3 and TopicalTemplate5 have no subtitle slot on the flyer,
   * so the field — and the required check that goes with it — only applies to
   * designs that print one.
   */
  const flyerShowsSubtitle =
    flyerTemplate !== "MeetingTemplate3" && flyerTemplate !== "TopicalTemplate5";
  const headlineLimit =
    resolvedType === "flyer" ? flyerHeadlineMax ?? headlineMax : headlineMax;

  // Re-clamp existing content when switching to a template with tighter limits
  // (programmatic `setState` bypasses the input guards). Formatting markers do
  // not count toward the limit, so the clamp keeps them alongside the text.
  useEffect(() => {
    if (resolvedType !== "flyer" || !atEditorStep) return;
    if (flyerHeadlineMax != null) {
      setHeadline((v) => clampFlyerField(v, flyerHeadlineMax));
    }
    if (flyerSubtitleMax != null) {
      setFlyerSubtitle((v) => clampFlyerField(v, flyerSubtitleMax));
    }
    if (flyerCharLimits?.body != null) {
      const max = flyerCharLimits.body;
      setBody((v) => clampFlyerField(v, max));
    }
    setDisclaimerText((v) => clampFlyerField(v, flyerDisclaimerMax));
  }, [resolvedType, atEditorStep, flyerTemplate, flyerHeadlineMax, flyerSubtitleMax, flyerDisclaimerMax, flyerCharLimits]);

  const selectedMeetingId = selectedMeetingIds[0] ?? "";
  const isFlyerLocked =
    isMeetingFlyer && selectedMeetingIds.length === 0 && !editingAsset;

  const selectedMeeting = useMemo(
    () => meetings.find((m) => m.id === selectedMeetingId),
    [meetings, selectedMeetingId],
  );

  /**
   * The one day this flyer is dated — set by the first selected meeting. Extra
   * sessions (a morning and an afternoon meeting, say) must fall on it, since
   * the flyer prints a single date.
   */
  const selectedMeetingDate = useMemo(
    () => meetingDateKey(selectedMeeting?.date),
    [selectedMeeting],
  );

  /** Selected meetings, formatted for MeetingTemplate2's session cards. */
  const meetingSessions: FlyerMeetingSession[] = useMemo(
    () =>
      selectedMeetingIds
        .map((id) => meetings.find((m) => m.id === id))
        .filter((m): m is Meeting => !!m)
        .map((m) => ({
          id: m.id,
          time: formatMeetingTime12h(m.time || ""),
          // One composed place line, so an in-person meeting prints its street
          // when the row only carries an `address` (see meeting-location.ts).
          location: meetingPlaceLine(m),
          date: m.date,
          // Drives the flyer's benefit chips: only categories in play are shown.
          category: m.customBenefitsCategory || m.benefitsCategory || "",
        })),
    [selectedMeetingIds, meetings, flyerLanguage],
  );

  /** Template IDs available for the current flyer mode, filtered by the selected benefit category. */
  const availableFlyerTemplates: string[] = useMemo(() => {
    if (resolvedType !== "flyer") return [];
    // Meeting templates are not filtered: a meeting's own benefit category
    // (e.g. Group Health) must not hide the meeting designs.
    if (flyerMode === "meeting") return Object.keys(MEETING_TEMPLATE_DEFAULTS);
    return Object.keys(TOPICAL_TEMPLATE_DEFAULTS).filter(
      (id) =>
        !flyerCategory ||
        FLYER_TEMPLATE_BENEFITS_CATEGORY[id as FlyerTemplateId] === flyerCategory,
    );
  }, [resolvedType, flyerMode, flyerCategory]);

  /** True when on the template step but no templates match the selected benefit category. */
  const noFlyerTemplates = atEditorStep && availableFlyerTemplates.length === 0;

  /** Whether the current flyer template supports an optional custom header image. */
  const showCustomImage =
    atEditorStep &&
    !noFlyerTemplates &&
    CUSTOM_FLYER_IMAGE_TEMPLATES.includes(flyerTemplate);

  /** Whether the current template's logo band can host extra header logos. */
  const showAdditionalLogos =
    atEditorStep &&
    !noFlyerTemplates &&
    FLYER_TEMPLATES_WITH_HEADER_LOGOS.includes(flyerTemplate as FlyerTemplateId);

  // The flyer Full view only exists on the editor step — stepping Back must
  // bring the form pane back rather than leaving a form-less widened dialog.
  useEffect(() => {
    if (resolvedType === "flyer" && flyerStep !== 3) {
      setPreviewExpanded(false);
    }
  }, [resolvedType, flyerStep]);

  /** Aspect ratio (width / height) of the destination flyer image region for the selected template. */
  const flyerImageAspectRatio = useMemo(() => {
    const region = FLYER_IMAGE_REGIONS[flyerTemplate];
    return region ? region.width / region.height : undefined;
  }, [flyerTemplate]);

  // Keep the selected template valid for the current flyer mode and benefit category.
  useEffect(() => {
    // Keep a valid choice ready on both the meeting template step and the editor.
    if (!atEditorStep && !atMeetingTemplateStep) return;
    if (availableFlyerTemplates.length > 0 && !availableFlyerTemplates.includes(flyerTemplate)) {
      setFlyerTemplate(availableFlyerTemplates[0]);
    } else if (availableFlyerTemplates.length === 0) {
      setFlyerTemplate("");
    }
  }, [atEditorStep, atMeetingTemplateStep, flyerTemplate, availableFlyerTemplates]);

  // Apply template defaults whenever user enters step 3 (template) or changes template/language.
  // Skipped when editing an existing flyer so the saved content is never overwritten by defaults.
  useEffect(() => {
    if (!atEditorStep) return;
    if (editingAsset) return;
    // Meeting content comes from the selected meeting(s), never from the
    // template's sample copy — switching designs must not overwrite it.
    if (flyerMode === "meeting") return;
    const dict = flyerLanguage === "es"
      ? TOPICAL_TEMPLATE_DEFAULTS_ES
      : TOPICAL_TEMPLATE_DEFAULTS;
    const defaults = dict[flyerTemplate];
    if (!defaults) return;
    // Convert /n to actual newlines for all fields so defaults can define line breaks
    setHeadline(processDefaultText(defaults.headline));
    setFlyerSubtitle(processDefaultText(defaults.subtitle));
    setBody(processDefaultText(defaults.body));
    // A freshly picked template opens with its Color button on (TopicalTemplate1
    // included); a language flip keeps the advisor's current choice.
    if (seedHeadlineColorRef.current !== flyerTemplate) {
      seedHeadlineColorRef.current = flyerTemplate;
      setFlyerHeadlineColor(true);
    }
    // The editorial template opens on its signature navy footer — but never
    // over a theme the advisor picked. `flyerTheme` is read through a ref so
    // changing the Flyer theme never re-seeds (and resets) the copy above.
    if (flyerTemplate === "TopicalTemplate1" && flyerThemeRef.current === "dark") {
      setBgColor("#05091f");
    }
  }, [flyerTemplate, atEditorStep, flyerMode, flyerLanguage, editingAsset]);

  useEffect(() => {
    // A wider preview is a session preference, not part of the record — every
    // open starts with the form beside it again.
    setPreviewExpanded(false);
    setFlyerGalleryOpen(false);
    if (editingAsset) {
      // ── Editing mode: populate from existing asset ──
      const d = (editingAsset.data as Record<string, unknown>) ?? {};
      // Caps are re-applied on load: rows written before a cap existed must not
      // hide an over-long value behind a `maxLength` the user cannot undo.
      setHeadline(
        ((editingAsset.headline as string) || "").slice(
          0,
          PORTAL_ASSET_HEADLINE_MAX,
        ),
      );
      setBody((editingAsset.body as string) || "");
      setStartDate((editingAsset.startDate as string) || "");
      setEndDate((editingAsset.endDate as string) || "");
      setBgColor((editingAsset.bgColor as string) || (assetType === "flyer" ? "#111111" : "#23919c"));
      setCtaText(
        ((editingAsset.ctaText as string) || (d.ctaText as string) || "").slice(
          0,
          PORTAL_ASSET_CTA_MAX,
        ),
      );
      setAssetStatus((editingAsset.status as MarketingAssetStatus) || "Draft");

      // Portal-notice specific
      if (assetType === "portal-notice") {
        setNoticeType((d.noticeType as "text" | "countdown") || "text");
        setCountdownTarget((d.countdownTarget as string) || "");
        setPortalCtaUrl((d.portalCtaUrl as string) || "");
        setPortalElement((editingAsset.portalElement as PortalNoticeElement) || "top-banner");
        setButtonColor((d.buttonColor as string) || planSecondaryColor || "#ffffff");
      }

      // Pop-up specific
      if (assetType === "pop-up" || editingAsset.type === "pop-up") {
        setShowEveryVisit(!!d.showEveryVisit);
        setPopupPages((d.popupPages as string[]) || ["all"]);
        setFlyerSubtitle("");
        setPopupCtaUrl((d.ctaUrl as string) || "");
      }

      // News post specific
      if (assetType === "news-post" || editingAsset.type === "news-post") {
        setFlyerSubtitle(
          (
            (editingAsset.flyerSubtitle as string) ||
            (d.flyerSubtitle as string) ||
            ""
          ).slice(0, PORTAL_ASSET_SUBTITLE_MAX),
        );
        setPostCategory((d.category as string) || "Retirement");
        setCtaText(
          ((editingAsset.ctaText as string) || (d.ctaText as string) || "").slice(
            0,
            PORTAL_ASSET_CTA_MAX,
          ),
        );
        setSelectedBgImage((d.bgImage as string) || "");
        setNewsPostCtaUrl((d.ctaUrl as string) || "");
      }

      // Flyer specific
      if (assetType === "flyer" || editingAsset.type === "flyer") {
        // Restore the exact template the flyer was created with, and derive the
        // flyer mode from it so the preview/edit renders the correct design.
        const savedTemplate = (d.flyerTemplate as string) || "MeetingTemplate1";
        setFlyerStep(3);
        setFlyerMode(savedTemplate.startsWith("Topical") ? "topical" : "meeting");
        setFlyerSubtitle((editingAsset.flyerSubtitle as string) || (d.flyerSubtitle as string) || "");
        setFlyerTemplate(savedTemplate);
        setFlyerLanguage((d.flyerLanguage as "en" | "es") || "en");
        setFlyerSpanishHelp(Boolean(d.flyerSpanishHelp));
        // Older rows pre-date the toggles; they render with the accents on.
        setFlyerHeadlineColor(d.flyerHeadlineColor !== false);
        setFlyerSubtitleColor(d.flyerSubtitleColor !== false);
        setFlyerBodyColor(d.flyerBodyColor === true);
        setFlyerShowQrLink(d.flyerShowQrLink !== false);
        setFlyerScanText(
          typeof d.flyerScanText === "string"
            ? d.flyerScanText.slice(0, FLYER_SCAN_TEXT_MAX)
            : defaultFlyerScanText((d.flyerLanguage as string) || "en"),
        );
        const restoredTheme = deriveFlyerTheme(
          d.flyerTheme,
          (editingAsset.bgColor as string) || "",
          planBrandColor,
          planSecondaryColor,
        );
        setFlyerTheme(restoredTheme);
        if (restoredTheme === "custom") {
          setFlyerCustomTheme(
            (editingAsset.bgColor as string) || DEFAULT_CUSTOM_THEME,
          );
        }
        setFlyerCategory((d.flyerCategory as string) || "");
        setMeetingTime((d.meetingTime as string) || "");
        setMeetingLocation((d.meetingLocation as string) || "");
        setMeetingType((d.meetingType as string) || "");
        setSelectedMeetingIds(
          Array.isArray(d.meetingIds) ? (d.meetingIds as string[]).slice(0, 12) : [],
        );
        setFlyerImage((editingAsset.flyerImage as string) || (d.flyerImage as string) || "");
        setAdditionalLogos(Array.isArray(d.additionalLogos) ? (d.additionalLogos as string[]).slice(0, 3) : []);
        setFlyerImagePosition((d.flyerImagePosition as FlyerImagePosition) || { x: 50, y: 50 });
        setFlyerImageWidth((d.flyerImageWidth as number) || null);
        setFlyerImageHeight((d.flyerImageHeight as number) || null);
        setFlyerQrUrl((d.flyerQrUrl as string) || "");
        setFlyerQrDataUrl((d.flyerQrDataUrl as string) || "");
        setContactPhone(
          typeof d.contactPhone === "string"
            ? normalizePhoneNumber(d.contactPhone)
            : DEFAULT_CONTACT_PHONE,
        );
        setContactEmail(
          typeof d.contactEmail === "string"
            ? d.contactEmail.trim().slice(0, FLYER_CONTACT_EMAIL_MAX)
            : "",
        );
        setDisclaimerText(
          (d.disclaimerText as string) ||
          getFlyerCategoryDisclaimer((d.flyerCategory as string) || "") ||
          DEFAULT_DISCLAIMER,
        );
      }
    } else {
      // ── Create mode: reset all fields ──
      setHeadline("");
      setBody("");
      setStartDate("");
      setEndDate("");
      setBgColor(assetType === "flyer" ? "#111111" : (planBrandColor || "#23919c"));
      setFlyerStep(0);
      setFlyerMode(null);
      // A Meetings-card Flyer click checks for saved flyers of that meeting first.
      setFlyerEntry(initialMeeting ? "pending" : "create");
      setFlyerTopic("");
      setFlyerSubtitle("");
      setMeetingTime("");
      setMeetingPlatform("");
      setMeetingLocation("");
      setMeetingType("");
      setSelectedMeetingIds([]);
      setFlyerImage("");
      setAdditionalLogos([]);
      setFlyerImagePosition({ x: 50, y: 50 });
      setFlyerImageWidth(null);
      setFlyerImageHeight(null);
      setFlyerQrUrl("");
      setFlyerShowQrLink(true);
      setFlyerScanText(FLYER_SCAN_TEXT_DEFAULT);
      setFlyerQrDataUrl("");
      setContactPhone(DEFAULT_CONTACT_PHONE);
      setContactEmail("");
      setQrGenerating(false);
      setQrResult(null);
      setFlyerCategory("");
      setFlyerTemplate("MeetingTemplate1");
      setFlyerLanguage("en");
      setFlyerSpanishHelp(false);
      setFlyerHeadlineColor(true);
      setFlyerSubtitleColor(true);
      setFlyerBodyColor(false);
      seedHeadlineColorRef.current = null;
      setFlyerTheme("dark");
      setFlyerCustomTheme(DEFAULT_CUSTOM_THEME);
      setDisclaimerText(DEFAULT_DISCLAIMER);
      setShowEveryVisit(false);
      setPopupPages(["all"]);
      setPopupCtaUrl("");
      setAssetStatus("Draft");
      setNoticeType("text");
      setCountdownTarget("");
      autoCountdownTargetRef.current = "";
      setPortalCtaUrl("");
      setButtonColor(planSecondaryColor || "#ffffff");
      setCtaText("");
      setPostCategory("Retirement");
      setSelectedBgImage("");
      setNewsPostCtaUrl("");
      setNewsPostLimitReached(false);
      setExistingNewsPosts([]);
      setPortalElement(null);
    }
  }, [open, assetType, editingAsset]);

  /* ── A Countdown Banner counts down to its own End date ────────────────────
     The Top Banner already asks for an End date — the last day it runs — so asking for
     the same moment a second time, as a target date AND time, was a second place for the
     two to disagree (the banner could keep running days after its countdown hit zero, or
     vanish while the clock still read time left). The target is therefore derived from
     the End date: that day at 23:59, the moment the countdown really should reach zero —
     a midnight target would sit at "expired" for the banner's whole final day.

     The advisor can still pick a time of their own: the fill only happens while the
     field is empty, or still holds the value we derived ourselves. */
  useEffect(() => {
    if (noticeType !== "countdown") return;
    if (!endDate) return;
    const derived = `${endDate}T23:59`;
    if (countdownTarget === derived) {
      autoCountdownTargetRef.current = derived;
      return;
    }
    const untouched =
      !countdownTarget || countdownTarget === autoCountdownTargetRef.current;
    if (!untouched) return;
    autoCountdownTargetRef.current = derived;
    setCountdownTarget(derived);
  }, [noticeType, endDate, countdownTarget]);

  /* ── Unsaved-close guard ───────────────────────────────────────────────
     This editor has an explicit Save (the asset's status is chosen here), so
     there is no autosave to fall back on. Closing the dialog — the X, Escape,
     an outside click, Cancel, or a refresh — would otherwise drop every edit
     silently. The signature is only the fields Save writes; preview toggles
     and pending image loads are deliberately left out. */
  const editorSignature = useMemo(
    () =>
      JSON.stringify({
        type: resolvedType,
        flyerStep,
        flyerMode,
        flyerTopic,
        flyerTemplate,
        flyerCategory,
        flyerLanguage,
        flyerSpanishHelp,
        flyerHeadlineColor,
        flyerSubtitleColor,
        flyerBodyColor,
        flyerShowQrLink,
        flyerScanText,
        flyerTheme,
        headline,
        body,
        flyerSubtitle,
        startDate,
        endDate,
        bgColor,
        ctaText,
        assetStatus,
        flyerQrUrl,
        contactPhone,
        contactEmail,
        disclaimerText,
        meetingTime,
        meetingPlatform,
        meetingLocation,
        meetingType,
        selectedMeetingIds,
        flyerImage: shortenDataUrl(flyerImage),
        additionalLogos: additionalLogos.map(shortenDataUrl),
        flyerImagePosition,
        flyerImageWidth,
        flyerImageHeight,
        portalElement,
        noticeType,
        countdownTarget,
        portalCtaUrl,
        buttonColor,
        showEveryVisit,
        popupCtaUrl,
        popupPages,
        postCategory,
        selectedBgImage,
        newsPostCtaUrl,
      }),
    [
      resolvedType,
      flyerStep,
      flyerMode,
      flyerTopic,
      flyerTemplate,
      flyerCategory,
      flyerLanguage,
      flyerSpanishHelp,
      flyerHeadlineColor,
      flyerSubtitleColor,
      flyerBodyColor,
      flyerShowQrLink,
      flyerScanText,
      flyerTheme,
      headline,
      body,
      flyerSubtitle,
      startDate,
      endDate,
      bgColor,
      ctaText,
      assetStatus,
      flyerQrUrl,
      contactPhone,
      contactEmail,
      disclaimerText,
      meetingTime,
      meetingPlatform,
      meetingLocation,
      meetingType,
      selectedMeetingIds,
      flyerImage,
      additionalLogos,
      flyerImagePosition,
      flyerImageWidth,
      flyerImageHeight,
      portalElement,
      noticeType,
      countdownTarget,
      portalCtaUrl,
      buttonColor,
      showEveryVisit,
      popupCtaUrl,
      popupPages,
      postCategory,
      selectedBgImage,
      newsPostCtaUrl,
    ],
  );
  const editorSignatureRef = useRef(editorSignature);
  editorSignatureRef.current = editorSignature;
  const initialSignatureRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open) {
      initialSignatureRef.current = null;
      setDiscardConfirmOpen(false);
      return;
    }
    // Capture AFTER this commit's seeding effects land (the flyer template copy,
    // the category disclaimer, a loaded post's fields), so their defaults are
    // the baseline rather than a change the advisor made.
    const timer = setTimeout(() => {
      initialSignatureRef.current = editorSignatureRef.current;
    }, 0);
    return () => clearTimeout(timer);
  }, [open, editingAsset?.id]);

  const isEditorDirty =
    open &&
    initialSignatureRef.current !== null &&
    editorSignatureRef.current !== initialSignatureRef.current;

  // A refresh or tab close is the one exit a dialog guard cannot see.
  useEffect(() => {
    if (!open || !isEditorDirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [open, isEditorDirty]);

  /** Close for real, or ask first when the editor holds unwritten work. */
  const requestClose = () => {
    if (isSaving) return;
    if (isEditorDirty) {
      setDiscardConfirmOpen(true);
      return;
    }
    initialSignatureRef.current = null;
    onOpenChange(false);
  };

  // Keep the flyer footer disclaimer synced to the benefit category.
  // Uses the explicit category selection, falling back to the selected
  // template's declared category when "All Benefits" is chosen, so the footer
  // always reflects a category's compliance text (never the original default).
  useEffect(() => {
    if (resolvedType !== "flyer") return;
    const dict = flyerLanguage === "es"
      ? (flyerMode === "meeting" ? MEETING_TEMPLATE_DEFAULTS_ES : TOPICAL_TEMPLATE_DEFAULTS_ES)
      : (flyerMode === "meeting" ? MEETING_TEMPLATE_DEFAULTS : TOPICAL_TEMPLATE_DEFAULTS);
    const defaults = dict[flyerTemplate];
    const effectiveCategory = flyerCategory || defaults?.category || "";
    const categoryDisclaimer = getFlyerCategoryDisclaimer(effectiveCategory);
    if (categoryDisclaimer) {
      setDisclaimerText(categoryDisclaimer);
    }
  }, [resolvedType, flyerCategory, flyerTemplate, flyerMode, flyerLanguage]);

  // Apply initial values when opening for edit (after reset above).
  // Meeting flyers edit on step 2 (their template editor); topical flyers on 3.
  useEffect(() => {
    if (!open) return;
    if (initialFlyerStep !== undefined && assetType === "flyer") {
      const template =
        (editingAsset?.data as Record<string, unknown> | undefined)?.flyerTemplate;
      const isTopicalTemplate =
        typeof template === "string" && template.startsWith("Topical");
      setFlyerMode(isTopicalTemplate ? "topical" : "meeting");
      setFlyerStep(3);
    }
    if (initialPortalElement !== undefined && assetType === "portal-notice") {
      setPortalElement(initialPortalElement);
    }
    // A Meetings-page card hands over the meeting it was clicked on: Meeting
    // Based flyers start with it ticked, and the Topical flow opens with the
    // meeting's benefit category already chosen.
    if (assetType === "flyer" && !editingAsset && initialMeeting) {
      pendingInitialMeetingRef.current = initialMeeting.id;
      const category = meetingCategoryOption(initialMeeting);
      if (category) {
        setFlyerCategory(category);
        setDisclaimerText(getFlyerCategoryDisclaimer(category) || DEFAULT_DISCLAIMER);
      }
    } else {
      pendingInitialMeetingRef.current = null;
    }
  }, [open]); // only when modal opens, not on every re-render

  /**
   * Decide between the saved-flyer chooser and the creation flow once the
   * meeting's flyer list is known. The advisor's own first click wins: if they
   * already entered the flow, the chooser is skipped.
   */
  useEffect(() => {
    if (!open || assetType !== "flyer" || editingAsset || previewOnly) return;
    if (!initialMeeting || flyerEntry !== "pending") return;
    if (flyerMode !== null || flyerStep > 0) {
      setFlyerEntry("create");
      return;
    }
    if (meetingFlyersData === undefined) return;
    setFlyerEntry(meetingFlyers.length > 0 ? "chooser" : "create");
  }, [
    open,
    assetType,
    editingAsset,
    previewOnly,
    initialMeeting,
    flyerEntry,
    flyerMode,
    flyerStep,
    meetingFlyersData,
    meetingFlyers.length,
  ]);

  /** Fill the primary meeting fields (content, date, location, category). */
  const applyMeetingFields = useCallback(
    (m: Meeting, ids: string[]) => {
      setSelectedMeetingIds(ids);
      // Meeting flyers print "Join Us for <meeting>", so an Open Enrollment
      // meeting seeds the input with that exact line instead of the bare title —
      // the template strips its own copy of the label, so it still prints once.
      const joinLabel =
        flyerLanguage === "es" ? "Acomp\u00e1\u00f1enos a" : "Join Us for";
      const isOpenEnrollment =
        /open enrollment/i.test(`${m.meetingType ?? ""} ${m.meeting ?? ""}`) ||
        /inscripci\u00f3n abierta/i.test(`${m.meetingType ?? ""} ${m.meeting ?? ""}`);
      const meetingTitle = m.meeting ?? "";
      setHeadline(
        isOpenEnrollment &&
          !meetingTitle.toLowerCase().startsWith(joinLabel.toLowerCase())
          ? `${joinLabel} ${meetingTitle}`.trim()
          : meetingTitle,
      );
      setBody(m.description || "");
      setFlyerSubtitle(
        flyerLanguage === "es"
          ? MEETING_TEMPLATE_DEFAULTS_ES["MeetingTemplate2"].subtitle
          : "Join us for this important session",
      );
      setStartDate(m.date);
      setMeetingTime(m.time || "");
      setMeetingPlatform(m.platform || "");
      setMeetingLocation(meetingPlaceLine(m) || "Virtual");
      setMeetingType(m.meetingType || "");

      // The meeting already carries its benefit category — use it for the
      // disclaimer/footer copy instead of asking for a separate category step.
      const category =
        m.benefitsCategory === "Other"
          ? m.customBenefitsCategory || "Other"
          : m.benefitsCategory || "";
      if (category) {
        setFlyerCategory(category);
        setDisclaimerText(getFlyerCategoryDisclaimer(category) || DEFAULT_DISCLAIMER);
      }

      // Populate the QR code link with the meeting's virtual meeting link (if any)
      if (m.meetingLink && m.meetingLink.trim()) {
        setFlyerQrUrl(m.meetingLink.trim());
        setFlyerQrDataUrl("");
        setQrResult(null);
      }
    },
    [DEFAULT_DISCLAIMER, flyerLanguage],
  );

  /**
   * Pre-select the meeting a Meetings-page card started this flyer from as soon
   * as the advisor picks the Meeting Based flow. The card's meeting is used
   * directly so the picker is right even before the modal's own meeting list
   * loads (or when a legacy row only matches the plan by name), and a past
   * meeting still cannot seed a new flyer.
   */
  useEffect(() => {
    if (!open || assetType !== "flyer" || editingAsset) return;
    if (flyerMode !== "meeting") return;
    const pending = pendingInitialMeetingRef.current;
    if (!pending) return;
    // The advisor already picked (or cleared) a meeting: never fight their choice.
    if (selectedMeetingIds.length > 0) {
      pendingInitialMeetingRef.current = null;
      return;
    }
    const source =
      initialMeeting?.id === pending
        ? initialMeeting
        : meetings.find((m) => m.id === pending) ?? null;
    if (!source) return; // the meeting list is still loading
    pendingInitialMeetingRef.current = null;
    if (isPastMeeting(source)) return;
    applyMeetingFields(source, [pending]);
  }, [
    open,
    assetType,
    editingAsset,
    flyerMode,
    selectedMeetingIds.length,
    initialMeeting,
    meetings,
    applyMeetingFields,
  ]);

  /** Toggle one meeting in the multi-select list; the first stays the primary. */
  const toggleMeeting = (meetingId: string) => {
    const exists = selectedMeetingIds.includes(meetingId);
    // MeetingTemplate2 renders at most four session cards.
    if (!exists && selectedMeetingIds.length >= MAX_FLYER_MEETINGS) return;
    // A flyer is dated once, so a session on another day cannot join the one
    // already selected (the picker disables it, this guards the handler too).
    if (
      !exists &&
      selectedMeetingDate &&
      meetingDateKey(meetings.find((m) => m.id === meetingId)?.date) !== selectedMeetingDate
    ) {
      return;
    }
    const next = exists
      ? selectedMeetingIds.filter((id) => id !== meetingId)
      : [...selectedMeetingIds, meetingId];
    const primary = meetings.find((m) => m.id === next[0]);
    if (primary) {
      applyMeetingFields(primary, next);
    } else {
      setSelectedMeetingIds([]);
    }
  };

  /**
   * Switch the flyer's language. Topical flyers re-apply their template defaults
   * through the effect above; meeting flyers seed their copy from the selected
   * meeting, so nothing would trade it — carry an untouched English sample over
   * to its Spanish twin (and back), while leaving anything the advisor typed
   * exactly as it is.
   */
  const handleFlyerLanguageChange = (next: "en" | "es") => {
    if (next === flyerLanguage) return;
    if (flyerMode === "meeting") {
      const dict = (lang: "en" | "es") =>
        lang === "es" ? MEETING_TEMPLATE_DEFAULTS_ES : MEETING_TEMPLATE_DEFAULTS;
      const from = dict(flyerLanguage)[flyerTemplate];
      const to = dict(next)[flyerTemplate];
      if (from && to) {
        const swap = (
          current: string,
          previousDefault: string,
          nextDefault: string,
          apply: (value: string) => void,
        ) => {
          const currentText = current.trim();
          if (currentText && currentText === processDefaultText(previousDefault).trim()) {
            apply(processDefaultText(nextDefault));
          }
        };
        swap(headline, from.headline, to.headline, setHeadline);
        swap(flyerSubtitle, from.subtitle, to.subtitle, setFlyerSubtitle);
        swap(body, from.body, to.body, setBody);
      }
    }
    // Untouched scan copy follows the flyer's language; typed copy is kept.
    if (flyerScanText.trim() === defaultFlyerScanText(flyerLanguage)) {
      setFlyerScanText(defaultFlyerScanText(next));
    }
    setFlyerLanguage(next);
  };

  /** Show `url` as the flyer's header image and capture its natural size. */
  const applyFlyerImageUrl = useCallback((url: string) => {
    setFlyerImage(url);
    setFlyerImageLoading(true);
    // Capture the image's natural dimensions for accurate CSS-equivalent positioning.
    const img = new Image();
    img.onload = () => {
      setFlyerImageWidth(img.naturalWidth);
      setFlyerImageHeight(img.naturalHeight);
      setFlyerImageLoading(false);
    };
    img.onerror = () => {
      setFlyerImageWidth(null);
      setFlyerImageHeight(null);
      setFlyerImageLoading(false);
    };
    img.src = url;
  }, []);

  const handleFlyerImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFlyerImageLoading(true);
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : "";
      if (dataUrl) applyFlyerImageUrl(dataUrl);
      else setFlyerImageLoading(false);
    };
    reader.onerror = () => {
      setFlyerImageLoading(false);
      toast({
        title: "Upload failed",
        description: "Could not read the selected image.",
        variant: "destructive",
      });
    };
    reader.readAsDataURL(file);
  };

  /**
   * Click-to-edit on the flyer preview: clicking an editable region scrolls the
   * form column to that field and focuses it, the way the Create/Edit Benefit
   * and Client previews do. In Full view the form is folded away, so exit it
   * and focus the field once it returns.
   */
  const focusFlyerField = useCallback(
    (field: string) => {
      const id = FLYER_FIELD_INPUT_IDS[field as FlyerEditableField];
      if (!id) return;

      const focusControl = (): boolean => {
        const el = document.getElementById(id);
        if (!el) return false;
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
          const target =
            scroller.scrollTop +
            (rect.top - scrollerRect.top) -
            scroller.clientHeight / 2 +
            rect.height / 2;
          scroller.scrollTo({ top: Math.max(0, target), behavior: "smooth" });
        } else if (typeof el.scrollIntoView === "function") {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
        }
        // A section (the custom header image) has no direct input — focus its
        // first real control, skipping the hidden file picker.
        const selector =
          "input:not([type='file']), textarea, [contenteditable], button";
        const focusable = el.matches(selector)
          ? el
          : ((el.querySelector("[data-flyer-focus]") ??
              el.querySelector(selector)) as HTMLElement | null);
        focusable?.focus({ preventScroll: true });
        return true;
      };

      if (focusControl()) return;
      if (previewExpanded) {
        setPreviewExpanded(false);
        window.setTimeout(focusControl, 0);
      }
    },
    [previewExpanded],
  );

  /** Append one of the (up to three) extra header logos for TopicalTemplate1. */
  const handleAddLogoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset so picking the same file again still fires onChange.
    e.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : "";
      if (!dataUrl) return;
      setAdditionalLogos((prev) => (prev.length >= 3 ? prev : [...prev, dataUrl]));
    };
    reader.onerror = () => {
      toast({
        title: "Upload failed",
        description: "Could not read the selected logo.",
        variant: "destructive",
      });
    };
    reader.readAsDataURL(file);
  };

  const removeAdditionalLogo = (index: number) => {
    setAdditionalLogos((prev) => prev.filter((_, i) => i !== index));
  };

  // When previewing/editing an existing flyer, always show the saved content
  // (never the "Select a meeting" placeholder). The headline keeps any color
  // markers so the flyer renders its colored text — only the header display
  // strips them (see the metadata card below).
  const previewHeadline =
    resolvedType === "flyer" && flyerMode === "meeting" && !selectedMeeting && !editingAsset
      ? "Select a meeting below"
      : headline ||
        (resolvedType === "news-post"
          ? "Post Headline"
          : resolvedType === "portal-notice" || resolvedType === "pop-up"
            ? "Headline"
            : "Flyer Preview");
  const previewBody =
    resolvedType === "flyer" && flyerMode === "meeting" && !selectedMeeting && !editingAsset
      ? "Choose a meeting to populate the flyer content automatically."
      : body || "Your content will appear here…";

  const handleDownloadPdf = useCallback(async () => {
    const svgEl = flyerPreviewRef.current?.querySelector("svg");
    if (!svgEl) return;
    const safeName = planName.replace(/[^a-zA-Z0-9_-]/g, "_");
    await downloadFlyerPdf(svgEl, `${safeName}_flyer.pdf`);
  }, [planName]);

  const handleGenerateQr = useCallback(async () => {
    if (!flyerQrUrl.trim()) return;
    setQrGenerating(true);
    try {
      const res = await fetch("/api/marketing/qr/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: flyerQrUrl.trim(),
          size: 320,
          name: headline ? `Flyer: ${headline} - ${planName}` : `Flyer - ${planName}`,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || "QR generation failed");
      const result = json.data as QrCodeResult;
      setFlyerQrDataUrl(result.dataUrl);
      setQrResult(result);
    } catch (err) {
      console.error("Failed to generate QR code:", err);
      setFlyerQrDataUrl("");
      setQrResult(null);
    } finally {
      setQrGenerating(false);
    }
  }, [flyerQrUrl, headline, planName]);

  const handleSave = async () => {
    if (isSaving) return;

    // Validate Flyer required fields
    if (resolvedType === "flyer") {
      if (!headline.trim()) {
        toast({ title: "Validation error", description: "Headline is required.", variant: "destructive", className: "z-[9999]" });
        setIsSaving(false);
        return;
      }
      if (flyerShowsSubtitle && !flyerSubtitle.trim()) {
        toast({ title: "Validation error", description: "Subtitle is required.", variant: "destructive", className: "z-[9999]" });
        setIsSaving(false);
        return;
      }
      if (flyerShowsBody && !body.trim()) {
        toast({ title: "Validation error", description: "Body text is required.", variant: "destructive", className: "z-[9999]" });
        setIsSaving(false);
        return;
      }
      if (!flyerQrUrl.trim()) {
        toast({ title: "Validation error", description: "QR code link is required.", variant: "destructive", className: "z-[9999]" });
        setIsSaving(false);
        return;
      }
      if (!disclaimerText.trim()) {
        toast({ title: "Validation error", description: "Disclosure text is required.", variant: "destructive", className: "z-[9999]" });
        setIsSaving(false);
        return;
      }
    }

    // Validate Top Banner required fields
    if (resolvedType === "portal-notice") {
      if (!headline.trim()) {
        toast({ title: "Validation error", description: "Headline is required for Top Banner.", variant: "destructive", className: "z-[9999]" });
        setIsSaving(false);
        return;
      }
      if (!startDate) {
        toast({ title: "Validation error", description: "Start date is required for Top Banner.", variant: "destructive", className: "z-[9999]" });
        setIsSaving(false);
        return;
      }
      if (!endDate) {
        toast({ title: "Validation error", description: "End date is required for Top Banner.", variant: "destructive", className: "z-[9999]" });
        setIsSaving(false);
        return;
      }
      if (noticeType === "countdown" && !countdownTarget.trim()) {
        toast({ title: "Validation error", description: "Countdown target date/time is required for Countdown Banner.", variant: "destructive", className: "z-[9999]" });
        setIsSaving(false);
        return;
      }
      if (ctaText.trim() && !portalCtaUrl.trim()) {
        toast({ title: "Validation error", description: "Button link is required when a button text is provided.", variant: "destructive", className: "z-[9999]" });
        setIsSaving(false);
        return;
      }
    }

    // Validate Pop-Up required fields
    if (resolvedType === "pop-up") {
      if (!headline.trim()) {
        toast({ title: "Validation error", description: "Headline is required for Pop-Up.", variant: "destructive", className: "z-[9999]" });
        setIsSaving(false);
        return;
      }
      if (!body.trim()) {
        toast({ title: "Validation error", description: "Body text is required for Pop-Up.", variant: "destructive", className: "z-[9999]" });
        setIsSaving(false);
        return;
      }
      if (popupPages.length === 0) {
        toast({ title: "Validation error", description: "At least one page must be selected for Pop-Up.", variant: "destructive", className: "z-[9999]" });
        setIsSaving(false);
        return;
      }
      if (!startDate) {
        toast({ title: "Validation error", description: "Start date is required for Pop-Up.", variant: "destructive", className: "z-[9999]" });
        setIsSaving(false);
        return;
      }
      if (!endDate) {
        toast({ title: "Validation error", description: "End date is required for Pop-Up.", variant: "destructive", className: "z-[9999]" });
        setIsSaving(false);
        return;
      }
      if (ctaText.trim() && !popupCtaUrl.trim()) {
        toast({ title: "Validation error", description: "Button link is required when a button text is provided.", variant: "destructive", className: "z-[9999]" });
        setIsSaving(false);
        return;
      }
    }

    // Validate News Post required fields
    if (resolvedType === "news-post") {
      if (!headline.trim()) {
        toast({ title: "Validation error", description: "Headline is required for News Post.", variant: "destructive", className: "z-[9999]" });
        setIsSaving(false);
        return;
      }
      if (!body.trim()) {
        toast({ title: "Validation error", description: "Body text is required for News Post.", variant: "destructive", className: "z-[9999]" });
        setIsSaving(false);
        return;
      }
      if (!postCategory) {
        toast({ title: "Validation error", description: "Category is required for News Post.", variant: "destructive", className: "z-[9999]" });
        setIsSaving(false);
        return;
      }
      if (!selectedBgImage) {
        toast({ title: "Validation error", description: "Background image is required for News Post.", variant: "destructive", className: "z-[9999]" });
        setIsSaving(false);
        return;
      }
      // The picker disables a reserved image, but a race (or a stale draft) could
      // still reach this point — refuse rather than save a duplicate background.
      if (usedBgImageIds.includes(selectedBgImage)) {
        toast({ title: "Validation error", description: "That background image is already used by another News Post.", variant: "destructive", className: "z-[9999]" });
        setIsSaving(false);
        return;
      }
      if (!startDate) {
        toast({ title: "Validation error", description: "Start date is required for News Post.", variant: "destructive", className: "z-[9999]" });
        setIsSaving(false);
        return;
      }
      if (!endDate) {
        toast({ title: "Validation error", description: "End date is required for News Post.", variant: "destructive", className: "z-[9999]" });
        setIsSaving(false);
        return;
      }
      if (ctaText.trim() && !newsPostCtaUrl.trim()) {
        toast({ title: "Validation error", description: "Button link is required when a button text is provided.", variant: "destructive", className: "z-[9999]" });
        setIsSaving(false);
        return;
      }
    }

    // Flyers require a compliance attestation before saving/publishing.
    if (resolvedType === "flyer") {
      if (!attestationConfirmedRef.current) {
        setAttestationChecked({ accuracy: false, compliance: false, authorization: false });
        setShowAttestation(true);
        return;
      }
      attestationConfirmedRef.current = false; // one-time per save action
    }

    setIsSaving(true);

    let resolvedQrDataUrl = flyerQrDataUrl;
    let resolvedQrResult = qrResult;
    if (resolvedType === "flyer" && flyerQrUrl.trim() && !flyerQrDataUrl) {
      try {
        const res = await fetch("/api/marketing/qr/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            url: flyerQrUrl.trim(),
            size: 320,
            name: headline ? `Flyer: ${headline} - ${planName}` : `Flyer - ${planName}`,
          }),
        });
        const json = await res.json();
        if (res.ok && json.success) {
          const result = json.data as QrCodeResult;
          resolvedQrDataUrl = result.dataUrl;
          resolvedQrResult = result;
          setFlyerQrDataUrl(result.dataUrl);
          setQrResult(result);
        }
      } catch (err) {
        console.warn("Auto QR generation failed at save time:", err);
      }
    }

    const data: Record<string, unknown> = {};
    if (resolvedType === "flyer") {
      data.flyerSubtitle = clampFlyerField(flyerSubtitle, flyerSubtitleMax);
      data.meetingTime = meetingTime;
      data.meetingLocation = meetingLocation;
      data.meetingType = meetingType || null;
      data.meetingIds = selectedMeetingIds;
      data.meetingSessions = meetingSessions;
      data.flyerImage = flyerImage;
      data.additionalLogos = additionalLogos.filter(Boolean).slice(0, 3);
      data.flyerImagePosition = flyerImagePosition;
      data.flyerImageWidth = flyerImageWidth;
      data.flyerImageHeight = flyerImageHeight;
      data.flyerQrUrl = flyerQrUrl;
      data.flyerQrDataUrl = resolvedQrDataUrl || null;
      // "" is meaningful here: it removes that channel from the footer's
      // contact block (which needs a phone, an email, both, or neither).
      data.contactPhone = contactPhone.trim();
      data.contactEmail = contactEmail.trim().slice(0, FLYER_CONTACT_EMAIL_MAX);
      data.flyerQrSource = resolvedQrResult?.source || null;
      data.flyerQrIoId = resolvedQrResult?.qrIoId || null;
      data.flyerCategory = flyerCategory || null;
      data.flyerTemplate = flyerTemplate;
      // The whole flyer's copy language (EN/ES) and the optional Spanish help
      // line — both are read back by the editor, the list's PDF export and the
      // portal preview.
      data.flyerLanguage = flyerLanguage;
      data.flyerSpanishHelp = flyerSpanishHelp;
      data.flyerHeadlineColor = flyerHeadlineColor;
      data.flyerSubtitleColor = flyerSubtitleColor;
      data.flyerBodyColor = flyerBodyColor;
      data.flyerShowQrLink = flyerShowQrLink;
      data.flyerScanText = flyerScanText.trim().slice(0, FLYER_SCAN_TEXT_MAX);
      data.flyerTheme = flyerTheme;
      // The resolved accent travels with the flyer: the list's PDF export only
      // has the saved record, not the plan's palette.
      data.flyerAccent = themeAccent || null;
      data.disclaimerText = disclaimerText
        ? disclaimerText.slice(0, flyerDisclaimerMax)
        : null;
    }
    if (resolvedType === "portal-notice") {
      data.noticeType = noticeType;
      data.countdownTarget = countdownTarget || null;
      data.portalCtaUrl = portalCtaUrl || null;
      data.buttonColor = buttonColor || null;
    }
    if (resolvedType === "pop-up") {
      data.showEveryVisit = showEveryVisit;
      data.popupPages = popupPages;
      data.ctaUrl = popupCtaUrl || null;
    }
    if (resolvedType === "news-post") {
      data.category = postCategory;
      data.flyerSubtitle = flyerSubtitle || null;
      data.bgImage = selectedBgImage || null;
      data.ctaUrl = newsPostCtaUrl || null;
    }

    const isEditing = !!editingAsset;
    const savedBody = resolvedType === "flyer" ? clampFlyerField(body, flyerBodyMax) : body;
    const savedHeadline =
      resolvedType === "flyer"
        ? clampFlyerField(headline || meta.label, headlineLimit)
        : clampAssetText(headline || meta.label, headlineLimit);
    const url = isEditing
      ? `/api/marketing/assets/${editingAsset.id}`
      : "/api/marketing/assets";
    const method = isEditing ? "PATCH" : "POST";

    try {
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isEditing
            ? {
                status: assetStatus,
                headline: savedHeadline,
                body: savedBody,
                ctaText: ctaText || "",
                startDate: startDate || null,
                endDate: endDate || null,
                bgColor,
                data,
              }
            : {
                clientId: planId,
                type: resolvedType,
                status: assetStatus,
                headline: savedHeadline,
                body: savedBody,
                ctaText: ctaText || "",
                startDate: startDate || null,
                endDate: endDate || null,
                bgColor,
                data,
              }
        ),
      });

      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        toast({ title: "Failed to save asset", description: payload?.error || `Server returned ${res.status}`, variant: "destructive" });
        setIsSaving(false);
        return;
      }

      const saveLabel =
        assetType === "portal-notice" && portalElement
          ? portalElement === "top-banner"
            ? ASSET_META["portal-notice"].label
            : ASSET_META[portalElement as AssetType].label
          : meta.label;
      // Both POST and PATCH answer with the saved record, so the host can show the
      // row at once instead of waiting for its own refetch.
      onSave?.(payload?.data ?? undefined);
      toast({
        title: `${saveLabel} ${isEditing ? "updated" : "saved"}`,
        description: `"${stripColorMarkers(headline || saveLabel)}" has been ${isEditing ? "updated" : "created"} as ${assetStatus}.`,
        className: "border-green-500 bg-green-50 text-green-900 dark:bg-green-950 dark:text-green-100 dark:border-green-800",
      });
    } catch (error) {
      toast({
        title: "Failed to save asset",
        description: error instanceof Error ? error.message : "An unexpected error occurred.",
        variant: "destructive",
      });
    }

    setIsSaving(false);
    onOpenChange(false);
  };

  /** Confirm the compliance attestation and proceed with saving. */
  const handleAttestApprove = async () => {
    attestationConfirmedRef.current = true;
    setShowAttestation(false);
    await handleSave();
  };

  // The step indicator and its navigation form the flyer's fixed header, which is
  // rendered above the scrolling pane instead of scrolling with the form.
  const flyerStepperRow = (
    <div
      data-testid="flyer-stepper-row"
      className="flex flex-wrap items-center justify-between gap-2 border-b bg-background px-6 py-4"
    >
            <div className="flex items-center gap-2">
              {[0, 1, 2, 3].map((step, index, arr) => (
                <div key={step} className="flex items-center gap-2">
                  <div
                    className={cn(
                      "flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold transition-colors",
                      flyerStep === step
                        ? "bg-accent-blue text-white"
                        : flyerStep > step
                          ? "bg-accent-blue text-white"
                          : "bg-gray-200 text-gray-400 dark:bg-gray-700"
                    )}
                  >
                    {flyerStep > step ? "✓" : step + 1}
                  </div>
                  {index < arr.length - 1 && (
                    <div
                      className={cn(
                        "h-0.5 w-6 transition-colors",
                        flyerStep > step ? "bg-accent-blue" : "bg-gray-200 dark:bg-gray-700"
                      )}
                    />
                  )}
                </div>
              ))}
            </div>
            {/* Back to the meeting's saved flyers when this flow was started
                from the chooser's Create a New Flyer. */}
            {canReturnToMeetingFlyers && (
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setFlyerStep(0);
                    setFlyerMode(null);
                    setFlyerEntry("chooser");
                  }}
                >
                  Back
                </Button>
              </div>
            )}
            {/* Meeting template picker: Back/Next share the stepper row. */}
            {atMeetingTemplateStep && (
              <div className="flex items-center gap-2 shrink-0">
                <Button type="button" variant="outline" size="sm" onClick={() => setFlyerStep(1)}>
                  Back
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={!flyerTemplate}
                  onClick={() => setFlyerStep(3)}
                >
                  Next
                </Button>
              </div>
            )}
            {/* Topical benefit category: Back/Next share the stepper row, so the
                form pane below only carries the choice itself. */}
            {!isMeetingFlyer && resolvedType === "flyer" && flyerStep === 1 && (
              <div className="flex items-center gap-2 shrink-0">
                <Button type="button" variant="outline" size="sm" onClick={() => setFlyerStep(0)}>
                  Back
                </Button>
                <Button type="button" size="sm" onClick={() => setFlyerStep(2)}>
                  Next
                </Button>
              </div>
            )}
            {/* Meeting picker: Back/Next share the stepper row, like the topical steps. */}
            {isMeetingFlyer && flyerStep === 1 && (
              <div className="flex items-center gap-2 shrink-0">
                {selectedMeetingIds.length > 0 && (
                  <span className="text-xs text-muted-foreground">
                    {selectedMeetingIds.length}/{MAX_FLYER_MEETINGS} selected
                  </span>
                )}
                <Button type="button" variant="outline" size="sm" onClick={() => setFlyerStep(0)}>
                  Back
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={selectedMeetingIds.length === 0}
                  onClick={() => setFlyerStep(2)}
                >
                  Next
                </Button>
              </div>
            )}
            {/* Editor step (both flows) plus the topical template picker. */}
            {atEditorStep || (!isMeetingFlyer && flyerStep === 2) ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  flyerStep === 2 ? setFlyerStep(1) : setFlyerStep(noFlyerTemplates ? 1 : 2)
                }
                className="shrink-0"
              >
                Back
              </Button>
            ) : null}
    </div>
  );

  // ── Shared form sections used by both the normal view and Portal Notice Slide 2 ──
  const formSections = (
    <>
      {/* ── Flyer: Typeform-style step flow ── */}
      {resolvedType === "flyer" && (
        <div className="space-y-6">
          {/* Step 0: Meeting Based or Topical */}
          {flyerStep === 0 && (
            <div className="space-y-4">
              <div>
                <Label className="text-base font-semibold">What kind of flyer?</Label>
                <p className="text-xs text-muted-foreground mt-1">Choose how {"you'd"} like to create your flyer.</p>
              </div>
              <div className="grid grid-cols-1 gap-3">
                <button
                  type="button"
                  className={cn(
                    "flex items-center gap-3 rounded-xl border-2 p-4 text-left transition-all duration-200",
                    flyerMode === "meeting"
                      ? "border-[var(--accent-blue)] bg-[var(--accent-blue)]/5"
                      : "border-transparent bg-white dark:bg-gray-900 shadow-sm hover:shadow-md hover:border-[var(--accent-blue)]/40"
                  )}
                  onClick={() => { setFlyerMode("meeting"); setFlyerStep(1); }}
                >
                  <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-100 text-lg">📅</span>
                  <div>
                    <h4 className="text-sm font-semibold text-gray-900 dark:text-gray-100">Meeting Based</h4>
                    <p className="text-xs text-muted-foreground mt-0.5">Auto-populate from an existing meeting.</p>
                  </div>
                </button>
                <button
                  type="button"
                  className={cn(
                    "flex items-center gap-3 rounded-xl border-2 p-4 text-left transition-all duration-200",
                    flyerMode === "topical"
                      ? "border-[var(--accent-blue)] bg-[var(--accent-blue)]/5"
                      : "border-transparent bg-white dark:bg-gray-900 shadow-sm hover:shadow-md hover:border-[var(--accent-blue)]/40"
                  )}
                  onClick={() => { setFlyerMode("topical"); setFlyerStep(1); }}
                >
                  <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-100 text-lg">📝</span>
                  <div>
                    <h4 className="text-sm font-semibold text-gray-900 dark:text-gray-100">Topical Flyer</h4>
                    <p className="text-xs text-muted-foreground mt-0.5">Create a flyer around a specific topic.</p>
                  </div>
                </button>
              </div>
            </div>
          )}

          {/* Step 1 (Topical): Benefit Category */}
          {flyerStep === 1 && !isMeetingFlyer && (
            <div className="space-y-4">
              <div>
                <Label className="text-base font-semibold">Select a benefit category</Label>
                <p className="text-xs text-muted-foreground mt-1">Choose which category this flyer relates to.</p>
              </div>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-white dark:bg-gray-800 px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                value={flyerCategory}
                onChange={(e) => {
                  const category = e.target.value;
                  setFlyerCategory(category);
                  if (category) {
                    // Auto-populate the flyer footer disclaimer to match the selected benefit category.
                    setDisclaimerText(getFlyerCategoryDisclaimer(category) || DEFAULT_DISCLAIMER);
                  }
                  // "All Benefits" (empty) lets the sync effect fall back to the
                  // selected template's category so the footer doesn't revert.
                }}
              >
                <option value="">All Benefits</option>
                <option value="Retirement">Retirement</option>
                <option value="Group Health">Group Health</option>
                <option value="Group Life">Group Life</option>
                <option value="Other">Other</option>
              </select>
            </div>
          )}

          {/* Step 1 (Meeting): Select one or more meetings */}
          {flyerStep === 1 && isMeetingFlyer && (
            <div className="space-y-4">
              <div>
                <Label className="text-base font-semibold">Select meeting(s)</Label>
                <p className="text-xs text-muted-foreground mt-1">
                  Choose up to {MAX_FLYER_MEETINGS} sessions on one date — for example a morning and an afternoon session on the same day. The first selected meeting sets the flyer&rsquo;s date, time and location.
                </p>
              </div>

              {selectableMeetings.length === 0 ? (
                <div className="rounded-lg border border-dashed border-muted-foreground/30 bg-muted/30 px-4 py-5 text-center space-y-3">
                  <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-muted">
                    <Calendar className="h-5 w-5 text-muted-foreground" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-foreground">No upcoming meetings for this plan</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      Past meetings can&rsquo;t be used for a new flyer. Schedule a meeting to auto-populate your flyer with the event details.
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="gap-1.5"
                    onClick={() => {
                      // Client-side navigation to the meetings page pre-selected to
                      // this plan so the advisor can schedule the event without a
                      // full page refresh.
                      router.push(`/communications/meetings?planId=${planId}`);
                    }}
                  >
                    <Calendar className="h-3.5 w-3.5" />
                    Create a Meeting
                  </Button>
                </div>
              ) : (
                <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                  {selectableMeetings.map((m) => {
                    const checked = selectedMeetingIds.includes(m.id);
                    const placeLine = meetingPlaceLine(m);
                    // Sessions must share the flyer's one date.
                    const offDate =
                      !checked &&
                      !!selectedMeetingDate &&
                      meetingDateKey(m.date) !== selectedMeetingDate;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => toggleMeeting(m.id)}
                        disabled={
                          (!checked && selectedMeetingIds.length >= MAX_FLYER_MEETINGS) ||
                          offDate
                        }
                        title={
                          offDate
                            ? `This flyer is dated ${formatUsDate(selectedMeetingDate)} — only sessions on that day can be added.`
                            : undefined
                        }
                        className={cn(
                          "flex w-full items-start gap-3 rounded-xl border-2 p-3 text-left transition-all disabled:cursor-not-allowed disabled:opacity-50",
                          checked
                            ? "border-[var(--accent-blue)] bg-[var(--accent-blue)]/5"
                            : "border-gray-200 bg-white hover:border-[var(--accent-blue)]/40 dark:border-gray-700 dark:bg-gray-900",
                        )}
                      >
                        <span
                          className={cn(
                            "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] font-bold",
                            checked
                              ? "border-[var(--accent-blue)] bg-[var(--accent-blue)] text-white"
                              : "border-gray-300 dark:border-gray-600",
                          )}
                        >
                          {checked ? "✓" : ""}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-gray-900 dark:text-gray-100">
                            {m.meeting}
                          </span>
                          <span className="mt-0.5 block text-xs text-muted-foreground">
                            {formatUsDate(m.date)}
                            {m.time ? ` · ${formatMeetingTime12h(m.time)}` : ""}
                            {m.meetingType ? ` · ${m.meetingType}` : ""}
                          </span>
                          {/* Where it happens — an in-person meeting's venue, which
                              the card never printed at all. The whole address wraps
                              onto as many lines as it needs: an ellipsis cuts it to
                              "24108 Manistee Lane, Fl…", which says nothing. */}
                          {placeLine && (
                            <span
                              className="mt-0.5 flex items-start gap-1 text-[11px] text-muted-foreground/80"
                              title={placeLine}
                            >
                              <MapPin className="mt-0.5 h-3 w-3 shrink-0" />
                              <span className="break-words">{placeLine}</span>
                            </span>
                          )}
                          {(m.customBenefitsCategory || m.benefitsCategory) && (
                            <span className="mt-0.5 block text-[11px] text-muted-foreground/80">
                              {m.customBenefitsCategory || m.benefitsCategory}
                            </span>
                          )}
                          {offDate && (
                            <span className="mt-0.5 block text-[11px] font-medium text-amber-600 dark:text-amber-400">
                              Different date — this flyer is dated {formatUsDate(selectedMeetingDate)}
                            </span>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

            </div>
          )}

          {/* Step 2 (Meeting): Select a template */}
          {atMeetingTemplateStep && (
            <div className="space-y-4">
              <div>
                <Label className="text-base font-semibold">Select a template</Label>
                <p className="text-xs text-muted-foreground mt-1">
                  Choose the meeting design you want to build the flyer with.
                </p>
              </div>
              {availableFlyerTemplates.length === 0 ? (
                <div className="rounded-lg border border-dashed border-muted-foreground/30 bg-muted/30 px-4 py-5 text-center space-y-2">
                  <p className="text-sm font-medium text-foreground">No meeting templates available</p>
                  <p className="text-xs text-muted-foreground">Go back and try again.</p>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  {availableFlyerTemplates.map((name) => {
                    const defaults = (
                      flyerLanguage === "es" ? MEETING_TEMPLATE_DEFAULTS_ES : MEETING_TEMPLATE_DEFAULTS
                    )[name];
                    const active = flyerTemplate === name;
                    return (
                      <button
                        key={name}
                        type="button"
                        onClick={() => setFlyerTemplate(name)}
                        className={cn(
                          "flex flex-col gap-2 rounded-xl border-2 bg-white p-3 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-lg dark:bg-gray-900",
                          active
                            ? "border-[var(--accent-blue)] ring-1 ring-[var(--accent-blue)]/30"
                            : "border-transparent hover:border-[var(--accent-blue)]/40",
                        )}
                      >
                        <div className="aspect-[3/4] w-full overflow-hidden rounded-lg border bg-gray-50 dark:bg-gray-800">
                          {/* One router, so every meeting design (and future
                              ones) previews with the same live data. */}
                          <FlyerPreview
                            headline={headline}
                            body={body}
                            ctaText=""
                            bgColor={bgColor}
                            startDate={startDate}
                            planName={planName}
                            planLogo={planLogo}
                            organizationLogo={organizationLogo}
                            additionalLogos={additionalLogos}
                            disclaimerText={disclaimerText}
                            flyerSubtitle={flyerSubtitle}
                            meetingTime={meetingTime}
                            meetingLocation={meetingLocation}
                            meetingType={meetingType}
                            meetingSessions={meetingSessions}
                            flyerQrUrl={flyerQrUrl}
                            flyerQrDataUrl={flyerQrDataUrl}
                            contactPhone={contactPhone}
                            contactEmail={contactEmail}
                            flyerTemplate={name as FlyerTemplateId}
                            flyerLanguage={flyerLanguage}
                            showHelpLine={flyerSpanishHelp}
                            showQrLink={flyerShowQrLink}
                            scanText={flyerScanText}
                            accentColor={themeAccent}
                            headlineColor={flyerHeadlineColor}
                            subtitleColor={flyerSubtitleColor}
                            bodyColor={flyerBodyColor}
                            idSuffix={name}
                            className="w-full h-auto"
                          />
                        </div>
                        <span className="text-center text-[11px] font-semibold text-gray-800 dark:text-gray-200">
                          {defaults?.topic || name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {flyerStep === 2 && flyerMode === "topical" && (
            <div className="space-y-4">
              <div>
                <Label className="text-base font-semibold">Choose a flyer topic</Label>
                <p className="text-xs text-muted-foreground mt-1">Select the topic for your flyer.</p>
              </div>
              {availableFlyerTemplates.length === 0 ? (
                <div className="rounded-lg border border-dashed border-muted-foreground/30 bg-muted/30 px-4 py-5 text-center space-y-2">
                  <p className="text-sm font-medium text-foreground">
                    No templates available for this benefit category
                  </p>
                  <p className="text-xs text-muted-foreground">
                    There are no flyer templates matching &ldquo;{flyerCategory || "All Benefits"}&rdquo;. Go back and choose a different benefit category.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-3">
                  {availableFlyerTemplates.map((templateId) => {
                    const defaults = TOPICAL_TEMPLATE_DEFAULTS[templateId];
                    const topic = defaults?.topic || templateId;
                    const shared = {
                      headline: defaults ? processDefaultText(defaults.headline) : templateId,
                      body: defaults ? processDefaultText(defaults.body) : "",
                      ctaText: "",
                      bgColor: bgColor || "#111111",
                      startDate: "",
                      planName,
                      planLogo,
                      organizationLogo,
                      additionalLogos,
                      disclaimerText,
                      flyerSubtitle: defaults ? processDefaultText(defaults.subtitle) : "",
                      flyerTemplate: templateId as FlyerTemplateId,
                      flyerLanguage,
                      showHelpLine: flyerSpanishHelp,
                      showQrLink: flyerShowQrLink,
                      scanText: flyerScanText,
                      accentColor: themeAccent,
                      headlineColor: flyerHeadlineColor,
                      subtitleColor: flyerSubtitleColor,
                      bodyColor: flyerBodyColor,
                      sid: templateId,
                      svgCls: "w-full h-auto",
                    };
                    return (
                      <button
                        key={templateId}
                        type="button"
                        onClick={() => {
                          setFlyerTemplate(templateId);
                          setFlyerTopic(topic);
                          setFlyerStep(3);
                        }}
                        className="group flex flex-col items-center gap-2 rounded-xl border-2 border-transparent bg-white dark:bg-gray-900 p-3 text-left shadow-sm hover:shadow-xl hover:border-[var(--accent-blue)]/50 hover:-translate-y-0.5 hover:scale-[1.03] transition-all duration-200 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[var(--accent-blue)]"
                      >
                        <span className="text-[11px] font-semibold text-gray-800 dark:text-gray-200 text-center leading-tight min-h-[2.5em] flex items-center justify-center">
                          {topic}
                        </span>
                        <div className="w-full aspect-[3/4] rounded-lg overflow-hidden border bg-gray-50 dark:bg-gray-800">
                          {(() => {
                            switch (templateId) {
                              case "TopicalTemplate2": return <TopicalTemplate2 {...shared} />;
                              case "TopicalTemplate3": return <TopicalTemplate3 {...shared} />;
                              case "TopicalTemplate4": return <TopicalTemplate4 {...shared} />;
                              case "TopicalTemplate5": return <TopicalTemplate5 {...shared} />;
                              case "TopicalTemplate1": return <TopicalTemplate1 {...shared} />;
                              default: return <TopicalTemplate1 {...shared} />;
                            }
                          })()}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Step 4 (Editor): build the flyer from the chosen template */}
          {atEditorStep && (
            <div className="space-y-4">
              <div>
                <Label className="text-base font-semibold">
                  {isMeetingFlyer ? "Create Flyer" : "Customize Template"}
                </Label>
                <p className="text-xs text-muted-foreground mt-1">
                  {isMeetingFlyer
                    ? "Fine-tune the content for your flyer below."
                    : "Select the design for your flyer."}
                </p>
              </div>
              {availableFlyerTemplates.length === 0 ? (
                <div className="rounded-lg border border-dashed border-muted-foreground/30 bg-muted/30 px-4 py-5 text-center space-y-2">
                  <p className="text-sm font-medium text-foreground">
                    No templates available for this benefit category
                  </p>
                  <p className="text-xs text-muted-foreground">
                    There are no flyer templates matching &ldquo;{flyerCategory || "All Benefits"}&rdquo;. Go back and choose a different benefit category.
                  </p>
                </div>
              ) : isMeetingFlyer ? (
                <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                  <span>
                    Template:{" "}
                    <span className="font-semibold text-foreground">
                      {(flyerLanguage === "es" ? MEETING_TEMPLATE_DEFAULTS_ES : MEETING_TEMPLATE_DEFAULTS)[flyerTemplate]?.topic ||
                        flyerTemplate}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="text-xs font-medium text-[var(--accent-blue)] hover:underline"
                    onClick={() => setFlyerStep(2)}
                  >
                    Change
                  </button>
                </div>
              ) : (
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-white dark:bg-gray-800 px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  value={flyerTemplate}
                  onChange={(e) => {
                    const next = e.target.value;
                    setFlyerTemplate(next);
                    const dict = flyerLanguage === "es"
                      ? TOPICAL_TEMPLATE_DEFAULTS_ES
                      : TOPICAL_TEMPLATE_DEFAULTS;
                    const defaults = dict[next];
                    if (defaults) {
                      setHeadline(defaults.headline);
                      setFlyerSubtitle(defaults.subtitle);
                      setBody(defaults.body.replace(/\/n\/n/g, "\n\n").replace(/\/n/g, "\n"));
                    }
                  }}
                >
                  {availableFlyerTemplates.map((name) => {
                    const dict = flyerLanguage === "es"
                      ? TOPICAL_TEMPLATE_DEFAULTS_ES
                      : TOPICAL_TEMPLATE_DEFAULTS;
                    const defaults = dict[name];
                    return (
                      <option key={name} value={name}>
                        {defaults?.topic || name}
                      </option>
                    );
                  })}
                </select>
              )}

              {/* Selected meeting summary */}
              {!noFlyerTemplates && isMeetingFlyer && selectedMeeting && (
                <div className="rounded-lg border bg-muted/30 px-3 py-2.5 text-xs text-muted-foreground space-y-1.5">
                  <div className="flex items-center gap-1.5 font-medium text-foreground">
                    <Calendar className="h-3.5 w-3.5" />
                    {selectedMeetingIds.length > 1
                      ? `${selectedMeetingIds.length} meetings selected`
                      : selectedMeeting.meeting}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Calendar className="h-3 w-3" />
                    {formatUsDate(selectedMeeting.date)}
                  </div>
                  {meetingTime && (
                    <div className="flex items-center gap-1.5">
                      <Clock className="h-3 w-3" />
                      {(() => {
                        const [h, m] = meetingTime.split(":").map(Number);
                        if (!isNaN(h) && !isNaN(m)) {
                          const ampm = h >= 12 ? "PM" : "AM";
                          const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
                          return `${h12}:${m.toString().padStart(2, "0")} ${ampm}`;
                        }
                        return meetingTime;
                      })()}
                    </div>
                  )}
                  {meetingLocation && (
                    <div className="flex items-center gap-1.5">
                      <MapPin className="h-3 w-3" />
                      {meetingLocation}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Flyer: Additional header logos — the templates with a wide white logo
          band (TopicalTemplate1, MeetingTemplate2/3) take up to three logos
          (divider auto-appears). Sits above the custom header image so the band's
          contents are set before its artwork. */}
      {showAdditionalLogos && (
        <div id="flyer-header-logos" className="space-y-2">
          <Label>
            Additional header logos
            <span className="ml-1.5 text-[10px] font-normal text-muted-foreground">(optional · up to 3)</span>
          </Label>
          <div className="grid grid-cols-3 gap-2">
            {[0, 1, 2].map((slot) => {
              const logo = additionalLogos[slot];
              return (
                <div
                  key={slot}
                  className="flex h-16 flex-col items-center justify-center gap-1 rounded-md border border-dashed bg-muted/40 p-1"
                >
                  {logo ? (
                    <>
                      <img src={logo} alt={`Additional logo ${slot + 1}`} className="h-9 w-full object-contain" />
                      <button
                        type="button"
                        className="text-[10px] font-medium text-red-500 hover:underline"
                        onClick={() => removeAdditionalLogo(slot)}
                      >
                        Remove
                      </button>
                    </>
                  ) : slot === additionalLogos.length ? (
                    <button
                      type="button"
                      data-flyer-focus
                      className="flex h-full w-full flex-col items-center justify-center gap-1 text-[11px] text-muted-foreground hover:text-foreground transition-colors"
                      onClick={() => addLogoInputRef.current?.click()}
                    >
                      <ImageIcon className="h-4 w-4" />
                      Add logo
                    </button>
                  ) : (
                    <span className="text-[10px] text-muted-foreground/60">Empty</span>
                  )}
                </div>
              );
            })}
          </div>
          <p className="text-[11px] text-muted-foreground">
            The plan sponsor logo sits on the left. A divider appears automatically once you add a logo here.
          </p>
          <input
            ref={addLogoInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleAddLogoChange}
          />
        </div>
      )}

      {/* Flyer: Custom header image (optional) — one of the templates with a
          hero artwork slot. */}
      {showCustomImage && (
        <div id="flyer-image" className="space-y-1.5">
          <Label htmlFor="flyer-image">
            Custom header image
            <span className="ml-1.5 text-[10px] font-normal text-muted-foreground">(optional)</span>
          </Label>
          <div className="flex items-center gap-3">
            {flyerImage ? (
              <img
                src={flyerImage}
                alt="Custom flyer header"
                className="h-16 w-28 rounded-md border object-cover"
              />
            ) : (
              <div className="flex h-16 w-28 items-center justify-center rounded-md border border-dashed bg-muted/40 text-[10px] text-muted-foreground">
                No image
              </div>
            )}
            <div className="flex flex-col gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5"
                disabled={flyerImageLoading}
                onClick={() => fileInputRef.current?.click()}
              >
                {flyerImageLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ImageIcon className="h-3.5 w-3.5" />
                )}
                {flyerImage ? "Replace image" : "Upload image"}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5"
                disabled={flyerImageLoading}
                onClick={() => setFlyerGalleryOpen(true)}
              >
                <GalleryHorizontalEnd className="h-3.5 w-3.5" />
                Default image library
              </Button>
              {flyerImage && (
                <Button type="button" variant="ghost" size="sm" onClick={() => setFlyerImage("")}>
                  Remove
                </Button>
              )}
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Upload a custom background or pick one from the default image library. Leave empty to use the template default.
          </p>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleFlyerImageChange}
          />

          {/* Focal point positioning — single shared position (no mobile/desktop split) */}
          {flyerImage && (
            <div className="pt-1">
              <FlyerImagePositionEditor
                imageUrl={flyerImage}
                position={flyerImagePosition}
                onPositionChange={setFlyerImagePosition}
                aspectRatio={flyerImageAspectRatio}
              />
            </div>
          )}

          {/* Default Image Library — the same homepage set Create Client's
              "Hero Banner Image" offers. */}
          <ModalGallery
            open={flyerGalleryOpen}
            onOpenChange={setFlyerGalleryOpen}
            images={homepageBackgrounds}
            onSelect={(url) => applyFlyerImageUrl(url)}
          />
        </div>
      )}

      {/* Flyer: Language + the optional Spanish help line. The toggle leads the
          row (matching the step's other fields); the help line sits at the end,
          because it is an extra, not part of choosing the flyer's language. */}
      {atEditorStep && !noFlyerTemplates && (
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground font-medium">Language:</span>
          <div className="flex rounded-lg border border-gray-300 dark:border-gray-600 overflow-hidden">
            <button
              type="button"
              onClick={() => handleFlyerLanguageChange("en")}
              className={cn(
                "px-3 py-1.5 text-xs font-medium transition-colors",
                flyerLanguage === "en"
                  ? "bg-gray-900 text-white dark:bg-accent-blue"
                  : "bg-white text-gray-600 hover:bg-gray-50 dark:bg-gray-800 dark:text-gray-400 dark:hover:bg-gray-700"
              )}
            >
              English
            </button>
            <button
              type="button"
              onClick={() => handleFlyerLanguageChange("es")}
              className={cn(
                "px-3 py-1.5 text-xs font-medium transition-colors",
                flyerLanguage === "es"
                  ? "bg-gray-900 text-white dark:bg-accent-blue"
                  : "bg-white text-gray-600 hover:bg-gray-50 dark:bg-gray-800 dark:text-gray-400 dark:hover:bg-gray-700"
              )}
            >
              Español
            </button>
          </div>
          </div>
          {/* Only the templates whose footer is `QRFooter` can print it, so
              the checkbox is offered only for those. It always offers the OTHER
              language: a Spanish flyer gets an English help line and vice versa. */}
          {supportsHelpLine && (
            <label
              className="flex items-center gap-2 cursor-pointer select-none"
              title={
                isFlyerSpanish
                  ? "Prints “Listen in English” in the flyer footer, so English-speaking employees know help is available."
                  : "Prints “Ayuda en español” in the flyer footer, so Spanish-speaking employees know help is available."
              }
            >
              <input
                type="checkbox"
                checked={flyerSpanishHelp}
                onChange={(e) => setFlyerSpanishHelp(e.target.checked)}
                className="rounded border-gray-300 text-gray-900 focus:ring-gray-900"
              />
              <span className="text-xs font-medium text-muted-foreground">
                {isFlyerSpanish ? "Add English help line" : "Add Spanish help line"}
              </span>
            </label>
          )}
        </div>
      )}

      {/* Flyer: Theme — one colour for the whole flyer's bands, presets or custom */}
      {atEditorStep && !noFlyerTemplates && (
        <div className="space-y-1.5">
          <Label>Flyer theme</Label>
          <p className="text-[11px] text-muted-foreground">
            Themes the flyer&rsquo;s footer. Primary and Secondary use this plan&rsquo;s
            brand colours, Custom takes any colour; the logo header stays white.
          </p>
          <div className="space-y-2" role="radiogroup" aria-label="Flyer theme">
            {/* Five across: the four presets and Custom, which reveals its
                picker underneath once chosen. */}
            <div className="grid grid-cols-5 gap-2">
              {themeOptions.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={flyerTheme === option.id}
                  onClick={() => {
                    setFlyerTheme(option.id);
                    setBgColor(
                      option.id === "custom" ? flyerCustomTheme : option.value,
                    );
                  }}
                  className={cn(
                    "rounded-lg border-2 px-1.5 py-2 text-sm font-medium transition-all",
                    flyerTheme === option.id
                      ? "border-gray-900 ring-2 ring-gray-900/20 dark:border-white dark:ring-white/30"
                      : "border-gray-200 hover:border-gray-400 dark:border-gray-700 dark:hover:border-gray-500"
                  )}
                >
                  <span
                    className="block h-5 w-full rounded mb-1 border border-black/10"
                    style={{
                      background:
                        option.id === "custom" ? flyerCustomTheme : option.value,
                    }}
                  />
                  <span className="text-[11px]">{option.label}</span>
                </button>
              ))}
            </div>

            {/* Custom's own picker — only while Custom is the chosen theme,
                right-aligned under the five-across row. */}
            {flyerTheme === "custom" && (
              <div className="flex items-center justify-end gap-2">
                <input
                  type="color"
                  aria-label="Custom theme colour"
                  value={flyerCustomTheme}
                  onChange={(e) => {
                    const next = e.target.value;
                    setFlyerCustomTheme(next);
                    setFlyerTheme("custom");
                    setBgColor(next);
                  }}
                  className="h-9 w-12 cursor-pointer rounded border border-gray-300 bg-transparent p-0.5 dark:border-gray-600"
                />
                <span className="text-[11px] font-mono uppercase text-muted-foreground">
                  {flyerCustomTheme}
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Flyer: Headline (auto-populated from meeting/topic) */}
      {resolvedType === "flyer" && (
        !atEditorStep || noFlyerTemplates ? null : (
          <div className="space-y-1.5">
            <Label htmlFor="headline">
              Headline
              <span className="text-red-500 ml-0.5">*</span>
            </Label>
            <FlyerHeadlineInput
              ref={headlineInputRef}
              id="headline"
              placeholder="Enter a headline…"
              value={headline}
              flyerTemplate={flyerTemplate}
              field="headline"
              accentColor={themeAccent}
              themeColor={bgColor}
              colorEnabled={flyerHeadlineColor}
              maxLength={flyerHeadlineMax}
              onChange={setHeadline}
            />
            {flyerSupportsHeadlineColor && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  aria-label="Color headline"
                  aria-pressed={flyerHeadlineColor}
                  title={
                    flyerHeadlineColor
                      ? "Turn off the headline color"
                      : "Color the headline with the flyer theme"
                  }
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    // With text highlighted, Color applies to that selection
                    // (like Bold/Italic in the body toolbar); a collapsed caret
                    // flips the whole-headline Color switch instead.
                    const selected = headlineInputRef.current?.toggleAccentOnSelection();
                    if (selected) {
                      if (selected === "added") setFlyerHeadlineColor(true);
                      else if (selected === "cleared") setFlyerHeadlineColor(false);
                      return;
                    }
                    setFlyerHeadlineColor((on) => !on);
                  }}
                  className={cn(
                    "inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-[11px] font-medium transition-colors",
                    flyerHeadlineColor
                      ? "border-[var(--accent-blue)] bg-[var(--accent-blue)]/10 text-[var(--accent-blue)]"
                      : "border-gray-200 text-gray-600 hover:border-[var(--accent-blue)] hover:text-[var(--accent-blue)] dark:border-gray-700 dark:text-gray-300",
                  )}
                >
                  <Palette className="h-3.5 w-3.5" />
                  <span>Color</span>
                  {headlineAccentPreview && (
                    <span
                      aria-hidden="true"
                      data-testid="headline-accent-swatch"
                      className="h-2.5 w-2.5 rounded-full border border-black/10"
                      style={{ backgroundColor: headlineAccentPreview }}
                    />
                  )}
                </button>
                <span className="text-[11px] text-muted-foreground">
                  {flyerHeadlineColor
                    ? "Colored words follow the flyer theme; Light and Dark keep this template\u2019s color."
                    : "Headline prints in plain ink. Click Color to color it with the flyer theme."}
                </span>
              </div>
            )}
            {flyerHeadlineMax != null && (
              <p className="text-[11px] text-muted-foreground text-right tabular-nums">
                {flyerTextLength(headline)}/{flyerHeadlineMax}
              </p>
            )}
          </div>
        )
      )}

      {/* Flyer subtitle — hidden when the design has no subtitle slot */}
      {atEditorStep && !noFlyerTemplates && flyerShowsSubtitle && (
        <div className="space-y-1.5">
          <Label htmlFor="subtitle">
            Subtitle
            <span className="text-red-500 ml-0.5">*</span>
          </Label>
          <FlyerHeadlineInput
            ref={subtitleInputRef}
            id="subtitle"
            placeholder="A short promotional tagline…"
            value={flyerSubtitle}
            flyerTemplate={flyerTemplate}
            field="subtitle"
            accentColor={themeAccent}
            themeColor={bgColor}
            colorEnabled={flyerSubtitleColor}
            maxLength={flyerSubtitleMax}
            onChange={setFlyerSubtitle}
          />
          {flyerSupportsSubtitleColor && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-label="Color subtitle"
                aria-pressed={flyerSubtitleColor}
                title={
                  flyerSubtitleColor
                    ? "Turn off the subtitle color"
                    : "Color the subtitle with the flyer theme"
                }
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  const selected = subtitleInputRef.current?.toggleAccentOnSelection();
                  if (selected) {
                    if (selected === "added") setFlyerSubtitleColor(true);
                    else if (selected === "cleared") setFlyerSubtitleColor(false);
                    return;
                  }
                  setFlyerSubtitleColor((on) => !on);
                }}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-[11px] font-medium transition-colors",
                  flyerSubtitleColor
                    ? "border-[var(--accent-blue)] bg-[var(--accent-blue)]/10 text-[var(--accent-blue)]"
                    : "border-gray-200 text-gray-600 hover:border-[var(--accent-blue)] hover:text-[var(--accent-blue)] dark:border-gray-700 dark:text-gray-300",
                )}
              >
                <Palette className="h-3.5 w-3.5" />
                <span>Color</span>
                {headlineAccentPreview && (
                  <span
                    aria-hidden="true"
                    data-testid="subtitle-accent-swatch"
                    className="h-2.5 w-2.5 rounded-full border border-black/10"
                    style={{ backgroundColor: headlineAccentPreview }}
                  />
                )}
              </button>
              <span className="text-[11px] text-muted-foreground">
                {flyerSubtitleColor
                  ? "Colored words follow the flyer theme; Light and Dark keep this template\u2019s color."
                  : "Subtitle prints in plain ink. Click Color to color it with the flyer theme."}
              </span>
            </div>
          )}
          {flyerSubtitleMax != null && (
            <p className="text-[11px] text-muted-foreground text-right tabular-nums">
              {flyerTextLength(flyerSubtitle)}/{flyerSubtitleMax}
            </p>
          )}
        </div>
      )}

      {/* Flyer body — hidden when the design has no room for it */}
      {atEditorStep && !noFlyerTemplates && flyerShowsBody && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="body">
              Body text
              <span className="text-red-500 ml-0.5">*</span>
            </Label>
            <span className="text-[11px] text-muted-foreground tabular-nums">
              {flyerTextLength(body)}/{flyerBodyMax}
            </span>
          </div>
          {/* Rich editor: bold, italic and bullets render in place, while the
              value stays in the marker text the flyer templates print. */}
          <FlyerBodyEditor
            id="body"
            value={body}
            onChange={setBody}
            maxLength={flyerBodyMax}
            placeholder="Write your message…"
            className="dark:bg-gray-800"
            accentColor={headlineAccentPreview}
            themeColor={bgColor}
            colorEnabled={flyerBodyColor}
            showColor={flyerSupportsBodyColor}
            onColorEnabledChange={setFlyerBodyColor}
          />
        </div>
      )}

      {/* Flyer: Footer contact phone + email — either, both, or neither */}
      {atEditorStep && !noFlyerTemplates && (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="flyerScanText">Footer scan text</Label>
              <span className="text-[11px] text-muted-foreground tabular-nums">
                {flyerScanText.length}/{FLYER_SCAN_TEXT_MAX}
              </span>
            </div>
            <Input
              id="flyerScanText"
              value={flyerScanText}
              maxLength={FLYER_SCAN_TEXT_MAX}
              placeholder={FLYER_SCAN_TEXT_DEFAULT}
              onChange={(e) =>
                setFlyerScanText(e.target.value.slice(0, FLYER_SCAN_TEXT_MAX))
              }
            />
            <p className="text-[11px] text-muted-foreground">
              The large call-to-action beside the QR code. Defaults to &ldquo;Scan to save your seat&rdquo;.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="flyerContactPhone">
              Footer phone number
              <span className="ml-1.5 text-[10px] font-normal text-muted-foreground">
                (shown as &ldquo;Questions? &hellip;&rdquo; in the footer)
              </span>
            </Label>
            <Input
              id="flyerContactPhone"
              type="tel"
              inputMode="tel"
              placeholder={formatPhoneInput(DEFAULT_CONTACT_PHONE)}
              value={formatPhoneInput(contactPhone)}
              onChange={(e) =>
                setContactPhone(e.target.value.replace(/\D/g, "").slice(0, 10))
              }
              maxLength={14}
            />
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="flyerContactEmail">
                Footer email address
                <span className="ml-1.5 text-[10px] font-normal text-muted-foreground">
                  (printed under the phone, or alone after &ldquo;Questions?&rdquo;)
                </span>
              </Label>
              <span className="text-[11px] text-muted-foreground tabular-nums">
                {contactEmail.length}/{FLYER_CONTACT_EMAIL_MAX}
              </span>
            </div>
            <Input
              id="flyerContactEmail"
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="contact@example.com"
              value={contactEmail}
              onChange={(e) =>
                setContactEmail(
                  e.target.value.slice(0, FLYER_CONTACT_EMAIL_MAX),
                )
              }
              maxLength={FLYER_CONTACT_EMAIL_MAX}
            />
          </div>
          <p className="text-[11px] text-muted-foreground">
            Add a phone, an email, or both — leave both empty to hide the contact line from the footer
          </p>
        </div>
      )}

      {/* Flyer: QR code */}
      {atEditorStep && !noFlyerTemplates && (
        <div className="space-y-1.5">
          <Label htmlFor="flyerQrUrl">
            QR code link
            <span className="text-red-500 ml-0.5">*</span>
            <span className="ml-1.5 text-[10px] font-normal text-muted-foreground">(scannable link for the flyer)</span>
          </Label>
          <div className="flex items-center gap-2">
            <Input
              id="flyerQrUrl"
              placeholder="https://example.com/registration"
              value={flyerQrUrl}
              onChange={(e) => {
                setFlyerQrUrl(e.target.value);
                setFlyerQrDataUrl("");
                setQrResult(null);
              }}
              className="flex-1"
            />
          </div>
          <label
            className="flex items-center gap-2 cursor-pointer select-none pt-0.5"
            title="Prints the QR code's destination URL beside the QR code in the flyer footer."
          >
            <input
              type="checkbox"
              checked={flyerShowQrLink}
              onChange={(e) => setFlyerShowQrLink(e.target.checked)}
              className="rounded border-gray-300 text-gray-900 focus:ring-gray-900"
            />
            <span className="text-xs font-medium text-muted-foreground">
              Show QR code link on the footer
            </span>
          </label>
          <p className="text-[11px] text-muted-foreground">
            Leave unticked to keep the QR code scannable while hiding its URL from the footer.
          </p>
          {qrResult && (
            <p className="text-[11px] text-muted-foreground">
              QR generated via {qrResult.source === "qrio" ? "QR.io" : "local"}
              {qrResult.qrIoId && <span className="ml-1 font-mono text-[10px] text-green-600">(ID: {qrResult.qrIoId})</span>}
            </p>
          )}
        </div>
      )}

      {/* Flyer: Disclaimer text */}
      {atEditorStep && !noFlyerTemplates && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="disclaimer">
              Disclosure text
              <span className="text-red-500 ml-0.5">*</span>
            </Label>
            <span className="text-[11px] text-muted-foreground tabular-nums">{disclaimerText.length}/{flyerDisclaimerMax}</span>
          </div>
          <Textarea
            id="disclaimer"
            rows={5}
            value={disclaimerText}
            onChange={(e) => setDisclaimerText(e.target.value)}
            maxLength={flyerDisclaimerMax}
            className="dark:bg-gray-800"
          />
          <p className="text-[11px] text-muted-foreground">Leave empty for the default disclosure</p>
        </div>
      )}

      {/* Portal-notice specific — Top Banner */}
      {resolvedType === "portal-notice" && (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="pn-headline">
              Headline
              <span className="text-red-500 ml-0.5">*</span>
            </Label>
            <Input id="pn-headline" placeholder="Enter headline…" value={headline} onChange={(e) => setHeadline(e.target.value)} maxLength={headlineMax} />
            <p className="text-[11px] text-muted-foreground text-right tabular-nums">{headline.length}/{headlineMax}</p>
          </div>
          {/* Date range — shown directly under the headline for Top Banner */}
          <div className="grid grid-cols-2 gap-3">
            <StartDateField id="startDate" value={startDate} onChange={setStartDate} />
            <div className="space-y-1.5">
              <Label htmlFor="endDate">
                End date
                <span className="text-red-500 ml-0.5">*</span>
              </Label>
              <Input id="endDate" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </div>
          </div>
          {/* Background color */}
          <PlanColorSelector
            label="Banner Background color"
            value={bgColor}
            onChange={setBgColor}
            planPrimaryColor={planBrandColor}
            planSecondaryColor={planSecondaryColor}
          />
          <div className="space-y-1.5">
            <Label>Notice type</Label>
            <div className="flex gap-2">
              {(["text", "countdown"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`flex-1 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
                    noticeType === t
                      ? "border-gray-900 bg-gray-900 text-white dark:border-accent-blue dark:bg-accent-blue dark:text-white"
                      : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400"
                  }`}
                  onClick={() => setNoticeType(t)}
                >
                  {t === "text" ? "Text Banner" : "Countdown Banner"}
                </button>
              ))}
            </div>
          </div>
          {noticeType === "countdown" && (
            <div className="space-y-1.5">
              <Label>
                Countdown target date/time
                <span className="text-red-500 ml-0.5">*</span>
              </Label>
              <DateTimePickerPopup
                value={countdownTarget}
                onChange={setCountdownTarget}
              />
              <p className="text-[11px] text-muted-foreground">
                Follows the End date above — pick a different time only if the
                countdown should stop earlier that day.
              </p>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="portalCtaText">Button text (optional)</Label>
            <Input id="portalCtaText" placeholder="Learn More" value={ctaText} onChange={(e) => setCtaText(e.target.value)} maxLength={PORTAL_ASSET_CTA_MAX} />
          </div>
          {ctaText.trim() && (
            <div className="space-y-1.5">
              <Label htmlFor="portalCtaUrl">
                Button link
                <span className="text-red-500 ml-0.5">*</span>
              </Label>
              <Input id="portalCtaUrl" placeholder="https://example.com" value={portalCtaUrl} onChange={(e) => setPortalCtaUrl(e.target.value)} />
            </div>
          )}
          {/* Button color */}
          <PlanColorSelector
            label="Button color"
            value={buttonColor}
            onChange={setButtonColor}
            planPrimaryColor={planBrandColor}
            planSecondaryColor={planSecondaryColor}
          />
        </div>
      )}
      
      {/* Pop-up specific */}
      {resolvedType === "pop-up" && (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="pu-headline">
              Headline
              <span className="text-red-500 ml-0.5">*</span>
            </Label>
            <Input id="pu-headline" placeholder="Enter headline…" value={headline} onChange={(e) => setHeadline(e.target.value)} />
          </div>
          {/* Date range — shown directly under the headline for Pop-Up */}
          <div className="grid grid-cols-2 gap-3">
            <StartDateField id="startDate" value={startDate} onChange={setStartDate} />
            <div className="space-y-1.5">
              <Label htmlFor="endDate">
                End date
                <span className="text-red-500 ml-0.5">*</span>
              </Label>
              <Input id="endDate" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="body">
                Body text
                <span className="text-red-500 ml-0.5">*</span>
              </Label>
              <span className="text-[11px] text-muted-foreground tabular-nums">{body.length}/{PORTAL_ASSET_BODY_MAX}</span>
            </div>
            <Textarea id="body" rows={4} placeholder="Write your message…" value={body} onChange={(e) => setBody(e.target.value)} maxLength={PORTAL_ASSET_BODY_MAX} className="dark:bg-gray-800" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pu-cta-text">Button text</Label>
            <Input id="pu-cta-text" placeholder="Learn More" value={ctaText} onChange={(e) => setCtaText(e.target.value)} maxLength={PORTAL_ASSET_CTA_MAX} />
          </div>
          {ctaText.trim() && (
            <div className="space-y-1.5">
              <Label htmlFor="pu-cta-url">
                Button link
                <span className="text-red-500 ml-0.5">*</span>
              </Label>
              <Input id="pu-cta-url" placeholder="https://example.com" value={popupCtaUrl} onChange={(e) => setPopupCtaUrl(e.target.value)} />
            </div>
          )}
          <div>
            <Label className="text-sm font-medium">
              Show on pages
              <span className="text-red-500 ml-0.5">*</span>
            </Label>
            <p className="text-xs text-muted-foreground mt-0.5">Select which pages this pop-up will appear on.</p>
          </div>
          <div className="space-y-2">
            {POPUP_PAGES.map((page) => (
              <label key={page.id} className="flex items-center gap-2.5 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={popupPages.includes(page.id)}
                  onChange={() => {
                    if (page.id === "all") {
                      setPopupPages(popupPages.includes("all") ? [] : ["all"]);
                    } else {
                      const next = popupPages.filter((p) => p !== "all");
                      setPopupPages(next.includes(page.id) ? next.filter((p) => p !== page.id) : [...next, page.id]);
                    }
                  }}
                  className="rounded border-gray-300 text-gray-900 focus:ring-gray-900"
                />
                <span>{page.label}</span>
              </label>
            ))}
          </div>
          <label className="flex items-center gap-2.5 text-sm cursor-pointer pt-1 border-t border-gray-100 dark:border-gray-800">
            <input type="checkbox" checked={showEveryVisit} onChange={(e) => setShowEveryVisit(e.target.checked)} className="rounded border-gray-300 text-gray-900 focus:ring-gray-900" />
            Show on every visit
          </label>
          {/* Button color */}
          <PlanColorSelector
            label="Button color"
            value={bgColor}
            onChange={setBgColor}
            planPrimaryColor={planBrandColor}
            planSecondaryColor={planSecondaryColor}
          />
        </div>
      )}


      {/* News post fields */}
      {resolvedType === "news-post" && (
        <div className="space-y-4">
          {/* Max limit warning */}
          {!editingAsset && newsPostLimitReached && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              <strong>Limit reached.</strong> You can create a maximum of 4 News Posts per plan. Archive or delete an existing post to create a new one.
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="np-headline">
                Headline
                <span className="text-red-500 ml-0.5">*</span>
              </Label>
              <span className="text-[11px] text-muted-foreground tabular-nums">
                {headline.length}/{PORTAL_ASSET_HEADLINE_MAX}
              </span>
            </div>
            <Input
              id="np-headline"
              placeholder="Enter headline…"
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              maxLength={PORTAL_ASSET_HEADLINE_MAX}
            />
          </div>
          {/* Date range — shown directly under the headline for News & Events Post */}
          <div className="grid grid-cols-2 gap-3">
            <StartDateField id="startDate" value={startDate} onChange={setStartDate} />
            <div className="space-y-1.5">
              <Label htmlFor="endDate">
                End date
                <span className="text-red-500 ml-0.5">*</span>
              </Label>
              <Input id="endDate" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="np-subtitle">Subtitle</Label>
              <span className="text-[11px] text-muted-foreground tabular-nums">
                {flyerSubtitle.length}/{PORTAL_ASSET_SUBTITLE_MAX}
              </span>
            </div>
            <Input
              id="np-subtitle"
              placeholder="A short description…"
              value={flyerSubtitle}
              onChange={(e) => setFlyerSubtitle(e.target.value)}
              maxLength={PORTAL_ASSET_SUBTITLE_MAX}
            />
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="np-body">
                Body text
                <span className="text-red-500 ml-0.5">*</span>
              </Label>
              <span className="text-[11px] text-muted-foreground tabular-nums">{body.length}/{PORTAL_ASSET_BODY_MAX}</span>
            </div>
            <Textarea id="np-body" rows={4} placeholder="Write your message…" value={body} onChange={(e) => setBody(e.target.value)} maxLength={PORTAL_ASSET_BODY_MAX} className="dark:bg-gray-800" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="category">
              Category
              <span className="text-red-500 ml-0.5">*</span>
            </Label>
            <select
              id="category"
              className="flex h-9 w-full rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              value={postCategory}
              onChange={(e) => setPostCategory(e.target.value)}
            >
              <option value="Retirement">Retirement</option>
              <option value="Group Health">Group Health</option>
              <option value="Group Life">Group Life</option>
              <option value="Other Benefits">Other Benefits</option>
              <option value="Other">Other</option>
            </select>
          </div>

          {/* Background Image Selector */}
          <div className="space-y-2">
            <Label>
              Background image
              <span className="text-red-500 ml-0.5">*</span>
            </Label>
            <p className="text-xs text-muted-foreground">
              Select a background photo for this post. Each image can only be used
              once per plan.
              {!bgImagesChecked && (
                <span className="ml-1 italic">Checking availability…</span>
              )}
            </p>
            <div className="grid grid-cols-2 gap-2">
              {NEWS_POST_BG_IMAGES.map((img) => {
                const isUsed = usedBgImageIds.includes(img.id);
                const isSelected = selectedBgImage === img.id;
                return (
                  <button
                    key={img.id}
                    type="button"
                    // Reserved by another post of this plan — except the post being
                    // edited, whose own artwork is left out of `usedBgImageIds`.
                    // Nothing is selectable until the plan's posts have been read,
                    // so a fast click cannot slip past the reservation.
                    disabled={!bgImagesChecked || (isUsed && !isSelected)}
                    onClick={() => setSelectedBgImage(img.id)}
                    className={cn(
                      "relative aspect-[16/9] rounded-lg overflow-hidden border-2 transition-all duration-200",
                      isSelected
                        ? "border-[var(--accent-blue)] ring-2 ring-[var(--accent-blue)]/30"
                        : "border-gray-200 hover:border-gray-400",
                      isUsed && !isSelected && "opacity-40 cursor-not-allowed grayscale",
                    )}
                  >
                    <img
                      src={img.src}
                      alt={img.alt}
                      className="w-full h-full object-cover"
                    />
                    {isSelected && (
                      <div className="absolute top-1.5 right-1.5 h-5 w-5 rounded-full bg-[var(--accent-blue)] flex items-center justify-center">
                        <svg className="h-3 w-3 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                      </div>
                    )}
                    {isUsed && !isSelected && (
                      <div className="absolute inset-0 flex items-center justify-center">
                        <span className="rounded bg-black/60 px-2 py-0.5 text-[10px] font-semibold text-white">Used</span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="ctaText">Button text</Label>
              <span className="text-[11px] text-muted-foreground tabular-nums">
                {ctaText.length}/{PORTAL_ASSET_CTA_MAX}
              </span>
            </div>
            <Input
              id="ctaText"
              placeholder="Learn More"
              value={ctaText}
              onChange={(e) => setCtaText(e.target.value)}
              maxLength={PORTAL_ASSET_CTA_MAX}
            />
          </div>
          {ctaText.trim() && (
            <div className="space-y-1.5">
              <Label htmlFor="np-cta-url">
                Button link
                <span className="text-red-500 ml-0.5">*</span>
              </Label>
              <Input id="np-cta-url" placeholder="https://example.com" value={newsPostCtaUrl} onChange={(e) => setNewsPostCtaUrl(e.target.value)} />
            </div>
          )}
          {/* No button-colour choice here: the portal's news-post CTA is the fixed
              frosted-glass button every post carries (see NewsPostList), so a
              per-post colour would never reach the page. */}
        </div>
      )}

    </>
  );

  return (
    <>
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // The X, Escape and an outside click all land here; Cancel uses
        // `requestClose` directly. Opening is passed straight through.
        if (next) onOpenChange(true);
        else requestClose();
      }}
    >
      <DialogContent
        overlayClassName={dialogZClass}
        className={cn(
          "max-w-6xl p-0 flex flex-col max-h-[95vh] [&>button.absolute]:hidden",
          // A flyer preview stands alone at Full-view size, so it keeps the
          // wider dialog instead of the narrow notice/pop-up card.
          previewOnly && resolvedType !== "flyer" && "max-w-3xl",
          // A widened preview takes the whole viewport — the card is drawn at the
          // portal's real width, so a wider dialog means a bigger, truer preview.
          previewExpanded && "max-w-[96vw]",
          dialogZClass,
        )}
      >
        {/* Fixed header */}
        <div className="flex items-center justify-between border-b px-6 py-4 shrink-0">
          <div>
            <DialogTitle className="text-lg font-semibold flex items-center gap-2">
              {(() => {
                const action = previewOnly ? "Preview" : editingAsset ? "Edit" : "Create";
                if (assetType !== "portal-notice" || !portalElement) {
                  return <><span>{meta.icon}</span>{action} {meta.label}</>;
                }
                const elMeta = portalElement === "top-banner"
                  ? ASSET_META["portal-notice"]
                  : ASSET_META[portalElement as AssetType];
                return <><span>{elMeta.icon}</span>{action} {elMeta.label}</>;
              })()}
            </DialogTitle>
            <p className="text-sm text-muted-foreground mt-0.5">
              Plan: <span className="font-medium text-foreground">{planName}</span>
            </p>
          </div>
          <DialogClose asChild>
            <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0">
              <X className="h-4 w-4" />
            </Button>
          </DialogClose>
        </div>

        {/* Metadata card — shown only in preview mode */}
        {previewOnly && editingAsset && (
          <div className="border-b bg-muted/20 px-6 py-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
              <span className="inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold" style={{
                background: editingAsset.status === "Published" ? "#dcfce7" :
                            editingAsset.status === "Draft" ? "#f3f4f6" :
                            editingAsset.status === "Ready for Review" ? "#fef3c7" :
                            editingAsset.status === "Scheduled" ? "#dbeafe" :
                            editingAsset.status === "Archived" ? "#fce4ec" :
                            editingAsset.status === "Hidden" ? "#fef9c3" : "#f3f4f6",
                color: editingAsset.status === "Published" ? "#166534" :
                        editingAsset.status === "Draft" ? "#374151" :
                        editingAsset.status === "Ready for Review" ? "#92400e" :
                        editingAsset.status === "Scheduled" ? "#1e40af" :
                        editingAsset.status === "Archived" ? "#9b1c1c" :
                        editingAsset.status === "Hidden" ? "#854d0e" : "#374151",
                borderColor: editingAsset.status === "Published" ? "#86efac" :
                            editingAsset.status === "Draft" ? "#d1d5db" :
                            editingAsset.status === "Ready for Review" ? "#fcd34d" :
                            editingAsset.status === "Scheduled" ? "#93c5fd" :
                            editingAsset.status === "Archived" ? "#fecaca" :
                            editingAsset.status === "Hidden" ? "#fde68a" : "#d1d5db",
              }}>
                {editingAsset.status}
              </span>
              <span className="text-muted-foreground text-xs">
                Created {new Date(editingAsset.createdAt).toLocaleDateString("en-US", {
                  year: "numeric", month: "short", day: "numeric",
                })}
              </span>
              <span className="text-muted-foreground text-xs">
                Headline: <span className="font-medium text-foreground">{stripColorMarkers(headline || editingAsset.headline)}</span>
              </span>
              {startDate && (
                <span className="text-muted-foreground text-xs">
                  Start: <span className="font-medium text-foreground">{new Date(startDate).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })}</span>
                </span>
              )}
              {endDate && (
                <span className="text-muted-foreground text-xs">
                  End: <span className="font-medium text-foreground">{new Date(endDate).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })}</span>
                </span>
              )}
              {resolvedType === "news-post" && flyerSubtitle && (
                <span className="text-muted-foreground text-xs">
                  Subtitle: <span className="font-medium text-foreground">{flyerSubtitle}</span>
                </span>
              )}
              {resolvedType === "portal-notice" && noticeType && (
                <span className="text-muted-foreground text-xs">
                  Type: <span className="font-medium text-foreground">{noticeType === "countdown" ? "Countdown Banner" : "Text Banner"}</span>
                </span>
              )}
              {resolvedType === "news-post" && postCategory && (
                <span className="text-muted-foreground text-xs">
                  Category: <span className="font-medium text-foreground">{postCategory}</span>
                </span>
              )}
              {resolvedType === "portal-notice" && ctaText && (
                <span className="text-muted-foreground text-xs">
                  CTA: <span className="font-medium text-foreground">{ctaText}</span>
                </span>
              )}
            </div>
          </div>
        )}

        {/* Two-column body */}
        <div className="flex flex-1 overflow-hidden">
          {/* Left Column — Form (hidden in preview-only or widened-preview mode) */}
          {!previewOnly && !previewExpanded && (
            <div className="w-1/2 border-r overflow-hidden flex flex-col">
              {assetType === "portal-notice" ? (
                <div className="relative flex-1 overflow-hidden">
                  <div
                    className="flex h-full transition-transform duration-300 ease-in-out"
                    style={{ transform: portalElement ? "translateX(-100%)" : "translateX(0%)" }}
                  >
                    {/* Slide 1: Sub-element picker */}
                    <div className="w-full shrink-0 overflow-y-auto p-6 space-y-5">
                      <div className="space-y-4">
                        <div>
                          <Label className="text-sm font-medium">Portal Notice Element</Label>
                          <p className="text-xs text-muted-foreground mt-0.5">Choose the type of portal notice to create.</p>
                        </div>
                        <div className="grid grid-cols-1 gap-3">
                          {([
                            { id: "top-banner" as PortalNoticeElement, label: "Top Banner", description: "A short announcement bar on the Benefits Hub.", icon: "📢" },
                            { id: "pop-up" as PortalNoticeElement, label: "Pop-Up", description: "A message that appears when visiting the Benefits Hub.", icon: "💬" },
                            { id: "news-post" as PortalNoticeElement, label: "News & Event Post", description: "Publish an update, announcement, or reminder.", icon: "📰" },
                          ]).map((el) => (
                            <button
                              key={el.id}
                              type="button"
                              className="flex items-center gap-3 rounded-xl border-2 border-transparent bg-white dark:bg-gray-900 p-4 text-left shadow-sm hover:shadow-md hover:border-[var(--accent-blue)]/40 transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[var(--accent-blue)]"
                              onClick={() => setPortalElement(el.id)}
                            >
                              <span className="text-2xl">{el.icon}</span>
                              <div>
                                <h4 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{el.label}</h4>
                                <p className="text-xs text-muted-foreground mt-0.5">{el.description}</p>
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Slide 2: Form */}
                    <div className="w-full shrink-0 overflow-y-auto p-6 space-y-5">
                      {/* Back button */}
                      <button
                        type="button"
                        onClick={() => setPortalElement(null)}
                        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
                      >
                        <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M19 12H5" /><polyline points="12 19 5 12 12 5" />
                        </svg>
                        Back
                      </button>
                      {formSections}
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  {/* Flyers pin the stepper row above the form pane, so it never
                      scrolls out of view and no content slides above it. The
                      saved-flyer chooser for a Meetings card sits before the
                      stepper entirely. */}
                  {resolvedType === "flyer" && !showMeetingFlyerChooser && (
                    <div className="shrink-0">{flyerStepperRow}</div>
                  )}
                  <div
                    className={cn(
                      "overflow-y-auto space-y-5",
                      resolvedType === "flyer" ? "min-h-0 flex-1 px-6 pb-6 pt-6" : "p-6",
                    )}
                  >
                    {showMeetingFlyerChooser ? (
                      <div data-testid="meeting-flyer-chooser" className="space-y-4">
                        <div>
                          <Label className="text-base font-semibold">Flyers for this meeting</Label>
                          <p className="text-xs text-muted-foreground mt-1">
                            View or edit a flyer already made for &ldquo;{initialMeeting?.meeting}&rdquo;, or create a new one.
                          </p>
                        </div>
                        <div className="space-y-2">
                          {meetingFlyers.map((asset: any) => {
                            const title = stripColorMarkers(asset.headline || "Untitled Flyer");
                            const meta = [
                              asset.status,
                              asset.createdAt
                                ? new Date(asset.createdAt).toLocaleDateString("en-US", {
                                    month: "short",
                                    day: "numeric",
                                    year: "numeric",
                                  })
                                : "",
                            ]
                              .filter(Boolean)
                              .join(" · ");
                            return (
                              <div
                                key={asset.id}
                                data-testid={`meeting-flyer-row-${asset.id}`}
                                className="flex items-center gap-2 rounded-xl border border-border/60 bg-white p-3 shadow-sm dark:border-gray-700 dark:bg-gray-900"
                              >
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-sm font-semibold text-gray-900 dark:text-gray-100">
                                    {title}
                                  </p>
                                  {meta && (
                                    <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                                      {meta}
                                    </p>
                                  )}
                                </div>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="shrink-0"
                                  onClick={() => onViewMeetingFlyer?.(asset)}
                                >
                                  View
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  className="shrink-0"
                                  onClick={() => onEditMeetingFlyer?.(asset)}
                                >
                                  Edit
                                </Button>
                              </div>
                            );
                          })}
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          className="w-full"
                          onClick={() => setFlyerEntry("create")}
                        >
                          Create a New Flyer
                        </Button>
                      </div>
                    ) : (
                      formSections
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* Right Column — Live Preview */}
          <div
            className={cn(
              "flex flex-col bg-muted/30",
              previewOnly || previewExpanded ? "w-full" : "w-1/2",
            )}
          >
            <div className="flex items-center justify-between px-6 py-3 border-b bg-background">
              <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                <Eye className="h-4 w-4" />
                Preview
              </div>
              {(resolvedType !== "flyer" || (atEditorStep && !previewOnly)) && (
                <div className="flex items-center gap-1 rounded-lg border bg-white dark:bg-gray-800 p-0.5 shadow-sm">
                  {resolvedType !== "flyer" && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setPreviewMode("desktop");
                          setPreviewExpanded(false);
                        }}
                        className={cn(
                          "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                          previewMode === "desktop"
                            ? "bg-gray-900 text-white dark:bg-accent-blue dark:text-white"
                            : "text-gray-500 hover:text-gray-700 dark:text-gray-400"
                        )}
                      >
                        <svg className="h-3.5 w-3.5 inline-block mr-1" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <rect x="2" y="3" width="20" height="14" rx="2" ry="2" /><line x1="8" y1="21" x2="16" y2="21" /><line x1="12" y1="17" x2="12" y2="21" />
                        </svg>
                        Desktop
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPreviewMode("mobile");
                          // The phone mock has its own frame; there is nothing to widen.
                          setPreviewExpanded(false);
                        }}
                        className={cn(
                          "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                          previewMode === "mobile"
                            ? "bg-gray-900 text-white dark:bg-accent-blue dark:text-white"
                            : "text-gray-500 hover:text-gray-700 dark:text-gray-400"
                        )}
                      >
                        <svg className="h-3.5 w-3.5 inline-block mr-1" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <rect x="5" y="2" width="14" height="20" rx="2" ry="2" /><line x1="12" y1="18" x2="12.01" y2="18" />
                        </svg>
                        Mobile
                      </button>
                      {/* Widen the desktop preview: folds the form away so the card
                          is drawn at its real page width instead of a scaled-down
                          column. */}
                      {previewMode === "desktop" && !previewOnly && (
                        <button
                          type="button"
                          onClick={() => setPreviewExpanded((value) => !value)}
                          className="rounded-md px-2 py-1 text-gray-500 transition-colors hover:text-gray-700 dark:text-gray-400"
                          aria-pressed={previewExpanded}
                          aria-label={previewExpanded ? "Shrink preview" : "Widen preview"}
                          title={previewExpanded ? "Shrink preview" : "Widen preview"}
                        >
                          {previewExpanded ? (
                            <Minimize2 className="h-3.5 w-3.5" />
                          ) : (
                            <Maximize2 className="h-3.5 w-3.5" />
                          )}
                        </button>
                      )}
                    </>
                  )}
                  {/* Flyers: a labelled Full view folds the form away so the page
                      is drawn at print size, like the other assets' widen mode.
                      Only the editor step has a page worth enlarging. */}
                  {resolvedType === "flyer" && atEditorStep && !previewOnly && (
                    <button
                      type="button"
                      onClick={() => setPreviewExpanded((value) => !value)}
                      aria-pressed={previewExpanded}
                      className="flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium text-gray-500 transition-colors hover:text-gray-700 dark:text-gray-400"
                      title={previewExpanded ? "Exit full view" : "Full view"}
                    >
                      {previewExpanded ? (
                        <Minimize2 className="h-3.5 w-3.5" />
                      ) : (
                        <Maximize2 className="h-3.5 w-3.5" />
                      )}
                      {previewExpanded ? "Exit full view" : "Full view"}
                    </button>
                  )}
                </div>
              )}
            </div>
            <div ref={flyerPreviewRef} className={cn("flex-1 overflow-y-auto p-6 flex items-start justify-center", previewMode === "mobile" && "bg-gray-100 dark:bg-gray-900")}>
              {assetType === "portal-notice" && !portalElement ? (
                <div className="flex h-full w-full items-center justify-center">
                  <div className="flex flex-col items-center justify-center text-center">
                    <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-[var(--accent-blue)]/10">
                      <svg className="h-8 w-8 text-[var(--accent-blue)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z" />
                        <polyline points="14 2 14 8 20 8" />
                        <line x1="16" y1="13" x2="8" y2="13" />
                        <line x1="16" y1="17" x2="8" y2="17" />
                      </svg>
                    </div>
                    <h3 className="text-lg font-semibold text-gray-700 dark:text-gray-300">
                      Choose Portal Notice Type
                    </h3>
                    <p className="mt-1 text-sm text-muted-foreground max-w-[260px] mx-auto">
                      Select an option on the left to see its preview here.
                    </p>
                  </div>
                </div>
              ) : noFlyerTemplates ? (
                <div className="flex items-center justify-center h-full w-full text-sm text-muted-foreground">
                  No flyer to preview for this benefit category.
                </div>
              ) : previewMode === "mobile" && resolvedType !== "flyer" ? (
                <div className="relative shrink-0 transform scale-[0.65] origin-top">
                  {/* Phone body */}
                  <div className="w-[375px] h-[720px] rounded-[3rem] border-[3px] border-gray-800 dark:border-gray-600 bg-white dark:bg-gray-900 shadow-2xl overflow-hidden relative flex flex-col">
                    {/* Left side buttons */}
                    <div className="absolute left-[-4px] top-24 w-[3px] h-8 rounded-r bg-gray-700 dark:bg-gray-500" />
                    <div className="absolute left-[-4px] top-[136px] w-[3px] h-12 rounded-r bg-gray-700 dark:bg-gray-500" />
                    <div className="absolute left-[-4px] top-[192px] w-[3px] h-8 rounded-r bg-gray-700 dark:bg-gray-500" />
                    {/* Right side button */}
                    <div className="absolute right-[-4px] top-32 w-[3px] h-10 rounded-l bg-gray-700 dark:bg-gray-500" />
                    {/* Top notch area */}
                    <div className="relative flex items-center justify-center pt-3 pb-1">
                      {/* Status bar */}
                      <div className="flex items-center justify-between w-full px-6 absolute top-1">
                        <span className="text-[9px] font-semibold text-gray-800 dark:text-gray-200">9:41</span>
                        <div className="flex items-center gap-0.5">
                          <div className="h-1.5 w-2.5 rounded-sm bg-gray-800 dark:bg-gray-200" />
                          <div className="h-1.5 w-2 rounded-sm bg-gray-800 dark:bg-gray-200" />
                          <div className="h-1.5 w-1.5 rounded-sm bg-gray-800 dark:bg-gray-200" />
                        </div>
                      </div>
                      {/* Notch */}
                      <div className="h-5 w-28 rounded-[18px] bg-gray-800 dark:bg-gray-600 flex items-center justify-center">
                        <div className="h-1.5 w-8 rounded-full bg-gray-700 dark:bg-gray-500" />
                      </div>
                    </div>
                    {/* Screen content — flex-1 fills remaining phone height */}
                    <div className="flex-1 flex flex-col min-h-0">
                      <PreviewPane
                        assetType={assetType}
                        portalElement={portalElement}
                        flyerStep={atEditorStep || atMeetingTemplateStep ? 3 : 0}
                        headline={previewHeadline}
                        body={previewBody}
                        ctaText={ctaText}
                        bgColor={bgColor}
                        startDate={startDate}
                        endDate={endDate}
                        planName={planName}
                        planLogo={planLogo}
                        organizationLogo={organizationLogo}
                        additionalLogos={additionalLogos}
                        disclaimerText={disclaimerText}
                        flyerImage={flyerImage}
                        flyerImagePosition={flyerImagePosition}
                        flyerImageWidth={flyerImageWidth}
                        flyerImageHeight={flyerImageHeight}
                        flyerQrUrl={flyerQrUrl}
                        flyerQrDataUrl={flyerQrDataUrl}
                        meetingTime={meetingTime}
                        meetingLocation={meetingLocation}
                        meetingType={meetingType}
                        meetingSessions={meetingSessions}
                        flyerSubtitle={flyerSubtitle}
                        flyerTemplate={flyerTemplate}
                        flyerLanguage={flyerLanguage}
                        showHelpLine={flyerSpanishHelp}
                        showQrLink={flyerShowQrLink}
                        scanText={flyerScanText}
                        accentColor={themeAccent}
                        headlineColor={flyerHeadlineColor}
                        subtitleColor={flyerSubtitleColor}
                        bodyColor={flyerBodyColor}
                        contactPhone={contactPhone}
                        contactEmail={contactEmail}
                        noticeType={noticeType}
                        countdownTarget={countdownTarget}
                        portalCtaUrl={portalCtaUrl}
                        buttonColor={buttonColor}
                        bgImage={resolvedType === "news-post" ? selectedBgImage : undefined}
                        brandColor={planBrandColor}
                        typographyTheme={planTypographyTheme}
                        postCategory={postCategory}
                        previewMode="mobile"
                        onFlyerFieldClick={previewOnly ? undefined : focusFlyerField}
                      />
                    </div>
                    {/* Home indicator */}
                    <div className="flex items-center justify-center pb-3 pt-1.5">
                      <div className="h-1 w-28 rounded-full bg-gray-300 dark:bg-gray-600" />
                    </div>
                  </div>
                </div>
              ) : (
                <PreviewPane
                  assetType={assetType}
                  portalElement={portalElement}
                  flyerStep={atEditorStep || atMeetingTemplateStep ? 3 : 0}
                  headline={previewHeadline}
                  body={previewBody}
                  ctaText={ctaText}
                  bgColor={bgColor}
                  startDate={startDate}
                  endDate={endDate}
                  planName={planName}
                  planLogo={planLogo}
                  organizationLogo={organizationLogo}
                  additionalLogos={additionalLogos}
                  disclaimerText={disclaimerText}
                  flyerImage={flyerImage}
                  flyerImagePosition={flyerImagePosition}
                  flyerQrUrl={flyerQrUrl}
                  flyerQrDataUrl={flyerQrDataUrl}
                  meetingTime={meetingTime}
                  meetingLocation={meetingLocation}
                  meetingType={meetingType}
                  meetingSessions={meetingSessions}
                  flyerSubtitle={flyerSubtitle}
                  flyerTemplate={flyerTemplate}
                  flyerLanguage={flyerLanguage}
                  showHelpLine={flyerSpanishHelp}
                  showQrLink={flyerShowQrLink}
                  scanText={flyerScanText}
                  accentColor={themeAccent}
                  headlineColor={flyerHeadlineColor}
                  subtitleColor={flyerSubtitleColor}
                  bodyColor={flyerBodyColor}
                  contactPhone={contactPhone}
                  contactEmail={contactEmail}
                  noticeType={noticeType}
                  countdownTarget={countdownTarget}
                  portalCtaUrl={portalCtaUrl}
                  buttonColor={buttonColor}
                  bgImage={resolvedType === "news-post" ? selectedBgImage : undefined}
                  brandColor={planBrandColor}
                  typographyTheme={planTypographyTheme}
                  postCategory={postCategory}
                  previewMode={previewMode}
                  expanded={previewExpanded || (previewOnly && resolvedType === "flyer")}
                  onFlyerFieldClick={previewOnly ? undefined : focusFlyerField}
                />
              )}
            </div>
          </div>
        </div>

        {/* Fixed footer */}
        <div className="flex items-center justify-end gap-3 border-t px-6 py-4 shrink-0">
          <div className="flex items-center gap-3">
            <Button variant="outline" onClick={requestClose}>{previewOnly ? "Close" : "Cancel"}</Button>
            {/* Only offer the PDF on the final (customize) step — earlier steps have no flyer yet. */}
            {resolvedType === "flyer" && !previewOnly && atEditorStep && !noFlyerTemplates && (
              <Button variant="outline" onClick={handleDownloadPdf} disabled={isFlyerLocked} className="gap-1.5">
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="7 10 12 15 17 10" />
                  <line x1="12" y1="15" x2="12" y2="3" />
                </svg>
                Download PDF
              </Button>
            )}
            {previewOnly ? (
              <Button onClick={() => onEditFromPreview?.()} className="gap-1.5">
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z" />
                  <polyline points="14 2 14 8 20 8" />
                  <line x1="16" y1="13" x2="8" y2="13" />
                  <line x1="16" y1="17" x2="8" y2="17" />
                </svg>
                Edit
              </Button>
            ) : (
              <>
                {/* Flyers only offer status + save on the final step (Step 4 of both
                    flows); every other asset keeps them on all steps. */}
                {(resolvedType !== "flyer" || atEditorStep) && (
                  <>
                    <div className="h-9 w-px bg-border" />
                    <select
                      value={assetStatus}
                      onChange={(e) => setAssetStatus(e.target.value as MarketingAssetStatus)}
                      className="h-9 rounded-md border border-input bg-white dark:bg-gray-800 px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    >
                      <option value="Draft">Draft</option>
                      <option value="Ready for Review">Ready for Review</option>
                      <option value="Published">Published</option>
                      <option value="Scheduled">Scheduled</option>
                      <option value="Hidden">Hidden</option>
                      <option value="Archived">Archived</option>
                    </select>
                    <Button onClick={handleSave} disabled={isSaving}>
                      {isSaving ? (
                        <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{editingAsset ? "Updating…" : "Saving…"}</>
                      ) : (
                        (() => {
                          const action = editingAsset ? "Update" : "Save";
                          if (assetType !== "portal-notice" || !portalElement) return `${action} ${meta.label}`;
                          const btnMeta = portalElement === "top-banner"
                            ? ASSET_META["portal-notice"]
                            : ASSET_META[portalElement as AssetType];
                          return `${action} ${btnMeta.label}`;
                        })()
                      )}
                    </Button>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>

    {/* Review & Compliance Attestation — required before saving/publishing a flyer */}
    <Dialog open={showAttestation} onOpenChange={setShowAttestation}>
      <DialogContent
        overlayClassName={dialogZClass}
        className={cn("sm:max-w-lg z-[60]", dialogZClass)}
      >
        <DialogTitle className="text-lg font-semibold">Review & Compliance Attestation</DialogTitle>
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Before publishing or downloading this material, please review and confirm the following:
          </p>

          {/* Accuracy & Disclosures */}
          <label className="flex items-start gap-3 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={attestationChecked.accuracy}
              onChange={(e) => setAttestationChecked((c) => ({ ...c, accuracy: e.target.checked }))}
              className="mt-0.5 rounded border-gray-300 text-gray-900 focus:ring-gray-900"
            />
            <span>
              <span className="font-semibold">Accuracy & Disclosures</span>
              <span className="block text-muted-foreground mt-0.5">
                I have reviewed the final material and confirm that, to the best of my knowledge,
                the information and disclosures are accurate, current, and appropriate for the
                intended audience.
              </span>
            </span>
          </label>

          {/* Compliance Approval */}
          <label className="flex items-start gap-3 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={attestationChecked.compliance}
              onChange={(e) => setAttestationChecked((c) => ({ ...c, compliance: e.target.checked }))}
              className="mt-0.5 rounded border-gray-300 text-gray-900 focus:ring-gray-900"
            />
            <span>
              <span className="font-semibold">Compliance Approval</span>
              <span className="block text-muted-foreground mt-0.5">
                I confirm that I have obtained any review or approval required by my organization
                and any applicable compliance, legal, broker-dealer, RIA, insurance carrier, plan
                sponsor, HR, or other required approval process.
              </span>
            </span>
          </label>

          {/* Authorization */}
          <label className="flex items-start gap-3 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={attestationChecked.authorization}
              onChange={(e) => setAttestationChecked((c) => ({ ...c, authorization: e.target.checked }))}
              className="mt-0.5 rounded border-gray-300 text-gray-900 focus:ring-gray-900"
            />
            <span>
              <span className="font-semibold">Authorization</span>
              <span className="block text-muted-foreground mt-0.5">
                I confirm that I am authorized to approve and distribute this material on behalf
                of my organization.
              </span>
            </span>
          </label>

          <p className="text-xs text-muted-foreground">
            By selecting Approve & Publish, I certify the statements above and acknowledge that
            I am responsible for following my organization{"'"}s applicable review, approval, and
            distribution requirements.
          </p>
        </div>

        <div className="flex items-center justify-end gap-3 mt-6">
          <Button variant="outline" onClick={() => setShowAttestation(false)}>
            Back to Review
          </Button>
          <Button
            onClick={handleAttestApprove}
            disabled={
              !attestationChecked.accuracy ||
              !attestationChecked.compliance ||
              !attestationChecked.authorization
            }
          >
            Approve & Publish
          </Button>
        </div>
      </DialogContent>
    </Dialog>

    {/* Unsaved-close guard — the editor has an explicit Save, so a close here
        is the only moment the advisor can still lose the work. */}
    <Dialog open={discardConfirmOpen} onOpenChange={setDiscardConfirmOpen}>
      <DialogContent overlayClassName={dialogZClass} className="max-w-md">
        <DialogTitle className="text-lg font-semibold">
          Discard unsaved changes?
        </DialogTitle>
        <p className="text-sm text-muted-foreground mt-2">
          This asset has edits that have not been saved. Closing now loses them.
        </p>
        <div className="flex items-center justify-end gap-3 mt-6">
          <Button
            variant="outline"
            onClick={() => setDiscardConfirmOpen(false)}
          >
            Keep editing
          </Button>
          <Button
            variant="destructive"
            onClick={() => {
              setDiscardConfirmOpen(false);
              initialSignatureRef.current = null;
              onOpenChange(false);
            }}
          >
            Discard changes
          </Button>
        </div>
      </DialogContent>
    </Dialog>
    </>
  );
}

// ── DateTime Picker Popup ─────────────────────────────────────

function DateTimePickerPopup({
  value,
  onChange,
}: {
  value: string;
  onChange: (val: string) => void;
}) {
  const [open, setOpen] = useState(false);

  // Parse existing value into date and time parts
  const parsed = (() => {
    if (!value) return { date: "", time: "" };
    // value is "YYYY-MM-DDTHH:mm" from datetime-local
    const [d, t] = value.split("T");
    return { date: d ?? "", time: t ?? "" };
  })();

  const [localDate, setLocalDate] = useState(parsed.date);
  const [localTime, setLocalTime] = useState(parsed.time);

  // Sync internal state when value prop changes from outside
  useEffect(() => {
    const p = (() => {
      if (!value) return { date: "", time: "" };
      const [d, t] = value.split("T");
      return { date: d ?? "", time: t ?? "" };
    })();
    setLocalDate(p.date);
    setLocalTime(p.time);
  }, [value]);

  const handleOk = () => {
    if (localDate && localTime) {
      onChange(`${localDate}T${localTime}`);
    } else if (localDate) {
      onChange(`${localDate}T00:00`);
    }
    setOpen(false);
  };

  const handleCancel = () => {
    // Reset local state to current value
    const p = (() => {
      if (!value) return { date: "", time: "" };
      const [d, t] = value.split("T");
      return { date: d ?? "", time: t ?? "" };
    })();
    setLocalDate(p.date);
    setLocalTime(p.time);
    setOpen(false);
  };

  const handleClear = () => {
    setLocalDate("");
    setLocalTime("");
    onChange("");
    setOpen(false);
  };

  // Format display value
  const displayValue = (() => {
    if (!value) return "";
    try {
      const d = new Date(value);
      if (isNaN(d.getTime())) return value;
      return d.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      }) +
      " " +
      d.toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
      });
    } catch {
      return value;
    }
  })();

  return (
    <>
      {/* Trigger input (read-only, opens popup on click/focus) */}
      <div className="relative">
        <Calendar className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          type="text"
          readOnly
          value={displayValue || ""}
          placeholder="Select date & time"
          onClick={() => setOpen(true)}
          onFocus={() => setOpen(true)}
          className={cn(
            "flex h-10 w-full rounded-lg border px-3 py-2 text-sm pl-9 cursor-pointer",
            "border-input bg-white dark:bg-gray-800",
            "text-foreground placeholder:text-muted-foreground",
            "hover:border-gray-400 dark:hover:border-gray-500",
            "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
            !value && "text-muted-foreground"
          )}
          aria-label="Select countdown date and time"
          aria-haspopup="dialog"
        />
        {value && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onChange("");
            }}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
            aria-label="Clear date/time"
          >
            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M18 6 6 18" /><path d="m6 6 12 12" />
            </svg>
          </button>
        )}
      </div>

      {/* Popup overlay — rendered via portal to escape Dialog transform stacking context */}
      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="fixed inset-0 z-[9999] flex items-center justify-center">
            {/* Backdrop */}
            <div
              className="absolute inset-0 bg-black/40 backdrop-blur-sm"
              onClick={handleCancel}
            />
            {/* Popup card */}
            <div
              className={cn(
                "relative w-full max-w-sm rounded-xl border shadow-2xl overflow-hidden",
                "border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900"
              )}
            >
              {/* Header */}
              <div className="flex items-center justify-between border-b border-gray-200 px-5 py-3.5 dark:border-gray-700">
                <div className="flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-accent-blue" />
                  <h3 className="text-sm font-semibold text-foreground">
                    Select Countdown Date & Time
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={handleCancel}
                  className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                  aria-label="Close"
                >
                  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M18 6 6 18" /><path d="m6 6 12 12" />
                  </svg>
                </button>
              </div>

              {/* Body */}
              <div className="space-y-4 px-5 py-4">
                {/* Date field */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">
                    Date
                  </Label>
                  <input
                    type="date"
                    value={localDate}
                    onChange={(e) => setLocalDate(e.target.value)}
                    className={cn(
                      "flex h-10 w-full rounded-lg border px-3 py-2 text-sm",
                      "border-input bg-white dark:bg-gray-800",
                      "text-foreground placeholder:text-muted-foreground",
                      "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                      "disabled:cursor-not-allowed disabled:opacity-50",
                      "[color-scheme:light] dark:[color-scheme:dark]"
                    )}
                  />
                </div>

                {/* Time field */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">
                    Time
                  </Label>
                  <input
                    type="time"
                    value={localTime}
                    onChange={(e) => setLocalTime(e.target.value)}
                    className={cn(
                      "flex h-10 w-full rounded-lg border px-3 py-2 text-sm",
                      "border-input bg-white dark:bg-gray-800",
                      "text-foreground placeholder:text-muted-foreground",
                      "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                      "disabled:cursor-not-allowed disabled:opacity-50",
                      "[color-scheme:light] dark:[color-scheme:dark]"
                    )}
                  />
                </div>
              </div>

              {/* Footer with Ok / Cancel */}
              <div className="flex items-center justify-between border-t border-gray-200 px-5 py-3 dark:border-gray-700">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleClear}
                  className="text-xs text-muted-foreground hover:text-red-600"
                >
                  Clear
                </Button>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleCancel}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    onClick={handleOk}
                    disabled={!localDate}
                  >
                    Ok
                  </Button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}

// ── Plan Color Selector ───────────────────────────────────────

function PlanColorSelector({
  label,
  value,
  onChange,
  planPrimaryColor,
  planSecondaryColor,
}: {
  label: string;
  value: string;
  onChange: (color: string) => void;
  planPrimaryColor?: string;
  planSecondaryColor?: string;
}) {
  const planColors = useMemo(() => {
    const colors: { label: string; value: string }[] = [];
    if (planPrimaryColor) colors.push({ label: "Primary", value: planPrimaryColor });
    if (planSecondaryColor) colors.push({ label: "Secondary", value: planSecondaryColor });
    return colors;
  }, [planPrimaryColor, planSecondaryColor]);

  const isPlanColor = (color: string) =>
    planColors.some((pc) => pc.value.toLowerCase() === color.toLowerCase());

  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <div className="flex items-center gap-3">
        {/* Plan color swatches */}
        {planColors.map((pc) => (
          <button
            key={pc.value}
            type="button"
            title={`${pc.label}: ${pc.value}`}
            onClick={() => onChange(pc.value)}
            className={cn(
              "relative h-9 w-9 shrink-0 rounded-lg border-2 transition-all",
              value.toLowerCase() === pc.value.toLowerCase()
                ? "border-gray-900 ring-2 ring-gray-900/20 dark:border-white dark:ring-white/30"
                : "border-gray-300 hover:border-gray-500 dark:border-gray-600 dark:hover:border-gray-400"
            )}
            style={{ background: pc.value }}
          >
            {value.toLowerCase() === pc.value.toLowerCase() && (
              <span className="absolute inset-0 flex items-center justify-center text-[10px] font-bold"
                style={{ color: isLightColor(pc.value) ? "#000" : "#fff" }}
              >
                ✓
              </span>
            )}
          </button>
        ))}
        {/* Custom color picker */}
        <div className="relative flex items-center gap-2 flex-1">
          <input
            type="color"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className={cn(
              "h-9 w-12 cursor-pointer rounded-lg border p-1",
              isPlanColor(value)
                ? "border-gray-200 dark:border-gray-700"
                : "border-gray-900 dark:border-white"
            )}
          />
          <input
            type="text"
            value={value}
            onChange={(e) => {
              const v = e.target.value;
              if (/^#[0-9a-fA-F]{0,6}$/.test(v)) onChange(v);
            }}
            placeholder="#HEX"
            className={cn(
              "flex h-9 w-24 rounded-lg border px-2.5 py-1.5 text-xs font-mono",
              "border-input bg-white dark:bg-gray-800",
              "text-foreground placeholder:text-muted-foreground",
              "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            )}
          />
        </div>
      </div>
    </div>
  );
}

/** Quick luminance check to choose ✓ color */
function isLightColor(hex: string): boolean {
  const c = hex.replace("#", "");
  if (c.length !== 6) return true;
  const r = parseInt(c.substring(0, 2), 16);
  const g = parseInt(c.substring(2, 4), 16);
  const b = parseInt(c.substring(4, 6), 16);
  return r * 0.299 + g * 0.587 + b * 0.114 > 150;
}

// ── Preview pane ──────────────────────────────────────────────

function PreviewPane({
  assetType,
  portalElement,
  flyerStep,
  headline,
  body,
  ctaText,
  bgColor,
  startDate,
  endDate,
  planName,
  planLogo,
  organizationLogo,
  additionalLogos,
  disclaimerText,
  flyerImage,
  flyerImagePosition,
  flyerImageWidth,
  flyerImageHeight,
  flyerQrUrl,
  flyerQrDataUrl,
  meetingTime,
  meetingLocation,
  meetingType,
  meetingSessions,
  flyerSubtitle,
  flyerTemplate,
  flyerLanguage,
  showHelpLine,
  showQrLink,
  scanText,
  accentColor,
  headlineColor,
  subtitleColor,
  bodyColor,
  contactPhone,
  contactEmail,
  noticeType,
  countdownTarget,
  portalCtaUrl,
  buttonColor,
  bgImage,
  postCategory,
  brandColor,
  typographyTheme,
  previewMode,
  expanded,
  onFlyerFieldClick,
}: {
  assetType: AssetType;
  portalElement?: PortalNoticeElement | null;
  flyerStep?: number;
  headline: string;
  body: string;
  ctaText: string;
  bgColor: string;
  startDate: string;
  endDate: string;
  planName: string;
  planLogo?: string;
  organizationLogo?: string;
  additionalLogos?: string[];
  disclaimerText?: string;
  flyerImage?: string;
  flyerImagePosition?: FlyerImagePosition;
  flyerImageWidth?: number | null;
  flyerImageHeight?: number | null;
  flyerQrUrl?: string;
  flyerQrDataUrl?: string;
  meetingTime?: string;
  meetingLocation?: string;
  meetingType?: string;
  meetingSessions?: FlyerMeetingSession[];
  flyerSubtitle?: string;
  flyerTemplate?: string;
  flyerLanguage?: "en" | "es";
  /** Prints the help-line badge (the other language) in supported footers. */
  showHelpLine?: boolean;
  /** Prints the QR code's destination URL in the flyer footer. */
  showQrLink?: boolean;
  /** Overrides the QR footer's large scan call-to-action. */
  scanText?: string;
  /** Brand accent for headline/subtitle text (undefined on Light/Dark). */
  accentColor?: string;
  /** Whether the headline wears the template's accent colour. */
  headlineColor?: boolean;
  /** Whether subtitle/body accent runs print in the theme colour. */
  subtitleColor?: boolean;
  bodyColor?: boolean;
  /** Footer contact phone; an empty string clears it from the footer. */
  contactPhone?: string;
  /** Footer contact email; printed under the phone, or alone when no phone is set. */
  contactEmail?: string;
  noticeType?: "text" | "countdown";
  countdownTarget?: string;
  portalCtaUrl?: string;
  buttonColor?: string;
  bgImage?: string;
  postCategory?: string;
  /** The plan's own brand colour — what the portal paints a post page with. */
  brandColor?: string;
  /** The plan's typography theme, which the portal scopes on `.portal-root`. */
  typographyTheme?: string;
  previewMode?: "desktop" | "mobile";
  /** Flyer "Full view": the preview pane is the whole dialog, so enlarge the page. */
  expanded?: boolean;
  /** Click-to-edit: a flyer region was clicked; focus its Step 4 field. */
  onFlyerFieldClick?: (field: string) => void;
}) {
  const isMobile = previewMode === "mobile";
  const effectiveType: AssetType =
    assetType !== "portal-notice" || !portalElement
      ? assetType
      : portalElement === "top-banner"
        ? "portal-notice"
        : portalElement;

  // ── Flyer preview loading skeleton ──
  const [flyerPreviewLoading, setFlyerPreviewLoading] = useState(true);
  const prevFlyerStep = useRef(flyerStep);
  /** Editable flyer region under the pointer — drives the blue Edit pencil. */
  const [flyerHover, setFlyerHover] = useState<{
    field: string;
    top: number;
    left: number;
  } | null>(null);
  const flyerFrameRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (effectiveType === "flyer" && flyerStep !== undefined && flyerStep >= 3) {
      // When entering step 3 (or logos change), show skeleton briefly for images to load
      if (prevFlyerStep.current !== flyerStep) {
        setFlyerPreviewLoading(true);
      }
      prevFlyerStep.current = flyerStep;
      const timer = setTimeout(() => setFlyerPreviewLoading(false), 600);
      return () => clearTimeout(timer);
    } else {
      setFlyerPreviewLoading(false);
    }
  }, [effectiveType, flyerStep, flyerImage, planLogo, organizationLogo]);

  // ── Flyer skeleton matching MeetingTemplate1 layout ──
  const flyerSkeleton = (
    <div className="w-full max-w-[420px] rounded-xl shadow-sm border bg-white dark:bg-gray-800 overflow-hidden animate-pulse">
      {/* Headline area */}
      <div className="h-24 bg-gray-100 dark:bg-gray-700 flex items-center justify-center">
        <div className="h-10 w-48 rounded bg-gray-200 dark:bg-gray-600" />
      </div>
      {/* Subtitle area */}
      <div className="px-8 py-2 space-y-2">
        <div className="h-4 w-36 rounded bg-gray-200 dark:bg-gray-600 mx-auto" />
        <div className="h-4 w-28 rounded bg-gray-200 dark:bg-gray-600 mx-auto" />
      </div>
      {/* Images area */}
      <div className="flex gap-2 px-8 py-4">
        <div className="h-40 w-24 rounded bg-gray-200 dark:bg-gray-600" />
        <div className="h-40 flex-1 rounded bg-gray-200 dark:bg-gray-600" />
      </div>
      {/* Body lines */}
      <div className="px-8 space-y-2 pb-4">
        <div className="h-3 w-full rounded bg-gray-200 dark:bg-gray-600" />
        <div className="h-3 w-5/6 rounded bg-gray-200 dark:bg-gray-600" />
        <div className="h-3 w-4/6 rounded bg-gray-200 dark:bg-gray-600" />
      </div>
      {/* Footer */}
      <div className="h-20 bg-gray-300 dark:bg-gray-600 flex items-center px-4 gap-2">
        <div className="h-8 w-20 rounded bg-gray-400 dark:bg-gray-500" />
        <div className="flex-1" />
        <div className="h-10 w-10 rounded bg-gray-400 dark:bg-gray-500" />
      </div>
      {/* Disclaimer */}
      <div className="h-6 bg-gray-100 dark:bg-gray-700 flex items-center justify-center">
        <div className="h-2 w-64 rounded bg-gray-200 dark:bg-gray-600" />
      </div>
    </div>
  );

  switch (effectiveType) {
    case "flyer":
      // Show placeholder flyer before template is selected (step 3)
      if (flyerStep !== undefined && flyerStep < 3) {
        return (
          <div className="w-full max-w-[400px] flex flex-col items-center justify-center text-center py-8">
            <div className="w-full rounded-xl border-2 border-dashed border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-800/50 p-8 space-y-4">
              <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-[var(--accent-blue)]/10">
                <svg className="h-10 w-10 text-[var(--accent-blue)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z" />
                  <polyline points="14 2 14 8 20 8" />
                  <line x1="12" y1="12" x2="12" y2="18" />
                  <line x1="9" y1="15" x2="15" y2="15" />
                </svg>
              </div>
              <h3 className="text-lg font-semibold text-gray-700 dark:text-gray-300">
                Flyer Preview
              </h3>
              <p className="text-sm text-muted-foreground max-w-[240px] mx-auto">
                Complete the steps on the left to see your flyer preview here.
              </p>
            </div>
          </div>
        );
      }

      // Show skeleton while flyer images are loading
      if (flyerPreviewLoading) {
        return flyerSkeleton;
      }

      return (
        <div
          ref={flyerFrameRef}
          data-testid="flyer-preview-frame"
          className={cn(
            "relative",
            expanded
              ? "mx-auto w-[92vw] max-w-[860px]"
              : "w-full",
            onFlyerFieldClick &&
              "[&_[data-flyer-field]]:cursor-pointer [&_[data-flyer-field]]:transition-opacity [&_[data-flyer-field]]:hover:opacity-80",
          )}
          onMouseOver={(event) => {
            if (!onFlyerFieldClick) return;
            const target = event.target as Element | null;
            // Keep the affordance while the pointer is on the pencil itself.
            if (target?.closest?.("[data-flyer-edit-button]")) return;
            const region = target?.closest?.("[data-flyer-field]");
            if (!region) {
              setFlyerHover(null);
              return;
            }
            const field = region.getAttribute("data-flyer-field");
            if (!field) return;
            const frame = flyerFrameRef.current?.getBoundingClientRect();
            const rect = region.getBoundingClientRect();
            setFlyerHover({
              field,
              top: rect.top - (frame?.top ?? 0),
              left: rect.left - (frame?.left ?? 0),
            });
          }}
          onMouseLeave={() => setFlyerHover(null)}
          onClick={(event) => {
            if (!onFlyerFieldClick) return;
            const target = (event.target as Element | null)?.closest?.(
              "[data-flyer-field]",
            );
            const field = target?.getAttribute("data-flyer-field");
            if (field) onFlyerFieldClick(field);
          }}
        >
          <FlyerPreview
            className={
              expanded
                ? "block w-full h-auto rounded-xl shadow-sm border"
                : undefined
            }
            headline={headline}
            body={body}
            ctaText={ctaText}
            bgColor={bgColor}
            startDate={startDate}
            planName={planName}
            planLogo={planLogo}
            organizationLogo={organizationLogo}
            additionalLogos={additionalLogos}
            disclaimerText={disclaimerText}
            flyerImage={flyerImage}
            flyerImagePosition={flyerImagePosition}
            flyerImageWidth={flyerImageWidth}
            flyerImageHeight={flyerImageHeight}
            flyerQrUrl={flyerQrUrl}
            flyerQrDataUrl={flyerQrDataUrl}
            meetingTime={meetingTime}
            meetingLocation={meetingLocation}
            meetingType={meetingType}
            meetingSessions={meetingSessions}
            flyerSubtitle={flyerSubtitle}
            flyerTemplate={flyerTemplate as FlyerTemplateId}
            flyerLanguage={flyerLanguage}
            showHelpLine={showHelpLine}
            showQrLink={showQrLink}
            scanText={scanText}
            accentColor={accentColor}
            headlineColor={headlineColor}
            subtitleColor={subtitleColor}
            bodyColor={bodyColor}
            contactPhone={contactPhone}
            contactEmail={contactEmail}
          />
          {/* The same blue pencil Create/Edit Benefit and Client previews use:
              hovering an editable region raises a blue Edit button that opens
              (focuses) its Step 4 field. */}
          {flyerHover && onFlyerFieldClick && (
            <button
              type="button"
              data-flyer-edit-button
              aria-label={
                FLYER_FIELD_EDIT_LABELS[flyerHover.field as FlyerEditableField] ??
                "Edit flyer field"
              }
              title={
                FLYER_FIELD_EDIT_LABELS[flyerHover.field as FlyerEditableField] ??
                "Edit flyer field"
              }
              onClick={(event) => {
                event.stopPropagation();
                onFlyerFieldClick(flyerHover.field);
              }}
              className="absolute z-30 inline-flex items-center gap-1.5 rounded-full bg-blue-500 px-2.5 py-1.5 text-[11px] font-semibold leading-none text-white shadow-lg transition-colors hover:bg-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
              style={{
                top: Math.max(0, flyerHover.top - 10),
                left: Math.max(2, flyerHover.left - 10),
              }}
            >
              <Pencil className="h-3 w-3" strokeWidth={2.5} aria-hidden />
              {FLYER_FIELD_EDIT_LABELS[flyerHover.field as FlyerEditableField] ??
                "Edit"}
            </button>
          )}
        </div>
      );
    case "portal-notice":
      return (
        <NoticePreview
          headline={headline}
          body={body}
          bgColor={bgColor}
          startDate={startDate}
          endDate={endDate}
          planName={planName}
          noticeType={noticeType}
          countdownTarget={countdownTarget}
          ctaText={ctaText}
          portalCtaUrl={portalCtaUrl}
          buttonColor={buttonColor}
          isMobile={isMobile}
        />
      );
    case "pop-up":
      return <PopUpPreview headline={headline} body={body} ctaText={ctaText} bgColor={bgColor} planName={planName} planLogo={planLogo} isMobile={isMobile} />;
    case "news-post":
      return <NewsPostPreview headline={headline} body={body} planName={planName} ctaText={ctaText} subtitle={flyerSubtitle} bgImage={bgImage} postCategory={postCategory} brandColor={brandColor} typographyTheme={typographyTheme} startDate={startDate} endDate={endDate} isMobile={isMobile} />;
  }
}

// ── Helper: adjust hex color brightness ──────────────────────

function adjustColor(hex: string, amount: number): string {
  const num = parseInt(hex.replace("#", ""), 16);
  const r = Math.min(255, Math.max(0, ((num >> 16) & 0xff) + amount));
  const g = Math.min(255, Math.max(0, ((num >> 8) & 0xff) + amount));
  const b = Math.min(255, Math.max(0, (num & 0xff) + amount));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}

// ── Portal Notice Preview ─────────────────────────────────────

function NoticePreview({
  headline,
  bgColor,
  noticeType,
  countdownTarget,
  ctaText,
  portalCtaUrl,
  buttonColor,
  isMobile,
}: {
  headline: string;
  body?: string;
  bgColor: string;
  startDate?: string;
  endDate?: string;
  planName?: string;
  noticeType?: "text" | "countdown";
  countdownTarget?: string;
  ctaText?: string;
  portalCtaUrl?: string;
  buttonColor?: string;
  isMobile?: boolean;
}) {
  const [countdown, setCountdown] = useState({ d: 0, h: 0, m: 0, s: 0, expired: false });
  useEffect(() => {
    if (noticeType !== "countdown" || !countdownTarget) return;
    const target = new Date(countdownTarget).getTime();
    if (isNaN(target)) return;
    const tick = () => {
      const diff = target - Date.now();
      if (diff <= 0) { setCountdown({ d: 0, h: 0, m: 0, s: 0, expired: true }); return; }
      const totalSec = Math.floor(diff / 1000);
      setCountdown({
        d: Math.floor(totalSec / 86400),
        h: Math.floor((totalSec % 86400) / 3600),
        m: Math.floor((totalSec % 3600) / 60),
        s: totalSec % 60,
        expired: false,
      });
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [noticeType, countdownTarget]);

  const pad = (n: number) => n.toString().padStart(2, "0");

  if (isMobile) {
    return (
      <div className="w-full min-h-full relative bg-white flex flex-col">
        {/* Page background mock */}
        <div className="absolute inset-0 opacity-20 p-4 space-y-3">
          <div className="flex items-center gap-2 pb-2 border-b border-gray-200">
            <div className="h-6 w-6 rounded bg-gray-300" />
            <div className="h-3 w-24 rounded bg-gray-300" />
          </div>
          <div className="h-2 w-full rounded bg-gray-200" />
          <div className="h-2 w-5/6 rounded bg-gray-200" />
          <div className="h-2 w-4/6 rounded bg-gray-200" />
          <div className="h-12 rounded-lg bg-gray-200 mt-1" />
        </div>
        {/* Top banner — full width at the top */}
        <div className="relative w-full shrink-0" style={{ background: bgColor }}>
          <div className="flex items-center justify-between px-2 py-1.5 text-white">
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              {noticeType === "countdown" && countdownTarget ? (
                <>
                  <span className="text-[10px] font-medium whitespace-nowrap">{headline || "Countdown"}</span>
                  {countdown.expired ? (
                    <span className="text-[10px] font-bold whitespace-nowrap">Expired</span>
                  ) : (
                    <div className="flex items-center gap-0.5 text-[10px] font-bold tabular-nums tracking-wider whitespace-nowrap">
                      {countdown.d > 0 && (
                        <span className="inline-flex items-center gap-0.5 rounded-md bg-black/25 px-0.5 py-0.5">
                          <span>{countdown.d}</span>
                          <span className="text-[8px] opacity-80">d</span>
                        </span>
                      )}
                      <span className="inline-flex items-center rounded-md bg-black/25 px-0.5 py-0.5">{pad(countdown.h)}</span>
                      <span className="text-xs opacity-50">:</span>
                      <span className="inline-flex items-center rounded-md bg-black/25 px-0.5 py-0.5">{pad(countdown.m)}</span>
                      <span className="text-xs opacity-50">:</span>
                      <span className="inline-flex items-center rounded-md bg-black/25 px-0.5 py-0.5">{pad(countdown.s)}</span>
                    </div>
                  )}
                </>
              ) : (
                <span className="text-[10px] font-medium truncate">{headline || "Portal Notice"}</span>
              )}
            </div>
            <div className="flex items-center gap-1 shrink-0 ml-1.5">
              {ctaText && (
                <span
                  className="inline-flex items-center rounded-lg px-1.5 py-0.5 text-[9px] font-semibold text-white shadow-sm"
                  style={{ background: buttonColor || adjustColor(bgColor, -30) }}
                >
                  {ctaText}
                </span>
              )}
              <button type="button" className="rounded-full p-0.5 transition-colors hover:bg-white/20">
                <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3" aria-hidden="true">
                  <path d="M18 6 6 18" /><path d="m6 6 12 12" />
                </svg>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full min-h-[300px] relative bg-white rounded-lg overflow-hidden">
      {/* Page background mock */}
      <div className="absolute inset-0 opacity-20 p-6 space-y-4">
        <div className="flex items-center gap-3 pb-2 border-b border-gray-200">
          <div className="h-8 w-8 rounded bg-gray-300" />
          <div className="h-4 w-32 rounded bg-gray-300" />
        </div>
        <div className="h-3 w-full rounded bg-gray-200" />
        <div className="h-3 w-5/6 rounded bg-gray-200" />
        <div className="h-3 w-4/6 rounded bg-gray-200" />
        <div className="h-16 rounded-lg bg-gray-200 mt-2" />
      </div>
      {/* Top banner — sits at the top of the preview, full width */}
      <div className="relative w-full" style={{ background: bgColor }}>
        <div className="relative flex items-center justify-center px-3 py-2 text-white">
          {/* Centered group: headline + countdown */}
          <div className="flex items-center justify-center gap-2 text-center flex-1 min-w-0">
            {noticeType === "countdown" && countdownTarget ? (
              <>
                <span className="text-[11px] font-medium whitespace-nowrap">{headline || "Countdown"}</span>
                {countdown.expired ? (
                  <span className="text-xs font-bold whitespace-nowrap">Expired</span>
                ) : (
                  <div className="flex items-center gap-1 text-xs font-bold tabular-nums tracking-wider whitespace-nowrap">
                    {countdown.d > 0 && (
                      <span className="inline-flex items-center gap-0.5 rounded-md bg-black/25 px-1 py-0.5">
                        <span>{countdown.d}</span>
                        <span className="text-[9px] opacity-80">d</span>
                      </span>
                    )}
                    <span className="inline-flex items-center rounded-md bg-black/25 px-1 py-0.5">{pad(countdown.h)}</span>
                    <span className="text-sm opacity-50 -mx-0.5">:</span>
                    <span className="inline-flex items-center rounded-md bg-black/25 px-1 py-0.5">{pad(countdown.m)}</span>
                    <span className="text-sm opacity-50 -mx-0.5">:</span>
                    <span className="inline-flex items-center rounded-md bg-black/25 px-1 py-0.5">{pad(countdown.s)}</span>
                  </div>
                )}
              </>
            ) : (
              <span className="text-[11px] font-medium truncate">{headline || "Portal Notice"}</span>
            )}
          </div>
          {/* Right side: CTA + dismiss, absolutely positioned */}
          <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
            {ctaText && (
              <span
                className="inline-flex items-center rounded-lg px-2 py-0.5 text-[10px] font-semibold text-white shadow-sm"
                style={{ background: buttonColor || adjustColor(bgColor, -30) }}
              >
                {ctaText}
              </span>
            )}
            <button type="button" className="rounded-full p-0.5 transition-colors hover:bg-white/20">
              <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5" aria-hidden="true">
                <path d="M18 6 6 18" /><path d="m6 6 12 12" />
              </svg>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Pop-Up Preview ────────────────────────────────────────────

function PopUpPreview({
  headline,
  body,
  ctaText,
  bgColor,
  planName,
  planLogo,
  isMobile,
}: {
  headline: string;
  body: string;
  ctaText: string;
  bgColor: string;
  planName?: string;
  planLogo?: string;
  isMobile?: boolean;
}) {
  const { url: resolvedPlanLogo } = useBrandingImageUrl(planLogo);

  // Desktop: full preview column background with popup card centered
  if (!isMobile) {
    return (
      <div className="w-full min-h-[400px] relative flex items-center justify-center bg-black/40 rounded-lg">
        {/* Page background mock */}
        <div className="absolute inset-0 rounded-lg overflow-hidden opacity-20">
          <div className="w-full h-full bg-gray-100 p-6 space-y-3">
            <div className="flex items-center gap-3 pb-2 border-b border-gray-200">
              {resolvedPlanLogo ? (
                <img src={resolvedPlanLogo} alt="" className="h-8 w-8 object-contain rounded" />
              ) : (
                <div className="h-8 w-8 rounded bg-gray-300" />
              )}
              <div className="h-4 w-32 rounded bg-gray-300" />
            </div>
            <div className="h-3 w-full rounded bg-gray-200" />
            <div className="h-3 w-5/6 rounded bg-gray-200" />
            <div className="h-3 w-4/6 rounded bg-gray-200" />
            <div className="h-20 rounded-lg bg-gray-200 mt-2" />
          </div>
        </div>
        {/* Popup card */}
        <div className="relative w-full max-w-[400px] mx-4">
          {/* No coloured frame — the portal draws this card as a plain white sheet
              lifted by its shadow, so the preview must not add an outline the
              participant never sees. */}
          <div className="rounded-2xl bg-white shadow-2xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex-1 min-w-0">
                <h3 className="text-lg font-bold text-gray-900 leading-snug">{headline || "Announcement"}</h3>
              </div>
              <div className="h-6 w-6 shrink-0 rounded-full border-2 border-gray-300 flex items-center justify-center text-gray-400 text-xs">✕</div>
            </div>
            {body ? (
              <p className="text-sm text-gray-600 leading-relaxed">{body}</p>
            ) : (
              <div className="space-y-2">
                <div className="h-3 w-full rounded bg-gray-100" />
                <div className="h-3 w-5/6 rounded bg-gray-100" />
                <div className="h-3 w-4/6 rounded bg-gray-100" />
              </div>
            )}
            <div className="pt-1 flex items-center gap-3">
              {ctaText && (
                <span className="inline-flex items-center rounded-lg px-5 py-2.5 text-sm font-semibold text-white shadow-sm" style={{ background: bgColor }}>
                  {ctaText}
                </span>
              )}
              <span className="text-xs text-gray-400">Dismiss</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Mobile: phone frame with popup overlay
  return (
    <div className={cn("w-full max-w-[420px] relative h-full")}>
      <div className="rounded-xl border bg-gray-100 p-5 space-y-3 opacity-30 h-full">
        <div className="flex items-center gap-3 pb-2 border-b border-gray-200">
          {resolvedPlanLogo ? (
            <img src={resolvedPlanLogo} alt="" className="h-8 w-8 object-contain rounded" />
          ) : (
            <div className="h-8 w-8 rounded bg-gray-300" />
          )}
          <div className="h-4 w-32 rounded bg-gray-300" />
        </div>
        <div className="h-3 w-full rounded bg-gray-200" />
        <div className="h-3 w-5/6 rounded bg-gray-200" />
        <div className="h-3 w-4/6 rounded bg-gray-200" />
        <div className="h-20 rounded-lg bg-gray-200 mt-2" />
      </div>
      <div className="absolute inset-0 flex items-center justify-center p-5">
        <div className="w-full rounded-2xl bg-white shadow-2xl p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex-1 min-w-0">
              <h3 className="text-lg font-bold text-gray-900 leading-snug">{headline || "Announcement"}</h3>
            </div>
            <div className="h-6 w-6 shrink-0 rounded-full border-2 border-gray-300 flex items-center justify-center text-gray-400 text-xs">✕</div>
          </div>
          {body ? (
            <p className="text-sm text-gray-600 leading-relaxed">{body}</p>
          ) : (
            <div className="space-y-2">
              <div className="h-3 w-full rounded bg-gray-100" />
              <div className="h-3 w-5/6 rounded bg-gray-100" />
              <div className="h-3 w-4/6 rounded bg-gray-100" />
            </div>
          )}
          <div className="pt-1 flex items-center gap-3">
            {ctaText && (
              <span className="inline-flex items-center rounded-lg px-5 py-2.5 text-sm font-semibold text-white shadow-sm" style={{ background: bgColor }}>
                {ctaText}
              </span>
            )}
            <span className="text-xs text-gray-400">Dismiss</span>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Helper: resolve bg image src by id ────────────────────────

function getBgImageSrc(bgImageId: string): string {
  const found = NEWS_POST_BG_IMAGES.find((img) => img.id === bgImageId);
  return found?.src ?? "";
}

/**
 * The width the News & Events page actually gives a post card on a desktop:
 * `max-w-7xl` (80rem = 1280px) less the section's `lg:px-8` gutters.
 *
 * The preview draws the card at this width and scales the result into its own
 * column. Capping the card at 520px instead (as it used to) showed a narrower
 * card that wrapped and hyphenated differently from the live page.
 */
const DESKTOP_NEWS_POST_WIDTH = 1216;

// ── News Post Preview ─────────────────────────────────────────

function NewsPostPreview({
  headline,
  body,
  planName,
  ctaText,
  subtitle,
  bgImage,
  postCategory,
  brandColor,
  typographyTheme,
  startDate,
  endDate,
  isMobile,
}: {
  headline: string;
  body: string;
  planName: string;
  ctaText?: string;
  subtitle?: string;
  bgImage?: string;
  postCategory?: string;
  brandColor?: string;
  typographyTheme?: string;
  startDate?: string;
  endDate?: string;
  isMobile?: boolean;
}) {
  const bgSrc = bgImage ? getBgImageSrc(bgImage) : "";
  const hasBg = !!bgSrc;
  /**
   * The plan's brand colour, as the portal paints a post page with it: the
   * "Announcements" heading and the card's fallback gradient.
   */
  const brand = brandColor || "#1F3A60";
  /**
   * The plan's typography theme, scoped exactly as `.portal-root` scopes it —
   * the card's headline reads `--font-headline` and its copy inherits
   * `--font-ui`, so the preview prints the fonts the participant actually gets
   * instead of the dashboard's legacy DM Serif / Red Hat / Manrope defaults.
   */
  const themeStyle = {
    ...getPortalThemeCssVars(typographyTheme),
    fontFamily: "var(--font-ui)",
  } as React.CSSProperties;

  /** Display date: prefer startDate, fall back to today so the date UI is always visible in preview */
  const displayDate = startDate || new Date().toISOString().split("T")[0];

  /**
   * The notice's run, as the portal prints it under the subtitle: "Jan 1, 2026 -
   * Feb 1, 2026" (or just the start when no end is set).
   */
  const dateRangeLabel = (() => {
    const fmt = (value?: string) =>
      value
        ? new Date(value).toLocaleDateString("en-US", {
            year: "numeric",
            month: "short",
            day: "numeric",
          })
        : "";
    return [fmt(startDate), fmt(endDate) ? `- ${fmt(endDate)}` : ""]
      .filter(Boolean)
      .join(" ");
  })();

  // ── Desktop scale ──
  // Draw the card at the portal's real desktop width and shrink it with a
  // transform, rather than squeezing the card's own layout into the column.
  // Transforms do not affect layout, so the wrapper is given the scaled height
  // explicitly; otherwise the card would leave a 380px-tall empty gap.
  const desktopFrameRef = useRef<HTMLDivElement | null>(null);
  const desktopCardRef = useRef<HTMLDivElement | null>(null);
  const [desktopScale, setDesktopScale] = useState(1);
  const [desktopOffset, setDesktopOffset] = useState(0);
  const [desktopCardHeight, setDesktopCardHeight] = useState(0);

  useEffect(() => {
    const frame = desktopFrameRef.current;
    const card = desktopCardRef.current;
    if (!frame || !card) return;

    const measure = () => {
      const frameWidth = frame.clientWidth;
      // A hidden tab (or jsdom) reports 0 — draw 1:1 rather than scale to nothing.
      const targetWidth =
        frameWidth > 0
          ? Math.min(DESKTOP_NEWS_POST_WIDTH, frameWidth)
          : DESKTOP_NEWS_POST_WIDTH;
      setDesktopScale(targetWidth / DESKTOP_NEWS_POST_WIDTH);
      // A widened preview can be wider than the card itself; keep it centred.
      setDesktopOffset(frameWidth > 0 ? (frameWidth - targetWidth) / 2 : 0);
      // `offsetHeight` is measured before the transform, which is exactly what
      // the scaled wrapper's height needs.
      setDesktopCardHeight(card.offsetHeight);
    };

    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    observer.observe(card);
    return () => observer.disconnect();
  }, [
    headline,
    body,
    subtitle,
    ctaText,
    postCategory,
    bgImage,
    startDate,
  ]);

  /**
   * PHONE — the portal's own mobile card, class for class (see NewsPostList).
   *
   * It is not the desktop card at a smaller size: on a phone the copy takes 80% of the
   * card instead of 55%, so the dark run of the gradient reaches further across
   * (`from-30%`, `via-55%`) to keep the text legible; the body steps UP to `text-lg`;
   * the headline drops to `text-lg`; the padding is `p-5`; and the notice's run is
   * printed under the subtitle, which the old mobile preview never showed at all.
   * Re-using the desktop block here drew a shrunken desktop card, not the page a
   * participant actually scrolls on their phone.
   */
  if (isMobile) {
    return (
      // The portal's phone *page*, not a poster. NewsPostList draws the card inside
      // the page's own gutters (`px-4`), beneath its "Announcements" heading, on the
      // page's `bg-gray-50`. Stretched to the phone's edges the card read as a
      // full-bleed banner, so the preview gives it back the page it sits on.
      <div
        className="h-full w-full overflow-y-auto bg-gray-50"
        style={themeStyle}
      >
        <div className="px-4 py-6">
          <h2
            className="mb-6 text-center font-dm-serif text-2xl font-normal leading-tight"
            style={{ color: brand }}
          >
            Announcements
          </h2>
          <div
            className="relative min-h-[380px] rounded-xl overflow-hidden shadow-sm"
            style={hasBg ? {} : { background: `linear-gradient(135deg, ${brand} 0%, #2c4b80 100%)` }}
          >
            {hasBg && (
              <img src={bgSrc} alt="" className="absolute inset-0 w-full h-full object-cover" />
            )}
            {/* Phone gradient — darker further across, because the copy is wider, and
                deeper through the middle so the white copy stays readable over a busy
                photograph. */}
            <div className="absolute inset-0 bg-gradient-to-r from-black/100 from-30% via-black/45 via-55% to-transparent" />

            <div className="relative z-10 flex flex-col h-full p-5 max-w-[80%]">
              {/* Category badge + date */}
              <div className="flex flex-row flex-wrap items-center gap-1.5 mb-2">
                <span className="inline-flex items-center rounded-full border border-white/30 bg-white/20 backdrop-blur-sm px-2 py-0.5 text-[10px] font-semibold text-white self-start">
                  {postCategory || "Retirement"}
                </span>
                <span className="text-[10px] text-white/85 flex items-center gap-1">
                  <Calendar className="h-2.5 w-2.5" />
                  {new Date(displayDate).toLocaleDateString("en-US", {
                    year: "numeric",
                    month: "short",
                    day: "numeric",
                  })}
                </span>
              </div>

              {/* Headline */}
              <h3 className="font-dm-serif text-lg font-bold leading-snug text-white">
                {headline || "News Post Title"}
              </h3>
              <p
                className={cn(
                  "text-xs mt-1 line-clamp-2",
                  subtitle ? "text-white/90" : "text-white/50 italic",
                )}
              >
                {subtitle || "A short description\u2026"}
              </p>

              {/* The notice's run, exactly where the portal prints it on a phone. */}
              {dateRangeLabel && (
                <p className="text-[10px] text-white/75 mt-1.5 flex items-center gap-1">
                  <Calendar className="h-2.5 w-2.5" />
                  {dateRangeLabel}
                </p>
              )}

              {/* Body — a step up to `text-lg` on the portal's phone card. The card
                  grows with the copy and the phone's page scrolls, so the whole body
                  prints: clamping it clipped a 300-character notice at ~70. */}
              {body ? (
                <p className="text-lg text-white/90 leading-relaxed mt-2 flex-1">
                  {body}
                </p>
              ) : (
                <div className="space-y-2 mt-2 flex-1">
                  <div className="h-2 w-full rounded bg-white/20" />
                  <div className="h-2 w-5/6 rounded bg-white/20" />
                  <div className="h-2 w-4/6 rounded bg-white/20" />
                </div>
              )}

              {/* CTA — the portal's frosted-glass button, verbatim (NewsPostList). */}
              <div className="mt-auto pt-3">
                {ctaText && (
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/20 backdrop-blur-sm px-3 py-1.5 text-[11px] font-semibold text-white shadow-sm border border-white/30 cursor-default">
                    {ctaText}
                    <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M5 12h14" /><polyline points="12 5 19 12 12 19" />
                    </svg>
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={desktopFrameRef}
      className="w-full max-w-full overflow-hidden"
      style={themeStyle}
    >
      <div
        className="relative w-full"
        style={{
          height: desktopCardHeight
            ? desktopCardHeight * desktopScale
            : undefined,
        }}
      >
        <div
          ref={desktopCardRef}
          className="absolute top-0 origin-top-left"
          style={{
            left: desktopOffset,
            width: DESKTOP_NEWS_POST_WIDTH,
            transform: `scale(${desktopScale})`,
          }}
        >
          {/* Mirrors NewsPostList's desktop card: same content width, type scale,
              padding and minimum height, so what the advisor previews is what the
              participant sees. */}
          <div
            className="relative rounded-xl overflow-hidden shadow-sm min-h-[380px] sm:min-h-[360px]"
            style={hasBg ? {} : { background: `linear-gradient(135deg, ${brand} 0%, #2c4b80 100%)` }}
          >
            {hasBg && (
              <img src={bgSrc} alt="" className="absolute inset-0 w-full h-full object-cover" />
            )}
            {/* Dark overlay — left-to-right gradient: darker on the left for text,
                transparent on the right for the photograph. */}
            <div className="absolute inset-0 bg-gradient-to-r from-black/100 from-30% via-black/30 via-55% to-transparent sm:from-black/95 sm:via-black/50 sm:to-transparent" />

            <div className="relative z-10 flex flex-col h-full p-5 sm:p-8 max-w-[80%] sm:max-w-[55%]">
              {/* Category badge + date */}
              <div className="flex flex-row flex-wrap items-center gap-1.5 mb-2 sm:mb-3">
                <span className="inline-flex items-center rounded-full border border-white/30 bg-white/20 backdrop-blur-sm px-2 py-0.5 text-[10px] sm:text-[11px] font-semibold text-white self-start">
                  {postCategory || "Retirement"}
                </span>
                <span className="text-[10px] sm:text-xs text-white/60 sm:text-white/70 flex items-center gap-1">
                  <Calendar className="h-2.5 w-2.5 sm:h-3 sm:w-3" />
                  {new Date(displayDate).toLocaleDateString("en-US", {
                    year: "numeric",
                    month: "short",
                    day: "numeric",
                  })}
                </span>
              </div>

              {/* Headline */}
              <h3 className="font-dm-serif text-lg sm:text-xl lg:text-2xl font-bold leading-snug sm:leading-tight text-white">
                {headline || "News Post Title"}
              </h3>

              {/* Subtitle — no font utility: like the portal's card, the copy
                  inherits `--font-ui` from the themed root. */}
              <p className={cn("text-xs sm:text-sm mt-1 sm:mt-1.5", subtitle ? "text-white/80" : "text-white/40 italic")}>
                {subtitle || "A short description\u2026"}
              </p>

              {/* Body */}
              {body ? (
                <p className="text-lg sm:text-sm text-gray-300 sm:text-gray-200 leading-relaxed line-clamp-2 sm:line-clamp-3 mt-2 sm:mt-3 flex-1">
                  {body}
                </p>
              ) : (
                <div className="space-y-2 mt-2 sm:mt-3 flex-1">
                  <div className="h-2 w-full rounded bg-white/20" />
                  <div className="h-2 w-5/6 rounded bg-white/20" />
                  <div className="h-2 w-4/6 rounded bg-white/20" />
                </div>
              )}

              {/* CTA — no colour choice: the portal draws every news-post button as
                  this frosted-glass grey (NewsPostList's own classes). */}
              {ctaText && (
                <div className="mt-auto pt-3 sm:pt-4">
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/20 backdrop-blur-sm px-3 py-1.5 sm:px-4 sm:py-2 text-[11px] sm:text-xs font-semibold text-white shadow-sm border border-white/30 cursor-default">
                    {ctaText}
                    <svg className="h-3 w-3 sm:h-3.5 sm:w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M5 12h14" /><polyline points="12 5 19 12 12 19" />
                    </svg>
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

