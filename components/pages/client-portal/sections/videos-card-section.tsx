"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { createPortal } from "react-dom";
import { format } from "date-fns";
import {
  ArrowUpRight,
  Calendar,
  CalendarClock,
  Clock,
  History,
  Languages,
  MapPin,
  MessageCircle,
  Play,
  PlayCircle,
  X,
  type LucideIcon,
} from "lucide-react";
import { Dialog, DialogContent, DialogClose } from "@/components/ui/dialog";
import {
  useWebinarHoverPreview,
  type HoverPreviewSubject,
} from "@/hooks/useWebinarHoverPreview";
import { WebinarHoverPreviewLayer } from "@/components/webinars/webinar-hover-preview";
import { cn } from "@/lib/utils";
import { onBrandTextColor } from "@/lib/color-utils";
import { portalRadiusValue } from "@/lib/typography-themes";
import { PORTAL_MEETINGS_CHANGED } from "@/lib/portal-data-events";
import { VideoCarousel } from "./video-carousel";
import { VideoFeaturePlayer } from "./video-feature-player";

/**
 * The empty state shared by the three meeting/webinar sections.
 *
 * An empty section is a normal, expected state — not an error — so it reads as an
 * intentional invitation rather than a broken placeholder: one centred card, a
 * brand-tinted icon, a plain-language heading, and a short line on what will appear
 * here. Keeping one component means all three sections feel the same and the copy
 * can't drift apart.
 */
function SectionEmptyState({
  icon: Icon,
  title,
  description,
  hint,
  brandColor = "#1F3A60",
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  /** Optional short nudge, e.g. "Check back soon". */
  hint?: string;
  brandColor?: string;
}) {
  return (
    <div
      className="mx-auto flex w-full max-w-lg flex-col items-center rounded-2xl border border-gray-100 bg-gray-50/70 px-6 py-10 text-center"
      // Empty states match the cards they stand in for.
      style={{ borderRadius: portalRadiusValue(2) }}
    >
      <span
        className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-white shadow-sm ring-1 ring-gray-100"
        style={{ color: brandColor }}
      >
        <Icon className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
      </span>
      <p className="text-base font-semibold text-gray-900">{title}</p>
      <p className="mt-1 max-w-md text-sm leading-relaxed text-gray-500">
        {description}
      </p>
      {hint ? (
        <p className="mt-3 text-[11px] font-medium uppercase tracking-wide text-gray-400">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export interface UpcomingWebinar {
  id?: number | string;
  title: string;
  date: string;
  time?: string;
  format?: string;
  meetingFormat?: string;
  platform?: string;
  link?: string;
  location?: string;
  /** Prefer this for REGISTER when set (plan meetings). */
  registrationLink?: string;
  replayLink?: string;
  isPast?: boolean;
  description?: string;
  duration?: string;
  language?: string;
}

type WebinarLanguage = "EN" | "ES";

export interface WebinarReplay {
  id: number | string;
  /** The plan this video belongs to (ObjectId) — identifies it to the on-demand file fetch. */
  clientId?: string;
  title: string;
  /** Advisor-authored copy from the Upload Video modal (200 char cap). */
  description?: string;
  duration?: string;
  isPopular?: boolean;
  thumbnail?: string;
  videoUrl?: string | null;
  videoFileUrl?: string | null;
  /**
   * True when an uploaded file exists. List responses report the file's presence
   * (and size) without the multi-MB base64 payload, which is fetched on play.
   */
  hasVideoFile?: boolean;
  eventDate?: Date | string;
  /**
   * When the advisor uploaded the video — what the videos rail orders by (newest
   * first). Distinct from `eventDate`, which is the date the row *is about* and is
   * what the News & Events band sorts on.
   */
  createdAt?: Date | string;
  language?: WebinarLanguage;
}

interface RecentMessage {
  id: number;
  sender: string;
  time: string;
  message: string;
  avatar: string;
}

interface VideosCardSectionProps {
  brandColor?: string;
  secondaryColor?: string;
  clientId?: string;
  onLoadComplete?: () => void;
  /** Render the "Past Meetings" band. Defaults to true. */
  showPastMeetings?: boolean;
}

const parseLocalDate = (dateStr: string): Date => {
  if (dateStr.match(/^\d{4}-\d{2}-\d{2}$/)) {
    const [year, month, day] = dateStr.split("-").map(Number);
    return new Date(year, month - 1, day);
  }
  return new Date(dateStr);
};

export function hubDateKey(iso: string) {
  if (iso.match(/^\d{4}-\d{2}-\d{2}$/)) return iso;
  return iso.slice(0, 10);
}

/** True when the value is a usable web URL for the Register/Join CTA. */
function hasWebUrlPrefix(s: string) {
  return /^https?:\/\//i.test(s);
}

/**
 * Pasted links often omit https://. Turn bare host/path forms into a valid
 * `https://…` URL so the portal Register button can enable and navigate.
 */
export function coerceToHttpUrl(s: string): string | undefined {
  const t = s.trim();
  if (!t) return undefined;
  if (hasWebUrlPrefix(t)) return t;
  if (/\s/.test(t) || t.length < 4 || !t.includes(".")) return undefined;
  if (/^[\w+.-]+:/.test(t)) return undefined;
  return `https://${t}`;
}

export function firstRegisterableUrl(...candidates: (string | undefined)[]) {
  for (const c of candidates) {
    if (!c) continue;
    const u = hasWebUrlPrefix(c) ? c.trim() : coerceToHttpUrl(c);
    if (u && hasWebUrlPrefix(u)) return u;
  }
  return undefined;
}

/** Convert 24h time string to 12h AM/PM format */
export function formatTime12h(time24: string): string {
  if (!time24) return "";
  const [hour24, minute] = time24.split(":").map(Number);
  if (isNaN(hour24) || isNaN(minute)) return time24;
  const ampm = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 === 0 ? 12 : hour24 > 12 ? hour24 - 12 : hour24;
  return `${hour12}:${minute.toString().padStart(2, "0")} ${ampm}`;
}

export function mapHubMeetingToWebinar(
  m: Record<string, unknown>,
  isPast: boolean,
): UpcomingWebinar | null {
  const title = typeof m.meeting === "string" ? m.meeting : "";
  const dateRaw = typeof m.date === "string" ? m.date : "";
  const time = typeof m.time === "string" ? m.time : "";
  if (!title || !dateRaw || !time) return null;

  const reg =
    typeof m.registrationUrl === "string" ? m.registrationUrl.trim() : "";
  const meetLink =
    typeof m.meetingLink === "string" ? m.meetingLink.trim() : "";
  const loc = typeof m.hubLocation === "string" ? m.hubLocation.trim() : "";
  const replay = typeof m.replayUrl === "string" ? m.replayUrl.trim() : "";
  const meetingType =
    typeof m.meetingType === "string" ? m.meetingType : "General";
  const tz =
    typeof m.timezone === "string" && m.timezone.trim()
      ? m.timezone.trim()
      : "";
  const description =
    typeof m.description === "string" && m.description.trim()
      ? m.description.trim()
      : "";
  const duration =
    typeof m.duration === "string" && m.duration.trim()
      ? m.duration.trim()
      : "";
  const language =
    typeof m.language === "string" && m.language.trim()
      ? m.language.trim()
      : "";
  const meetingFormat =
    typeof m.format === "string" && m.format.trim() ? m.format.trim() : "";
  const platform =
    typeof m.platform === "string" && m.platform.trim()
      ? m.platform.trim()
      : "";

  const isUrl = (s: string) => hasWebUrlPrefix(s);
  const locAsLink = loc && isUrl(loc) ? loc : undefined;
  const registerUrl = firstRegisterableUrl(reg, meetLink, locAsLink);

  return {
    id: typeof m.id === "string" ? m.id : undefined,
    title,
    date: format(parseLocalDate(hubDateKey(dateRaw)), "MM/dd/yyyy"),
    time: tz ? `${formatTime12h(time)} (${tz})` : formatTime12h(time),
    format: meetingType,
    meetingFormat,
    platform,
    link: locAsLink,
    registrationLink: registerUrl,
    location: loc && !isUrl(loc) ? loc : undefined,
    replayLink: replay || undefined,
    isPast,
    description,
    duration,
    language,
  };
}

function isHttpUrl(s: string | undefined): s is string {
  return Boolean(s && /^https?:\/\//i.test(s.trim()));
}

export function UpcomingWebinarCard({
  webinar,
  secondaryColor,
}: {
  webinar: UpcomingWebinar;
  secondaryColor?: string;
}) {
  const accentColor = secondaryColor ?? "#C9A961";
  const registerHref = (
    webinar.registrationLink?.trim() ||
    webinar.link?.trim() ||
    ""
  ).trim();
  const canRegister = isHttpUrl(registerHref);
  const locationLabel = webinar.location?.trim();
  const timeLabel = webinar.time || "";
  const formatLabel = webinar.format || "Group Sessions";
  const isPast = Boolean(webinar.isPast);
  const replayHref = webinar.replayLink?.trim();
  const canReplay = isHttpUrl(replayHref);
  const hasDescription = Boolean(webinar.description?.trim());
  const hasDuration = Boolean(webinar.duration?.trim());
  const hasLanguage = Boolean(webinar.language?.trim());
  const hasMeetingFormat = Boolean(webinar.meetingFormat?.trim());
  const hasPlatform = Boolean(webinar.platform?.trim());

  return (
    <div
      className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden flex flex-col h-full"
      // Webinar cards wear the typography theme's corners.
      style={{ borderRadius: portalRadiusValue(1.5) }}
    >
      {/* Top accent bar */}
      <div
        style={{ backgroundColor: accentColor }}
        className="h-2 w-full shrink-0"
      />

      {/* Header: icon + format + title combined */}
      <div className="flex items-center gap-3 px-6 pt-6 pb-3">
        <div
          className="inline-flex p-2.5 rounded-lg shrink-0"
          style={{ backgroundColor: accentColor + "18" }}
        >
          <Calendar className="w-5 h-5" style={{ color: accentColor }} />
        </div>
        <div className="min-w-0 flex-1">
          <span
            className="text-sm font-semibold uppercase tracking-wider"
            style={{ color: accentColor }}
          >
            {formatLabel}
          </span>
          {/* The session's own name. Without it the card only ever read
              "Group Sessions" and never said which meeting it was. */}
          <h3 className="mt-1 text-lg font-semibold text-[#002B5B] leading-snug">
            {webinar.title}
          </h3>
        </div>
      </div>

      {/* Content body */}
      <div className="px-6 pb-4 flex-1 space-y-4">
        {/* Description — show actual content from the meeting, fall back to defaults */}
        {hasDescription ? (
          <div className="text-sm text-gray-600 leading-relaxed line-clamp-4">
            {webinar.description}
          </div>
        ) : (
          <div className="text-sm text-gray-600 space-y-2 leading-relaxed">
            <p>
              Join us for this informative session covering key plan features
              and strategies to help you make informed decisions about your
              benefits.
            </p>
            <p className="font-semibold text-gray-800">
              What we&rsquo;ll cover:
            </p>
            <ul className="list-disc list-inside space-y-1 text-gray-600">
              <li>Plan features and investment options</li>
              <li>How to make the most of your benefits</li>
              <li>Key dates and deadlines</li>
              <li>Resources available to help</li>
            </ul>
          </div>
        )}

        {/* Details */}
        <div className="space-y-3 pt-2 border-t border-gray-100">
          {webinar.date && (
            <div className="flex items-center gap-2.5 text-sm text-gray-700">
              <Calendar
                className="w-4 h-4 shrink-0"
                style={{ color: accentColor }}
              />
              <span className="w-[88px] shrink-0 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                Date
              </span>
              <span className="font-medium">{webinar.date}</span>
            </div>
          )}
          {timeLabel && (
            <div className="flex items-center gap-2.5 text-sm text-gray-700">
              <Clock
                className="w-4 h-4 shrink-0"
                style={{ color: accentColor }}
              />
              <span className="w-[88px] shrink-0 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                Start Time
              </span>
              <span className="font-medium">{timeLabel}</span>
            </div>
          )}
          {hasDuration && (
            <div className="flex items-center gap-2.5 text-sm text-gray-700">
              <Clock
                className="w-4 h-4 shrink-0"
                style={{ color: accentColor }}
              />
              <span className="w-[88px] shrink-0 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                Duration
              </span>
              <span className="font-medium">{webinar.duration}</span>
            </div>
          )}
          {hasMeetingFormat && (
            <div className="flex items-center gap-2.5 text-sm text-gray-700">
              <MapPin
                className="w-4 h-4 shrink-0"
                style={{ color: accentColor }}
              />
              <span className="w-[88px] shrink-0 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                Format
              </span>
              <span>
                {hasPlatform
                  ? `${webinar.meetingFormat} · ${webinar.platform}`
                  : webinar.meetingFormat}
              </span>
            </div>
          )}
          {hasLanguage && (
            <div className="flex items-center gap-2.5 text-sm text-gray-700">
              <Languages
                className="w-4 h-4 shrink-0"
                style={{ color: accentColor }}
              />
              <span className="w-[88px] shrink-0 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                Language
              </span>
              <span>{webinar.language}</span>
            </div>
          )}
          {locationLabel && (
            <div className="flex items-center gap-2.5 text-sm text-gray-700">
              <MapPin
                className="w-4 h-4 shrink-0"
                style={{ color: accentColor }}
              />
              <span>{locationLabel}</span>
            </div>
          )}
        </div>
      </div>

      {/* CTA footer — the label takes the on-brand colour of the accent fill, so a
          light accent gets a dark label and a coloured one white. */}
      <div className="px-6 pb-6 pt-0">
        {isPast ? (
          canReplay ? (
            <a
              href={replayHref}
              target="_blank"
              rel="noopener noreferrer"
              className="flex w-full items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold uppercase tracking-wide rounded-lg transition-opacity hover:opacity-90"
              style={{
                backgroundColor: accentColor,
                color: onBrandTextColor(accentColor),
              }}
            >
              <Clock className="w-4 h-4" />
              Watch replay
            </a>
          ) : (
            <p className="text-xs text-gray-400">Replay not available</p>
          )
        ) : canRegister ? (
          <a
            href={registerHref}
            target="_blank"
            rel="noopener noreferrer"
            className="flex w-full items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold uppercase tracking-wide rounded-lg transition-opacity hover:opacity-90"
            style={{
              backgroundColor: accentColor,
              color: onBrandTextColor(accentColor),
            }}
          >
            <ArrowUpRight className="w-4 h-4" />
            Register for this Session
          </a>
        ) : (
          <button
            disabled
            className="flex w-full items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold uppercase tracking-wide rounded-lg opacity-50 cursor-not-allowed"
            style={{
              backgroundColor: accentColor,
              color: onBrandTextColor(accentColor),
            }}
          >
            <ArrowUpRight className="w-4 h-4" />
            Register for this Session
          </button>
        )}
      </div>
    </div>
  );
}

// Example usage
export default function WebinarCardExample() {
  const exampleWebinar: UpcomingWebinar = {
    title: "Retirement Planning 101",
    date: "July 15, 2024",
    time: "2:00 PM ES",
    format: "On site, Virtual, Webinar",
    location: "Location or link",
    link: "#",
  };

  return (
    <div className="min-h-screen bg-gray-50 p-8">
      <div className="max-w-6xl mx-auto">
        <h2 className="text-4xl font-bold text-[#002B5B] mb-8 text-center">
          Upcoming Meetings & Webinars
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          <UpcomingWebinarCard
            webinar={exampleWebinar}
            secondaryColor="#C9A961"
          />
          <UpcomingWebinarCard
            webinar={exampleWebinar}
            secondaryColor="#C9A961"
          />
          <UpcomingWebinarCard
            webinar={exampleWebinar}
            secondaryColor="#C9A961"
          />
          <UpcomingWebinarCard
            webinar={exampleWebinar}
            secondaryColor="#C9A961"
          />
          <UpcomingWebinarCard
            webinar={exampleWebinar}
            secondaryColor="#C9A961"
          />
          <UpcomingWebinarCard
            webinar={exampleWebinar}
            secondaryColor="#C9A961"
          />
        </div>
      </div>
    </div>
  );
}
// Helper function to detect language from webinar title
export function guessLanguageFromWebinar(webinar: any): WebinarLanguage {
  const source = `${webinar.webinarTitle || ""} ${
    webinar.description || ""
  }`.toLowerCase();

  // Check for Spanish markers (more comprehensive)
  const spanishMarkers = [
    "[es]",
    "(es)",
    " español",
    "spanish",
    "español",
    "espanol", // without accent
    "castellano",
    "hispano",
  ];

  // Check if any Spanish marker is found
  const hasSpanishMarker = spanishMarkers.some((marker) =>
    source.includes(marker),
  );

  if (hasSpanishMarker) {
    return "ES";
  }

  // Check for common Spanish words/patterns
  const spanishWords = [
    "aquí",
    "puedes",
    "ver",
    "video",
    "guía",
    "completa",
    "opciones",
    "plan",
    "jubilación",
    "beneficios",
    "seguro",
    "vida",
    "salud",
    "bienestar",
  ];

  const hasSpanishWords = spanishWords.some((word) => source.includes(word));

  if (hasSpanishWords) {
    return "ES";
  }

  // Default to English
  return "EN";
}

// Helper function to convert YouTube/Vimeo URLs to embed format
export function getEmbedUrl(url: string): string | null {
  // YouTube
  const youtubeMatch = url.match(
    /(?:youtube\.com\/watch\?v=|youtu\.be\/)([^&\s]+)/,
  );
  if (youtubeMatch) {
    return `https://www.youtube.com/embed/${youtubeMatch[1]}`;
  }

  // Vimeo
  const vimeoMatch = url.match(/vimeo\.com\/(\d+)/);
  if (vimeoMatch) {
    return `https://player.vimeo.com/video/${vimeoMatch[1]}`;
  }

  return null;
}

/** `m:ss` (or `h:mm:ss`) for a video's runtime. */
function formatMediaDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "";
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = String(total % 60).padStart(2, "0");
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${secs}`;
  }
  return `${minutes}:${secs}`;
}

export function WebinarReplayCard({
  replay,
  secondaryColor = "#FBBF24",
  /**
   * `default` — the full card: 16:9 media, then the title, copy and details.
   * `poster`  — the card IS the 16:9 media, with the play control top-right and
   *             the runtime bottom-right. The hub pages' Webinars rail uses this.
   */
  variant = "default",
  /**
   * When set, a click on the card hands the replay to the host instead of opening
   * the card's own dialog. The benefit hub's journey section uses it to play the
   * video inline, in place of its two-column intro.
   */
  onSelect,
  /**
   * Marks the card as the one currently playing. The white border is drawn inside
   * the 16:9 thumbnail rather than around the card: a ring sits outside the box,
   * where the rail's scroll container clipped its top edge under the heading, and
   * it also wrapped the caption printed beneath the card.
   */
  active = false,
}: {
  replay: WebinarReplay;
  secondaryColor?: string;
  variant?: "default" | "poster";
  onSelect?: (replay: WebinarReplay) => void;
  active?: boolean;
}) {
  const [isVideoModalOpen, setIsVideoModalOpen] = useState(false);
  // Uploaded videos are multi-MB base64 strings. The list endpoints deliberately
  // leave them out (shipping them is what made portal pages take tens of seconds),
  // so the file is fetched here only once the visitor actually presses play.
  const [fetchedFileUrl, setFetchedFileUrl] = useState<string | null>(null);
  const [isLoadingVideo, setIsLoadingVideo] = useState(false);
  const [videoError, setVideoError] = useState(false);
  /** Runtime read from the video's own metadata, when the row carries none. */
  const [measuredDuration, setMeasuredDuration] = useState<string | null>(null);

  const fileUrl = replay.videoFileUrl ?? fetchedFileUrl;
  // `hasVideoFile` is the list payload reporting that a file exists (with its size)
  // without carrying the payload itself.
  const hasVideo = Boolean(replay.videoUrl || fileUrl || replay.hasVideoFile);
  const needsFileFetch =
    !replay.videoUrl && !fileUrl && Boolean(replay.hasVideoFile);

  // Hover teaser — the same muted few seconds of video the dashboard grid plays
  // over its cards. The endpoint names the plan, which is what lets the fetch
  // through for an anonymous portal visitor: the route derives the owning advisor
  // from that plan and then requires this webinar to belong to it. Memoised because
  // the teaser's preloader is keyed on it.
  const videoFileEndpoint = useCallback(
    (subject: HoverPreviewSubject) =>
      replay.clientId
        ? `/api/webinars/${
            subject.id
          }?forPortal=1&clientId=${encodeURIComponent(replay.clientId)}`
        : `/api/webinars/${subject.id}`,
    [replay.clientId],
  );

  const hoverSubject = {
    id: String(replay.id),
    videoUrl: replay.videoUrl,
    videoFileUrl: fileUrl,
    hasVideoFile: replay.hasVideoFile,
  };
  const { previewFor, hoveredId, getHoverProps, preloadHoverPreviews } =
    useWebinarHoverPreview({
      videoFileEndpoint,
      // A dialog opening over the grid must silence the teaser: the pointer may
      // never leave the card it is resting on.
      suspended: isVideoModalOpen,
      // Keeping the payload means a click that follows a hover opens the modal
      // without downloading the same video a second time.
      onFilePayload: (id, base64) => {
        if (id === String(replay.id)) setFetchedFileUrl(base64);
      },
    });

  // A teaser that has to download first is not really a teaser, so this card's
  // video is fetched as soon as the card is on screen rather than on hover. The
  // hook serialises the requests across cards and caps how much it keeps, so a long
  // grid warms the videos nearest the top instead of firing them all at once.
  useEffect(() => {
    preloadHoverPreviews([hoverSubject]);
  }, [hoverSubject.id, hasVideo, preloadHoverPreviews]);

  // Drives the play badge's fade. It follows the pointer rather than the teaser:
  // waiting for the video would make the badge vanish in a flicker once it starts.
  const isPreviewing = hoveredId === hoverSubject.id && hasVideo;

  const resolveVideoFile = async () => {
    setIsLoadingVideo(true);
    setVideoError(false);
    try {
      // `clientId` is what lets this through for an anonymous portal visitor: the
      // endpoint derives the owning advisor from the plan and then requires the
      // webinar to belong to that plan.
      const query = replay.clientId
        ? `?forPortal=1&clientId=${encodeURIComponent(replay.clientId)}`
        : "";
      const response = await fetch(`/api/webinars/${replay.id}${query}`, {
        cache: "no-store",
      });
      const result = await response.json();
      const url = result?.data?.videoFileUrl;
      if (response.ok && result?.success && typeof url === "string" && url) {
        setFetchedFileUrl(url);
      } else {
        setVideoError(true);
      }
    } catch (error) {
      console.error("Failed to load webinar video:", error);
      setVideoError(true);
    } finally {
      setIsLoadingVideo(false);
    }
  };

  const handleVideoClick = () => {
    if (!hasVideo) return;
    // A host that renders its own player takes the click: opening this card's
    // dialog on top of it would show the same video twice.
    if (onSelect) {
      onSelect(replay);
      return;
    }
    setIsVideoModalOpen(true);
    if (needsFileFetch) void resolveVideoFile();
  };

  const getVideoSrc = () => {
    if (replay.videoUrl) {
      const embedUrl = getEmbedUrl(replay.videoUrl);
      return embedUrl || replay.videoUrl;
    }
    if (fileUrl) {
      return `data:video/mp4;base64,${fileUrl}`;
    }
    return null;
  };

  const isEmbedUrl = (url: string | null) => {
    if (!url) return false;
    return (
      url.includes("youtube.com/embed") ||
      url.includes("vimeo.com/video") ||
      url.includes("player.vimeo.com")
    );
  };

  const videoSrc = getVideoSrc();
  const isEmbed = videoSrc ? isEmbedUrl(videoSrc) : false;

  /**
   * Runtime for the poster's bottom-right badge.
   *
   * `replay.duration` is whatever the row carries; otherwise the length is read
   * from the video's own metadata — a metadata-only request for a URL, or the file
   * the hover teaser has already preloaded for an upload — so the badge appears
   * without downloading a whole video.
   */
  const durationLabel = replay.duration || measuredDuration;
  const durationProbeSrc = (() => {
    if (replay.duration) return null;
    if (replay.videoUrl && !getEmbedUrl(replay.videoUrl))
      return replay.videoUrl;
    if (!fileUrl) return null;
    return /^(https?:)?\//.test(fileUrl)
      ? fileUrl
      : `data:video/mp4;base64,${fileUrl}`;
  })();
  const durationProbe = durationProbeSrc ? (
    <video
      src={durationProbeSrc}
      preload="metadata"
      muted
      playsInline
      aria-hidden
      className="hidden"
      onLoadedMetadata={(event) =>
        setMeasuredDuration(formatMediaDuration(event.currentTarget.duration))
      }
    />
  ) : null;

  // The media itself, with no play chrome: each variant draws its own badge.
  const mediaNode = replay.thumbnail ? (
    // The advisor's chosen image (uploaded, or a frame captured from the video)
    // wins over the video itself. Painting a frame from a base64 <video> forces
    // the browser to decode the whole file for every card on the page, which is a
    // large part of why this grid arrived long after the rest of the page.
    <img
      src={replay.thumbnail}
      alt={replay.title}
      className="h-full w-full object-cover opacity-70"
    />
  ) : replay.videoUrl ? (
    (() => {
      const embedUrl = getEmbedUrl(replay.videoUrl);
      if (embedUrl) {
        // YouTube or Vimeo embed — the provider's poster frame stands in.
        return (
          <img
            src={`https://img.youtube.com/vi/${
              embedUrl.match(/embed\/([^?]+)/)?.[1] || ""
            }/maxresdefault.jpg`}
            alt={replay.title}
            className="h-full w-full object-cover opacity-90"
            onError={(e) => {
              (e.target as HTMLImageElement).style.display = "none";
            }}
          />
        );
      }
      // A direct file URL — a muted still is its own thumbnail.
      return (
        <video
          className="absolute left-0 top-0 h-full w-full"
          controls={false}
          src={replay.videoUrl}
          muted
          playsInline
        >
          Your browser does not support the video tag.
        </video>
      );
    })()
  ) : fileUrl ? (
    // Base64 uploaded video already in hand (the dashboard fetches full rows, so
    // it lands here without an extra request).
    <video
      className="absolute left-0 top-0 h-full w-full"
      controls={false}
      src={`data:video/mp4;base64,${fileUrl}`}
      muted
      playsInline
    >
      Your browser does not support the video tag.
    </video>
  ) : (
    // Placeholder — also the surface for an uploaded video whose file is fetched
    // only when play is pressed.
    <div className="relative z-[2] h-full w-full bg-gray-800" />
  );

  return (
    <>
      {variant === "poster" ? (
        // The card IS the 16:9 frame: play control top-right (white ring, white
        // icon), runtime bottom-right (black pill, white text).
        <div
          className="relative aspect-video w-full overflow-hidden rounded-xl border border-white/10 bg-gray-900"
          style={{ borderRadius: portalRadiusValue(1.5) }}
        >
          <div
            className="relative h-full w-full cursor-pointer"
            onClick={handleVideoClick}
            {...getHoverProps(hoverSubject)}
          >
            {mediaNode}

            {/* The teaser sits above the media and below the badges (`z-[3]`),
                and takes no pointer events, so a click still opens the video. */}
            <WebinarHoverPreviewLayer
              preview={previewFor(hoverSubject.id)}
              title={replay.title}
              className="z-[1]"
            />

            {hasVideo && (
              <button
                type="button"
                onClick={handleVideoClick}
                aria-label={`Play ${replay.title}`}
                className={cn(
                  "absolute right-3 top-3 z-[3] grid h-10 w-10 place-items-center rounded-full border-2 border-white text-white transition-all duration-300 hover:bg-white/20",
                  isPreviewing && "opacity-0",
                )}
              >
                <Play
                  className="h-4 w-4 translate-x-[1px]"
                  fill="currentColor"
                />
              </button>
            )}

            {/* Bottom-to-top gradient: the title is printed on it, so the copy
                stays readable over a bright thumbnail. It sits above the media
                and the teaser but below the title and the runtime. */}
            <div
              aria-hidden
              className="pointer-events-none absolute inset-x-0 bottom-0 z-[2] h-1/2 bg-gradient-to-t from-black/85 via-black/40 to-transparent"
            />

            {/* Title bottom-left, about half the card wide, wrapping to as many
                lines as it needs (capped at three) — the right half stays free for
                the runtime pill. */}
            <p
              className="absolute bottom-3 left-3 z-[3] line-clamp-3 w-1/2 text-base font-semibold leading-snug text-white sm:text-lg"
              title={replay.title}
            >
              {replay.title}
            </p>

            {durationLabel && (
              <span className="absolute bottom-3 right-3 z-[3] rounded bg-black/80 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-white">
                {durationLabel}
              </span>
            )}

            {durationProbe}
          </div>

          {/* The playing card's border, inset on the thumbnail so it is clipped by
              nothing above it — and never draws around the caption below. */}
          {active && (
            <div
              aria-hidden
              data-testid="video-card-active-border"
              className="pointer-events-none absolute inset-0 z-[4] rounded-xl border-2 border-white"
              style={{ borderRadius: portalRadiusValue(1.5) }}
            />
          )}
        </div>
      ) : (
        <div
          className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden cursor-pointer hover:shadow-md transition-shadow"
          style={{ borderRadius: portalRadiusValue(1.5) }}
        >
          <div
            className="relative aspect-video bg-gray-900"
            onClick={handleVideoClick}
            {...getHoverProps(hoverSubject)}
          >
            {mediaNode}

            {hasVideo && (
              <div
                className={cn(
                  "absolute inset-0 z-[2] flex items-center justify-center bg-black/20 transition-opacity duration-300",
                  isPreviewing && "opacity-0",
                )}
              >
                <div className="flex h-20 w-20 items-center justify-center rounded-full bg-red-600 shadow-lg transition-colors hover:bg-red-700">
                  <div className="ml-1 h-0 w-0 border-b-[15px] border-l-[24px] border-t-[15px] border-b-transparent border-l-white border-t-transparent" />
                </div>
              </div>
            )}

            <WebinarHoverPreviewLayer
              preview={previewFor(hoverSubject.id)}
              title={replay.title}
              className="z-[1]"
            />

            {durationProbe}
          </div>
          <div className="p-6 space-y-4">
            <h3 className="text-2xl font-bold text-[#002B5B] leading-tight">
              {replay.title}
            </h3>
            {/* Advisor-authored copy from the Upload Video modal (200 char cap).
                Always rendered, at a fixed four lines — four is what the maximum
                takes at this column width, and reserving the box even when there is
                no copy is what keeps every card in the grid the same height. */}
            <p className="h-20 text-sm leading-5 text-gray-600 line-clamp-4">
              {replay.description}
            </p>
            <div className="flex items-center gap-4">
              {replay.duration && (
                <div className="flex items-center gap-2 text-gray-600 text-base">
                  <Clock className="w-5 h-5" />
                  <span>{replay.duration}</span>
                </div>
              )}
              {replay.isPopular && (
                <span className="bg-blue-50 text-blue-700 text-sm px-4 py-1.5 rounded-full font-medium border border-blue-200">
                  Popular
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Video Modal — portalled to the body: a transformed ancestor (the scaled
          preview on the Meetings page) would otherwise become the containing
          block for this fixed overlay and shrink it into the preview panel. */}
      {isVideoModalOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            // A dialog rather than a bare overlay, so assistive tech announces the
            // video by its title and the close affordance is reachable by name.
            role="dialog"
            aria-modal="true"
            aria-label={replay.title}
            className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4"
            onClick={() => setIsVideoModalOpen(false)}
          >
            <div
              className="bg-white rounded-lg overflow-hidden max-w-4xl w-full"
              style={{ borderRadius: portalRadiusValue() }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between p-4 border-b bg-white">
                <h3 className="text-lg font-semibold text-[#002B5B]">
                  {replay.title}
                </h3>
                <button
                  onClick={() => setIsVideoModalOpen(false)}
                  aria-label="Close video"
                  className="text-gray-500 hover:text-gray-700"
                >
                  <svg
                    className="w-6 h-6"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M6 18L18 6M6 6l12 12"
                    />
                  </svg>
                </button>
              </div>
              {isLoadingVideo && (
                <div className="relative w-full pt-[56.25%] bg-black flex items-center justify-center">
                  <p className="text-sm text-white/80">Loading video…</p>
                </div>
              )}
              {!isLoadingVideo && videoError && (
                <div className="relative w-full pt-[56.25%] bg-black flex items-center justify-center">
                  <p className="text-sm text-white/80">
                    This video could not be loaded.
                  </p>
                </div>
              )}
              {!isLoadingVideo && !videoError && videoSrc && (
                <div className="relative w-full pt-[56.25%] bg-black">
                  {isEmbed ? (
                    <iframe
                      src={videoSrc}
                      className="absolute top-0 left-0 w-full h-full"
                      frameBorder="0"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                      title={replay.title}
                    />
                  ) : (
                    <video
                      className="absolute top-0 left-0 w-full h-full"
                      controls
                      autoPlay
                      playsInline
                      src={videoSrc}
                    >
                      Your browser does not support the video tag.
                    </video>
                  )}
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

export function VideosCardSection({
  brandColor = "#002B5B",
  secondaryColor,
  clientId,
  onLoadComplete,
  showPastMeetings = true,
}: VideosCardSectionProps) {
  const loadCompleteCalled = useRef(false);
  const [upcomingWebinars, setUpcomingWebinars] = useState<UpcomingWebinar[]>(
    [],
  );
  const [pastMeetings, setPastMeetings] = useState<UpcomingWebinar[]>([]);
  const [webinarReplays, setWebinarReplays] = useState<WebinarReplay[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingReplays, setIsLoadingReplays] = useState(true);

  /**
   * The webinar picked from the rail, playing INLINE above it.
   *
   * This is the same behaviour as the benefit hubs' video section: selecting a
   * poster card does not open the card's own dialog, it swaps in
   * `VideoFeaturePlayer` and leaves the rail underneath so another video can be
   * picked without closing the first. `null` is the resting state.
   */
  const [activeReplay, setActiveReplay] = useState<WebinarReplay | null>(null);
  const playerStageRef = useRef<HTMLDivElement>(null);

  const closeActiveReplay = useCallback(() => setActiveReplay(null), []);
  const openActiveReplay = useCallback((replay: WebinarReplay) => {
    setActiveReplay(replay);
  }, []);

  // Bring the inline player into view when a card is picked below it.
  useEffect(() => {
    if (!activeReplay) return;
    const stage = playerStageRef.current;
    if (stage && typeof stage.scrollIntoView === "function") {
      stage.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [activeReplay]);

  // A re-read can drop the row being watched; do not keep playing a ghost.
  useEffect(() => {
    if (!activeReplay) return;
    const stillThere = webinarReplays.some(
      (replay) => String(replay.id) === String(activeReplay.id),
    );
    if (!stillThere) setActiveReplay(null);
  }, [activeReplay, webinarReplays]);

  // Hoisted out of the effect so the portal's Edit Panel can ask for a re-read:
  // a meeting scheduled there is written through the API, and this section would
  // otherwise keep showing the list it fetched on mount.
  const fetchPlanMeetings = useCallback(async () => {
    {
      if (!clientId) {
        setUpcomingWebinars([]);
        setPastMeetings([]);
        // Without this the section stayed on "Loading upcoming sessions…"
        // forever, because the early return skipped the `finally` below.
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      try {
        const response = await fetch(
          `/api/clients/${clientId}/meetings?forHub=1`,
          { credentials: "include", cache: "no-store" },
        );
        const result = await response.json();

        if (
          response.ok &&
          result.success &&
          result.data &&
          typeof result.data === "object" &&
          Array.isArray(result.data.upcoming) &&
          Array.isArray(result.data.past)
        ) {
          const upcoming = result.data.upcoming
            .map((m: Record<string, unknown>) =>
              mapHubMeetingToWebinar(m, false),
            )
            .filter((w: UpcomingWebinar | null): w is UpcomingWebinar =>
              Boolean(w),
            );
          const past = result.data.past
            .map((m: Record<string, unknown>) =>
              mapHubMeetingToWebinar(m, true),
            )
            .filter((w: UpcomingWebinar | null): w is UpcomingWebinar =>
              Boolean(w),
            );
          setUpcomingWebinars(upcoming);
          setPastMeetings(past);
        } else {
          setUpcomingWebinars([]);
          setPastMeetings([]);
        }
      } catch (error) {
        console.error("Failed to load plan meetings for hub:", error);
        setUpcomingWebinars([]);
        setPastMeetings([]);
      } finally {
        setIsLoading(false);
      }
    }
  }, [clientId]);

  useEffect(() => {
    void fetchPlanMeetings();
  }, [fetchPlanMeetings]);

  useEffect(() => {
    const onMeetingsChanged = () => void fetchPlanMeetings();
    window.addEventListener(PORTAL_MEETINGS_CHANGED, onMeetingsChanged);
    return () =>
      window.removeEventListener(PORTAL_MEETINGS_CHANGED, onMeetingsChanged);
  }, [fetchPlanMeetings]);

  useEffect(() => {
    const fetchWebinarReplays = async () => {
      if (!clientId) {
        setWebinarReplays([]);
        // Same as the meetings read: clear the loading flag on the no-op path.
        setIsLoadingReplays(false);
        return;
      }

      setIsLoadingReplays(true);
      try {
        // News & Events shows only videos published to it: a video filed solely
        // under a benefit hub page belongs to that page's section, not this one.
        // `includeVideoFiles=0` also keeps every video's multi-MB base64 string out
        // of the response; the card fetches a file only when one is played.
        const response = await fetch(
          `/api/webinars?clientId=${encodeURIComponent(
            clientId,
          )}&placement=news-events&includeVideoFiles=0`,
          { cache: "no-store" },
        );
        const result = await response.json();

        if (response.ok && result.success && Array.isArray(result.data)) {
          // Transform to WebinarReplay format with language detection. No
          // client-side plan filter: the server narrows the response to the plan we
          // named, and `clientId` here can be a slug, which would never equal a
          // row's `clientId` ObjectId.
          const transformed: WebinarReplay[] = result.data.map(
            (webinar: any) => ({
              id: webinar.id,
              clientId: webinar.clientId,
              title: webinar.webinarTitle,
              description: webinar.description ?? undefined,
              // Stored runtime, so the badge never depends on reading the file.
              duration: webinar.duration ?? undefined,
              eventDate: webinar.eventDate,
              thumbnail: webinar.thumbnail ?? undefined,
              videoUrl: webinar.videoUrl,
              // No videoFileUrl: the list request omits the base64 payload, so the
              // card fetches a video's file on demand when play is pressed.
              hasVideoFile: Boolean(webinar.hasVideoFile),
              language: guessLanguageFromWebinar(webinar),
              // Optional: calculate duration if available
              // duration: webinar.duration || "N/A",
            }),
          );

          setWebinarReplays(transformed);
        } else {
          setWebinarReplays([]);
        }
      } catch (error) {
        console.error("Failed to load webinar replays:", error);
        setWebinarReplays([]);
      } finally {
        setIsLoadingReplays(false);
      }
    };

    fetchWebinarReplays();
  }, [clientId]);

  // Notify parent when all sections have finished loading
  useEffect(() => {
    if (
      !isLoading &&
      !isLoadingReplays &&
      onLoadComplete &&
      !loadCompleteCalled.current
    ) {
      loadCompleteCalled.current = true;
      onLoadComplete();
    }
  }, [isLoading, isLoadingReplays]);

  return (
    <div className="bg-white pt-16 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto space-y-16">
        {/* Upcoming Meetings & Webinars Section */}
        <div className="space-y-8">
          <h2
            className="font-dm-serif text-center text-2xl sm:text-[40px] font-normal leading-tight"
            style={{ color: brandColor }}
          >
            Upcoming Meetings & Webinars
          </h2>
          {isLoading && (
            <p className="text-center text-sm text-gray-500">
              Loading upcoming sessions…
            </p>
          )}
          {!isLoading && upcomingWebinars.length === 0 && (
            <SectionEmptyState
              icon={CalendarClock}
              brandColor={brandColor}
              title="No upcoming sessions"
              description="New meetings and webinars appear here as soon as they're scheduled, with the date, time, and a way to join."
              hint="Check back soon"
            />
          )}
          {upcomingWebinars.length > 0 ? (
            // A CENTRED flex row rather than a grid: a grid packs a part-full row to
            // the left edge, so a plan with one or two upcoming sessions had them
            // hugging the corner under a centred heading. Each item keeps the same
            // 1 / 2 / 3-up measure the columns gave it, and `justify-center` centres
            // whatever the last row holds.
            <div className="flex flex-wrap justify-center gap-6">
              {upcomingWebinars.map((webinar: UpcomingWebinar) => (
                <div
                  key={webinar.id}
                  className="w-full md:w-[calc(50%-0.75rem)] lg:w-[calc(33.333%-1rem)]"
                >
                  <UpcomingWebinarCard
                    webinar={webinar}
                    secondaryColor={secondaryColor}
                  />
                </div>
              ))}
            </div>
          ) : null}
        </div>

        {/* Past plan meetings — the News & Events page hides this band via
            `showPastMeetings={false}`. */}
        {showPastMeetings && (
          <div className="space-y-8">
            <h2
              className="font-dm-serif text-center text-2xl sm:text-[40px] font-normal leading-tight"
              style={{ color: brandColor }}
            >
              Past Meetings
            </h2>
            {isLoading && (
              <p className="text-sm text-gray-500 text-center">
                Loading past sessions…
              </p>
            )}
            {!isLoading && pastMeetings.length === 0 && clientId && (
              <SectionEmptyState
                icon={History}
                brandColor={brandColor}
                title="No past meetings"
                description="Completed sessions will be listed here once they've taken place, so you can look back on what was covered."
              />
            )}
            {!isLoading && pastMeetings.length > 0 ? (
              // Same centred row as the upcoming band — see the note above.
              <div className="flex flex-wrap justify-center gap-6">
                {pastMeetings.map((webinar: UpcomingWebinar) => (
                  <div
                    key={webinar.id}
                    className="w-full md:w-[calc(50%-0.75rem)] lg:w-[calc(33.333%-1rem)]"
                  >
                    <UpcomingWebinarCard
                      webinar={webinar}
                      secondaryColor={secondaryColor}
                    />
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        )}

        {/* Webinar Replays Section */}
        <div className="space-y-8">
          <h2
            className="font-dm-serif text-center text-2xl sm:text-[40px] font-normal leading-tight"
            style={{ color: brandColor }}
          >
            Webinar Replays
          </h2>

          {isLoadingReplays && (
            <p className="text-center text-sm text-gray-500">
              Loading replays…
            </p>
          )}
          {!isLoadingReplays && webinarReplays.length === 0 && (
            <SectionEmptyState
              icon={PlayCircle}
              brandColor={brandColor}
              title="No replays yet"
              description="Recorded webinars will appear here to watch on demand. When a session is recorded, it will show up in this list."
            />
          )}
          {webinarReplays.length > 0 ? (
            // The same poster rail as the benefit hubs' video section, on this
            // page's white surface: the rail's own heading and captions use the
            // plan's dark brand colour instead of the benefit section's white.
            // The replays are already fetched above, so the rail is handed them
            // instead of issuing a second request.
            <div className="rounded-3xl bg-white px-4 py-8 sm:px-8 sm:py-10">
              {activeReplay ? (
                <div
                  ref={playerStageRef}
                  data-testid="video-player-stage"
                  className="mb-8"
                >
                  <VideoFeaturePlayer
                    replay={activeReplay}
                    clientId={clientId || activeReplay.clientId}
                    secondaryColor={secondaryColor}
                    onClose={closeActiveReplay}
                  />
                </div>
              ) : null}
              <VideoCarousel
                placement="news-events"
                clientId={clientId}
                replays={webinarReplays}
                brandColor={brandColor}
                secondaryColor={secondaryColor}
                headingColor={brandColor}
                captionColor="#374151"
                title="Latest recordings"
                className="mt-0"
                // Play in the inline player above the rail, not the card's dialog.
                onSelect={openActiveReplay}
                activeId={activeReplay?.id ?? null}
              />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
