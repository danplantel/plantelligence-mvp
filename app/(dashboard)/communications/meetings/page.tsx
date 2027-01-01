"use client";

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { flushSync } from "react-dom";
import useSWR from "swr";
import { useRouter, useSearchParams } from "next/navigation";
import { usePageTitleContext } from "@/hooks/usePageTitleContext";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Calendar as CalendarComponent } from "@/components/ui/calendar";
import {
  Calendar,
  Clock,
  Video,
  MapPin,
  Users,
  ChevronsUpDown,
  RefreshCw,
  Plus,
  CalendarDays,
  Zap,
  Edit,
  Copy,
  FileText,
  FileImage,
  Languages,
  Trash2,
  UserPlus,
  Globe,
  Link,
  Hash,
  CheckCircle,
  Loader2,
  Eye,
  LayoutGrid,
  Share2,
  type LucideIcon,
} from "lucide-react";
import { format, addDays, startOfDay, isBefore } from "date-fns";
import {
  formatScheduleDayKey,
  scheduleDayKeyToDate,
  toScheduleDayKey,
  todayScheduleDayKey,
} from "@/lib/date";
import { toast } from "sonner";
import { AddressSearch } from "@/components/ui/address-search";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  useMeetingStore,
  MEETING_TYPES,
  MeetingType,
  useSaveMeetingDebugStore,
} from "@/lib/meetings";
import { StickyPlanCombobox } from "@/components/plan-selector/sticky-plan-combobox";
import {
  isCustomHubCategory,
  isPlaceholderBenefitName,
} from "@/lib/benefit-custom-name";
import { meetingStatusLabel } from "@/lib/meetings/meeting-status";
import { PlanSearchBar } from "@/components/plan-selector/plan-search-bar";
import {
  getLastPlanId,
  getRecentPlanIds,
  persistPlanSelection,
  resolveStickyPlanId,
} from "@/lib/plan-selector-storage";
import { useNavigateAwayGuard } from "@/hooks/use-navigate-away-guard";
import { NavigateAwayWarningDialog } from "@/components/ui/navigate-away-warning-dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { MeetingDayDrawer, type DayDrawerMeeting } from "@/components/meetings/meeting-day-drawer";
import { MeetingsCalendarView } from "@/components/meetings/meetings-calendar-view";
import { VideosCardSection } from "@/components/pages/client-portal/sections/videos-card-section";
import { resolveRsvpUrl } from "@/lib/meetings/meeting-schedule-shared";
import { notifyPortalMeetingsChanged } from "@/lib/portal-data-events";
import { PlanChangeLoadingDialog } from "@/components/ui/plan-change-loading-dialog";
import { ScaledPreviewFrame } from "@/components/ui/scaled-preview-frame";
import { ShareMeetingDialog } from "@/components/share/share-meeting-dialog";
import MarketingAssetModal from "@/components/pages/marketing/marketing-asset-modal";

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
  platform?: string;
  customPlatform?: string;
  meetingUrl?: string;
  attendees: number;
  status: string;
  meetingLink?: string;
  maxAttendees?: number;
  description?: string;
  address?: string;
  city?: string;
  state?: string;
  zip?: string;
  language?: string;
  benefitsCategory?: string;
  customBenefitsCategory?: string;
}

interface Client {
  id: string;
  companyName: string;
  slug?: string;
  status?: string;
  brandColor?: string;
  secondaryColor?: string;
}

const benefitsChipStyles = {
  current: "bg-[#23919C]/10 text-[#23919C] border-[#23919C]/30",
  other: "bg-gray-50 text-gray-600 border-gray-200 hover:border-[#23919C]/40 hover:text-[#23919C] dark:bg-gray-700 dark:text-muted-foreground dark:border-gray-600 dark:hover:border-[#23919C]/50",
};

interface MeetingFormData {
  meetingType: string;
  customMeetingType: string;
  client: string;
  clientId: string;
  date: string;
  time: string;
  hour: string;
  minute: string;
  ampm: string;
  endTime: string;
  endHour: string;
  endMinute: string;
  endAmpm: string;
  timezone: string;
  duration: string;
  customDuration: string;
  format: string;
  platform: string;
  customPlatform: string;
  meetingUrl: string;
  meetingLink: string;
  maxAttendees: string;
  description: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  language: string;
  benefitsCategory: string;
  customBenefitsCategory: string;
}

const MAX_DESCRIPTION_LENGTH = 180;

const DEFAULT_MEETING_DESCRIPTION =
  "Learn about upcoming plan options, updates, and key dates so you can make informed choices for the year ahead.";

const DEFAULT_MEETING_FORM_DATA: MeetingFormData = {
  meetingType: "Open Enrollment",
  customMeetingType: "",
  client: "",
  clientId: "",
  date: "",
  time: "",
  hour: "",
  minute: "",
  ampm: "",
  endTime: "",
  endHour: "",
  endMinute: "",
  endAmpm: "",
  timezone: "America/New_York",
  duration: "",
  customDuration: "",
  format: "",
  platform: "",
  customPlatform: "",
  meetingUrl: "",
  meetingLink: "",
  maxAttendees: "",
  description: DEFAULT_MEETING_DESCRIPTION,
  address: "",
  city: "",
  state: "",
  zip: "",
  // A meeting is always in a language, so English is the starting choice.
  language: "English",
  benefitsCategory: "",
  customBenefitsCategory: "",
};

/**
 * What a duplicated meeting may change.
 *
 * The post-save prompt asks the advisor to pick the parts they want to edit; the
 * duplicate form then shows ONLY those sections and every other field is carried
 * over from the meeting that was just created. The keys double as the `data-testid`
 * suffix and the field-group switch, so one list drives the copy, the checkboxes
 * and the form.
 */
type DuplicateChangeKey = "dateTime" | "location" | "language" | "topic" | "format";

const DUPLICATE_CHANGE_OPTIONS: ReadonlyArray<{
  key: DuplicateChangeKey;
  label: string;
}> = [
  { key: "dateTime", label: "Date and/or time" },
  // "Location" alone read as the street address, but this choice also covers the
  // meeting link an online meeting is joined through.
  { key: "location", label: "Location / URL" },
  { key: "language", label: "Language" },
  { key: "topic", label: "Meeting topic" },
  { key: "format", label: "Meeting format (Online or In Person)" },
];

/** Nothing chosen yet — every box starts clear, so Continue starts disabled. */
const NO_DUPLICATE_CHANGES: Record<DuplicateChangeKey, boolean> = {
  dateTime: false,
  location: false,
  language: false,
  topic: false,
  format: false,
};

/** Shown when Continue is pressed with no box ticked. */
const DUPLICATE_CHANGE_REQUIRED_MESSAGE =
  "Select at least one change to duplicate this meeting.";

function hasMeaningfulMeetingChanges(formData: MeetingFormData, editingMeetingId: string | null) {
  if (editingMeetingId) return true;
  const keysToCheck: (keyof MeetingFormData)[] = [
    "customMeetingType", "date", "time", "hour", "minute", "ampm",
    "endTime", "endHour", "endMinute", "endAmpm", "duration",
    "customDuration", "format", "platform", "customPlatform", "meetingUrl",
    "meetingLink", "maxAttendees", "address", "city", "state", "zip", "language",
    "benefitsCategory", "customBenefitsCategory",
  ];
  return keysToCheck.some((key) => formData[key] !== DEFAULT_MEETING_FORM_DATA[key]);
}

/**
 * Meeting Type label for read-only summaries. A custom type is stored as the
 * placeholder option ("Custom") plus the name the advisor typed, so a summary
 * should show the name rather than the word "Custom" that selected it.
 */
function getMeetingTypeLabel(formData: Pick<MeetingFormData, "meetingType" | "customMeetingType">): string {
  if (formData.meetingType === "Custom") return formData.customMeetingType.trim() || "Custom";
  return formData.meetingType || "—";
}

/**
 * The meeting formats, as the advisor picks them.
 *
 * The STORED value is still `Virtual` — existing meetings hold it, the API takes
 * it, and every format-dependent rule on this page (platform, link, address) keys
 * off it — but the advisor reads "Online". Only the label changed, so no stored
 * meeting has to be migrated and the portal keeps rendering as it does today.
 */
const FORMATS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "Virtual", label: "Online" },
  { value: "In-Person", label: "In-Person" },
  { value: "Virtual & In-Person", label: "Online & In-Person" },
];

/** A stored format value, as this page names it. */
const formatLabel = (value?: string): string => {
  if (!value) return "";
  if (value === "Virtual") return "Online";
  if (value === "Virtual & In-Person") return "Online & In-Person";
  return value;
};

const PLATFORMS = [
  { value: "Zoom", label: "Zoom" },
  { value: "Teams", label: "Teams" },
  { value: "Google Meet", label: "Google Meet" },
  { value: "Other", label: "Other" },
];

/** The languages a meeting can be delivered in. Exactly one is chosen. */
const LANGUAGE_OPTIONS = ["English", "Spanish"] as const;

const TIME_OPTIONS = Array.from({ length: 96 }, (_, i) => {
  const minutes = i * 15;
  const h24 = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  const ampm = h24 >= 12 ? "pm" : "am";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const value = `${h24.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}`;
  const label = `${h12}:${m.toString().padStart(2, "0")}${ampm}`;
  return { value, label };
});

/** Pixel height of one time row (py-1.5 + text-sm line-height) and how many rows show. */
const TIME_ROW_HEIGHT = 32;
const TIME_VISIBLE_ROWS = 5;

const parseLocalDate = (dateStr: string): Date => {
  if (dateStr.match(/^\d{4}-\d{2}-\d{2}$/)) {
    const [year, month, day] = dateStr.split("-").map(Number);
    return new Date(year, month - 1, day);
  }
  return new Date(dateStr);
};

const getTimezoneAbbr = (timezone: string) => {
  const tzMap: Record<string, string> = {
    "America/New_York": "ET", "America/Chicago": "CT", "America/Denver": "MT",
    "America/Los_Angeles": "PT", "America/Anchorage": "AT", "Pacific/Honolulu": "HT",
    "Europe/London": "GMT", "Europe/Paris": "CET", "Europe/Berlin": "CET",
    "Europe/Rome": "CET", "Europe/Madrid": "CET", "Europe/Amsterdam": "CET",
    "Europe/Zurich": "CET", "Europe/Vienna": "CET", "Europe/Stockholm": "CET",
    "Europe/Oslo": "CET", "Europe/Copenhagen": "CET", "Europe/Helsinki": "EET",
    "Europe/Warsaw": "CET", "Europe/Prague": "CET", "Europe/Budapest": "CET",
    "Europe/Athens": "EET", "Europe/Istanbul": "TRT", "Europe/Moscow": "MSK",
    "Asia/Tokyo": "JST", "Asia/Shanghai": "CST", "Asia/Hong_Kong": "HKT",
    "Asia/Singapore": "SGT", "Asia/Seoul": "KST", "Asia/Taipei": "CST",
    "Asia/Bangkok": "ICT", "Asia/Jakarta": "WIB", "Asia/Manila": "PHT",
    "Asia/Kolkata": "IST", "Asia/Dubai": "GST", "Asia/Tehran": "IRST",
    "Asia/Karachi": "PKT", "Asia/Dhaka": "BST", "Asia/Kathmandu": "NPT",
    "Asia/Colombo": "SLST", "Asia/Riyadh": "AST", "Asia/Jerusalem": "IST",
    "Australia/Sydney": "AEST", "Australia/Melbourne": "AEST", "Australia/Brisbane": "AEST",
    "Australia/Perth": "AWST", "Australia/Adelaide": "ACST", "Pacific/Auckland": "NZST",
    "Pacific/Fiji": "FJT", "America/Toronto": "ET", "America/Vancouver": "PT",
    "America/Mexico_City": "CST", "America/Sao_Paulo": "BRT", "America/Buenos_Aires": "ART",
    "America/Lima": "PET", "America/Bogota": "COT", "America/Santiago": "CLT",
    "America/Caracas": "VET", "Africa/Cairo": "EET", "Africa/Johannesburg": "SAST",
    "Africa/Lagos": "WAT", "Africa/Nairobi": "EAT", "Africa/Casablanca": "WET",
    "Africa/Tunis": "CET", "Africa/Algiers": "CET",
  };
  return tzMap[timezone] || timezone.split("/")[1] || timezone;
};

const formatTime12h = (time24: string): string => {
  if (!time24) return "";
  const [hour24, minute] = time24.split(":").map(Number);
  if (isNaN(hour24) || isNaN(minute)) return time24;
  const ampm = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 === 0 ? 12 : hour24 > 12 ? hour24 - 12 : hour24;
  return `${hour12}:${minute.toString().padStart(2, "0")} ${ampm}`;
};

/** Compact time label like Google Calendar ("1:00am", "1:15pm"). */
const formatTimeAbbrev = (time24: string): string => {
  const [h, m] = time24.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return "";
  const ampm = h >= 12 ? "pm" : "am";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m.toString().padStart(2, "0")}${ampm}`;
};

/** Format a duration in minutes like Google Calendar ("2 hours", "1.5 hours"). */
const formatMeetingDuration = (minutes: number): string => {
  if (minutes <= 0) return "";
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hours === 0) return `${mins} ${mins === 1 ? "minute" : "minutes"}`;
  if (mins === 0) return `${hours} ${hours === 1 ? "hour" : "hours"}`;
  if (mins === 30) return `${hours}.5 hours`;
  return `${hours} ${hours === 1 ? "hour" : "hours"} ${mins} ${mins === 1 ? "minute" : "minutes"}`;
};

/** Minutes between two "HH:MM" times on the same day; 0 when invalid or end <= start. */
const minutesBetweenTimes = (start: string, end: string): number => {
  if (!start || !end) return 0;
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  if ([sh, sm, eh, em].some((n) => Number.isNaN(n))) return 0;
  const startMin = sh * 60 + sm;
  const endMin = eh * 60 + em;
  return endMin > startMin ? endMin - startMin : 0;
};

/** Parse a human-readable duration ("2 hours", "1.5 hours", "30 minutes") into minutes. */
const parseDurationToMinutes = (duration: string): number => {
  if (!duration) return 0;
  const trimmed = duration.trim().toLowerCase();
  let total = 0;
  const hourMatch = trimmed.match(/(\d+(?:\.\d+)?)\s*hours?/);
  if (hourMatch) total += Math.round(parseFloat(hourMatch[1]) * 60);
  const minuteMatch = trimmed.match(/(\d+)\s*minutes?/);
  if (minuteMatch) total += parseInt(minuteMatch[1], 10);
  return total;
};

/** Add minutes to a "HH:MM" time, wrapping within a 24-hour day. */
const addMinutesToTime = (time24: string, minutes: number): string => {
  const [h, m] = time24.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return "";
  const total = (h * 60 + m + minutes) % (24 * 60);
  const nh = Math.floor(total / 60);
  const nm = total % 60;
  return `${nh.toString().padStart(2, "0")}:${nm.toString().padStart(2, "0")}`;
};

/** Split a "HH:MM" time into 12-hour picker fields. */
const timeToFields = (time24: string): { hour: string; minute: string; ampm: string } => {
  const [h, m] = time24.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return { hour: "", minute: "", ampm: "" };
  const ampm = h >= 12 ? "PM" : "AM";
  const hour12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return { hour: hour12.toString(), minute: m.toString().padStart(2, "0"), ampm };
};

/** Derive end-time fields and a normalized duration from start time + duration. */
const deriveEndTimeFields = (time24: string, durationText: string) => {
  const minutes = parseDurationToMinutes(durationText);
  if (!time24 || minutes <= 0) {
    return { endTime: "", endHour: "", endMinute: "", endAmpm: "", duration: durationText };
  }
  const endTime = addMinutesToTime(time24, minutes);
  const fields = timeToFields(endTime);
  return { endTime, endHour: fields.hour, endMinute: fields.minute, endAmpm: fields.ampm, duration: formatMeetingDuration(minutes) };
};

/** Parse a user-typed time into "HH:MM" (24h) or null.
 *  Accepts "1:30pm", "1:30 pm", "1:30p", "13:30", "1330", "130pm", "2pm", "2 pm", "1:30". */
const parseTimeInput = (text: string): string | null => {
  const raw = text.trim().toLowerCase();
  if (!raw) return null;
  let ampm: "am" | "pm" | null = null;
  let body = raw;
  const ampmMatch = raw.match(/([ap])\.?m?\.?\s*$/);
  if (ampmMatch) {
    ampm = ampmMatch[1] === "a" ? "am" : "pm";
    body = raw.slice(0, ampmMatch.index).replace(/\s+$/, "").trim();
  }
  // "H:mm" — with am/pm treated as 12-hour, without as 24-hour.
  const colon = body.match(/^(\d{1,2}):(\d{1,2})$/);
  if (colon) {
    let hour = parseInt(colon[1], 10);
    const minute = parseInt(colon[2], 10);
    if (minute > 59) return null;
    if (ampm) {
      if (hour < 1 || hour > 12) return null;
      hour = ampm === "pm" ? (hour === 12 ? 12 : hour + 12) : hour === 12 ? 0 : hour;
    } else if (hour > 23) {
      return null;
    }
    return `${hour.toString().padStart(2, "0")}:${minute.toString().padStart(2, "0")}`;
  }
  // Military "Hmm" (3-4 digits): 1330, 900, or "130pm".
  const military = body.match(/^(\d{3,4})$/);
  if (military) {
    const digits = military[1];
    let hour = parseInt(digits.slice(0, -2), 10);
    const minute = parseInt(digits.slice(-2), 10);
    if (minute > 59) return null;
    if (ampm) {
      if (hour < 1 || hour > 12) return null;
      hour = ampm === "pm" ? (hour === 12 ? 12 : hour + 12) : hour === 12 ? 0 : hour;
    } else if (hour > 23) {
      return null;
    }
    return `${hour.toString().padStart(2, "0")}:${minute.toString().padStart(2, "0")}`;
  }
  // "H" + am/pm: 2pm, 12am
  const hourOnly = body.match(/^(\d{1,2})$/);
  if (hourOnly && ampm) {
    let hour = parseInt(hourOnly[1], 10);
    if (hour < 1 || hour > 12) return null;
    hour = ampm === "pm" ? (hour === 12 ? 12 : hour + 12) : hour === 12 ? 0 : hour;
    return `${hour.toString().padStart(2, "0")}:00`;
  }
  return null;
};

/** Index (within `options`) of the option closest to a "HH:MM" value; -1 if no value. */
const indexOfClosestInList = (value: string, options: typeof TIME_OPTIONS): number => {
  if (!value) return -1;
  const [h, m] = value.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return -1;
  const target = h * 60 + m;
  let best = -1;
  let bestDiff = Infinity;
  options.forEach((opt, i) => {
    const [oh, om] = opt.value.split(":").map(Number);
    const diff = Math.abs((oh * 60 + om) - target);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = i;
    }
  });
  return best;
};

/** Ensure a URL has a scheme so it opens as an absolute link (e.g. "google.com" → "https://google.com"). */
const normalizeUrl = (url?: string): string => {
  const trimmed = (url || "").trim();
  if (!trimmed) return "";
  return /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) ? trimmed : `https://${trimmed}`;
};

const TIMEZONE_OPTIONS = [
  { value: "America/New_York", label: "Eastern Time (ET)" },
  { value: "America/Chicago", label: "Central Time (CT)" },
  { value: "America/Denver", label: "Mountain Time (MT)" },
  { value: "America/Los_Angeles", label: "Pacific Time (PT)" },
  { value: "America/Anchorage", label: "Alaska Time (AT)" },
  { value: "Pacific/Honolulu", label: "Hawaii Time (HT)" },
];

const formatIcons = { Virtual: Video, "In-Person": MapPin, "Virtual & In-Person": Link };

const statusColors: Record<string, string> = {
  Upcoming: "bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-200 border-blue-200 dark:border-blue-700/50",
  Past: "bg-gray-100 dark:bg-gray-800/50 text-gray-700 dark:text-gray-100 border-gray-200 dark:border-gray-700/50",
  Draft: "bg-amber-100 dark:bg-amber-900/30 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-700/50",
};


interface MeetingSaveType { id?: string; label: string; value: string; description?: string; }
type SortColumn = "meeting" | "client" | "date" | "status";
type SortDirection = "asc" | "desc";
const jsonFetcher = (url: string) => fetch(url).then((r) => r.json());

const SORT_OPTIONS: { value: string; label: string; column: SortColumn; direction: SortDirection }[] = [
  { value: "date-desc", label: "Furthest Date", column: "date", direction: "desc" },
  { value: "date-asc", label: "Closest Date", column: "date", direction: "asc" },
];

/**
 * Width `VideosCardSection` is designed for (its `max-w-7xl` container). The
 * Preview tab lays the section out at this width and scales it down, so its
 * cards keep the proportions they have in the portal instead of being squeezed
 * by the narrower dashboard column.
 */
const PORTAL_PREVIEW_WIDTH = 1280;



/**
 * Where an In-Person (or Online & In-Person) meeting is, as ONE line.
 *
 * A meeting's place is four columns and only the street is required: the dialog asks
 * for the address, and the city / state / zip ride along from the address autocomplete
 * when the advisor picks a suggestion. A location typed by hand — or saved before the
 * autocomplete filled them — therefore has an `address` with an empty `city` and
 * `state`, and rendering `${city}, ${state}` unconditionally printed a bare ", " on
 * the card with the street nowhere in sight.
 *
 * Composed from whatever exists instead: the city/state pair first (it is the shorter,
 * more readable line, and what the card has always shown), then the street address,
 * and an empty string when the meeting has no place at all — which is what the card
 * reads as "TBA".
 */
function meetingLocationLine(
  meeting: Pick<Meeting, "address" | "city" | "state">,
): string {
  const region = [meeting.city, meeting.state]
    .map((part) => (part ?? "").trim())
    .filter(Boolean)
    .join(", ");
  if (region) return region;
  return (meeting.address ?? "").trim();
}

/** The card's Location value: the composed line, or "TBA" when there is none. */
function MeetingLocationLine({ meeting }: { meeting: Meeting }) {
  const location = meetingLocationLine(meeting);
  return location ? (
    <p className="truncate" title={location}>
      {location}
    </p>
  ) : (
    <p className="font-normal text-muted-foreground">TBA</p>
  );
}

/**
 * One labelled fact on a meeting card.
 *
 * The Date / Duration / Attendees / Location block used to be four hand-indented
 * stacks (`pl-[18px]`), which drifted out of alignment the moment a label
 * wrapped. This puts the glyph, the label and the value on one flex column, so
 * every cell lines up and the value sits on a single base size.
 */
function MeetingFact({
  icon: Icon,
  label,
  children,
}: {
  icon: LucideIcon;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-start gap-2">
      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent-blue/70" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
          {label}
        </p>
        <div className="mt-0.5 space-y-0.5 text-xs font-semibold leading-snug text-foreground">
          {children}
        </div>
      </div>
    </div>
  );
}

function RecentPlanLabels({ plans, onSelect }: { plans: Client[]; onSelect: (planId: string) => void }) {
  const recentIds = getRecentPlanIds();
  const recentPlanObjects = useMemo(() => { const planMap = new Map(plans.map((p) => [p.id, p])); const result: Client[] = []; const seen = new Set<string>(); for (const id of recentIds) { const p = planMap.get(id); if (p && !seen.has(id)) { result.push(p); seen.add(id); } } return result; }, [recentIds, plans]);
  if (recentPlanObjects.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 pt-2">
      <Clock className="h-3 w-3 text-muted-foreground shrink-0" />
      {recentPlanObjects.slice(0, 5).map((plan) => (
        <button key={plan.id} type="button" onClick={() => { persistPlanSelection("communications", plan.id); onSelect(plan.id); }} className="inline-flex items-center rounded-md border border-accent-blue/30 bg-accent-blue/5 px-2 py-0.5 text-xs font-medium text-accent-blue hover:bg-accent-blue/10 hover:border-accent-blue/50 transition-colors">{plan.companyName}</button>
      ))}
    </div>
  );
}

export default function MeetingsPage() {
  const router = useRouter();
  const { setTitle, setSubtitle } = usePageTitleContext();
  useEffect(() => { setTitle("Meetings"); }, [setTitle]);
  const [formData, setFormData] = useState<MeetingFormData>({ ...DEFAULT_MEETING_FORM_DATA });
  const searchParams = useSearchParams();
  const [typeFilter, setTypeFilter] = useState("all");
  // The Status filter has no "all" choice; upcoming meetings are the default view.
  const [statusFilter, setStatusFilter] = useState("Upcoming");
  const [benefitsCategoryFilter, setBenefitsCategoryFilter] = useState("all");
  const [clientFilter, setClientFilter] = useState("all");
  const [sortColumn, setSortColumn] = useState<SortColumn>("date");
  const [sortDirection, setSortDirection] = useState<SortDirection>("asc");
  const [viewMode, setViewMode] = useState<"cards" | "calendar" | "preview">("cards");
  const [isLoading, setIsLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const meetingFormRef = useRef<HTMLFormElement | null>(null);
  const isSubmittingRef = useRef(false);
  const { data: clientsData, isLoading: isLoadingClients } = useSWR("/api/clients", jsonFetcher, { keepPreviousData: true, dedupingInterval: 60_000, revalidateOnFocus: false });
  const clients: Client[] = useMemo(() => (clientsData?.data ?? []).filter((c: Client) => c.status !== "Archived"), [clientsData]);
  // Status is a UI grouping (Upcoming / Past / Draft) over stored statuses, and
  // the API only matches stored values — so fetch once and filter in the list.
  // Passing `status=Past` to the API matched nothing, which emptied the data and
  // hid the filter row that would let the advisor switch back.
  const meetingsKey = "/api/meetings";
  const { data: meetingsData, isLoading: meetingsLoading, mutate: refreshMeetings } = useSWR(meetingsKey, jsonFetcher, { keepPreviousData: true, dedupingInterval: 60_000, revalidateOnFocus: false });
  const meetings: Meeting[] = meetingsData?.data ?? [];
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [tempDate, setTempDate] = useState("");
  const [timePickerOpen, setTimePickerOpen] = useState(false);
  const [endTimePickerOpen, setEndTimePickerOpen] = useState(false);
  const [startTimeText, setStartTimeText] = useState("");
  const [endTimeText, setEndTimeText] = useState("");
  const [errors, setErrors] = useState<Record<string, boolean>>({});
  const [editingMeetingId, setEditingMeetingId] = useState<string | null>(null);
  const [openDeleteModel, setOpenDeleteModel] = useState<boolean>(false);
  const [typeId, setTypeId] = useState<string>("");
  const [valueCustomName, setValueCustomName] = useState<string>();
  const [savedMeetingForm, setSavedMeetingForm] = useState<MeetingType>({ value: "", label: "", description: "" });
  const [meetingModalOpen, setMeetingModalOpen] = useState(false);
  const [deletingMeetingId, setDeletingMeetingId] = useState<string | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [meetingToDelete, setMeetingToDelete] = useState<{ id: string; title: string } | null>(null);
  const [postSaveDialogOpen, setPostSaveDialogOpen] = useState(false);
  /** Meeting whose "Share Meeting & Resources" dialog is open, if any. */
  const [shareMeetingId, setShareMeetingId] = useState<string | null>(null);
  /** True while the Create Flyer modal (the Marketing page's workflow) is open. */
  const [flyerModalOpen, setFlyerModalOpen] = useState(false);
  /** Meeting whose card's Flyer button opened the modal, if any. */
  const [flyerMeeting, setFlyerMeeting] = useState<Meeting | null>(null);
  /** Existing flyer being previewed from the modal's chooser, if any. */
  const [flyerPreviewAsset, setFlyerPreviewAsset] = useState<any>(null);
  /** Existing flyer being edited from the modal's chooser, if any. */
  const [flyerEditingAsset, setFlyerEditingAsset] = useState<any>(null);
  /** Id of the meeting just created, so the success dialog can offer Share. */
  const [createdMeetingId, setCreatedMeetingId] = useState<string | null>(null);
  /**
   * The post-save dialog walks three steps: the meeting was created → pick what
   * the duplicate may change → fill in those changes. "created" and "choose" are
   * the same modal body width; the last step is the duplicate form.
   */
  const [postSaveView, setPostSaveView] = useState<"created" | "choose" | "duplicate">("created");
  /** Which parts of the duplicated meeting the advisor chose to change. */
  const [duplicateChanges, setDuplicateChanges] = useState<Record<DuplicateChangeKey, boolean>>(NO_DUPLICATE_CHANGES);
  /** Set only when Continue is pressed with nothing ticked. */
  const [duplicateChangeError, setDuplicateChangeError] = useState(false);
  /** The plan the duplicate is for, named in the prompt. */
  const duplicateCompanyName = formData.client?.trim() || "this plan";
  /** At least one part of the duplicate chosen? Continue depends on it. */
  const hasDuplicateChange = DUPLICATE_CHANGE_OPTIONS.some(
    (option) => duplicateChanges[option.key],
  );
  /** Snapshot of the just-created meeting so the duplicate form inherits all fields
   *  (meetingType, duration, format, etc.) that the duplicate page doesn't re-collect. */
  const createdMeetingData = useRef<MeetingFormData | null>(null);
  const [selectedPlan, setSelectedPlan] = useState<string>("");
  /**
   * The selected plan's Benefit rows.
   *
   * The Custom hub's row carries the name the advisor gave that benefit
   * (`Benefit.title`, see lib/benefit-custom-name), which is what the Custom
   * Benefit checkbox must read — the hub's storage label says nothing.
   */
  const { data: planBenefitsData } = useSWR(
    selectedPlan ? `/api/clients/${selectedPlan}/benefits` : null,
    jsonFetcher,
    { revalidateOnFocus: false },
  );
  const customBenefitName = useMemo(() => {
    const rows: any[] = Array.isArray(planBenefitsData?.benefits)
      ? planBenefitsData.benefits
      : [];
    const custom = rows.find(
      (row) =>
        isCustomHubCategory(row?.category) &&
        !isPlaceholderBenefitName(row?.title),
    );
    return typeof custom?.title === "string" ? custom.title.trim() : "";
  }, [planBenefitsData]);
  /**
   * Flyers already made for the selected plan — the card's Flyer button shows
   * how many exist for that meeting before the advisor starts another one.
   */
  const { data: marketingFlyersData, mutate: refreshMarketingFlyers } = useSWR(
    selectedPlan ? `/api/marketing/assets?clientId=${selectedPlan}&type=flyer` : null,
    jsonFetcher,
    { revalidateOnFocus: false },
  );
  const flyerCountByMeetingId = useMemo(() => {
    const counts: Record<string, number> = {};
    const rows: any[] = Array.isArray(marketingFlyersData?.data)
      ? marketingFlyersData.data
      : [];
    for (const asset of rows) {
      if (asset?.type && asset.type !== "flyer") continue;
      const ids = asset?.data?.meetingIds;
      if (!Array.isArray(ids)) continue;
      for (const id of new Set(ids)) {
        if (typeof id === "string" && id) counts[id] = (counts[id] || 0) + 1;
      }
    }
    return counts;
  }, [marketingFlyersData]);
  // Loading dialog shown while the newly selected plan's data is loading.
  const [isPlanLoading, setIsPlanLoading] = useState(false);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [dayDrawerOpen, setDayDrawerOpen] = useState(false);
  const hasClients = clients.length > 0;
  const fetchCustomMeetings = useMeetingStore((state) => state.fetchCustomMeetings);
  const customMeetings = useMeetingStore((state) => state.customMeetings);
  const debugSavedMeetings = useSaveMeetingDebugStore((state) => state.savedMeetings);
  const saveDebugMeeting = useSaveMeetingDebugStore((state) => state.saveCustomMeeting);
  const rebaseCustomMeeting = useSaveMeetingDebugStore((state) => state.rebaseCustomMeeting);
  const deleteCustomMeeting = useMeetingStore((state) => state.deleteCustomMeeting);
  const [allMeetingTypes, setAllMeetingTypes] = useState<MeetingType[]>([]);
  const hasUnsavedChanges = hasMeaningfulMeetingChanges(formData, editingMeetingId);
  const hasUnsavedChangesRef = useRef(hasUnsavedChanges);
  useEffect(() => { hasUnsavedChangesRef.current = hasUnsavedChanges; }, [hasUnsavedChanges]);
  useEffect(() => { isSubmittingRef.current = isSubmitting; }, [isSubmitting]);
  const leaveGuard = useNavigateAwayGuard({ enabled: true, hasUnsavedChanges, onSaveAndExit: async () => {
    if (!hasUnsavedChangesRef.current) return;
    const form = meetingFormRef.current;
    if (!form) throw new Error("Could not find meeting form to save.");
    form.requestSubmit();
    const wait = (ms: number) => new Promise<void>((resolve) => { window.setTimeout(resolve, ms); });
    const start = Date.now();
    while (isSubmittingRef.current && Date.now() - start < 15000) { await wait(150); }
    await wait(100);
    if (hasUnsavedChangesRef.current) throw new Error("Could not save meeting changes. Please resolve validation errors and try again.");
  }});
  useEffect(() => { fetchCustomMeetings(); }, [fetchCustomMeetings]);
  useEffect(() => { setAllMeetingTypes([...customMeetings]); }, [customMeetings, debugSavedMeetings]);
  useEffect(() => {
    const clientParam = searchParams.get("client");
    const idFromUrl = searchParams.get("planId")?.trim() || searchParams.get("clientId")?.trim() || null;
    const statusParam = searchParams.get("status");
    // "all" is a retired choice; a bookmarked link falls back to the new default.
    if (statusParam) setStatusFilter(statusParam === "all" ? "Upcoming" : statusParam);
    if (clientParam) {
      setClientFilter(clientParam);
      if (clientParam && formData.client !== clientParam) {
        const found = clients.find((c) => c.companyName.toLowerCase() === clientParam.toLowerCase());
        setFormData((prev) => ({ ...prev, client: found?.companyName ?? clientParam, clientId: found?.id ?? "" }));
        if (found) {
          setSelectedPlan(found.id);
          persistPlanSelection("communications", found.id);
        }
      }
    } else if (idFromUrl && clients.length > 0) {
      const client = clients.find((c) => c.id === idFromUrl);
      if (client && formData.clientId !== client.id) {
        setFormData((prev) => ({ ...prev, client: client.companyName, clientId: client.id }));
        setClientFilter(client.companyName);
        setSelectedPlan(client.id);
        persistPlanSelection("communications", client.id);
      }
    }
  }, [searchParams, clients]);
  const meetingsStickyInit = useRef(false);
  /** One-shot toast for the mailbox OAuth return (?mailbox=google / ?mailbox_error=…). */
  const mailboxToastHandled = useRef(false);
  useEffect(() => {
    if (mailboxToastHandled.current) return;
    const connected = searchParams.get("mailbox");
    const error = searchParams.get("mailbox_error");
    if (!connected && !error) return;
    mailboxToastHandled.current = true;
    if (connected) {
      toast.success(
        `${connected === "google" ? "Gmail" : "Outlook"} connected`,
      );
    }
    if (error) {
      toast.error(`Mailbox connection failed: ${error.replace(/_/g, " ")}`);
    }
  }, [searchParams]);
  useEffect(() => {
    if (clients.length === 0 || meetingsStickyInit.current) return;
    const idFromUrl = searchParams.get("planId")?.trim() || searchParams.get("clientId")?.trim();
    const companyFromUrl = searchParams.get("client");
    if (idFromUrl || companyFromUrl) { meetingsStickyInit.current = true; return; }
    if (!getLastPlanId("communications")) return;
    const resolved = resolveStickyPlanId(clients, "communications", null);
    if (!resolved) return;
    const c = clients.find((x) => x.id === resolved);
    if (!c) return;
    meetingsStickyInit.current = true;
    setSelectedPlan(resolved);
    setFormData((prev) => { if (prev.clientId) return prev; return { ...prev, clientId: resolved, client: c.companyName }; });
    setClientFilter(c.companyName);
  }, [clients, searchParams]);
  const updateURL = useCallback(() => {
    const params = new URLSearchParams();
    if (statusFilter !== "all") params.set("status", statusFilter);
    if (clientFilter !== "all") params.set("client", clientFilter);
    if (formData.clientId) params.set("planId", formData.clientId);
    const newURL = params.toString() ? `/communications/meetings?${params.toString()}` : "/communications/meetings";
    router.replace(newURL);
  }, [statusFilter, clientFilter, formData.clientId, router]);
  useEffect(() => { updateURL(); }, [updateURL]);

  // Show the selected plan's company name in the page header (next to the
  // "Meetings" title) instead of inside the plan search bar.
  useEffect(() => {
    const c = clients.find((x) => x.id === selectedPlan);
    setSubtitle(c?.companyName ?? "");
  }, [clients, selectedPlan, setSubtitle]);

  // Awaited so callers can rely on fresh data landing before the modal closes —
  // a date change can move a meeting to a different calendar day.
  const fetchMeetings = useCallback(async () => { await refreshMeetings(); }, [refreshMeetings]);
  const handlePlanClientChange = (clientId: string) => {
    const c = clients.find((x) => x.id === clientId);
    setFormData((prev) => ({ ...prev, clientId, client: c?.companyName || "" }));
    if (c) setClientFilter(c.companyName);
    if (errors.client) setErrors((prev) => ({ ...prev, client: false }));
    if (clientId) persistPlanSelection("communications", clientId);
    const params = new URLSearchParams(window.location.search);
    params.set("planId", clientId);
    router.replace(`/communications/meetings?${params.toString()}`);
  };
  const handlePlanChange = (clientId: string) => {
    // No-op when the same plan is already selected.
    if (clientId === selectedPlan) return;
    setSelectedPlan(clientId);
    handlePlanClientChange(clientId);
    // Show the loading dialog while the new plan's data loads.
    setIsPlanLoading(true);
  };

  // Close the plan loading dialog once meetings are loaded. A minimum display
  // time prevents an instant flash, and a cap guarantees it can never get stuck.
  useEffect(() => {
    if (!isPlanLoading) return;
    const cap = window.setTimeout(() => setIsPlanLoading(false), 6000);
    return () => window.clearTimeout(cap);
  }, [isPlanLoading]);
  useEffect(() => {
    if (!isPlanLoading) return;
    const check = window.setTimeout(() => {
      if (meetingsData !== undefined && !meetingsLoading) {
        setIsPlanLoading(false);
      }
    }, 350);
    return () => window.clearTimeout(check);
  }, [isPlanLoading, meetingsData, meetingsLoading]);
  const handleInputChange = (field: keyof MeetingFormData, value: string) => {
    setFormData((prev) => { const newData = { ...prev, [field]: value };
      if (field === "meetingType") {
        setErrors((prev) => ({ ...prev, customMeetingType: false }));
        const selectedType = allMeetingTypes.find((type) => type.value === value);
        if (selectedType) { newData.description = value === "Custom" ? "" : selectedType.description; }
      }
      return newData;
    });
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: false }));
    if (field === "meetingUrl" || field === "meetingLink") setErrors((prev) => ({ ...prev, meetingLink: false }));
    if (field === "format") setErrors((prev) => ({ ...prev, platform: false, address: false }));
    if (field === "duration") setErrors((prev) => ({ ...prev, customDuration: false }));
  };
  /**
   * Max Attendees is optional, but when a number IS entered the smallest it can
   * be is 1 — zero or a negative is not a capacity. A number input lets both in
   * through the spinner and the keyboard, so the value is clamped here; an empty
   * field stays empty (it means "no limit").
   */
  const handleMaxAttendeesChange = (raw: string) => {
    if (raw === "") {
      handleInputChange("maxAttendees", "");
      return;
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return;
    handleInputChange("maxAttendees", String(Math.max(1, Math.trunc(parsed))));
  };

  /**
   * The Benefits Category checkboxes.
   *
   * The four hubs the select used to offer, plus "All Benefits" for a session
   * that covers every hub, plus the plan's OWN Custom benefit when it has one —
   * labelled with the name the advisor gave it, never a generic "Custom
   * Benefit". That option is stored the way the rest of the app reads a custom
   * category (`benefitsCategory: "Other"` + `customBenefitsCategory: <name>`).
   *
   * The generic "Other" checkbox opens a name field of its own (see the dialog),
   * which writes the same `customBenefitsCategory` — so when a meeting names its
   * Custom benefit, that option is the one shown; a name typed for "Other" never
   * grows an extra option.
   */
  const benefitsCategoryOptions = useMemo(() => {
    const options: {
      key: string;
      label: string;
      category: string;
      customName?: string;
    }[] = [
      { key: "all", label: "All Benefits", category: "All Benefits" },
      { key: "retirement", label: "Retirement", category: "Retirement" },
      { key: "group-health", label: "Group Health", category: "Group Health" },
      { key: "group-life", label: "Group Life", category: "Group Life" },
    ];
    // The plan's own Custom benefit, under the name the advisor gave it.
    const customLabel = customBenefitName.trim();
    if (customLabel) {
      options.push({
        key: "custom-benefit",
        label: customLabel,
        category: "Other",
        customName: customLabel,
      });
    }
    // "Other" is the catch-all, so it sits LAST — after the plan's own Custom
    // benefit — and its name field appears beneath the row.
    options.push({ key: "other", label: "Other", category: "Other" });
    return options;
  }, [customBenefitName]);

  /**
   * Is this category option the ticked one?
   *
   * "Other" and the plan's Custom benefit share the stored
   * `benefitsCategory: "Other"`, so the custom name tells them apart: a name
   * equal to the plan's Custom benefit is that option; anything else — a blank
   * or a name typed for "Other" — is the generic "Other".
   */
  const isBenefitsCategoryChecked = (category: string, customName?: string) => {
    if (formData.benefitsCategory !== category) return false;
    if (category !== "Other") return true;
    const custom = formData.customBenefitsCategory.trim();
    if (customName) return custom === customName;
    const planCustom = customBenefitName.trim();
    return !planCustom || custom !== planCustom;
  };

  const toggleBenefitsCategory = (category: string, customName?: string) => {
    // One category at a time: ticking another takes over. Ticking the chosen one
    // again clears it, because the category is optional.
    if (isBenefitsCategoryChecked(category, customName)) {
      handleInputChange("benefitsCategory", "");
      handleInputChange("customBenefitsCategory", "");
      return;
    }
    handleInputChange("benefitsCategory", category);
    handleInputChange("customBenefitsCategory", customName || "");
  };
  const handleTimeChange = useCallback((field: "hour" | "minute" | "ampm", value: string) => {
    flushSync(() => {
      setFormData((prev) => { const newData = { ...prev, [field]: value };
        if (newData.hour && newData.minute && newData.ampm) {
          const hour24 = newData.ampm === "AM" ? (newData.hour === "12" ? "00" : newData.hour.padStart(2, "0")) : newData.hour === "12" ? "12" : (parseInt(newData.hour) + 12).toString();
          newData.time = `${hour24}:${newData.minute.padStart(2, "0")}`;
        }
        return newData;
      });
      if (errors.time) setErrors((prev) => ({ ...prev, time: false }));
    });
  }, [errors.time]);
  const handleDeleteCusromTypeMeeting = async (meetingId: string) => {
    try { const userRes = await fetch("/api/auth/session"); const userData = await userRes.json(); const userId = userData.user.id; if (!userId) return; const res = await fetch(`/api/user/${userId}/custom-meetings`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ meetingId }) }); const data = await res.json(); if (data.success) setAllMeetingTypes((prev) => prev.filter((m) => m.id && m.id !== meetingId)); else console.error("Failed to delete meeting:", data.error); } catch (err) { console.error("Delete meeting error:", err); }
  };
  const handleLocationSelect = (location: { address: string; city: string; state: string; zip: string; lat?: number; lng?: number; }) => {
    setFormData((prev) => ({ ...prev, address: location.address, city: location.city, state: location.state, zip: location.zip }));
    if (errors.address) setErrors((prev) => ({ ...prev, address: false }));
  };
  const applyStartTime = (value: string) => {
    const fields = timeToFields(value);
    setFormData((prev) => ({
      ...prev,
      time: value,
      hour: fields.hour,
      minute: fields.minute,
      ampm: fields.ampm,
      duration: formatMeetingDuration(minutesBetweenTimes(value, prev.endTime)),
    }));
    if (errors.time) setErrors((prev) => ({ ...prev, time: false }));
    if (errors.duration) setErrors((prev) => ({ ...prev, duration: false }));
  };

  const applyEndTime = (value: string) => {
    const fields = timeToFields(value);
    setFormData((prev) => ({
      ...prev,
      endTime: value,
      endHour: fields.hour,
      endMinute: fields.minute,
      endAmpm: fields.ampm,
      duration: formatMeetingDuration(minutesBetweenTimes(prev.time, value)),
    }));
    if (errors.endTime) setErrors((prev) => ({ ...prev, endTime: false }));
    if (errors.duration) setErrors((prev) => ({ ...prev, duration: false }));
  };

  const handleStartTimeTextChange = (value: string) => {
    setStartTimeText(value);
    const parsed = parseTimeInput(value);
    if (parsed) applyStartTime(parsed);
  };

  const handleStartTimeBlur = () => {
    if (!parseTimeInput(startTimeText)) {
      setStartTimeText(formData.time ? formatTimeAbbrev(formData.time) : "");
    }
  };

  const handleEndTimeTextChange = (value: string) => {
    setEndTimeText(value);
    const parsed = parseTimeInput(value);
    if (parsed) applyEndTime(parsed);
  };

  const handleEndTimeBlur = () => {
    if (!parseTimeInput(endTimeText)) {
      setEndTimeText(formData.endTime ? formatTimeAbbrev(formData.endTime) : "");
    }
  };
  // Scroll refs + highlight state for the Start/End time picker lists.
  const startTimeListRef = useRef<HTMLDivElement | null>(null);
  const endTimeListRef = useRef<HTMLDivElement | null>(null);

  const startTimeHighlightIndex = useMemo(() => {
    const parsed = parseTimeInput(startTimeText) || formData.time;
    return indexOfClosestInList(parsed, TIME_OPTIONS);
  }, [startTimeText, formData.time]);

  const endTimeOptions = useMemo(
    () => TIME_OPTIONS.filter((opt) => !formData.time || opt.value > formData.time),
    [formData.time],
  );
  const endTimeHighlightIndex = useMemo(() => {
    const parsed = parseTimeInput(endTimeText) || formData.endTime;
    return indexOfClosestInList(parsed, endTimeOptions);
  }, [endTimeText, formData.endTime, endTimeOptions]);

  // Keep the highlighted slot centered as the 3rd of 5 visible rows.
  useEffect(() => {
    if (!timePickerOpen || startTimeHighlightIndex < 0 || !startTimeListRef.current) return;
    startTimeListRef.current.scrollTop = Math.max(
      0,
      startTimeHighlightIndex * TIME_ROW_HEIGHT - ((TIME_VISIBLE_ROWS - 1) / 2) * TIME_ROW_HEIGHT,
    );
  }, [timePickerOpen, startTimeHighlightIndex]);
  useEffect(() => {
    if (!endTimePickerOpen || endTimeHighlightIndex < 0 || !endTimeListRef.current) return;
    endTimeListRef.current.scrollTop = Math.max(
      0,
      endTimeHighlightIndex * TIME_ROW_HEIGHT - ((TIME_VISIBLE_ROWS - 1) / 2) * TIME_ROW_HEIGHT,
    );
  }, [endTimePickerOpen, endTimeHighlightIndex]);
  const validateForm = () => {
    const newErrors: Record<string, boolean> = {};
    if (!formData.meetingType) newErrors.meetingType = true;
    if (formData.meetingType === "Custom" && !formData.customMeetingType.trim()) newErrors.customMeetingType = true;
    if (!formData.clientId) newErrors.client = true;
    if (!formData.date) newErrors.date = true;
    if (!formData.time) newErrors.time = true;
    if (!formData.endTime) newErrors.endTime = true;
    if (!formData.duration) newErrors.duration = true;
    if (formData.time && formData.endTime && minutesBetweenTimes(formData.time, formData.endTime) <= 0) {
      newErrors.endTime = true;
      newErrors.duration = true;
    }
    if (!formData.format) newErrors.format = true;
    if (formData.format === "Virtual" && !formData.platform) newErrors.platform = true;
    if (formData.format === "Virtual" && formData.platform === "Other" && !formData.customPlatform.trim()) newErrors.customPlatform = true;
    if ((formData.format === "In-Person" || formData.format === "Virtual & In-Person") && !formData.address) newErrors.address = true;
    if ((formData.format === "Virtual" || formData.format === "Virtual & In-Person") && !resolveRsvpUrl(formData)) newErrors.meetingLink = true;
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };
  const resetMeetingForm = useCallback(() => {
    // Keep the currently selected plan so it's not lost when the modal opens
    // (the plan is chosen before the "Schedule a Meeting" dialog is shown).
    // Resolve from `selectedPlan` (never cleared by resets) rather than the
    // previous form values, which other flows (e.g. cancel edit) can wipe.
    setFormData((prev) => {
      const plan = clients.find((c) => c.id === selectedPlan);
      return {
        ...DEFAULT_MEETING_FORM_DATA,
        client: plan?.companyName ?? prev.client,
        clientId: plan?.id ?? prev.clientId,
      };
    });
    setStartTimeText("");
    setEndTimeText("");
    setErrors({});
    setEditingMeetingId(null);
  }, [clients, selectedPlan]);
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.clientId) { toast.error("You must select a plan before scheduling a meeting"); return; }
    if (!validateForm()) { toast.error("Please fill in all required fields"); return; }
    setIsSubmitting(true);
    try {
      const isEditing = editingMeetingId !== null;
      const url = isEditing ? `/api/meetings/${editingMeetingId}` : "/api/meetings";
      const response = await fetch(url, { method: isEditing ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...formData, meetingType: formData.meetingType === "Custom" ? formData.customMeetingType : formData.meetingType, duration: formData.duration, meetingLink: resolveRsvpUrl(formData), status: "Upcoming" }) });
      const result = await response.json();
      if (response.ok) {
        toast.success(isEditing ? "Meeting updated successfully!" : "Meeting created successfully!");
        if (isEditing) { setFormData({ ...DEFAULT_MEETING_FORM_DATA, meetingType: formData.meetingType, client: formData.client, clientId: formData.clientId }); setStartTimeText(""); setEndTimeText(""); setErrors({}); setEditingMeetingId(null); setMeetingModalOpen(false); }
        else { createdMeetingData.current = { ...formData }; setCreatedMeetingId(result?.data?.id ?? null); resetMeetingForm(); setMeetingModalOpen(false); setPostSaveView("created"); setPostSaveDialogOpen(true); }
        // Tell the Preview's meeting cards to re-read: that section fetches the plan's
        // meetings itself (`.../meetings?forHub=1`) and knows nothing about this write,
        // so it kept showing the list it loaded on mount until a full page reload.
        notifyPortalMeetingsChanged();
        await fetchMeetings();
      } else {
        const message = result.error || `Failed to ${isEditing ? "update" : "create"} meeting`;
        toast.error(message);
      }
    } catch {
      toast.error(`An error occurred while ${editingMeetingId ? "updating" : "creating"} the meeting`);
    }
    finally { setIsSubmitting(false); }
  };
  const handleGenerateWithAI = () => { toast.info("AI generation feature coming soon!"); };
  const handleSort = (column: SortColumn) => { if (sortColumn === column) setSortDirection(sortDirection === "asc" ? "desc" : "asc"); else { setSortColumn(column); setSortDirection("asc"); } };
  const currentSortValue = `${sortColumn}-${sortDirection}`;
  const handleSortSelect = (value: string) => {
    const opt = SORT_OPTIONS.find((o) => o.value === value);
    if (opt) {
      setSortColumn(opt.column);
      setSortDirection(opt.direction);
    }
  };
  const handleSaveAsDraft = async () => {
    setIsSubmitting(true);
    try {
      const today = new Date();
      const todayStr = format(today, "yyyy-MM-dd");
      const response = await fetch("/api/meetings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ meeting: formData.meetingType || "Draft Meeting", meetingType: formData.meetingType || "Open Enrollment", client: formData.client || "Draft", clientId: formData.clientId || selectedPlan, date: formData.date || todayStr, time: formData.time || "12:00", timezone: formData.timezone || "America/New_York", duration: formData.duration || "1 hour", format: formData.format || "Virtual", platform: formData.platform || "Zoom", meetingUrl: formData.meetingUrl || "", meetingLink: formData.meetingLink || "", maxAttendees: formData.maxAttendees || "", description: formData.description || "", address: formData.address || "", city: formData.city || "", state: formData.state || "", zip: formData.zip || "", language: formData.language || "English", benefitsCategory: formData.benefitsCategory || "", status: "Draft" }) });
      const result = await response.json();
      if (response.ok) { toast.success("Draft meeting saved successfully!"); resetMeetingForm(); setMeetingModalOpen(false); notifyPortalMeetingsChanged(); await fetchMeetings(); }
      else {
        const message = result.error || "Failed to save draft meeting";
        toast.error(message);
      }
    } catch {
      toast.error("An error occurred while saving the draft");
    }
    finally { setIsSubmitting(false); }
  };
  /** Clear the choice, so the next duplicate opens with Continue disabled. */
  const resetDuplicateChanges = () => {
    setDuplicateChanges({ ...NO_DUPLICATE_CHANGES });
    setDuplicateChangeError(false);
  };

  /** Tick / untick one part of the duplicate. Ticking clears a stale error. */
  const toggleDuplicateChange = (key: DuplicateChangeKey, next: boolean) => {
    setDuplicateChanges((prev) => ({ ...prev, [key]: next }));
    if (next) setDuplicateChangeError(false);
  };

  /**
   * Cancel closes the prompt WITHOUT creating anything: nothing is sent, so the
   * original meeting is untouched, and the half-filled duplicate is dropped so
   * the next "Add Meeting" opens on the defaults.
   */
  const closePostSaveDialog = () => {
    resetDuplicateChanges();
    setPostSaveView("created");
    setPostSaveDialogOpen(false);
    resetMeetingForm();
  };

  /**
   * Move on to the duplicate form.
   *
   * Continue is marked `aria-disabled` rather than `disabled` on purpose: the
   * prompt has to be able to TELL the advisor why it will not continue, and a
   * natively disabled button swallows the click that would say so. The button is
   * painted as disabled (dimmed, no pointer) and the message appears on the
   * attempt, which is the behaviour the prompt promises.
   */
  const handleDuplicateContinue = () => {
    if (!hasDuplicateChange) {
      setDuplicateChangeError(true);
      return;
    }
    setDuplicateChangeError(false);
    setPostSaveView("duplicate");
  };

  /**
   * "Yes, duplicate": carry the created meeting over WHOLESALE, then ask what to
   * change. Nothing is blanked — that is what "everything else will be copied
   * from the original meeting" means — so the duplicate is complete before the
   * advisor touches a single field.
   */
  const startDuplicate = () => {
    const snap = createdMeetingData.current;
    setFormData({
      ...DEFAULT_MEETING_FORM_DATA,
      ...(snap ?? {}),
      timezone: snap?.timezone || DEFAULT_MEETING_FORM_DATA.timezone,
    });
    setStartTimeText(snap?.time ? formatTimeAbbrev(snap.time) : "");
    setEndTimeText(snap?.endTime ? formatTimeAbbrev(snap.endTime) : "");
    setErrors({});
    resetDuplicateChanges();
    setPostSaveView("choose");
  };

  /**
   * Validate ONLY the sections the advisor chose to change. The fields copied
   * from the original are already valid, and flagging a field that is not on
   * screen would be an error the advisor cannot explain.
   */
  const validateDuplicateChanges = () => {
    const next: Record<string, boolean> = {};
    if (duplicateChanges.topic) {
      if (!formData.meetingType) next.meetingType = true;
      if (formData.meetingType === "Custom" && !formData.customMeetingType.trim()) next.customMeetingType = true;
    }
    if (duplicateChanges.dateTime) {
      if (!formData.date) next.date = true;
      if (!formData.time) next.time = true;
      if (!formData.endTime) next.endTime = true;
      if (formData.time && formData.endTime && minutesBetweenTimes(formData.time, formData.endTime) <= 0) next.endTime = true;
    }
    if (duplicateChanges.format) {
      if (!formData.format) next.format = true;
      if (formData.format === "Virtual" && !formData.platform) next.platform = true;
      if (formData.format === "Virtual" && formData.platform === "Other" && !formData.customPlatform.trim()) next.customPlatform = true;
    }
    if (duplicateChanges.location) {
      if ((formData.format === "In-Person" || formData.format === "Virtual & In-Person") && !formData.address) next.address = true;
      if ((formData.format === "Virtual" || formData.format === "Virtual & In-Person") && !resolveRsvpUrl(formData)) next.meetingLink = true;
    }
    setErrors((prev) => ({ ...prev, ...next }));
    return Object.keys(next).length === 0;
  };

  const handleCreateDuplicate = async () => {
    if (!formData.clientId) { toast.error("You must select a plan before scheduling a meeting"); return; }
    if (!formData.date || !formData.time) { toast.error("Date and time are required to duplicate the meeting"); return; }
    // The end time is required here — as it is for scheduling — because the
    // duration is derived from the start/end pair. Duplicating with a start time
    // alone would recompute the inherited duration to blank and submit it empty.
    if (!formData.endTime) { toast.error("Please choose an end time for the duplicated meeting"); return; }
    // Only the sections the advisor chose to change can be incomplete.
    if (!validateDuplicateChanges()) { toast.error("Please complete the changes you selected before duplicating"); return; }
    // No slot check: a duplicate is allowed to keep the date and time of the
    // meeting it was copied from (and of any other meeting).
    setIsSubmitting(true);
    try {
      const response = await fetch("/api/meetings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...formData,
          meetingType: formData.meetingType === "Custom" ? formData.customMeetingType : formData.meetingType,
          duration: formData.duration,
          meetingLink: formData.meetingLink || resolveRsvpUrl(formData),
          status: "Upcoming",
        }),
      });
      const result = await response.json();
      if (response.ok) {
        toast.success("Meeting duplicated successfully!");
        setPostSaveDialogOpen(false);
        setPostSaveView("created");
        resetDuplicateChanges();
        createdMeetingData.current = null;
        // A duplicate is a new meeting, so the Preview's cards re-read too.
        notifyPortalMeetingsChanged();
        await fetchMeetings();
      } else {
        toast.error(result.error || "Failed to duplicate meeting");
      }
    } catch {
      toast.error("An error occurred while duplicating the meeting");
    } finally {
      setIsSubmitting(false);
    }
  };
  const handleDeleteMeeting = (meeting: Meeting) => { setMeetingToDelete({ id: meeting.id, title: meeting.meeting }); setDeleteConfirmOpen(true); };
  const handleConfirmDelete = async () => {
    if (!meetingToDelete) return;
    setDeletingMeetingId(meetingToDelete.id);
    try { const response = await fetch(`/api/meetings/${meetingToDelete.id}`, { method: "DELETE" }); if (response.ok) { toast.success("Meeting deleted successfully!"); notifyPortalMeetingsChanged(); fetchMeetings(); } else toast.error("Failed to delete meeting"); }
    catch (error) { toast.error("An error occurred while deleting the meeting"); }
    finally { setDeletingMeetingId(null); setMeetingToDelete(null); }
  };
  const resolveClientIdForMeeting = (m: Meeting) => { if (m.clientId) return m.clientId; const byName = clients.find((c) => c.companyName.toLowerCase() === (m.client || "").toLowerCase()); return byName?.id ?? ""; };
  /**
   * A stored meeting → the form fields both Edit and Duplicate start from.
   *
   * One mapping, so a duplicate can never inherit something the edit form would
   * have shown differently — and so the two flows always agree about the end
   * time and duration derived from the stored pair.
   */
  const meetingToFormData = (meeting: Meeting): MeetingFormData => {
    const [hour24, minute] = meeting.time.split(":"); const h24 = parseInt(hour24);
    const end = deriveEndTimeFields(meeting.time || "", meeting.duration || "");
    // A meeting type that isn't one of the preset types was entered via the
    // "Custom" option — select "Custom" and pre-fill the custom name.
    const isCustomType = !MEETING_TYPES.some((t) => t.value === meeting.meetingType);
    return {
      meetingType: isCustomType ? "Custom" : (meeting.meetingType || ""),
      customMeetingType: isCustomType ? (meeting.meetingType || "") : "",
      client: meeting.client || "", clientId: resolveClientIdForMeeting(meeting),
      // Normalize to a scheduling day key so the Date field, the picker and the
      // submitted payload all agree for any viewer.
      date: toScheduleDayKey(meeting.date), time: meeting.time || "",
      hour: (h24 === 0 ? 12 : h24 > 12 ? h24 - 12 : h24).toString(), minute: minute || "00", ampm: h24 >= 12 ? "PM" : "AM",
      endTime: end.endTime, endHour: end.endHour, endMinute: end.endMinute, endAmpm: end.endAmpm,
      timezone: meeting.timezone || "", duration: end.duration || meeting.duration || "", customDuration: "",
      format: meeting.format || "", platform: meeting.platform || "", customPlatform: meeting.customPlatform || "",
      meetingUrl: meeting.meetingUrl || "", meetingLink: meeting.meetingLink || "",
      // Max Attendees is optional and a capacity is at least 1 — a stored 0 (or
      // a negative) is no limit at all, so the field opens empty instead.
      maxAttendees: meeting.maxAttendees && meeting.maxAttendees > 0 ? String(meeting.maxAttendees) : "",
      description: meeting.description || "", address: meeting.address || "", city: meeting.city || "", state: meeting.state || "", zip: meeting.zip || "",
      // A stored meeting without a language was delivered in English, the default.
      language: meeting.language || "English", benefitsCategory: meeting.benefitsCategory || "", customBenefitsCategory: meeting.customBenefitsCategory || ""
    };
  };
  const handleEditMeeting = (meeting: Meeting) => {
    const form = meetingToFormData(meeting);
    setFormData(form);
    setStartTimeText(formatTimeAbbrev(form.time));
    setEndTimeText(formatTimeAbbrev(form.endTime));
    setEditingMeetingId(meeting.id); setMeetingModalOpen(true);
    toast.success("Meeting data loaded for editing. Make your changes and submit to update.");
  };
  /**
   * Duplicate from a meeting card (or the day drawer): the SAME two-step workflow
   * the post-save prompt uses. The card's fields become the source of truth, then
   * step 1 asks what to change and step 2 shows only those sections — everything
   * else is copied from the original. A duplicate always CREATES, so it never
   * carries an editing id.
   */
  const handleDuplicateMeeting = (meeting: Meeting) => {
    const form = meetingToFormData(meeting);
    setFormData(form);
    setStartTimeText(form.time ? formatTimeAbbrev(form.time) : "");
    setEndTimeText(form.endTime ? formatTimeAbbrev(form.endTime) : "");
    setEditingMeetingId(null);
    setErrors({});
    resetDuplicateChanges();
    setPostSaveView("choose");
    setPostSaveDialogOpen(true);
  };
  const handleCancelEdit = () => {
    setFormData({ meetingType: "", customMeetingType: "", client: "", clientId: "", date: "", time: "", hour: "", minute: "", ampm: "", endTime: "", endHour: "", endMinute: "", endAmpm: "", timezone: "America/New_York", duration: "", customDuration: "", format: "", platform: "", customPlatform: "", meetingUrl: "", meetingLink: "", maxAttendees: "", description: "", address: "", city: "", state: "", zip: "", language: "English", benefitsCategory: "", customBenefitsCategory: "" });
    setStartTimeText(""); setEndTimeText(""); setErrors({}); setEditingMeetingId(null); setMeetingModalOpen(false);
    toast.info("Edit cancelled. Form reset to create new meeting.");
  };
  // Open the Schedule-a-Meeting modal pre-filled with a chosen day (Calendar quick-add / drawer).
  const openScheduleForDay = useCallback(
    (dayKey: string) => {
      const plan = clients.find((c) => c.id === selectedPlan);
      setFormData((prev) => ({
        ...DEFAULT_MEETING_FORM_DATA,
        client: plan?.companyName ?? prev.client,
        clientId: plan?.id ?? prev.clientId,
        date: dayKey,
      }));
      setStartTimeText("");
      setEndTimeText("");
      setErrors({});
      setEditingMeetingId(null);
      setMeetingModalOpen(true);
    },
    [clients, selectedPlan],
  );

  // Calendar: clicking a day selects it and opens the day drawer.
  const openDayDrawer = useCallback((dayKey: string) => {
    setSelectedDay(dayKey);
    setDayDrawerOpen(true);
  }, []);

  // Day-drawer actions reuse the existing schedule/edit/duplicate/delete flows.
  const handleDrawerAdd = useCallback(() => {
    if (!selectedDay) return;
    setDayDrawerOpen(false);
    openScheduleForDay(selectedDay);
  }, [selectedDay, openScheduleForDay]);

  const handleDrawerEdit = useCallback(
    (meeting: DayDrawerMeeting) => {
      setDayDrawerOpen(false);
      handleEditMeeting(meeting as Meeting);
    },
    [handleEditMeeting],
  );

  const handleDrawerDuplicate = useCallback(
    (meeting: DayDrawerMeeting) => {
      setDayDrawerOpen(false);
      handleDuplicateMeeting(meeting as Meeting);
    },
    [handleDuplicateMeeting],
  );

  const handleDrawerDelete = useCallback(
    (meeting: DayDrawerMeeting) => {
      handleDeleteMeeting(meeting as Meeting);
    },
    [handleDeleteMeeting],
  );

  // Close the day drawer whenever the selected plan changes.
  useEffect(() => {
    setSelectedDay(null);
    setDayDrawerOpen(false);
  }, [selectedPlan]);
  // Earliest selectable meeting date: tomorrow in the app's US scheduling
  // timezone (not the viewer's), so a meeting that is still upcoming in the US
  // is never blocked just because the viewer's clock already rolled over.
  const minSelectableDate = addDays(scheduleDayKeyToDate(todayScheduleDayKey()), 1);
  // Show all meetings (upcoming + past + drafts) — the Upcoming/Past toggle was removed.
  const currentMeetings = meetings;
  /**
   * Does this meeting belong to the plan the Cards list is showing?
   *
   * The Calendar and the day drawer answer that by plan ID as well as by the
   * display name (see `calendarMeetings` / `planMeetings` below): a meeting
   * whose `client` string drifted from the plan's current name — a renamed
   * plan, or a legacy row saved under another spelling — still sits on its date
   * there. The Cards list compared the name alone, so exactly those meetings
   * were missing from it while the calendar showed them all. Both views now
   * resolve the plan the same way.
   */
  const selectedPlanDisplayName =
    clients.find((c) => c.id === selectedPlan)?.companyName || "";
  const selectedPlanCompanyName = selectedPlanDisplayName.toLowerCase();
  const matchesClientFilter = (m: Meeting) => {
    if (clientFilter === "all") return true;
    const filterName = clientFilter.toLowerCase();
    const name = (m.client || "").toLowerCase();
    if (name && name === filterName) return true;
    if (selectedPlan && m.clientId === selectedPlan) return true;
    return !!selectedPlanCompanyName && name === selectedPlanCompanyName;
  };
  const filteredMeetings = currentMeetings.filter(
    (m) =>
      (statusFilter === "all" || meetingStatusLabel(m) === statusFilter) &&
      matchesClientFilter(m) &&
      (benefitsCategoryFilter === "all" || m.benefitsCategory === benefitsCategoryFilter),
  );
  const sortedMeetings = [...filteredMeetings].sort((a, b) => { let av: any = a[sortColumn]; let bv: any = b[sortColumn]; if (sortColumn === "date") { av = new Date(av).getTime(); bv = new Date(bv).getTime(); } else { av = av?.toString().toLowerCase() || ""; bv = bv?.toString().toLowerCase() || ""; } return sortDirection === "asc" ? (av > bv ? 1 : -1) : (av < bv ? 1 : -1); });

  // Determine if the selected plan has any meetings (regardless of current tab/filters)
  const selectedPlanHasMeetings = useMemo(() => {
    if (!selectedPlan) return false;
    const planClient = clients.find((c) => c.id === selectedPlan);
    if (!planClient) return false;
    return meetings.some(
      (m) =>
        (m.clientId && m.clientId === selectedPlan) ||
        (m.client && m.client.toLowerCase() === planClient.companyName.toLowerCase()),
    );
  }, [meetings, selectedPlan, clients]);

  // Meetings for the selected plan, used to populate the Calendar view.
  const calendarMeetings = useMemo(() => {
    if (!selectedPlan) return [];
    const planClient = clients.find((c) => c.id === selectedPlan);
    if (!planClient) return [];
    const planName = planClient.companyName.toLowerCase();
    return meetings
      .filter(
        (m) =>
          (m.clientId && m.clientId === selectedPlan) ||
          (m.client && m.client.toLowerCase() === planName),
      )
      .map((m) => ({
        id: m.id,
        title: m.meeting,
        // Calendar consumes day keys (`YYYY-MM-DD`), so the grid resolves the
        // same day for every viewer.
        date: toScheduleDayKey(m.date),
        time: m.time,
        status: meetingStatusLabel(m),
      }));
  }, [meetings, selectedPlan, clients]);

  // Full meetings for the selected plan (used by the day drawer actions).
  const planMeetings = useMemo(() => {
    if (!selectedPlan) return [];
    const planClient = clients.find((c) => c.id === selectedPlan);
    if (!planClient) return [];
    const planName = planClient.companyName.toLowerCase();
    return meetings.filter(
      (m) =>
        (m.clientId && m.clientId === selectedPlan) ||
        (m.client && m.client.toLowerCase() === planName),
    );
  }, [meetings, selectedPlan, clients]);

  // Meetings for the currently selected day, shown in the day drawer.
  const dayMeetings = useMemo(() => {
    if (!selectedDay) return [];
    return planMeetings.filter((m) => toScheduleDayKey(m.date) === selectedDay);
  }, [planMeetings, selectedDay]);

  return (
    <div className="p-6 bg-background">
      <div className="w-full space-y-6 max-w-4xl mx-auto">
        <Card className="shadow-sm">
          <CardContent className="p-6">
            {!clientsData ? (
              <div className="space-y-3">
                <Skeleton className="h-4 w-24" />
                <div className="relative"><Skeleton className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 rounded" /><Skeleton className="h-9 w-full rounded-md" /></div>
              </div>
            ) : (
              <><PlanSearchBar plans={clients} value={selectedPlan} onChange={handlePlanChange} title="Meeting Sessions" disabled={clients.length === 0} /></>
            )}
          </CardContent>
        </Card>
        {selectedPlan && (
          <>
            <Card className="shadow-sm">
              <CardContent className="pt-6">
                <div className="space-y-4">
                  {/* Single toolbar row: view switcher, Add Meeting, then the filters */}
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex h-8 shrink-0 items-center overflow-hidden rounded-md border dark:border-gray-600">
                      <button type="button" onClick={() => setViewMode("cards")} className={`flex h-full items-center px-2 text-xs font-medium transition-colors ${viewMode === "cards" ? "bg-accent-blue text-white" : "bg-white text-gray-600 hover:bg-gray-100 dark:bg-gray-800 dark:text-gray-400 dark:hover:bg-gray-700"}`}><LayoutGrid className="mr-1 inline h-3.5 w-3.5" />Cards</button>
                      <button type="button" onClick={() => setViewMode("calendar")} className={`flex h-full items-center px-2 text-xs font-medium transition-colors ${viewMode === "calendar" ? "bg-accent-blue text-white" : "bg-white text-gray-600 hover:bg-gray-100 dark:bg-gray-800 dark:text-gray-400 dark:hover:bg-gray-700"}`}><CalendarDays className="mr-1 inline h-3.5 w-3.5" />Calendar</button>
                      <button type="button" onClick={() => setViewMode("preview")} className={`flex h-full items-center px-2 text-xs font-medium transition-colors ${viewMode === "preview" ? "bg-accent-blue text-white" : "bg-white text-gray-600 hover:bg-gray-100 dark:bg-gray-800 dark:text-gray-400 dark:hover:bg-gray-700"}`}><Eye className="mr-1 inline h-3.5 w-3.5" />Preview</button>
                    </div>
                    <div className="ml-auto flex flex-wrap items-center gap-2">
                      {viewMode === "cards" && selectedPlanHasMeetings && (
                        <>
                          <Select value={statusFilter} onValueChange={setStatusFilter}><SelectTrigger className="h-8 w-28 bg-white text-xs dark:bg-gray-800"><SelectValue placeholder="Upcoming" /></SelectTrigger><SelectContent><SelectItem value="Upcoming">Upcoming</SelectItem><SelectItem value="Past">Past</SelectItem><SelectItem value="Draft">Draft</SelectItem></SelectContent></Select>
                          <Select value={benefitsCategoryFilter} onValueChange={setBenefitsCategoryFilter}><SelectTrigger className="h-8 w-32 bg-white text-xs dark:bg-gray-800"><SelectValue placeholder="All Categories" /></SelectTrigger><SelectContent><SelectItem value="all">All Categories</SelectItem><SelectItem value="Retirement">Retirement</SelectItem><SelectItem value="Group Health">Group Health</SelectItem><SelectItem value="Group Life">Group Life</SelectItem><SelectItem value="Other">Other</SelectItem></SelectContent></Select>
                          <Select value={currentSortValue} onValueChange={handleSortSelect}><SelectTrigger className="h-8 w-36 bg-white text-xs dark:bg-gray-800"><SelectValue placeholder="Sort by" /></SelectTrigger><SelectContent>{SORT_OPTIONS.map((o) => (<SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>))}</SelectContent></Select>
                        </>
                      )}
                      <Button onClick={() => { resetMeetingForm(); setMeetingModalOpen(true); }} size="sm" className="h-8 shrink-0 gap-1 whitespace-nowrap px-3 text-xs"><Plus className="h-3.5 w-3.5" />Add Meeting</Button>
                    </div>
                  </div>

                  {viewMode === "calendar" ? (
                    <MeetingsCalendarView
                      meetings={calendarMeetings}
                      onSelectDay={openDayDrawer}
                      onQuickAdd={openScheduleForDay}
                    />
                  ) : viewMode === "preview" ? (
                    null
                  ) : (
                      <>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {sortedMeetings.length === 0 ? (
                      selectedPlanHasMeetings ? (
                        <div className="col-span-full flex flex-col items-center justify-center py-12 px-4 text-center rounded-xl border-2 border-dashed border-border/70 bg-muted/20">
                          <div className="mx-auto w-14 h-14 rounded-full bg-muted/60 flex items-center justify-center mb-4"><CalendarDays className="h-7 w-7 text-muted-foreground/70" /></div>
                          <h3 className="text-base font-semibold text-foreground mb-1.5">No meetings match these filters</h3>
                          <p className="text-sm text-muted-foreground max-w-sm leading-relaxed">This plan has meetings, but none match the selected status or category.</p>
                          <Button variant="outline" onClick={() => { setStatusFilter("Upcoming"); setBenefitsCategoryFilter("all"); }} className="gap-2 mt-5">Reset filters</Button>
                        </div>
                      ) : (
                        <div className="col-span-full flex flex-col items-center justify-center py-12 px-4 text-center rounded-xl border-2 border-dashed border-border/70 bg-muted/20">
                          <div className="mx-auto w-14 h-14 rounded-full bg-muted/60 flex items-center justify-center mb-4"><CalendarDays className="h-7 w-7 text-muted-foreground/70" /></div>
                          <h3 className="text-base font-semibold text-foreground mb-1.5">No meetings added yet</h3>
                          <p className="text-sm text-muted-foreground max-w-sm leading-relaxed">Get started by scheduling your first meeting session for a client.</p>
                          <Button onClick={() => { resetMeetingForm(); setMeetingModalOpen(true); }} className="gap-2 mt-5"><Plus className="h-4 w-4" />Add Meeting</Button>
                        </div>
                      )
                    ) : sortedMeetings.map((meeting) => { const FormatIcon = formatIcons[meeting.format as keyof typeof formatIcons]; const meetingDate = formatScheduleDayKey(toScheduleDayKey(meeting.date)); const sc: Record<string, string> = { Upcoming: "bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-200 border-blue-200 dark:border-blue-700/50", Past: "bg-gray-100 dark:bg-gray-800/50 text-gray-700 dark:text-gray-100 border-gray-200 dark:border-gray-700/50", Draft: "bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-200 border-amber-200 dark:border-amber-700/50" }; const ds = meetingStatusLabel(meeting); const flyerCount = flyerCountByMeetingId[meeting.id] || 0; return (
                      <div
                        key={meeting.id}
                        data-testid={`meeting-card-${meeting.id}`}
                        // Shadow rather than a heavy border: cards sit on a muted page
                        // background, and the lift is what separates them.
                        className={`relative flex h-full flex-col rounded-xl border border-border/60 bg-card p-4 shadow-md transition-shadow hover:shadow-lg dark:border-gray-700 dark:bg-gray-800 dark:shadow-black/20 ${deletingMeetingId === meeting.id ? "pointer-events-none opacity-50" : ""}`}
                      >
                        {deletingMeetingId === meeting.id && <div className="absolute inset-0 z-10 flex items-center justify-center rounded-xl bg-background/40"><div className="flex items-center gap-2 rounded-lg border border-border/60 bg-card px-3 py-2 shadow-sm"><RefreshCw className="h-4 w-4 animate-spin text-muted-foreground" /><span className="text-xs font-medium text-muted-foreground">Deleting...</span></div></div>}
                        <div className="mb-3 min-w-0">
                          {/* Status / Benefit / Language labels on the left, Edit on the
                              right of the same row so it sits at the card's top corner. */}
                          <div className="mb-2 flex items-start justify-between gap-2">
                            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                              <Badge className={`shrink-0 border px-1.5 py-px text-[10px] leading-tight hover:bg-transparent ${sc[ds] || sc.Upcoming}`}>{ds}</Badge>
                              {meeting.benefitsCategory && (
                                <span className="shrink-0 rounded border border-border/40 px-1.5 py-px text-[10px] font-medium leading-tight text-muted-foreground/70">
                                  {meeting.benefitsCategory === "Other" &&
                                  meeting.customBenefitsCategory
                                    ? meeting.customBenefitsCategory
                                    : meeting.benefitsCategory}
                                </span>
                              )}
                              {meeting.language && <span className={`shrink-0 rounded border px-1.5 py-px text-[10px] font-semibold leading-tight ${meeting.language === "Spanish" ? "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-700/50 dark:bg-amber-900/30 dark:text-amber-200" : "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-700/50 dark:bg-sky-900/30 dark:text-sky-200"}`}>{meeting.language === "Spanish" ? "ES" : "EN"}</span>}
                            </div>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-label="Edit"
                              title="Edit meeting"
                              onClick={() => handleEditMeeting(meeting)}
                              className="-mr-2 -mt-1 h-6 shrink-0 gap-1 px-1.5 text-[11px] font-medium text-muted-foreground hover:text-foreground"
                            >
                              <Edit className="h-3.5 w-3.5" />Edit
                            </Button>
                          </div>
                          <h4 className="truncate text-sm font-semibold leading-tight">{meeting.meeting}</h4>

                        </div>

                        {/* The whole description, in flow: no clamp, no hover reveal —
                            so the card's height never changes under the cursor. */}
                        {meeting.description && (
                          <div className="mb-3 flex items-start gap-2 rounded-lg border-l-2 border-accent-blue/25 bg-muted/30 px-3 py-2">
                            <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground/60" />
                            <p className="whitespace-pre-line text-xs leading-relaxed text-muted-foreground">
                              {meeting.description}
                            </p>
                          </div>
                        )}

                        {/* Date / Duration / Attendees / Where — one inset panel, every
                            cell on the same flex grid, so the glyphs, labels and values
                            line up across the row. */}
                        <div className="mt-auto grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg border border-border/50 bg-muted/20 p-3">
                          <MeetingFact icon={Calendar} label="Date">
                            <p className="truncate">{meetingDate}</p>
                            <p className="text-[11px] font-normal text-muted-foreground">
                              {formatTime12h(meeting.time)}
                              {meeting.timezone && <span className="ml-1 text-[10px] opacity-75">({getTimezoneAbbr(meeting.timezone)})</span>}
                            </p>
                          </MeetingFact>
                          <MeetingFact icon={Clock} label="Duration">
                            <p className="truncate">{meeting.duration}</p>
                          </MeetingFact>
                          <MeetingFact icon={Users} label="Attendees">
                            <p className="truncate">{meeting.attendees}{meeting.maxAttendees && ` / ${meeting.maxAttendees}`}</p>
                          </MeetingFact>
                          <MeetingFact icon={FormatIcon} label={meeting.format === "Virtual" && meeting.platform ? meeting.platform : formatLabel(meeting.format)}>
                            {meeting.format !== "In-Person" && meeting.meetingLink && (
                              <a href={normalizeUrl(meeting.meetingLink || meeting.meetingUrl)} target="_blank" rel="noopener noreferrer" className="inline-block max-w-full truncate font-medium text-primary/80 hover:underline">View link &rarr;</a>
                            )}
                            {meeting.format !== "In-Person" && !meeting.meetingLink && (
                              <p className="truncate font-normal text-muted-foreground">No link</p>
                            )}
                            {/* The place, from whichever of address / city / state the
                                meeting actually carries — never a bare ", ". */}
                            {(meeting.format === "In-Person" || meeting.format === "Virtual & In-Person") && (
                              <MeetingLocationLine meeting={meeting} />
                            )}
                          </MeetingFact>
                        </div>

                        {/* The card actions, always on the card — no kebab menu to
                            open first. Labels stay visible (not icon-only) so the row
                            reads at a glance, and `aria-label` keeps the accessible
                            name the same as the dropdown items had. Edit lives on the
                            card's top row; Flyer starts the Marketing page's Create
                            Flyer workflow without leaving Meetings. */}
                        <div className="mt-3 flex items-center gap-1 border-t border-border/50 pt-2.5">
                          <Button type="button" variant="ghost" size="sm" aria-label="Share" title="Share meeting" onClick={() => setShareMeetingId(meeting.id)} className="h-7 flex-1 gap-1.5 px-2 text-[11px] font-medium text-muted-foreground hover:text-foreground">
                            <Share2 className="h-3.5 w-3.5" />Share
                          </Button>
                          <Button type="button" variant="ghost" size="sm" aria-label="Flyer" title={flyerCount > 0 ? `${flyerCount} flyer${flyerCount === 1 ? "" : "s"} already made for this meeting` : "Create flyer"} onClick={() => { setFlyerEditingAsset(null); setFlyerPreviewAsset(null); setFlyerMeeting(meeting); setFlyerModalOpen(true); }} className="h-7 flex-1 gap-1.5 px-2 text-[11px] font-medium text-muted-foreground hover:text-foreground">
                            <FileImage className="h-3.5 w-3.5" />Flyer
                            {flyerCount > 0 && (
                              <span
                                data-testid={`flyer-count-${meeting.id}`}
                                className="ml-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-muted px-1 text-[10px] font-semibold leading-none text-muted-foreground"
                              >
                                {flyerCount}
                              </span>
                            )}
                          </Button>
                          <Button type="button" variant="ghost" size="sm" aria-label="Duplicate" title="Duplicate meeting" onClick={() => handleDuplicateMeeting(meeting)} className="h-7 flex-1 gap-1.5 px-2 text-[11px] font-medium text-muted-foreground hover:text-foreground">
                            <Copy className="h-3.5 w-3.5" />Duplicate
                          </Button>
                          <Button type="button" variant="ghost" size="sm" aria-label="Delete" title="Delete meeting" onClick={() => handleDeleteMeeting(meeting)} className="h-7 flex-1 gap-1.5 px-2 text-[11px] font-medium text-muted-foreground hover:text-destructive">
                            <Trash2 className="h-3.5 w-3.5" />Delete
                          </Button>
                        </div>
                      </div>
                    ); })}
                  </div>
                    </>
                  )}
                  {/* Meeting preview stays mounted so its data loads as soon as a plan is
                      selected/switched; it is revealed when the Preview view is active. */}
                  <div className={viewMode === "preview" ? "space-y-3" : "hidden"}>
                    <div className="flex items-center gap-2 border border-border/60 rounded-xl bg-card px-4 py-3">
                      <Eye className="h-4 w-4 text-muted-foreground shrink-0" />
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-foreground">Meeting Preview</h3>
                        <p className="text-xs text-muted-foreground truncate">This is how meetings will appear to clients in the portal.</p>
                      </div>
                    </div>
                    <div className="overflow-hidden rounded-xl border border-border/60">
                      {/* Laid out at the section's portal width and scaled down, so the
                          cards keep their portal proportions rather than being squeezed
                          into a narrower column and reading as stretched-tall. */}
                      <ScaledPreviewFrame designWidth={PORTAL_PREVIEW_WIDTH}>
                        <VideosCardSection
                          clientId={selectedPlan || undefined}
                          brandColor={clients.find((c) => c.id === selectedPlan)?.brandColor || "#002B5B"}
                          secondaryColor={clients.find((c) => c.id === selectedPlan)?.secondaryColor || "#C9A961"}
                          // Upcoming sessions only: the portal's "Past Meetings"
                          // band is not part of this preview (the News & Events page
                          // hides it the same way).
                          showPastMeetings={false}
                        />
                      </ScaledPreviewFrame>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </>
        )}
      </div>

      {/* Add/Edit Meeting Dialog */}
      <Dialog open={meetingModalOpen} onOpenChange={setMeetingModalOpen}>
        {/* `pb-0` because the footer owns the bottom edge now: leaving the
            dialog's own bottom padding in place showed as a strip of empty space
            underneath the pinned action bar. */}
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto pb-0">
          <DialogHeader>
            <DialogTitle>{editingMeetingId ? "Edit Meeting" : "Schedule a Meeting"}</DialogTitle>
            <DialogDescription>
              Fill in the details below to {editingMeetingId ? "update the" : "create a new"} meeting session.
            </DialogDescription>
          </DialogHeader>
          <form ref={meetingFormRef} onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Meeting Type */}
              <div className="space-y-2">
                <Label>Meeting Type <span className="text-red-500">*</span></Label>
                <Select value={formData.meetingType} onValueChange={(v) => handleInputChange("meetingType", v)}>
                  <SelectTrigger className={`${errors.meetingType ? "border-red-500" : ""} dark:bg-gray-800`}>
                    <SelectValue placeholder="Select type" />
                  </SelectTrigger>
                  <SelectContent>
                    {allMeetingTypes.map((type) => (
                      <SelectItem key={type.value} value={type.value}>{type.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {formData.meetingType === "Custom" && (
                  <Input placeholder="Enter custom meeting type" value={formData.customMeetingType}
                    onChange={(e) => handleInputChange("customMeetingType", e.target.value)}
                    className={errors.customMeetingType ? "border-red-500" : ""} />
                )}
              </div>

              {/* Date */}
              <div className="space-y-2">
                <Label>Date <span className="text-red-500">*</span></Label>
                <Popover open={datePickerOpen} onOpenChange={(open) => {
                  setDatePickerOpen(open);
                  if (open) setTempDate(formData.date);
                }}>
                  <PopoverTrigger asChild>
                    <Button variant="outline" className={`w-full justify-start text-left font-normal ${!formData.date && "text-muted-foreground"} ${errors.date ? "border-red-500" : ""} dark:bg-gray-800`}>
                      <Calendar className="mr-2 h-4 w-4" />
                      {formData.date ? format(parseLocalDate(formData.date), "PPP") : "Pick a date"}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <CalendarComponent mode="single" selected={tempDate ? parseLocalDate(tempDate) : undefined}
                      onSelect={(d) => { if (d) setTempDate(format(d, "yyyy-MM-dd")); }}
                      disabled={(date) => isBefore(date, minSelectableDate)} initialFocus />
                    <div className="flex items-center justify-end gap-2 p-3 border-t border-border">
                      <Button type="button" size="sm" variant="outline" onClick={() => setDatePickerOpen(false)}>Cancel</Button>
                      <Button type="button" size="sm" onClick={() => { if (tempDate) handleInputChange("date", tempDate); setDatePickerOpen(false); }}>OK</Button>
                    </div>
                  </PopoverContent>
                </Popover>
              </div>

              {/* Start Time */}
              <div className="space-y-2">
                <Label>Start Time <span className="text-red-500">*</span></Label>
                <Popover open={timePickerOpen} onOpenChange={setTimePickerOpen}>
                  <div className="relative">
                    <Input
                      value={startTimeText}
                      onChange={(e) => handleStartTimeTextChange(e.target.value)}
                      onBlur={handleStartTimeBlur}
                      onFocus={() => setTimePickerOpen(true)}
                      onKeyDown={(e) => { if (e.key === "Enter") setTimePickerOpen(false); }}
                      placeholder="e.g. 1:30pm"
                      className={`pr-9 ${errors.time ? "border-red-500 focus:border-red-500 focus:ring-red-500/20" : ""} dark:bg-gray-800`}
                    />
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        aria-label="Pick start time"
                        onClick={(e) => { e.preventDefault(); setTimePickerOpen(true); }}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground"
                      >
                        <Clock className="h-4 w-4" />
                      </button>
                    </PopoverTrigger>
                  </div>
                  <PopoverContent className="w-56 p-1" align="end" side="bottom">
                    <div
                      ref={startTimeListRef}
                      className="max-h-[160px] overflow-y-auto overscroll-contain pr-1 [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-gray-300 dark:[&::-webkit-scrollbar-thumb]:bg-gray-600 [&::-webkit-scrollbar-track]:bg-transparent"
                      style={{ scrollbarWidth: "thin" }}
                      onWheel={(e) => e.stopPropagation()}
                    >
                      {TIME_OPTIONS.map((opt, index) => {
                        const isHighlighted = startTimeHighlightIndex === index;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => { applyStartTime(opt.value); setStartTimeText(opt.label); setTimePickerOpen(false); }}
                            className={`w-full rounded-md px-3 py-1.5 text-left text-sm transition-colors ${isHighlighted ? "bg-accent-blue/20 text-accent-blue font-medium" : "hover:bg-muted"}`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </PopoverContent>
                </Popover>
              </div>

              {/* End Time */}
              <div className="space-y-2">
                <Label>End Time <span className="text-red-500">*</span></Label>
                <Popover open={endTimePickerOpen} onOpenChange={setEndTimePickerOpen}>
                  <div className="relative">
                    <Input
                      value={endTimeText}
                      onChange={(e) => handleEndTimeTextChange(e.target.value)}
                      onBlur={handleEndTimeBlur}
                      onFocus={() => { if (formData.time) setEndTimePickerOpen(true); }}
                      onKeyDown={(e) => { if (e.key === "Enter") setEndTimePickerOpen(false); }}
                      placeholder="e.g. 2:00pm"
                      disabled={!formData.time}
                      className={`pr-9 ${errors.endTime ? "border-red-500 focus:border-red-500 focus:ring-red-500/20" : ""} dark:bg-gray-800`}
                    />
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        aria-label="Pick end time"
                        disabled={!formData.time}
                        onClick={(e) => { e.preventDefault(); if (formData.time) setEndTimePickerOpen(true); }}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <Clock className="h-4 w-4" />
                      </button>
                    </PopoverTrigger>
                  </div>
                  <PopoverContent className="w-64 p-1" align="end" side="bottom">
                    <div
                      ref={endTimeListRef}
                      className="max-h-[160px] overflow-y-auto overscroll-contain pr-1 [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-gray-300 dark:[&::-webkit-scrollbar-thumb]:bg-gray-600 [&::-webkit-scrollbar-track]:bg-transparent"
                      style={{ scrollbarWidth: "thin" }}
                      onWheel={(e) => e.stopPropagation()}
                    >
                      {endTimeOptions.map((opt, index) => {
                        const isHighlighted = endTimeHighlightIndex === index;
                        const durationLabel = formatMeetingDuration(minutesBetweenTimes(formData.time, opt.value));
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => { applyEndTime(opt.value); setEndTimeText(opt.label); setEndTimePickerOpen(false); }}
                            className={`w-full flex items-center justify-between gap-2 rounded-md px-3 py-1.5 text-left text-sm transition-colors ${isHighlighted ? "bg-accent-blue/20 text-accent-blue font-medium" : "hover:bg-muted"}`}
                          >
                            <span>{opt.label}</span>
                            {durationLabel && (
                              <span className="text-xs text-muted-foreground shrink-0">({durationLabel})</span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </PopoverContent>
                </Popover>
              </div>

              {/* Duration (derived from Start / End Time) */}
              {formData.duration && (
                <div className="space-y-1 md:col-span-2">
                  <Label>Duration</Label>
                  <div className="flex items-center gap-2 rounded-md border border-border/60 bg-muted/40 px-3 py-2">
                    <Clock className="h-4 w-4 text-muted-foreground" />
                    <span className="text-sm font-medium text-foreground">{formData.duration}</span>
                  </div>
                </div>
              )}

              {/* Format */}
              <div className="space-y-2">
                <Label>Format <span className="text-red-500">*</span></Label>
                <Select value={formData.format || undefined} onValueChange={(v) => handleInputChange("format", v)}>
                  <SelectTrigger className={cn(`${errors.format ? "border-red-500" : ""} dark:bg-gray-800`, !formData.format && "text-gray-400 dark:text-gray-500")}>
                    <SelectValue placeholder="Select format" />
                  </SelectTrigger>
                  <SelectContent>
                    {FORMATS.map((fmt) => <SelectItem key={fmt.value} value={fmt.value}>{fmt.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>

              {/* Timezone */}
              <div className="space-y-2">
                <Label>Timezone</Label>
                <Select value={formData.timezone} onValueChange={(v) => handleInputChange("timezone", v)}>
                  <SelectTrigger className="dark:bg-gray-800"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {TIMEZONE_OPTIONS.map((tz) => <SelectItem key={tz.value} value={tz.value}>{tz.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>

              {/* Platform (Online) */}
              {formData.format === "Virtual" && (
                <div className="space-y-2">
                  <Label>Platform <span className="text-red-500">*</span></Label>
                  <Select value={formData.platform} onValueChange={(v) => handleInputChange("platform", v)}>
                    <SelectTrigger className={`${errors.platform ? "border-red-500" : ""} dark:bg-gray-800`}>
                      <SelectValue placeholder="Select platform" />
                    </SelectTrigger>
                    <SelectContent>
                      {PLATFORMS.map((p) => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  {formData.platform === "Other" && (
                    <Input placeholder="Enter platform name" value={formData.customPlatform}
                      onChange={(e) => handleInputChange("customPlatform", e.target.value)}
                      className={errors.customPlatform ? "border-red-500" : ""} />
                  )}
                </div>
              )}

              {/* Address (In-Person / Online & In-Person) */}
              {(formData.format === "In-Person" || formData.format === "Virtual & In-Person") && (
                <div className="space-y-2 md:col-span-2">
                  <Label>Location <span className="text-red-500">*</span></Label>
                  <AddressSearch value={formData.address} onChange={(v) => handleInputChange("address", v)} onLocationSelect={handleLocationSelect} />
                </div>
              )}
            </div>

            {/* RSVP Link — shown only when a format that uses a link is selected */}
            {(formData.format === "Virtual" || formData.format === "Virtual & In-Person") && (
              <div className="space-y-2">
                <Label>Meeting Link <span className="text-red-500">*</span></Label>
                <Input value={formData.meetingLink} onChange={(e) => handleInputChange("meetingLink", e.target.value)}
                  placeholder="https://" className={errors.meetingLink ? "border-red-500" : ""} />
              </div>
            )}

            {/* Description */}
            <div className="space-y-2">
              <Label>Description</Label>
              <Textarea value={formData.description} onChange={(e) => handleInputChange("description", e.target.value)}
                rows={3} placeholder={DEFAULT_MEETING_DESCRIPTION} maxLength={MAX_DESCRIPTION_LENGTH} />
              <div className="flex justify-end">
                <span className={cn(
                  "text-xs tabular-nums",
                  formData.description.length >= MAX_DESCRIPTION_LENGTH
                    ? "text-red-500 font-medium"
                    : formData.description.length >= MAX_DESCRIPTION_LENGTH * 0.9
                      ? "text-amber-500"
                      : "text-muted-foreground"
                )}>
                  {formData.description.length}/{MAX_DESCRIPTION_LENGTH}
                </span>
              </div>
            </div>

            {/* Max Attendees — optional, and no number is assumed until one is
                typed; when one is, 1 is the floor (see handleMaxAttendeesChange). */}
            <div className="space-y-2">
              <Label htmlFor="maxAttendees">
                Max Attendees{" "}
                <span className="font-normal text-muted-foreground">(Optional)</span>
              </Label>
              <Input
                id="maxAttendees"
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                value={formData.maxAttendees}
                onChange={(e) => handleMaxAttendeesChange(e.target.value)}
                onKeyDown={(e) => {
                  // A capacity is a whole number of at least 1: the browser's
                  // number input would otherwise accept "-", "." and "e".
                  if (["-", "+", ".", "e", "E"].includes(e.key)) e.preventDefault();
                }}
                placeholder="Enter max attendees"
              />
            </div>

            {/* Language — a checkbox per language, but only ONE can be ticked:
                ticking the other moves the choice, and the ticked one cannot be
                cleared (a meeting always has a language). English by default. */}
            <div className="space-y-2">
              <Label>Language</Label>
              <div className="flex flex-wrap items-center gap-4">
                {LANGUAGE_OPTIONS.map((lang) => (
                  <label
                    key={lang}
                    htmlFor={`meeting-language-${lang}`}
                    className="flex cursor-pointer items-center gap-2 text-sm"
                  >
                    <Checkbox
                      id={`meeting-language-${lang}`}
                      checked={formData.language === lang}
                      onCheckedChange={(checked) => {
                        // Only a tick counts: unticking the chosen language would
                        // leave none selected, so it is ignored.
                        if (checked === true) handleInputChange("language", lang);
                      }}
                    />
                    <span>{lang}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Benefits Category — checkboxes, one at a time, and optional. "All
                Benefits" covers a session for every hub; the plan's own Custom
                benefit is listed under the name the advisor gave it. */}
            <div className="space-y-2">
              <Label>Benefits Category</Label>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                {benefitsCategoryOptions.map((option) => (
                  <label
                    key={option.key}
                    htmlFor={`meeting-benefits-category-${option.key}`}
                    className="flex cursor-pointer items-center gap-2 text-sm"
                  >
                    <Checkbox
                      id={`meeting-benefits-category-${option.key}`}
                      checked={isBenefitsCategoryChecked(
                        option.category,
                        option.customName,
                      )}
                      onCheckedChange={() =>
                        toggleBenefitsCategory(option.category, option.customName)
                      }
                    />
                    <span>{option.label}</span>
                  </label>
                ))}
              </div>
              {/* Ticking "Other" lets the advisor name it. The name is stored in
                  `customBenefitsCategory`, so the meeting card reads it in place
                  of the bare word "Other". */}
              {isBenefitsCategoryChecked("Other") && (
                <Input
                  id="meeting-benefits-category-other-name"
                  aria-label="Other benefit category name"
                  placeholder="Name this benefit category"
                  value={formData.customBenefitsCategory}
                  onChange={(e) =>
                    handleInputChange("customBenefitsCategory", e.target.value)
                  }
                  className="max-w-sm"
                />
              )}
            </div>

            {/* Pinned to the bottom of the scrolling dialog: the form is long
                enough to scroll, and the Save/Cancel pair used to travel out of
                view. `-mx-6` is the horizontal half of the dialog's padding (the
                bottom half is removed on DialogContent), so the bar is a full-width
                footer edge; the translucent background keeps fields from showing
                through as they pass under it. */}
            <DialogFooter className="sticky bottom-0 z-10 -mx-6 mt-4 items-center justify-end gap-2 border-t border-border/60 bg-background/95 px-6 py-4 backdrop-blur supports-[backdrop-filter]:bg-background/85">
              <Button type="button" variant="outline" onClick={() => setMeetingModalOpen(false)}>Cancel</Button>
              {!editingMeetingId && (
                <Button type="button" variant="secondary" onClick={handleSaveAsDraft} disabled={isSubmitting}>
                  Save as Draft
                </Button>
              )}
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? "Saving..." : editingMeetingId ? "Update Meeting" : "Schedule Meeting"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Post-Save Dialog — ask if user wants to duplicate */}
      <Dialog open={postSaveDialogOpen} onOpenChange={(open) => { setPostSaveDialogOpen(open); if (!open) { setPostSaveView("created"); resetDuplicateChanges(); } }}>
        <DialogContent className="max-w-md max-h-[80vh] overflow-y-auto">
          {postSaveView === "created" ? (
            <div key="created">
              <DialogHeader>
                <div className="flex justify-center mb-2">
                  <div className="w-12 h-12 rounded-full bg-green-100 dark:bg-green-900/30 flex items-center justify-center">
                    <CheckCircle className="h-6 w-6 text-green-600 dark:text-green-400" />
                  </div>
                </div>
                <DialogTitle>Meeting Created</DialogTitle>
                <DialogDescription>
                  The meeting has been successfully scheduled. Would you like to create a duplicate of this meeting?
                </DialogDescription>
              </DialogHeader>
              <DialogFooter className="gap-2">
                {createdMeetingId && (
                  <Button
                    variant="outline"
                    className="gap-1.5"
                    onClick={() => {
                      setShareMeetingId(createdMeetingId);
                      setPostSaveDialogOpen(false);
                    }}
                  >
                    <Share2 className="h-4 w-4" />
                    Share meeting
                  </Button>
                )}
                <Button variant="outline" onClick={startDuplicate}>
                  Yes, duplicate
                </Button>
                <Button onClick={() => { resetMeetingForm(); setPostSaveDialogOpen(false); setCreatedMeetingId(null); }}>
                  No
                </Button>
              </DialogFooter>
            </div>
          ) : postSaveView === "choose" ? (
            /* Step 2 — what may the duplicate change? Only these parts are
               offered, because everything else is copied from the meeting that
               was just saved. */
            <div key="choose" className="animate-in slide-in-from-right-5 duration-300">
              <DialogHeader>
                <div className="flex justify-center mb-2">
                  <div className="w-12 h-12 rounded-full bg-accent-blue/10 flex items-center justify-center">
                    <Copy className="h-6 w-6 text-accent-blue" />
                  </div>
                </div>
                {/* The duplicate is a TWO-step job; the success prompt before it
                    is not part of the count. */}
                <div className="flex justify-center">
                  <span
                    data-testid="duplicate-step"
                    className="rounded-full bg-accent-blue/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-accent-blue"
                  >
                    Step 1 of 2
                  </span>
                </div>
                <DialogTitle>Duplicate Meeting</DialogTitle>
                <DialogDescription>
                  What would you like to change for this duplicated meeting for {duplicateCompanyName}?
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3 py-2">
                <p className="text-sm text-muted-foreground">
                  Select all that apply. Everything else will be copied from the original meeting.
                </p>
                <div role="group" aria-label="Changes for the duplicated meeting" className="space-y-2">
                  {DUPLICATE_CHANGE_OPTIONS.map((option) => {
                    const checked = duplicateChanges[option.key];
                    return (
                      <label
                        key={option.key}
                        htmlFor={`duplicate-change-${option.key}`}
                        className={cn(
                          "flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors",
                          checked
                            ? "border-accent-blue/50 bg-accent-blue/5"
                            : "border-border/60 hover:border-accent-blue/30",
                        )}
                      >
                        <Checkbox
                          id={`duplicate-change-${option.key}`}
                          data-testid={`duplicate-change-${option.key}`}
                          checked={checked}
                          onCheckedChange={(next) => toggleDuplicateChange(option.key, next === true)}
                          className="mt-0.5"
                        />
                        <span className="text-sm font-medium leading-snug">{option.label}</span>
                      </label>
                    );
                  })}
                </div>
                {duplicateChangeError && (
                  <p
                    role="alert"
                    data-testid="duplicate-change-error"
                    className="text-xs font-medium text-destructive"
                  >
                    {DUPLICATE_CHANGE_REQUIRED_MESSAGE}
                  </p>
                )}
              </div>
              <DialogFooter className="gap-2 pt-2">
                <Button type="button" variant="outline" onClick={closePostSaveDialog}>
                  Cancel
                </Button>
                {/* `aria-disabled` rather than `disabled` — see handleDuplicateContinue. */}
                <Button
                  type="button"
                  onClick={handleDuplicateContinue}
                  aria-disabled={!hasDuplicateChange}
                  data-testid="duplicate-continue"
                  className={cn(!hasDuplicateChange && "cursor-not-allowed opacity-50")}
                >
                  Continue
                </Button>
              </DialogFooter>
            </div>
          ) : (
            /* Step 3 — the duplicate form, showing ONLY the parts ticked in step 2. */
            <div key="duplicate" className="animate-in slide-in-from-right-5 duration-300">
              <DialogHeader>
                <div className="flex justify-center mb-2">
                  <div className="w-12 h-12 rounded-full bg-accent-blue/10 flex items-center justify-center">
                    <Copy className="h-6 w-6 text-accent-blue" />
                  </div>
                </div>
                <div className="flex justify-center">
                  <span
                    data-testid="duplicate-step"
                    className="rounded-full bg-accent-blue/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-accent-blue"
                  >
                    Step 2 of 2
                  </span>
                </div>
                <DialogTitle>Duplicate Meeting</DialogTitle>
                <DialogDescription>
                  Change only what you picked. Everything else is copied from the original meeting.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4 py-2">
                {/* The duplicate as it stands — the sections below are the parts
                    being changed, so this stays a read-only receipt. */}
                <div className="bg-muted/50 rounded-lg p-3 border border-border/60">
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                    <span className="text-muted-foreground">Meeting Type:</span>
                    <span className="font-medium truncate" title={getMeetingTypeLabel(formData)}>
                      {getMeetingTypeLabel(formData)}
                    </span>
                    <span className="text-muted-foreground">Duration:</span>
                    <span className="font-medium">{formData.duration || "—"}</span>
                    <span className="text-muted-foreground">Plan:</span>
                    <span className="font-medium truncate">{formData.client || "—"}</span>
                    <span className="text-muted-foreground">Date:</span>
                    <span className="font-medium">{formData.date ? format(parseLocalDate(formData.date), "PPP") : "—"}</span>
                    <span className="text-muted-foreground">Time:</span>
                    <span className="font-medium">
                      {formData.time
                        ? `${formatTime12h(formData.time)}${formData.endTime ? ` – ${formatTime12h(formData.endTime)}` : ""}`
                        : "—"}
                    </span>
                    <span className="text-muted-foreground">Language:</span>
                    <span className="font-medium">{formData.language || "—"}</span>
                    <span className="text-muted-foreground">Benefit Category:</span>
                    <span className="font-medium truncate">
                      {formData.benefitsCategory === "Other" &&
                      formData.customBenefitsCategory
                        ? formData.customBenefitsCategory
                        : formData.benefitsCategory || "—"}
                    </span>
                  </div>
                </div>

                {/* Meeting topic — the meeting type, plus the description that
                    explains it. */}
                {duplicateChanges.topic && (
                  <div className="space-y-4 rounded-lg border border-border/60 p-3">
                    <div className="space-y-2">
                      <Label>Meeting Type <span className="text-red-500">*</span></Label>
                      <Select value={formData.meetingType} onValueChange={(v) => handleInputChange("meetingType", v)}>
                        <SelectTrigger className={`${errors.meetingType ? "border-red-500" : ""} dark:bg-gray-800`}>
                          <SelectValue placeholder="Select type" />
                        </SelectTrigger>
                        <SelectContent>
                          {allMeetingTypes.map((type) => (
                            <SelectItem key={type.value} value={type.value}>{type.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {formData.meetingType === "Custom" && (
                        <Input placeholder="Enter custom meeting type" value={formData.customMeetingType}
                          onChange={(e) => handleInputChange("customMeetingType", e.target.value)}
                          className={errors.customMeetingType ? "border-red-500" : ""} />
                      )}
                    </div>
                    <div className="space-y-2">
                      <Label>Description</Label>
                      <Textarea
                        value={formData.description}
                        onChange={(e) => handleInputChange("description", e.target.value)}
                        rows={3}
                        placeholder={DEFAULT_MEETING_DESCRIPTION}
                        maxLength={MAX_DESCRIPTION_LENGTH}
                      />
                      <div className="flex justify-end">
                        <span className={cn(
                          "text-xs tabular-nums",
                          formData.description.length >= MAX_DESCRIPTION_LENGTH
                            ? "text-red-500 font-medium"
                            : formData.description.length >= MAX_DESCRIPTION_LENGTH * 0.9
                              ? "text-amber-500"
                              : "text-muted-foreground"
                        )}>
                          {formData.description.length}/{MAX_DESCRIPTION_LENGTH}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Date and/or time — the inherited slot, pre-filled, so only the
                    part being changed needs a visit. */}
                {duplicateChanges.dateTime && (
                  <div className="space-y-4 rounded-lg border border-border/60 p-3">
                    <div className="space-y-2">
                      <Label>Date</Label>
                      <Popover open={datePickerOpen} onOpenChange={(open) => { setDatePickerOpen(open); if (open) setTempDate(formData.date); }}>
                        <PopoverTrigger asChild>
                          <Button variant="outline" className={`w-full justify-start text-left font-normal ${!formData.date && "text-muted-foreground"} ${errors.date ? "border-red-500" : ""} dark:bg-gray-800`}>
                            <Calendar className="mr-2 h-4 w-4" />
                            {formData.date ? format(parseLocalDate(formData.date), "PPP") : "Pick a date"}
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-auto p-0" align="start" side="top">
                          <div className="flex max-h-[70vh] flex-col overflow-hidden">
                            <div className="overflow-y-auto min-h-0">
                              <CalendarComponent mode="single" selected={tempDate ? parseLocalDate(tempDate) : undefined} onSelect={(d) => { if (d) setTempDate(format(d, "yyyy-MM-dd")); }} disabled={(date) => isBefore(date, minSelectableDate)} initialFocus />
                            </div>
                            <div className="flex items-center justify-end gap-2 p-3 border-t border-border shrink-0">
                              <Button type="button" size="sm" variant="outline" onClick={() => setDatePickerOpen(false)}>Cancel</Button>
                              <Button type="button" size="sm" onClick={() => { if (tempDate) handleInputChange("date", tempDate); setDatePickerOpen(false); }}>OK</Button>
                            </div>
                          </div>
                        </PopoverContent>
                      </Popover>
                    </div>

                    {/* Start Time — same input as Schedule: type it, or pick from
                        the scrollable list, which centres the closest slot. */}
                    <div className="space-y-2">
                      <Label>Start Time <span className="text-red-500">*</span></Label>
                      <Popover open={timePickerOpen} onOpenChange={setTimePickerOpen}>
                        <div className="relative">
                          <Input
                            value={startTimeText}
                            onChange={(e) => handleStartTimeTextChange(e.target.value)}
                            onBlur={handleStartTimeBlur}
                            onFocus={() => setTimePickerOpen(true)}
                            onKeyDown={(e) => { if (e.key === "Enter") setTimePickerOpen(false); }}
                            placeholder="e.g. 1:30pm"
                            className={`pr-9 ${errors.time ? "border-red-500 focus:border-red-500 focus:ring-red-500/20" : ""} dark:bg-gray-800`}
                          />
                          <PopoverTrigger asChild>
                            <button
                              type="button"
                              aria-label="Pick start time"
                              onClick={(e) => { e.preventDefault(); setTimePickerOpen(true); }}
                              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground"
                            >
                              <Clock className="h-4 w-4" />
                            </button>
                          </PopoverTrigger>
                        </div>
                        <PopoverContent className="w-56 p-1" align="end" side="bottom">
                          <div
                            ref={startTimeListRef}
                            className="max-h-[160px] overflow-y-auto overscroll-contain pr-1 [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-gray-300 dark:[&::-webkit-scrollbar-thumb]:bg-gray-600 [&::-webkit-scrollbar-track]:bg-transparent"
                            style={{ scrollbarWidth: "thin" }}
                            onWheel={(e) => e.stopPropagation()}
                          >
                            {TIME_OPTIONS.map((opt, index) => {
                              const isHighlighted = startTimeHighlightIndex === index;
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  onClick={() => { applyStartTime(opt.value); setStartTimeText(opt.label); setTimePickerOpen(false); }}
                                  className={`w-full rounded-md px-3 py-1.5 text-left text-sm transition-colors ${isHighlighted ? "bg-accent-blue/20 text-accent-blue font-medium" : "hover:bg-muted"}`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </PopoverContent>
                      </Popover>
                    </div>

                    {/* End Time — pickable only once a start time exists, and
                        limited to later slots, each showing the resulting
                        duration. */}
                    <div className="space-y-2">
                      <Label>End Time <span className="text-red-500">*</span></Label>
                      <Popover open={endTimePickerOpen} onOpenChange={setEndTimePickerOpen}>
                        <div className="relative">
                          <Input
                            value={endTimeText}
                            onChange={(e) => handleEndTimeTextChange(e.target.value)}
                            onBlur={handleEndTimeBlur}
                            onFocus={() => { if (formData.time) setEndTimePickerOpen(true); }}
                            onKeyDown={(e) => { if (e.key === "Enter") setEndTimePickerOpen(false); }}
                            placeholder="e.g. 2:00pm"
                            disabled={!formData.time}
                            className={`pr-9 ${errors.endTime ? "border-red-500 focus:border-red-500 focus:ring-red-500/20" : ""} dark:bg-gray-800`}
                          />
                          <PopoverTrigger asChild>
                            <button
                              type="button"
                              aria-label="Pick end time"
                              disabled={!formData.time}
                              onClick={(e) => { e.preventDefault(); if (formData.time) setEndTimePickerOpen(true); }}
                              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              <Clock className="h-4 w-4" />
                            </button>
                          </PopoverTrigger>
                        </div>
                        <PopoverContent className="w-64 p-1" align="end" side="bottom">
                          <div
                            ref={endTimeListRef}
                            className="max-h-[160px] overflow-y-auto overscroll-contain pr-1 [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-gray-300 dark:[&::-webkit-scrollbar-thumb]:bg-gray-600 [&::-webkit-scrollbar-track]:bg-transparent"
                            style={{ scrollbarWidth: "thin" }}
                            onWheel={(e) => e.stopPropagation()}
                          >
                            {endTimeOptions.map((opt, index) => {
                              const isHighlighted = endTimeHighlightIndex === index;
                              const durationLabel = formatMeetingDuration(minutesBetweenTimes(formData.time, opt.value));
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  onClick={() => { applyEndTime(opt.value); setEndTimeText(opt.label); setEndTimePickerOpen(false); }}
                                  className={`w-full flex items-center justify-between gap-2 rounded-md px-3 py-1.5 text-left text-sm transition-colors ${isHighlighted ? "bg-accent-blue/20 text-accent-blue font-medium" : "hover:bg-muted"}`}
                                >
                                  <span>{opt.label}</span>
                                  {durationLabel && (
                                    <span className="text-xs text-muted-foreground shrink-0">({durationLabel})</span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </PopoverContent>
                      </Popover>
                    </div>

                    {formData.duration && (
                      <div className="flex items-center gap-2 rounded-md border border-border/60 bg-muted/40 px-3 py-2">
                        <Clock className="h-4 w-4 text-muted-foreground" />
                        <span className="text-sm font-medium text-foreground">{formData.duration}</span>
                      </div>
                    )}
                  </div>
                )}

                {/* Meeting format — Online or In Person, plus the platform an
                    online meeting happens on. */}
                {duplicateChanges.format && (
                  <div className="space-y-4 rounded-lg border border-border/60 p-3">
                    <div className="space-y-2">
                      <Label>Format <span className="text-red-500">*</span></Label>
                      <Select value={formData.format || undefined} onValueChange={(v) => handleInputChange("format", v)}>
                        <SelectTrigger className={cn(`${errors.format ? "border-red-500" : ""} dark:bg-gray-800`, !formData.format && "text-gray-400 dark:text-gray-500")}>
                          <SelectValue placeholder="Select format" />
                        </SelectTrigger>
                        <SelectContent>
                          {FORMATS.map((fmt) => <SelectItem key={fmt.value} value={fmt.value}>{fmt.label}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    {formData.format === "Virtual" && (
                      <div className="space-y-2">
                        <Label>Platform <span className="text-red-500">*</span></Label>
                        <Select value={formData.platform} onValueChange={(v) => handleInputChange("platform", v)}>
                          <SelectTrigger className={`${errors.platform ? "border-red-500" : ""} dark:bg-gray-800`}>
                            <SelectValue placeholder="Select platform" />
                          </SelectTrigger>
                          <SelectContent>
                            {PLATFORMS.map((p) => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}
                          </SelectContent>
                        </Select>
                        {formData.platform === "Other" && (
                          <Input placeholder="Enter platform name" value={formData.customPlatform}
                            onChange={(e) => handleInputChange("customPlatform", e.target.value)}
                            className={errors.customPlatform ? "border-red-500" : ""} />
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Location — the address for an in-person meeting, the link for a
                    online one. Also shown when only the FORMAT is being changed:
                    switching to In-Person (or to Online) needs the address / link
                    that goes with it, and the API would reject a field the advisor
                    could not see. */}
                {(duplicateChanges.location || duplicateChanges.format) &&
                  (formData.format === "In-Person" || formData.format === "Virtual & In-Person") && (
                    <div className="space-y-2 rounded-lg border border-border/60 p-3">
                      <Label>Location {duplicateChanges.location && <span className="text-red-500">*</span>}</Label>
                      <AddressSearch value={formData.address} onChange={(v) => handleInputChange("address", v)} onLocationSelect={handleLocationSelect} />
                      {formData.address && (
                        <p className="text-xs text-muted-foreground">{formData.address}, {formData.city}, {formData.state} {formData.zip}</p>
                      )}
                    </div>
                  )}
                {(duplicateChanges.location || duplicateChanges.format) &&
                  (formData.format === "Virtual" || formData.format === "Virtual & In-Person") && (
                    <div className="space-y-2 rounded-lg border border-border/60 p-3">
                      <Label>Meeting Link {duplicateChanges.location && <span className="text-red-500">*</span>}</Label>
                      <Input value={formData.meetingLink} onChange={(e) => handleInputChange("meetingLink", e.target.value)}
                        placeholder="https://" className={errors.meetingLink ? "border-red-500" : ""} />
                    </div>
                  )}

                {/* Language */}
                {duplicateChanges.language && (
                  <div className="space-y-2 rounded-lg border border-border/60 p-3">
                    <Label>Language</Label>
                    <Select value={formData.language || undefined} onValueChange={(v) => handleInputChange("language", v)}>
                      <SelectTrigger className="dark:bg-gray-800"><SelectValue placeholder="Select language" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="English">English</SelectItem>
                        <SelectItem value="Spanish">Spanish</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
              <DialogFooter className="gap-2 pt-4">
                <Button type="button" variant="outline" onClick={() => setPostSaveView("choose")}>Back</Button>
                <Button type="button" variant="outline" onClick={closePostSaveDialog}>Cancel</Button>
                <Button type="button" onClick={handleCreateDuplicate} disabled={isSubmitting}>
                  {isSubmitting ? "Duplicating..." : "Create Duplicate"}
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Day Drawer (Calendar view) */}
      <MeetingDayDrawer
        open={dayDrawerOpen}
        onOpenChange={setDayDrawerOpen}
        dateKey={selectedDay}
        meetings={dayMeetings}
        onAdd={handleDrawerAdd}
        onEdit={handleDrawerEdit}
        onDuplicate={handleDrawerDuplicate}
        onDelete={handleDrawerDelete}
        onShare={(meeting) => setShareMeetingId(meeting.id)}
      />

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        open={deleteConfirmOpen}
        onOpenChange={setDeleteConfirmOpen}
        onConfirm={handleConfirmDelete}
        title="Delete Meeting"
        description={`Are you sure you want to delete "${meetingToDelete?.title ?? "this meeting"}"? This action cannot be undone.`}
        confirmText="Delete"
        cancelText="Cancel"
        variant="destructive"
        isLoading={!!deletingMeetingId}
      />

      {/* Share Meeting & Resources — the Copy for Email / Calendar Invite flow */}
      <ShareMeetingDialog
        open={Boolean(shareMeetingId)}
        onOpenChange={(open) => {
          if (!open) setShareMeetingId(null);
        }}
        meetingId={shareMeetingId}
      />

      {/* Create Flyer — the same MarketingAssetModal workflow as Communications >
          Marketing, hosted here so the advisor stays on the Meetings page. The
          card's meeting pre-fills the Meeting Based picker and the Topical
          category. */}
      {selectedPlan && (
        <MarketingAssetModal
          open={flyerModalOpen}
          onOpenChange={(open) => {
            setFlyerModalOpen(open);
            if (!open) {
              setFlyerMeeting(null);
              setFlyerPreviewAsset(null);
              setFlyerEditingAsset(null);
            }
          }}
          assetType="flyer"
          planName={selectedPlanDisplayName}
          planId={selectedPlan}
          initialMeeting={flyerMeeting}
          editingAsset={flyerEditingAsset || flyerPreviewAsset}
          previewOnly={!!flyerPreviewAsset}
          onEditFromPreview={() => {
            setFlyerEditingAsset(flyerPreviewAsset);
            setFlyerPreviewAsset(null);
          }}
          onViewMeetingFlyer={(asset) => {
            setFlyerEditingAsset(null);
            setFlyerPreviewAsset(asset);
          }}
          onEditMeetingFlyer={(asset) => {
            setFlyerEditingAsset(asset);
            setFlyerPreviewAsset(null);
          }}
          onSave={() => { void refreshMarketingFlyers(); }}
        />
      )}

      {/* Loading dialog shown while the selected plan's data is loading */}
      <PlanChangeLoadingDialog open={isPlanLoading} />
    </div>
  );
}


