/**
 * The plan's contacts, in the SAME order and shape the public hub renders.
 *
 * `Client.keyContacts` is an authoring blob: it keeps the rows the advisor typed,
 * in whatever order they were saved. The portal does not render that blob — it
 * renders cards rebuilt from teammate profiles + plan assignments
 * (`buildPortalKeyContacts`), oldest assignment first, with any unmirrored rows
 * appended. That ordering is what makes the FIRST card the plan's Main Contact on
 * My Benefits Team.
 *
 * Any dashboard surface that needs "who is the main contact" (the Share dialog's
 * default recipient, the Edit Client → Key Contacts header) therefore has to read
 * the same list. Reading the raw blob and guessing from `isPrimaryOverall` picks a
 * different person whenever the blob order or a stale flag disagrees with the
 * rebuilt cards — which is exactly the bug this module fixes.
 *
 * Server-only.
 */

import { getOrCreateOrganizationForUser } from "@/lib/organization";
import {
  filterContactsByPortalVisibility,
  getCategoryPortalVisibility,
} from "@/lib/portal-category-visibility";
import { readPortalContacts } from "@/lib/portal-primary-contact";
import prisma from "@/lib/prisma";
import { buildPortalKeyContacts } from "@/lib/teammates/hub-contacts.server";

/**
 * Every contact the public hub would render for a plan, in hub order.
 *
 * Rebuilds the cards exactly like `GET /api/clients/[id]?forPortal=1` does — the
 * same visibility filtering and the same `showOnPortal` drop — because the FIRST
 * entry of THAT list is the card My Benefits Team features as the Main Contact.
 * Filtering here (rather than in each caller) is what keeps a hidden or
 * display-disabled row from being treated as the main contact.
 */
export async function loadPlanPortalContacts(
  clientId: string,
): Promise<Record<string, unknown>[]> {
  const client = await prisma.client.findUnique({
    where: { id: clientId },
    select: {
      id: true,
      userId: true,
      organizationId: true,
      keyContacts: true,
      categoryPortalVisibility: true,
      employeePortalPreview: true,
    },
  });
  if (!client) return [];

  // Legacy rows may predate the org stamp; the helper is idempotent and catches
  // those up rather than rendering an empty list.
  const organizationId =
    client.organizationId ?? (await getOrCreateOrganizationForUser(client.userId));

  const derived = await buildPortalKeyContacts({
    organizationId,
    clientId: client.id,
    presentation: client.keyContacts,
  });

  const rawVisibility =
    (client as any).categoryPortalVisibility ??
    (typeof (client as any).employeePortalPreview === "object"
      ? (client as any).employeePortalPreview?.categoryPortalVisibility
      : undefined);
  const visibility = getCategoryPortalVisibility(rawVisibility);

  // Same two passes the portal payload applies: category Show/Hide, then the
  // per-card display switch (`showOnPortal`, derived from the seat).
  return filterContactsByPortalVisibility(
    readPortalContacts(derived) as Record<string, unknown>[],
    visibility,
  ).filter((contact) => contact.showOnPortal !== false);
}
