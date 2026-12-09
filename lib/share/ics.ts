import { parseDurationPickers } from "@/lib/meetings/meeting-schedule-shared";

import { normalizeExternalUrl } from "./content";
import type { MeetingSharePayload } from "./types";

const CRLF = "\r\n";

/** RFC 5545 §3.3.11 TEXT escaping: backslash, semicolon, comma, newline. */
export function escapeIcsText(value: string): string {
  return String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/** `YYYYMMDDTHHMMSSZ` — the only date-time form that needs no VTIMEZONE block. */
export function formatIcsUtc(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

/**
 * Fold a content line so no line exceeds 75 octets (RFC 5545 §3.1).
 *
 * Continuation lines start with a single space. The content we emit is ASCII, so
 * counting characters is equivalent to counting octets here.
 */
export function foldIcsLine(line: string): string {
  if (line.length <= 75) return line;

  const parts: string[] = [line.slice(0, 75)];
  let rest = line.slice(75);
  while (rest.length > 74) {
    parts.push(` ${rest.slice(0, 74)}`);
    rest = rest.slice(74);
  }
  if (rest.length > 0) parts.push(` ${rest}`);
  return parts.join(CRLF);
}

/** Minutes for a duration label ("1 hour", "1 hour 30 minutes"); 60 when unknown. */
export function durationMinutesFromLabel(
  duration: string | null | undefined,
): number {
  const { hour, minute } = parseDurationPickers(duration ?? "");
  const hours = Number.parseInt(hour, 10) || 0;
  const minutes = Number.parseInt(minute, 10) || 0;
  const total = hours * 60 + minutes;
  return total > 0 ? total : 60;
}

function nextDateIso(dateIso: string): string {
  const [year, month, day] = dateIso.split("-").map(Number);
  if (!year || !month || !day) return dateIso.replace(/-/g, "");
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${next.getUTCFullYear()}${pad(next.getUTCMonth() + 1)}${pad(next.getUTCDate())}`;
}

/**
 * Build a single-event ICS file for the meeting.
 *
 * Uses the derived UTC instant so no VTIMEZONE is needed (every client can read
 * `…Z`), and falls back to an all-day event when the instant could not be
 * derived at all — a slightly wrong calendar entry is better than a download that
 * does nothing.
 */
export function buildMeetingIcs(
  payload: MeetingSharePayload,
  options: { now?: Date } = {},
): string {
  const { meeting } = payload;
  const now = options.now ?? new Date();

  const parsedStart = meeting.startAtUtcIso
    ? new Date(meeting.startAtUtcIso)
    : null;
  const start =
    parsedStart && !Number.isNaN(parsedStart.getTime()) ? parsedStart : null;
  const durationMinutes =
    meeting.durationMinutes > 0 ? meeting.durationMinutes : 60;
  const end = start
    ? new Date(start.getTime() + durationMinutes * 60 * 1000)
    : null;

  const descriptionParts: string[] = [];
  if (meeting.description?.trim()) descriptionParts.push(meeting.description.trim());
  if (payload.resources.length > 0) {
    descriptionParts.push("Meeting resources:");
    for (const resource of payload.resources) {
      descriptionParts.push(`${resource.title}: ${resource.url}`);
    }
  }
  descriptionParts.push(
    `View all meeting resources: ${payload.portalResourcesUrl}`,
  );

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//PlanTelligence//Meeting Share//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${meeting.id}@plantelligence`,
    `DTSTAMP:${formatIcsUtc(now)}`,
  ];

  if (start && end) {
    lines.push(`DTSTART:${formatIcsUtc(start)}`, `DTEND:${formatIcsUtc(end)}`);
  } else if (meeting.dateIso) {
    lines.push(
      `DTSTART;VALUE=DATE:${meeting.dateIso.replace(/-/g, "")}`,
      `DTEND;VALUE=DATE:${nextDateIso(meeting.dateIso)}`,
    );
  }

  lines.push(`SUMMARY:${escapeIcsText(meeting.title)}`);
  lines.push(`DESCRIPTION:${escapeIcsText(descriptionParts.join("\n"))}`);

  const location =
    meeting.location?.trim() || meeting.platform?.trim() || "";
  if (location) lines.push(`LOCATION:${escapeIcsText(location)}`);

  // A hand-typed link can arrive without a scheme ("google.com"), which makes the
  // calendar entry's URL relative — give it the same treatment the email uses.
  const joinUrl = normalizeExternalUrl(meeting.joinUrl);
  lines.push(`URL:${joinUrl || payload.portalResourcesUrl}`);

  lines.push("END:VEVENT", "END:VCALENDAR");

  return lines.map(foldIcsLine).join(CRLF) + CRLF;
}
