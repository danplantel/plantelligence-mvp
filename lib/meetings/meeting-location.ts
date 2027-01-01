/**
 * Where a meeting is, as ONE line.
 *
 * A meeting's place is four columns and only the street is required: the create dialog
 * asks for the address, and the city / state / zip ride along from the address
 * autocomplete when the advisor picks a suggestion. A location typed by hand — or saved
 * before the autocomplete filled them — therefore has an `address` with an empty `city`
 * and `state`, and rendering `${city}, ${state}` unconditionally printed a bare ", "
 * (or a blank line) on the card with the street nowhere in sight.
 *
 * Shared by every surface that prints a meeting's place — the Meetings page's cards,
 * the flyer picker's meeting cards, and the flyer's own session cards — so they cannot
 * drift apart again.
 */

export interface MeetingPlaceFields {
  /** "Virtual" | "In-Person" | "Virtual & In-Person" (or anything legacy). */
  format?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  platform?: string | null;
  hubLocation?: string | null;
}

/** Whether a format puts the meeting in a physical room (a hybrid one counts). */
export function meetingHasVenue(format?: string | null): boolean {
  const value = (format ?? "").trim().toLowerCase();
  return value === "in-person" || value === "virtual & in-person";
}

/**
 * The venue line: the city/state pair first (it is the shorter, more readable line,
 * and what the cards have always shown), then the street address, and an empty string
 * when the meeting records no place at all.
 */
export function meetingLocationLine(
  meeting: Pick<MeetingPlaceFields, "address" | "city" | "state">,
): string {
  const region = [meeting.city, meeting.state]
    .map((part) => (part ?? "").trim())
    .filter(Boolean)
    .join(", ");
  if (region) return region;
  return (meeting.address ?? "").trim();
}

/**
 * Where a meeting happens, whatever its format: an in-person (or hybrid) meeting
 * prints its venue — falling back to the joined `hubLocation` the schedule form
 * records, then to the format's own name — while a virtual one prints its platform.
 */
export function meetingPlaceLine(meeting: MeetingPlaceFields): string {
  const venue = meetingLocationLine(meeting);
  const online =
    (meeting.platform ?? "").trim() || (meeting.hubLocation ?? "").trim();
  const format = (meeting.format ?? "").trim();
  if (meetingHasVenue(format)) return venue || online || format;
  return online || format || venue;
}
