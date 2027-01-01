"use client";

import { usePathname, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Icons } from "@/components/icons";
import { cn } from "@/lib/utils";
import type { NavItem } from "@/types";
import { useState, useEffect, useMemo, useId } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

interface NavItemProps {
  item: NavItem;
  isOpen: boolean;
  onHover?: () => void;
  onLeave?: () => void;
}

/**
 * The row recipe every sidebar entry shares.
 *
 * One padding, one radius and one focus ring across the leaf links, the group
 * toggles and the child rows, so the rail reads as one column of rows instead of
 * three slightly different controls. The open-rail padding is deliberately
 * tighter than it was (`px-2 xl:px-4` / `py-2 xl:py-3`): the rail is 13–16rem
 * wide, and the old inset left a long label only ~150px to live in.
 */
const NAV_ROW =
  "w-full text-left rounded-lg transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-blue/60";
const NAV_ROW_OPEN = "px-2.5 py-2 xl:px-3 xl:py-2.5";
/** A child row sits inside the indented group, so it takes a little less. */
const NAV_ROW_SUB = "px-2 py-1.5 xl:px-2.5 xl:py-1.5";
/** The rail's icon column: 18px in the narrower rail, 20px at `xl` and up. */
const NAV_ICON = "size-[18px] shrink-0 xl:size-5";
const NAV_ICON_GAP = "mr-2 xl:mr-2.5";

/** The three row states — the active page, a group with an active child, idle. */
function rowStateClass(isActive: boolean, hasActiveChild = false): string {
  if (isActive) {
    return "bg-accent-blue font-medium text-white hover:bg-accent-blue hover:text-white";
  }
  if (hasActiveChild) {
    return "bg-accent-blue-light text-accent-blue hover:bg-accent-blue-light hover:text-accent-blue dark:text-white dark:hover:text-white";
  }
  return "text-muted-foreground hover:bg-muted hover:text-foreground";
}

/**
 * Returns true if `href` matches the given `pathname` + `search`.
 * - If href has a query string, requires full pathname+query match.
 * - If href has no query string, matches pathname only.
 */
function hrefMatches(
  href: string | undefined,
  pathname: string,
  search: string,
): boolean {
  if (!href || href === "#") return false;
  const qIdx = href.indexOf("?");
  if (qIdx !== -1) {
    const hrefPath = href.slice(0, qIdx);
    const hrefQuery = href.slice(qIdx + 1);
    return hrefPath === pathname && hrefQuery === search;
  }
  return href === pathname;
}

/**
 * A row without a real destination must not jump the page to `#`.
 * Every catalogue entry carries an href, so this only guards odd data.
 */
function realHref(href: string | undefined): string | null {
  return href && href !== "#" ? href : null;
}

export function NavItemComponent({
  item,
  isOpen,
  onHover,
  onLeave,
}: NavItemProps) {
  const Icon =
    item.icon && Icons[item.icon] ? Icons[item.icon] : Icons.arrowRight;
  const [isExpanded, setIsExpanded] = useState(false);
  // Controls the collapsed-sidebar popup so it can be closed after navigating
  // to one of the child routes.
  const [isPopoverOpen, setIsPopoverOpen] = useState(false);
  // Ties the group toggle to the submenu it opens (`aria-controls`), so a screen
  // reader announces the disclosure for the list it actually reveals.
  const submenuId = useId();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const search = searchParams.toString();

  const isActive = hrefMatches(item.href, pathname, search);
  const hasActiveChild = useMemo(
    () =>
      item.items?.some((subItem) =>
        hrefMatches(subItem.href, pathname, search),
      ) ?? false,
    [item.items, pathname, search],
  );

  // Expand on initial mount if the parent or a child is the active route (e.g.
  // deep links). We intentionally don't re-run on navigation so that clicking a
  // child route collapses the expanded submenu.
  useEffect(() => {
    if (isActive || hasActiveChild) {
      setIsExpanded(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-1">
      {item.items ? (
        // Parent items with sub-menu: just toggle expand, no navigation
        isOpen ? (
          // Expanded sidebar: normal toggle behavior
          <button
            type="button"
            onMouseEnter={onHover}
            onMouseLeave={onLeave}
            onClick={() => setIsExpanded(!isExpanded)}
            aria-expanded={isExpanded}
            aria-controls={submenuId}
            // Rows scale down with the viewport (the rail is 13rem below `xl`, 16rem
            // at `xl` and up — see the sidebar), so the padding and the icon step down
            // with it. The label keeps `text-sm` (it is the primary nav) and gains
            // `truncate` so a long title ellipsises instead of wrapping in a narrower rail.
            className={cn(
              NAV_ROW,
              NAV_ROW_OPEN,
              rowStateClass(isActive, !isActive && hasActiveChild),
            )}
          >
            <div className="flex min-w-0 items-center">
              <Icon
                className={cn(NAV_ICON, NAV_ICON_GAP)}
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1 truncate text-sm">
                {item.title}
              </span>
              <Icons.chevronRight
                aria-hidden="true"
                className={cn(
                  "size-3.5 shrink-0 transition-transform duration-200 xl:size-4",
                  isExpanded ? "rotate-90" : "",
                )}
              />
            </div>
          </button>
        ) : (
          // Collapsed sidebar: popover with sub-items on click
          <Popover open={isPopoverOpen} onOpenChange={setIsPopoverOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label={item.title}
                title={item.title}
                onMouseEnter={onHover}
                onMouseLeave={onLeave}
                className={cn(
                  NAV_ROW,
                  "flex items-center justify-center py-2 xl:py-2.5",
                  rowStateClass(isActive, !isActive && hasActiveChild),
                )}
              >
                <Icon className="size-5 xl:size-5" aria-hidden="true" />
              </button>
            </PopoverTrigger>
            <PopoverContent
              side="right"
              align="start"
              sideOffset={12}
              className="w-48 p-1.5"
            >
              <div className="space-y-0.5">
                {item.items.map((subItem, subIndex) => {
                  const SubIcon =
                    subItem.icon && Icons[subItem.icon]
                      ? Icons[subItem.icon]
                      : null;
                  const isSubActive = hrefMatches(
                    subItem.href,
                    pathname,
                    search,
                  );

                  return (
                    <Link
                      key={subItem.href ?? subIndex}
                      href={subItem.href ?? "#"}
                      data-nav-href={subItem.href}
                      aria-current={isSubActive ? "page" : undefined}
                      onClick={(event) => {
                        if (!realHref(subItem.href)) event.preventDefault();
                        // Close the popup once the user navigates to a child route
                        setIsPopoverOpen(false);
                      }}
                      className={cn(
                        NAV_ROW,
                        "flex items-center gap-2 px-2.5 py-2",
                        rowStateClass(isSubActive),
                      )}
                    >
                      {SubIcon && (
                        <SubIcon className="size-4 shrink-0" aria-hidden="true" />
                      )}
                      <span className="min-w-0 flex-1 truncate text-sm">
                        {subItem.title}
                      </span>
                    </Link>
                  );
                })}
              </div>
            </PopoverContent>
          </Popover>
        )
      ) : (
        // Leaf items: a real anchor, not a button with router.push. The browser
        // follows the href itself, so one click always navigates — even if the
        // client router is busy (Next falls back to a full page load) — and
        // middle/ctrl-click keeps working. `data-nav-href` lets the unsaved
        // changes guard intercept the same click when a form is dirty.
        <Link
          href={item.href ?? "#"}
          onMouseEnter={onHover}
          onMouseLeave={onLeave}
          data-nav-href={item.href}
          onClick={(event) => {
            if (!realHref(item.href)) event.preventDefault();
          }}
          aria-label={!isOpen ? item.title : undefined}
          aria-current={isActive ? "page" : undefined}
          title={!isOpen ? item.title : undefined}
          // A FLEX ROW, not a bare inline anchor. `width` and vertical padding do
          // not apply to an inline box, so `<a className="w-full py-2 …">` painted
          // its hover/active background as a ragged strip around the text — the
          // row "wobbled" on hover and when it was the active page. It now fills
          // the row exactly like the group buttons above and below it.
          className={cn(
            NAV_ROW,
            "flex items-center",
            isOpen ? NAV_ROW_OPEN : "justify-center px-0 py-2 xl:py-2.5",
            rowStateClass(isActive),
          )}
        >
          <Icon
            className={cn(NAV_ICON, isOpen && NAV_ICON_GAP)}
            aria-hidden="true"
          />
          {isOpen && (
            <span className="min-w-0 flex-1 truncate text-sm">
              {item.title}
            </span>
          )}
        </Link>
      )}

      {/* Submenu */}
      <AnimatePresence>
        {item.items && isExpanded && isOpen && (
          <motion.div
            id={submenuId}
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease: "easeInOut" }}
            className="overflow-hidden"
          >
            {/* The hairline runs down beside the children, so a group and its
                pages read as one block rather than a second list. */}
            <div className="ml-2.5 space-y-0.5 border-l border-border/70 pl-2 xl:ml-3 xl:pl-2.5">
              {item.items.map((subItem, subIndex) => {
                const SubIcon =
                  subItem.icon && Icons[subItem.icon]
                    ? Icons[subItem.icon]
                    : null;
                const isSubActive = hrefMatches(
                  subItem.href,
                  pathname,
                  search,
                );

                return (
                  <Link
                    key={subItem.href ?? subIndex}
                    href={subItem.href ?? "#"}
                    data-nav-href={subItem.href}
                    aria-current={isSubActive ? "page" : undefined}
                    onClick={(event) => {
                      if (!realHref(subItem.href)) event.preventDefault();
                      // Collapse the expanded submenu once the user navigates to a
                      // child route.
                      setIsExpanded(false);
                    }}
                    // Flex too: a sub-item link is the same inline-anchor trap as
                    // the leaf rows above.
                    className={cn(
                      NAV_ROW,
                      "flex items-center",
                      NAV_ROW_SUB,
                      rowStateClass(isSubActive),
                    )}
                  >
                    {SubIcon && (
                      <SubIcon
                        className="mr-2 size-3.5 shrink-0 xl:size-4"
                        aria-hidden="true"
                      />
                    )}
                    <span className="min-w-0 flex-1 truncate text-sm">
                      {subItem.title}
                    </span>
                  </Link>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
