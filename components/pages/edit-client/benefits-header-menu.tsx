"use client";

import useSWR from "swr";
import { useRouter } from "next/navigation";
import { ChevronDown, Pencil, Plus } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { categoryToSlug } from "@/lib/benefit-category-slug";
import { isPlaceholderBenefitName } from "@/lib/benefit-custom-name";
import { HEADER_TAB_TRIGGER_CLASS } from "@/lib/header-tabs";
import { cn } from "@/lib/utils";

/** One plan/category row as `/api/benefits` returns it (the fields the menu reads). */
interface BenefitMenuRow {
  planId: string;
  category: string;
  label: string;
  title?: string;
  /** `Other` marks the Custom benefit hub, which shows the advisor's own name. */
  visibilityKey?: string;
  exists: boolean;
}

const fetcher = (url: string) => fetch(url).then((r) => r.json());

/**
 * The Custom hub is the one category whose name is the advisor's own. The seeded
 * "Wellness Programs" title is the legacy default, not a chosen name, so the
 * menu calls the section "Custom Benefit" until the advisor renames it.
 */
function benefitDisplayName(row: BenefitMenuRow): string {
  if (row.visibilityKey === "Other") {
    const title = (row.title || "").trim();
    const legacyDefault = title.toLowerCase() === "wellness programs";
    return title && !isPlaceholderBenefitName(title) && !legacyDefault
      ? title
      : "Custom Benefit";
  }
  return row.label;
}

/**
 * "Benefits" menu in the Edit Plan header nav bar (to the right of the
 * Disclosures tab). Lists this plan's benefits with whether opening one will
 * add a new Benefit page (`/new-benefits?planId=…&category=…`) or edit the
 * existing one (`/edit-benefit/<planId>/<category-slug>`), the same two
 * destinations Browse Benefits uses.
 */
export function BenefitsHeaderMenu({ planId }: { planId?: string }) {
  const router = useRouter();
  const { data, error } = useSWR<{ benefits?: BenefitMenuRow[] }>(
    planId ? "/api/benefits" : null,
    fetcher,
    { revalidateOnFocus: false },
  );

  const rows = (data?.benefits ?? []).filter((row) => row.planId === planId);

  const openBenefit = (row: BenefitMenuRow) => {
    if (row.exists) {
      router.push(
        `/edit-benefit/${encodeURIComponent(row.planId)}/${categoryToSlug(row.category)}`,
      );
      return;
    }
    router.push(
      `/new-benefits?planId=${encodeURIComponent(row.planId)}&category=${encodeURIComponent(
        row.category,
      )}`,
    );
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-testid="benefits-header-menu-trigger"
          className={cn(
            HEADER_TAB_TRIGGER_CLASS,
            "text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
          )}
        >
          Benefits
          <ChevronDown className="opacity-70" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={6} className="w-72 p-1.5">
        <DropdownMenuLabel className="px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          Benefits
        </DropdownMenuLabel>
        {rows.length === 0 ? (
          <DropdownMenuItem
            disabled
            className="px-2 py-2 text-xs text-muted-foreground"
          >
            {error
              ? "Couldn't load benefits"
              : data === undefined
                ? "Loading benefits…"
                : "No benefits available"}
          </DropdownMenuItem>
        ) : (
          rows.map((row) => {
            const adding = !row.exists;
            return (
              <DropdownMenuItem
                key={`${row.planId}:${row.category}`}
                data-benefit-category={row.category}
                data-benefit-action={adding ? "add" : "edit"}
                onSelect={() => openBenefit(row)}
                className="flex items-start gap-2 px-2 py-2"
              >
                {adding ? (
                  <Plus
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent-blue"
                    aria-hidden
                  />
                ) : (
                  <Pencil
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent-blue"
                    aria-hidden
                  />
                )}
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-sm font-medium">
                    {benefitDisplayName(row)}
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    {adding ? "Adding a Benefit" : "Editing a Benefit"}
                  </span>
                </span>
              </DropdownMenuItem>
            );
          })
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
