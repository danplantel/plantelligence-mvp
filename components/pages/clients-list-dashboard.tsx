"use client";

import { Icons } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { formNow } from "@/lib/date";
import { useSession } from "next-auth/react";
import Link from "next/link";
import { PlanLogo } from "@/components/ui/plan-logo";
import { useRouter } from "next/navigation";
import { useState, useMemo, useRef, useEffect } from "react";
import { useDebounceValue } from "usehooks-ts";
import useSWR from "swr";
import {
  Search,
  FileText,
  ChevronsUpDown,
  Trash2,
  RefreshCw,
  Plus,
  Eye,
  Edit,
  Globe,
  Calendar,
  FileText as FileTextIcon,
  Megaphone,
  CheckCircle,
  X,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { storePendingDraftSelection } from "@/lib/draft-utils";
import { useNewClientWizardStore } from "@/lib/new-client-wizard-store";
import { persistPlanSelection } from "@/lib/plan-selector-storage";
import { getBenefitsHubOpenPortalUrl } from "@/lib/marketing/hub-url";
import { withCommentsRail } from "@/lib/comments/portal-surface";

interface Client {
  id: string;
  slug?: string;
  companyName: string;
  companyWebsite?: string;
  companyLogo?: string;
  logoFileName?: string;
  brandColor: string;
  secondaryColor: string;
  missionHeadline?: string;
  status: string; // "Draft", "Active", "Archived"
  type: string; // "client", "prospect"
  createdAt: string;
  updatedAt: string;
  /** Create Plan wizard step (1–5) persisted on draft client */
  currentStep?: number;
  /**
   * Present only when the list is fetched with the full projection. `view=table`
   * omits the JSON (its entries carry base64 headshots) and sends the count instead.
   */
  keyContacts?: any[] | { contacts: any[]; displayStyle?: number | null };
  /** Contact count for the `view=table` projection. */
  keyContactsCount?: number;
}

type SortColumn = "companyName" | "createdAt" | "updatedAt" | "status" | "type";
type SortDirection = "asc" | "desc";
type StatusFilter = "all" | "active" | "draft";

/**
 * The two filters the toolbar offers, as plain buttons.
 *
 * They used to be split: plan type as buttons and status buried in an
 * "Advanced Filter" dropdown. Both are one-click choices over a handful of
 * values, so both are buttons now — the dropdown only hid half the state.
 */
const STATUS_FILTER_OPTIONS: Array<{
  value: StatusFilter;
  label: string;
  activeClassName: string;
}> = [
  { value: "all", label: "All statuses", activeClassName: "" },
  {
    value: "active",
    label: "Active",
    activeClassName: "bg-green-600 hover:bg-green-700",
  },
  {
    value: "draft",
    label: "Draft",
    activeClassName: "bg-orange-600 hover:bg-orange-700",
  },
];

const PLAN_TYPE_FILTER_OPTIONS: Array<{
  value: string;
  label: string;
  activeClassName: string;
}> = [
  { value: "all", label: "All plans", activeClassName: "" },
  {
    value: "client",
    label: "Client",
    activeClassName: "bg-green-600 hover:bg-green-700",
  },
  {
    value: "prospect",
    label: "Prospect",
    activeClassName: "bg-orange-600 hover:bg-orange-700",
  },
];

// `cache: "no-store"` keeps the browser's HTTP cache from answering the list with a
// stale JSON body — SWR's own in-memory cache is what makes a revisit instant, and a
// draft saved a moment ago must not be hidden behind a heuristic HTTP cache entry.
const jsonFetcher = (url: string) =>
  fetch(url, { cache: "no-store" }).then((r) => r.json());

export function ClientsListDashboardPage() {
  const [searchQuery, setSearchQuery] = useState("");
  const [searchDebounce] = useDebounceValue(searchQuery, 300);
  const [sortColumn, setSortColumn] = useState<SortColumn>("updatedAt");
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc");
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [clientToDelete, setClientToDelete] = useState<Client | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  // The row action reads "Cancel Draft" for a draft, so the confirmation dialog
  // and its toast talk about cancelling rather than deleting.
  const isDraftDeletion =
    (clientToDelete?.status ?? "").toLowerCase() === "draft";
  const [planTypeFilter, setPlanTypeFilter] = useState<string>("all"); // "all", "client", "prospect"
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(25);
  const isInitialLoad = useRef(true);

  // Build the SWR key from current filter/sort/page state.
  // SWR caches each unique key — navigating back shows cached data instantly.
  // `view=table` asks the API for the slim projection this table renders (identity,
  // logo/brand colour, status/type, timestamps, wizard step, contact count). Without
  // it the endpoint ships `employeePortalPreview` and the legacy brand-image blobs —
  // measured at 8.3 MB / 6.6 s for a 7-plan account — so a draft saved seconds earlier
  // only appeared once that payload had finished downloading.
  const swrKey = useMemo(() => {
    const params = new URLSearchParams({
      view: "table",
      search: searchDebounce,
      status: statusFilter === "all" ? "all" : statusFilter,
      type: planTypeFilter,
      page: currentPage.toString(),
      limit: itemsPerPage.toString(),
      sortColumn,
      sortDirection,
    });
    return `/api/clients?${params.toString()}`;
  }, [
    searchDebounce,
    statusFilter,
    planTypeFilter,
    currentPage,
    itemsPerPage,
    sortColumn,
    sortDirection,
  ]);

  const {
    data: swrData,
    error: listError,
    isLoading,
    isValidating,
    mutate: refreshClients,
  } = useSWR(swrKey, jsonFetcher, {
    keepPreviousData: true, // show stale data while revalidating — no blank flash
    dedupingInterval: 2_000, // allow refetch after 2s (was 60s, hiding new drafts)
    revalidateOnFocus: true, // refetch when user returns to this tab
  });

  const clients: Client[] = swrData?.data ?? [];
  const totalClients: number = swrData?.pagination?.total ?? 0;

  const { data: session } = useSession();
  const router = useRouter();

  // Format date as mm/dd/yy
  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    const year = String(date.getFullYear()).slice(-2);
    return `${month}/${day}/${year}`;
  };

  // Get plan type badge details
  const getPlanTypeBadge = (type?: string, status?: string) => {
    const clientType = type || "client";
    const clientStatus = status || "Active";

    if (clientType === "prospect") {
      return {
        color: "bg-orange-100 text-orange-800 hover:bg-orange-100",
        label: clientStatus === "Draft" ? "Prospect (Draft)" : "Prospect",
      };
    }

    return {
      color: "bg-green-100 text-green-800 hover:bg-green-100",
      label: clientStatus === "Draft" ? "Client (Draft)" : "Client",
    };
  };

  const handleSort = (column: SortColumn) => {
    if (sortColumn === column) {
      setSortDirection(sortDirection === "asc" ? "desc" : "asc");
    } else {
      setSortColumn(column);
      setSortDirection("asc");
    }
    // Reset to page 1 when sorting changes
    setCurrentPage(1);
  };

  const totalPages = Math.ceil(totalClients / itemsPerPage);

  // Deleting the last row on the final page leaves the table asking for a page
  // that no longer exists: the API answers with an empty list while the footer
  // still reads "Page 3 of 2". Clamp back to the last real page once the fresh
  // total arrives. `totalPages === 0` means the filter matched nothing, which is
  // a legitimate empty result, not a stale page.
  useEffect(() => {
    if (!swrData) return;
    if (totalPages > 0 && currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [swrData, totalPages, currentPage]);

  // Reset to page 1 when filters change
  const prevFiltersRef = useRef({
    planTypeFilter,
    statusFilter,
    searchDebounce,
  });
  useMemo(() => {
    const prev = prevFiltersRef.current;
    if (
      prev.planTypeFilter !== planTypeFilter ||
      prev.statusFilter !== statusFilter ||
      prev.searchDebounce !== searchDebounce
    ) {
      setCurrentPage(1);
      prevFiltersRef.current = { planTypeFilter, statusFilter, searchDebounce };
    }
  }, [planTypeFilter, statusFilter, searchDebounce]);

  const handleDeleteClient = (client: Client) => {
    setClientToDelete(client);
    setDeleteDialogOpen(true);
  };

  const confirmDeleteClient = async () => {
    if (!clientToDelete) return;

    try {
      setIsDeleting(true);
      const response = await fetch(`/api/clients/${clientToDelete.id}`, {
        method: "DELETE",
      });

      if (!response.ok) {
        throw new Error("Failed to delete client");
      }

      const result = await response.json();
      if (result.success) {
        toast.success(
          isDraftDeletion
            ? "Draft cancelled successfully"
            : "Client deleted successfully",
        );

        // Clear the Create Plan wizard's localStorage data AND in-memory Zustand
        // state so the user doesn't see stale draft info if they navigate to
        // /new-client afterwards.  The Zustand store is a module-level singleton
        // that survives client-side navigations — merely clearing localStorage is
        // not enough because persist.rehydrate() does not clear existing in-memory
        // state when storage is empty.
        // This runs for ALL deleted clients (not just drafts) because the wizard
        // may have been autosaving data that was never fully committed as a draft.
        try {
          useNewClientWizardStore.getState().resetWizard();
        } catch {
          // Ignore errors — fall back to manual localStorage removal
          try {
            localStorage.removeItem("new-client-wizard");
            localStorage.removeItem("new-client-wizard-saved-at");
          } catch {
            // Ignore localStorage errors
          }
        }

        // Revalidate SWR cache so the list refreshes without a full reload
        refreshClients();
      } else {
        throw new Error("Failed to delete client");
      }
    } catch (error) {
      console.error("Error deleting client:", error);
      toast.error("Failed to delete client");
    } finally {
      setIsDeleting(false);
      setDeleteDialogOpen(false);
      setClientToDelete(null);
    }
  };

  const handleViewClient = (clientId: string) => {
    // If a slug is available (stored on the client object), prefer it
    window.open(`/${clientId}`, "_blank");
  };

  const handleEditClient = (clientId: string) => {
    router.prefetch(`/edit-client/${clientId}`);
    router.push(`/edit-client/${clientId}`);
  };

  const handleFinishSetup = (client: Client) => {
    storePendingDraftSelection(client.id);
    const step =
      typeof client.currentStep === "number" &&
      client.currentStep >= 1 &&
      client.currentStep <= 5
        ? client.currentStep
        : null;
    router.push(step != null ? `/new-client?step=${step}` : "/new-client");
  };

  const hasActiveFilters =
    statusFilter !== "all" || planTypeFilter !== "all";

  const resetFilters = () => {
    setStatusFilter("all");
    setPlanTypeFilter("all");
  };

  return (
    <div className="flex-1 space-y-4 p-8 pt-6">
      <div className="mx-auto max-w-7xl">
        <Card>
          <div className="p-6">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3 mb-4">
              <div className="relative flex-1 max-w-sm">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search plans..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-10"
                />
              </div>

              {/* Both filters are one-click choices over a handful of values, so
                  both are plain buttons — the same pattern for each, with the
                  current choice pressed and its colour carried onto the button. */}
              <div className="flex flex-wrap items-center gap-2">
                <div
                  className="flex items-center gap-1"
                  role="group"
                  aria-label="Filter by status"
                >
                  <span className="mr-1 text-xs font-medium text-muted-foreground">
                    Status
                  </span>
                  {STATUS_FILTER_OPTIONS.map((option) => {
                    const isActive = statusFilter === option.value;
                    return (
                      <Button
                        key={option.value}
                        variant={isActive ? "default" : "outline"}
                        size="sm"
                        aria-pressed={isActive}
                        onClick={() => setStatusFilter(option.value)}
                        className={isActive ? option.activeClassName : ""}
                      >
                        {option.label}
                      </Button>
                    );
                  })}
                </div>

                <div
                  className="hidden h-5 w-px bg-border sm:block"
                  aria-hidden="true"
                />

                <div
                  className="flex items-center gap-1"
                  role="group"
                  aria-label="Filter by plan type"
                >
                  <span className="mr-1 text-xs font-medium text-muted-foreground">
                    Type
                  </span>
                  {PLAN_TYPE_FILTER_OPTIONS.map((option) => {
                    const isActive = planTypeFilter === option.value;
                    return (
                      <Button
                        key={option.value}
                        variant={isActive ? "default" : "outline"}
                        size="sm"
                        aria-pressed={isActive}
                        onClick={() => setPlanTypeFilter(option.value)}
                        className={isActive ? option.activeClassName : ""}
                      >
                        {option.label}
                      </Button>
                    );
                  })}
                </div>

                {hasActiveFilters && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={resetFilters}
                    className="text-muted-foreground"
                  >
                    <X className="mr-1.5 h-3.5 w-3.5" />
                    Reset filters
                  </Button>
                )}
              </div>
              <div className="flex items-center gap-2 ml-auto">
                <Link href="/new-client">
                  <Button size="sm">
                    <Plus className="mr-2 h-4 w-4" />
                    Create Plan
                  </Button>
                </Link>
              </div>
            </div>

            <div className="rounded-md border overflow-hidden">
              <div className="w-full">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[200px] px-3 py-4">
                        <Button
                          variant="ghost"
                          onClick={() => handleSort("companyName")}
                          className="h-auto p-0 font-semibold"
                        >
                          Plan
                          <ChevronsUpDown className="ml-2 h-4 w-4" />
                        </Button>
                      </TableHead>
                      <TableHead className="py-4">
                        <Button
                          variant="ghost"
                          onClick={() => handleSort("status")}
                          className="h-auto p-0 font-semibold"
                        >
                          Status
                          <ChevronsUpDown className="ml-2 h-4 w-4" />
                        </Button>
                      </TableHead>
                      <TableHead className="py-4">
                        <Button
                          variant="ghost"
                          onClick={() => handleSort("type")}
                          className="h-auto p-0 font-semibold"
                        >
                          Type
                          <ChevronsUpDown className="ml-2 h-4 w-4" />
                        </Button>
                      </TableHead>
                      <TableHead className="py-4">
                        <Button
                          variant="ghost"
                          onClick={() => handleSort("createdAt")}
                          className="h-auto p-0 font-semibold"
                        >
                          Created
                          <ChevronsUpDown className="ml-2 h-4 w-4" />
                        </Button>
                      </TableHead>
                      <TableHead className="py-4">
                        <Button
                          variant="ghost"
                          onClick={() => handleSort("updatedAt")}
                          className="h-auto p-0 font-semibold"
                        >
                          Updated
                          <ChevronsUpDown className="ml-2 h-4 w-4" />
                        </Button>
                      </TableHead>
                      <TableHead className="py-4">Key Contacts</TableHead>
                      <TableHead className="py-4">Quick Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {isLoading ? (
                      // Skeleton Loader
                      <>
                        {[1, 2, 3, 4, 5].map((i) => (
                          <TableRow key={i}>
                            {/* Plan */}
                            <TableCell className="p-4">
                              <div className="flex items-center space-x-3">
                                <div className="h-10 w-10 rounded-lg bg-gray-200 animate-pulse" />
                                <div className="space-y-2 flex-1">
                                  <div className="h-4 bg-gray-200 rounded w-32 animate-pulse" />
                                  <div className="h-3 bg-gray-200 rounded w-24 animate-pulse" />
                                </div>
                              </div>
                            </TableCell>
                            {/* Status */}
                            <TableCell className="py-4">
                              <div className="h-6 w-16 bg-gray-200 rounded-full animate-pulse" />
                            </TableCell>
                            {/* Type */}
                            <TableCell className="py-4">
                              <div className="h-6 w-20 bg-gray-200 rounded-full animate-pulse" />
                            </TableCell>
                            {/* Created */}
                            <TableCell className="py-4">
                              <div className="h-4 bg-gray-200 rounded w-20 animate-pulse" />
                            </TableCell>
                            {/* Updated */}
                            <TableCell className="py-4">
                              <div className="h-4 bg-gray-200 rounded w-20 animate-pulse" />
                            </TableCell>
                            {/* Key Contacts */}
                            <TableCell className="py-4">
                              <div className="h-8 bg-gray-200 rounded w-24 animate-pulse" />
                            </TableCell>
                            {/* Quick Actions */}
                            <TableCell className="py-4">
                              <div className="flex items-center space-x-1">
                                {[1, 2, 3, 4, 5, 6].map((j) => (
                                  <div
                                    key={j}
                                    className="h-8 w-8 bg-gray-200 rounded animate-pulse"
                                  />
                                ))}
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </>
                    ) : listError ? (
                      // A failed request used to render "No plans found.", which
                      // reads as "your plans are gone". Keep the failure visible
                      // and give the user the same retry the toolbar offers.
                      <TableRow>
                        <TableCell colSpan={7} className="h-24 text-center">
                          <p className="text-sm text-muted-foreground">
                            {"Couldn't load plans. Please try again."}
                          </p>
                          <Button
                            variant="outline"
                            size="sm"
                            className="mt-3"
                            onClick={() => refreshClients()}
                          >
                            <RefreshCw className="mr-2 h-4 w-4" />
                            Try again
                          </Button>
                        </TableCell>
                      </TableRow>
                    ) : clients.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={7} className="h-24 text-center">
                          No plans found.
                        </TableCell>
                      </TableRow>
                    ) : (
                      clients.map((client) => {
                        const isDraft =
                          (client.status || "active").toLowerCase() === "draft";
                        // Legacy rows can be missing a name or a brand colour. The
                        // table is the only place that would crash on those, so it
                        // renders a neutral placeholder instead of throwing.
                        const planName =
                          client.companyName?.trim() || "Untitled plan";
                        return (
                          <TableRow key={client.id}>
                            <TableCell className="font-medium px-3 py-4">
                              <div className="flex items-center space-x-2">
                                {client.companyLogo ? (
                                  <PlanLogo
                                    src={client.companyLogo}
                                    alt={planName}
                                  />
                                ) : (
                                  <div
                                    className="h-10 w-10 rounded-lg flex items-center justify-center text-white text-sm font-semibold shrink-0"
                                    style={{
                                      backgroundColor:
                                        client.brandColor || "#64748b",
                                    }}
                                  >
                                    {planName.charAt(0).toUpperCase()}
                                  </div>
                                )}
                                <div className="min-w-0 flex-1">
                                  <div className="font-medium line-clamp-2">
                                    {planName}
                                  </div>
                                </div>
                              </div>
                            </TableCell>
                            <TableCell className="py-4">
                              {(() => {
                                const normalizedStatus = (
                                  client.status || "active"
                                ).toLowerCase();
                                const statusLabel =
                                  normalizedStatus === "active"
                                    ? "Active"
                                    : normalizedStatus === "draft"
                                    ? "Draft"
                                    : client.status || "Active";
                                const statusClasses =
                                  normalizedStatus === "draft"
                                    ? "border-orange-200 text-orange-700 bg-orange-50"
                                    : normalizedStatus === "active"
                                    ? "border-green-200 text-green-700 bg-green-50"
                                    : "border-gray-200 text-gray-700 bg-gray-50";

                                return (
                                  <Badge
                                    variant="outline"
                                    className={statusClasses}
                                  >
                                    {statusLabel}
                                  </Badge>
                                );
                              })()}
                            </TableCell>
                            <TableCell className="py-4">
                              <Badge
                                variant="outline"
                                className={
                                  client.type === "prospect"
                                    ? "border-orange-200 text-orange-700"
                                    : "border-green-200 text-green-700"
                                }
                              >
                                {client.type === "prospect"
                                  ? "Prospect"
                                  : "Client"}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-sm text-muted-foreground py-4">
                              {formatDate(client.createdAt)}
                            </TableCell>
                            <TableCell className="text-sm text-muted-foreground py-4">
                              {formatDate(client.updatedAt)}
                            </TableCell>
                            <TableCell className="py-4">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() =>
                                  router.push(
                                    `/edit-client/${client.id}?tab=contacts`,
                                  )
                                }
                                className="text-sm hover:text-primary"
                              >
                                {(() => {
                                  // `view=table` sends a pre-computed count so the
                                  // base64 headshots inside `keyContacts` never reach
                                  // the browser. The JSON shapes below are the fallback
                                  // for any caller still on the full projection.
                                  if (
                                    typeof client.keyContactsCount === "number"
                                  ) {
                                    return client.keyContactsCount;
                                  }
                                  if (Array.isArray(client.keyContacts)) {
                                    return client.keyContacts.length;
                                  }
                                  if (
                                    client.keyContacts &&
                                    typeof client.keyContacts === "object" &&
                                    Array.isArray(
                                      (
                                        client.keyContacts as {
                                          contacts?: unknown;
                                        }
                                      ).contacts,
                                    )
                                  ) {
                                    return (
                                      client.keyContacts as {
                                        contacts: unknown[];
                                      }
                                    ).contacts.length;
                                  }
                                  return 0;
                                })()}{" "}
                                contacts
                              </Button>
                            </TableCell>
                            <TableCell className="py-4">
                              <TooltipProvider>
                                <div className="flex items-center space-x-1">
                                  {/* Drafts are not published yet, so Hub, Documents,
                                    Meetings, Marketing and Edit are hidden — a
                                    draft's Quick Actions is just the Finish Draft /
                                    Cancel Draft pair rendered further down. */}
                                  {!isDraft && (
                                    <>
                                      <Tooltip>
                                        <TooltipTrigger asChild>
                                          <Button
                                            variant="ghost"
                                            size="icon"
                                            aria-label="Hub"
                                            className="h-8 w-8 hover:bg-muted hover:text-primary"
                                            onClick={() => {
                                              const slug =
                                                client.slug || client.id;
                                              // The Hub row's preview link carries the Comments rail too,
                                              // so the same link means the same thing wherever it is opened
                                              // from.
                                              const url = withCommentsRail(
                                                getBenefitsHubOpenPortalUrl(
                                                  slug,
                                                ),
                                              );
                                              window.open(url, "_blank");
                                            }}
                                          >
                                            <Globe className="h-4 w-4" />
                                          </Button>
                                        </TooltipTrigger>
                                        <TooltipContent>
                                          <p>Hub</p>
                                        </TooltipContent>
                                      </Tooltip>

                                      <Tooltip>
                                        <TooltipTrigger asChild>
                                          <Button
                                            variant="ghost"
                                            size="icon"
                                            aria-label="Documents"
                                            className="h-8 w-8 hover:bg-muted hover:text-primary"
                                            onClick={() => {
                                              const searchParams =
                                                new URLSearchParams({
                                                  company: client.companyName,
                                                });
                                              router.push(
                                                `/documents?${searchParams.toString()}`,
                                              );
                                            }}
                                          >
                                            <FileTextIcon className="h-4 w-4" />
                                          </Button>
                                        </TooltipTrigger>
                                        <TooltipContent>
                                          <p>Documents</p>
                                        </TooltipContent>
                                      </Tooltip>

                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <Button
                                          variant="ghost"
                                          size="icon"
                                          aria-label="Meetings"
                                          className="h-8 w-8 hover:bg-muted hover:text-primary"
                                          onClick={() => {
                                            // `/communications` is not a route — the
                                            // meetings page lives at
                                            // `/communications/meetings` and reads
                                            // `planId` (plus `client` for the label).
                                            const searchParams =
                                              new URLSearchParams({
                                                planId: client.id,
                                                client: client.companyName,
                                              });
                                            router.push(
                                              `/communications/meetings?${searchParams.toString()}`,
                                            );
                                          }}
                                        >
                                          <Calendar className="h-4 w-4" />
                                        </Button>
                                      </TooltipTrigger>
                                      <TooltipContent>
                                        <p>Meetings</p>
                                      </TooltipContent>
                                    </Tooltip>

                                      <Tooltip>
                                        <TooltipTrigger asChild>
                                          <Button
                                            variant="ghost"
                                            size="icon"
                                            aria-label="Marketing"
                                            className="h-8 w-8 hover:bg-muted hover:text-primary"
                                            onClick={() => {
                                              // Marketing exists at
                                              // `/communications/marketing` and opens on the
                                              // sticky plan — record this row's plan first so
                                              // the page lands on it instead of whatever was
                                              // selected last.
                                              persistPlanSelection(
                                                "marketing",
                                                client.id,
                                              );
                                              router.push(
                                                "/communications/marketing",
                                              );
                                            }}
                                          >
                                            <Megaphone className="h-4 w-4" />
                                          </Button>
                                        </TooltipTrigger>
                                        <TooltipContent>
                                          <p>Marketing</p>
                                        </TooltipContent>
                                      </Tooltip>

                                      <Tooltip>
                                        <TooltipTrigger asChild>
                                          <Button
                                            variant="ghost"
                                            size="icon"
                                            aria-label="Edit"
                                            className="h-8 w-8 hover:bg-muted hover:text-primary"
                                            onClick={() =>
                                              handleEditClient(client.id)
                                            }
                                          >
                                            <Edit className="h-4 w-4" />
                                          </Button>
                                        </TooltipTrigger>
                                        <TooltipContent>
                                          <p>Edit</p>
                                        </TooltipContent>
                                      </Tooltip>

                                      {/* Published plans keep the icon-only Delete: it is
                                    the only action left once the row's five toolbar
                                    shortcuts are shown. */}
                                      <Tooltip>
                                        <TooltipTrigger asChild>
                                          <Button
                                            variant="ghost"
                                            size="icon"
                                            aria-label="Delete"
                                            className="h-8 w-8 text-red-600 hover:text-red-700 hover:bg-red-50"
                                            onClick={() =>
                                              handleDeleteClient(client)
                                            }
                                          >
                                            <Trash2 className="h-4 w-4" />
                                          </Button>
                                        </TooltipTrigger>
                                        <TooltipContent>
                                          <p>Delete</p>
                                        </TooltipContent>
                                      </Tooltip>
                                    </>
                                  )}

                                  {/* A draft was never published, so it is cancelled
                                    rather than deleted: the same red scheme as the
                                    Delete icon, but spelled out so the destructive
                                    action is not hidden behind a glyph. The wizard
                                    resume sits beside it — it used to live in its own
                                    column after Quick Actions, where the table's
                                    column sizing pushed it away from the actions it
                                    belongs to. */}
                                  {isDraft && (
                                    <>
                                      <Button
                                        variant="default"
                                        size="sm"
                                        onClick={() => handleFinishSetup(client)}
                                        className="h-8"
                                      >
                                        <CheckCircle className="mr-2 h-4 w-4" />
                                        Finish Draft
                                      </Button>
                                      <Button
                                        variant="outline"
                                        size="sm"
                                        onClick={() =>
                                          handleDeleteClient(client)
                                        }
                                        className="h-8 border-red-200 text-red-600 hover:border-red-300 hover:bg-red-50 hover:text-red-700"
                                      >
                                        <Trash2 className="mr-2 h-4 w-4" />
                                        Cancel Draft
                                      </Button>
                                    </>
                                  )}
                                </div>
                              </TooltipProvider>
                            </TableCell>
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </div>
            </div>

            {/* Pagination Controls */}
            {totalClients > 0 && (
              <div className="flex items-center justify-between px-6 py-4 border-t">
                <div className="flex items-center gap-2">
                  <span className="text-sm text-muted-foreground">Show</span>
                  <Select
                    value={itemsPerPage.toString()}
                    onValueChange={(value) => {
                      setItemsPerPage(Number(value));
                      setCurrentPage(1);
                    }}
                  >
                    <SelectTrigger className="w-[80px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="25">25</SelectItem>
                      <SelectItem value="50">50</SelectItem>
                      <SelectItem value="100">100</SelectItem>
                    </SelectContent>
                  </Select>
                  <span className="text-sm text-muted-foreground">
                    per page
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-sm text-muted-foreground">
                    Showing{" "}
                    {totalClients > 0
                      ? Math.min(
                          (currentPage - 1) * itemsPerPage + 1,
                          totalClients,
                        )
                      : 0}{" "}
                    to {Math.min(currentPage * itemsPerPage, totalClients)} of{" "}
                    {totalClients} plans
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setCurrentPage((prev) => Math.max(1, prev - 1))
                    }
                    disabled={currentPage === 1}
                  >
                    Previous
                  </Button>
                  <span className="text-sm text-muted-foreground">
                    Page {currentPage} of {totalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setCurrentPage((prev) => Math.min(totalPages, prev + 1))
                    }
                    disabled={currentPage === totalPages}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </div>
        </Card>

        {/* Delete / Cancel Draft Confirmation Dialog */}
        <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
          <DialogContent className="sm:max-w-[425px]">
            <DialogHeader>
              <DialogTitle>
                {isDraftDeletion ? "Cancel Draft" : "Confirm Delete"}
              </DialogTitle>
              <DialogDescription>
                {isDraftDeletion ? (
                  <>
                    Are you sure you want to cancel the draft for{" "}
                    <strong>{clientToDelete?.companyName}</strong>? This action
                    cannot be undone and will also remove anything saved in the
                    draft.
                  </>
                ) : (
                  <>
                    Are you sure you want to delete{" "}
                    <strong>{clientToDelete?.companyName}</strong>? This action
                    cannot be undone and will also delete all associated
                    documents.
                  </>
                )}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setDeleteDialogOpen(false)}
                disabled={isDeleting}
              >
                {isDraftDeletion ? "Keep Draft" : "Cancel"}
              </Button>
              <Button
                variant="destructive"
                onClick={confirmDeleteClient}
                disabled={isDeleting}
              >
                {isDeleting ? (
                  <>
                    <Icons.spinner className="mr-2 h-4 w-4 animate-spin" />
                    {isDraftDeletion ? "Cancelling" : "Deleting"}
                  </>
                ) : isDraftDeletion ? (
                  "Cancel Draft"
                ) : (
                  "Delete"
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
}
