/**
 * Turn the plan's portal contacts into the short list of people the Share
 * dialog can pre-fill as recipients.
 *
 * The caller passes the list My Benefits Team renders (portal order, visibility
 * already applied). This module then:
 *
 *  - normalises each row — name from `name` / `displayName` / first+last, role
 *    from the job title (falling back to the seat role);
 *  - skips entries without a usable email, because the dialog is only a
 *    delivery surface;
 *  - drops `excludeEmails` — the signed-in advisor's own contact, so they are
 *    never offered as a recipient of their own share;
 *  - flags the main contact so it starts ticked: the row named by
 *    `mainContact` (the portal's first card) when given, else the first row.
 *
 * Pure — no Prisma, no React.
 */

import { readPortalContacts } from "@/lib/portal-primary-contact";

import type { ShareContact } from "./types";

/** Same pragmatic shape `parseRecipients` accepts: one @, a dotted domain. */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function text(value: unknown): string {
  return String(value ?? "").trim();
}

function contactName(row: Record<string, any>): string {
  const explicit = text(row.name) || text(row.displayName);
  if (explicit) return explicit;
  return [text(row.firstName), text(row.lastName)].filter(Boolean).join(" ");
}

/**
 * The line under a contact's name.
 *
 * The job title wins: hub cards carry both a job title and the SEAT role
 * ("Collaborator", "Viewer"), and the seat role is not something the recipient
 * needs to read next to the plan sponsor's name.
 */
function contactRole(row: Record<string, any>): string {
  return (
    text(row.title) ||
    text(row.roleOther) ||
    text(row.departmentLabel) ||
    text(row.role) ||
    text(row.customRole)
  );
}

/** Person headshot, with the Team/Support image as the legacy fallback. */
function contactHeadshot(row: Record<string, any>): string {
  return text(row.headshot) || text(row.teamImage);
}

export interface BuildShareContactsOptions {
  /**
   * Treat the FIRST remaining row as the main contact, ignoring primary flags.
   *
   * The portal decides its Main Contact by ordering (the first card of the
   * rebuilt list), not by a stored flag — and the rebuilt list still carries
   * whatever `isPrimaryOverall` the authoring blob had, so honouring a flag
   * would let a stale row outrank the person My Benefits Team features.
   */
  mainIsFirst?: boolean;
  /**
   * Addresses that must never appear in the list — the signed-in advisor's own
   * contact, so they are not offered as a recipient of their own share.
   */
  excludeEmails?: string[];
  /**
   * The portal's first card, by id or email. When given, the "Main contact"
   * badge is applied ONLY to that person: if they were excluded above, nobody
   * is badged (rather than promoting a colleague to a title they do not hold).
   */
  mainContact?: { id?: string; email?: string };
}

export function buildShareContacts(
  rawKeyContacts: unknown,
  options: BuildShareContactsOptions = {},
): ShareContact[] {
  const rows = readPortalContacts(rawKeyContacts);
  const contacts: ShareContact[] = [];
  const seenEmails = new Set<string>();
  const excluded = new Set(
    (options.excludeEmails ?? [])
      .map((value) => text(value).toLowerCase())
      .filter(Boolean),
  );
  const mainId = text(options.mainContact?.id);
  const mainEmail = text(options.mainContact?.email).toLowerCase();
  const hasExplicitMain = Boolean(mainId || mainEmail);
  let mainIndex = -1;

  for (const row of rows) {
    const email = text(row.email);
    if (!EMAIL_PATTERN.test(email)) continue;

    const emailKey = email.toLowerCase();
    if (excluded.has(emailKey)) continue;
    if (seenEmails.has(emailKey)) continue;
    seenEmails.add(emailKey);

    if (mainIndex === -1) {
      if (hasExplicitMain) {
        const rowId = text(row.id);
        if (
          (mainId && rowId === mainId) ||
          (mainEmail && emailKey === mainEmail)
        ) {
          mainIndex = contacts.length;
        }
      } else if (!options.mainIsFirst && row.isPrimaryOverall === true) {
        mainIndex = contacts.length;
      }
    }

    const name = contactName(row) || email;
    const role = contactRole(row);
    const headshot = contactHeadshot(row);
    contacts.push({
      id: text(row.id) || `contact-${contacts.length + 1}`,
      name,
      ...(role ? { role } : {}),
      email,
      ...(headshot ? { headshot } : {}),
      isMain: false,
    });
  }

  if (contacts.length === 0) return contacts;

  if (hasExplicitMain && mainIndex === -1) {
    // The main contact was filtered out (typically the advisor's own card):
    // leave every row unbadged instead of naming somebody else "Main contact".
    return contacts;
  }

  // Otherwise the flag/first row stands; move it to the leading slot.
  const mainAt = mainIndex === -1 ? 0 : mainIndex;
  const ordered =
    mainAt === 0
      ? contacts
      : [contacts[mainAt], ...contacts.filter((_, index) => index !== mainAt)];
  ordered[0] = { ...ordered[0], isMain: true };
  return ordered;
}
