/**
 * Turn a plan's `keyContacts` blob into the short list of people the Share
 * dialog can pre-fill as recipients.
 *
 * `Client.keyContacts` has lived in two shapes (a bare array and
 * `{ contacts: [...] }`) and its entries carry several overlapping name/role
 * fields, so the normalisation lives here rather than in the server loader:
 *
 *  - the name comes from `name`, `displayName`, or `firstName` + `lastName`;
 *  - the role comes from `role`, `title`, `roleOther` or `departmentLabel`;
 *  - entries without a usable email are skipped, because the dialog is only a
 *    delivery surface;
 *  - the main contact (the `isPrimaryOverall` entry, else the first one, which
 *    is where the wizard pins "Main Contact") is flagged so it starts ticked.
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

function contactRole(row: Record<string, any>): string {
  return (
    text(row.role) ||
    text(row.title) ||
    text(row.roleOther) ||
    text(row.departmentLabel)
  );
}

/** Person headshot, with the Team/Support image as the legacy fallback. */
function contactHeadshot(row: Record<string, any>): string {
  return text(row.headshot) || text(row.teamImage);
}

export function buildShareContacts(rawKeyContacts: unknown): ShareContact[] {
  const rows = readPortalContacts(rawKeyContacts);
  const contacts: ShareContact[] = [];
  const seenEmails = new Set<string>();
  let mainIndex = -1;

  for (const row of rows) {
    const email = text(row.email);
    if (!EMAIL_PATTERN.test(email)) continue;

    const emailKey = email.toLowerCase();
    if (seenEmails.has(emailKey)) continue;
    seenEmails.add(emailKey);

    if (mainIndex === -1 && row.isPrimaryOverall === true) {
      mainIndex = contacts.length;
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

  // No explicit flag: the wizard pins the main contact to the leading slot.
  const mainAt = mainIndex === -1 ? 0 : mainIndex;
  const ordered =
    mainAt === 0
      ? contacts
      : [contacts[mainAt], ...contacts.filter((_, index) => index !== mainAt)];
  ordered[0] = { ...ordered[0], isMain: true };
  return ordered;
}
