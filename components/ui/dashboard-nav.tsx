"use client";

import { memo, Suspense } from "react";
import type { NavItem } from "@/types";
import { NavItemComponent } from "./nav-item";

interface DashboardNavProps {
  items: NavItem[];
  isOpen: boolean;
}

/**
 * The sidebar's list of destinations.
 *
 * Each row renders a real `<Link>` (see `NavItemComponent`), so navigation is
 * the browser's own anchor follow with Next's client router layered on top —
 * not a `router.push()` from an `onClick`. That matters on deployed builds:
 * a push issued from a button is dropped outright if the client router is
 * mid-transition or its RSC request fails, while an anchor still navigates
 * (Next falls back to a hard navigation) so a single click always lands.
 * There is also no eager `router.prefetch` sweep any more: `<Link>` prefetches
 * its own destination when it scrolls into view.
 */
export const DashboardNav = memo(function DashboardNav({
  items,
  isOpen,
}: DashboardNavProps) {
  if (!items?.length) {
    return null;
  }

  return (
    // Rows carry their own padding now (see `NAV_ROW_OPEN`), so the list keeps a
    // tighter rhythm than the old `space-y-2`.
    <nav className="space-y-1.5">
      {items.map((item, index) => (
        // Suspense required because NavItemComponent uses useSearchParams()
        <Suspense key={item.href ?? item.title ?? index} fallback={null}>
          <NavItemComponent item={item} isOpen={isOpen} />
        </Suspense>
      ))}
    </nav>
  );
});
