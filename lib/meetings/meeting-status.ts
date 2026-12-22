import { todayScheduleDayKey, toScheduleDayKey } from "@/lib/date";

/**
 * A stored meeting's status, as the dashboard labels it.
 *
 * The database holds several vocabularies for the same lifecycle — the page
 * writes `Upcoming`, the API falls back to `Upcoming`, and older rows say
 * `Scheduled` / `Completed` / `Cancelled` — while the Status filter offers only
 * `Upcoming / Past / Draft`. This map is the single translation used by the
 * meetings list and by the flyer picker, so both agree on what a row is.
 */
export const MEETING_STATUS_LABEL: Record<string, string> = {
  Scheduled: "Upcoming",
  Confirmed: "Upcoming",
  "In Progress": "Upcoming",
  Completed: "Past",
  Cancelled: "Past",
  Canceled: "Past",
};

export interface MeetingStatusInput {
  status?: string | null;
  date?: string | null;
}

/**
 * The status the dashboard shows and filters on.
 *
 * A meeting whose scheduled day is already behind us is Past even when its row
 * still says Upcoming or Scheduled: only `Scheduled` rows are rolled forward by
 * the API, so meetings created with `status: "Upcoming"` would otherwise stay
 * "upcoming" forever. Drafts and cancelled meetings keep their own label.
 */
export function meetingStatusLabel(meeting: MeetingStatusInput): string {
  const raw = (meeting.status || "").trim();
  const known = MEETING_STATUS_LABEL[raw] || raw;
  // Only Draft and Past are kept as they are; everything else — Upcoming, the
  // other lifecycle vocabularies, and a blank or unrecognised legacy value — is
  // Upcoming until its day passes. Without that fallback a row whose status is
  // not in the map matched NONE of the filter's three options, so it showed on
  // the calendar and in no card.
  const label = known === "Draft" || known === "Past" ? known : "Upcoming";
  if (label === "Upcoming" && meeting.date) {
    const day = toScheduleDayKey(meeting.date);
    if (day && day < todayScheduleDayKey()) return "Past";
  }
  return label;
}

/**
 * A past meeting can be reviewed and duplicated, but it cannot seed a new
 * flyer — the session already happened.
 */
export function isPastMeeting(meeting: MeetingStatusInput): boolean {
  return meetingStatusLabel(meeting) === "Past";
}
