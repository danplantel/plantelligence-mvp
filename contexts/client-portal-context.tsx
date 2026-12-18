"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useCallback,
} from "react";
import { useParams, usePathname, useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import {
  benefitHubCategoryForPath,
  preloadBenefitHubData,
} from "@/lib/benefit-hub-data";
import { fetchPlanDocumentsForClient } from "@/lib/fetch-plan-documents-client";

export interface ClientData {
  id: string;
  /** The plan's current portal URL slug (what `portalUrl` edits). */
  slug?: string | null;
  companyName: string;
  companyWebsite?: string;
  companyLogo?: string;
  logoFileName?: string;
  brandColor: string;
  secondaryColor: string;
  /** Portal typography theme id (see lib/typography-themes.ts). */
  typographyTheme?: string | null;
  insurancePlanId?: string;
  insuranceLoginUrl?: string;
  insuranceBackgroundImage?: string;
  missionHeadline?: string;
  missionBody?: string;
  appointmentLink?: string;
  heroTitle?: string;
  heroDescription?: string;
  backgroundImg?: string;
  backgroundImgName?: string;
  secondaryBannerImg?: string;
  secondaryBannerImgName?: string;
  disclaimers?: string;
  keyContacts: any[];
  documents?: any[];
  categoryPortalVisibility?: Record<string, boolean>;
  /**
   * TF-6: the plan's own Employee Resources toggle. The fifth hub has no Benefit
   * row, so this flag — not `benefitHubs` — is the only thing that can say the page
   * is published. The header and the assistant's navigation both read it.
   */
  employeeResourcesEnabled?: boolean;
  /**
   * The plan's Benefit rows (portal only): which hub categories exist, and whether
   * each is published. The header's benefit links read this rather than the legacy
   * `employeePortalPreview.benefits` mirror, which also carries Step 5 template
   * entries for hubs the advisor never created.
   */
  benefitHubs?: { category: string; isEnabled: boolean; title?: string | null }[];
  spdFile?: string;
  spdFileName?: string;
  sbcFiles?: any[];
  optionalFiles?: any[];
  provideSpanishVersions: boolean;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface ClientPortalProfile {
  name: string;
  designations: string[];
  organizationName: string;
  email: string;
}

interface ClientPortalContextType {
  clientData: ClientData | null;
  /** The advisor's own profile (name, designations, organization name, email) —
      fetched alongside the client so the welcome banner's signature fields all
      render at the same time instead of populating after first paint. */
  profile: ClientPortalProfile | null;
  loading: boolean;
  error: string | null;
  /** Silent refetch; resolves with the fresh portal payload (or null on failure). */
  refetch: () => Promise<ClientData | null>;
  /**
   * Merge a draft into the live portal data so an inline editor repaints before
   * its save round-trip finishes. The server remains the source of truth; callers
   * must revert through `refetch()` when a save fails.
   */
  patchClientData: (patch: Partial<ClientData>) => void;
}

const ClientPortalContext = createContext<ClientPortalContextType>({
  clientData: null,
  profile: null,
  loading: true,
  error: null,
  refetch: async () => null,
  patchClientData: () => {},
});

export function useClientPortal() {
  const context = useContext(ClientPortalContext);
  if (!context) {
    throw new Error("useClientPortal must be used within ClientPortalProvider");
  }
  return context;
}

/**
 * The portal context when one is mounted, or the inert default otherwise.
 *
 * Some portal sections are also rendered OUTSIDE `ClientPortalProvider` — the
 * wizard's Step 2 preview and the marketing flyers re-use them — so a component that
 * only wants to *read* an optional portal value (e.g. the plan's login URL) must not
 * blow up there. `clientData` is `null` when no provider is mounted, so callers can
 * treat that as "not available".
 */
export function useOptionalClientPortal(): ClientPortalContextType {
  return useContext(ClientPortalContext);
}

export function ClientPortalProvider({
  children,
  clientId: clientIdProp,
}: {
  children: React.ReactNode;
  /**
   * The plan to load, when the provider is mounted outside the portal's own route.
   *
   * The dashboard's Employee Resources preview renders the portal page itself, so
   * there is no `[id]` segment to read; it passes the plan id explicitly. The portal
   * itself omits this and keeps resolving from the route.
   */
  clientId?: string;
}) {
  const params = useParams();
  const clientId = clientIdProp ?? (params.id as string);
  const pathname = usePathname();
  const router = useRouter();

  const [clientData, setClientData] = useState<ClientData | null>(null);
  const [profile, setProfile] = useState<ClientPortalProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  /**
   * The alias redirect needs the CURRENT pathname, but the bootstrap must not depend
   * on it: a pathname in `fetchClient`'s dependencies re-ran the whole bootstrap on
   * every portal tab change — re-fetching the plan and blanking the portal behind the
   * full-viewport skeleton each time, even though the plan was already on screen.
   */
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;

  /** The pathname whose hub read has already been warmed (see the two effects below). */
  const warmedHubPath = useRef<string | null>(null);

  const fetchClient = useCallback(async (silent = false): Promise<ClientData | null> => {
    if (!clientId) return null;
    try {
      const url = silent
        ? `/api/clients/${clientId}?t=${Date.now()}&forPortal=1`
        : `/api/clients/${clientId}?forPortal=1`;
      const response = await fetch(url, { cache: "no-store" });

      if (!response.ok) {
        if (response.status === 404) {
          setError("Client not found");
        } else {
          setError("Failed to load client data");
        }
        return null;
      }

      const result = await response.json();
      if (result.success) {
        // Brokers only see portal data after session + ownership checks in GET /api/clients/[id].
        // Draft plans must still preview at /[id] (wizard + flyers); Archived stays hidden.
        const s = String(result.data.status ?? "");
        if (s === "Archived") {
          setError("Client not found");
          return null;
        }
        setClientData(result.data);

        // Old (retired) slug → redirect to the plan's canonical URL so refresh
        // and bookmarks land on the current slug. Old QR/printed links keep
        // working via this hop.
        if (
          result.isAlias &&
          result.canonicalSlug &&
          result.canonicalSlug !== clientId
        ) {
          const suffix = pathnameRef.current.replace(/^\/[^/]+/, "");
          router.replace(`/${result.canonicalSlug}${suffix}`);
          // The payload is still valid — a draft being reverted may use it.
          return (result.data as ClientData) ?? null;
        }

        return (result.data as ClientData) ?? null;
      }

      setError("Failed to load client data");
      return null;
    } catch (err) {
      console.error("Error fetching client:", err);
      setError("Failed to load client data");
      return null;
    }
  }, [clientId, router]);

  const fetchProfile = useCallback(async () => {
    try {
      // forPortal=1 returns a reduced public profile for the plan's advisor so
      // anonymous employees see the advisor's signature. The plan slug scopes
      // the lookup (the portal is served at /{slug}); with a session it falls
      // back to the logged-in profile.
      const response = await fetch(
        `/api/profile?forPortal=1&clientSlug=${encodeURIComponent(clientId)}`,
        { credentials: "same-origin" },
      );
      if (!response.ok) return;
      const data = await response.json();
      setProfile({
        name: (data as any)?.name || (data as any)?.user?.name || "",
        designations: Array.isArray((data as any)?.designations)
          ? (data as any).designations
          : ((data as any)?.user?.designations || []),
        organizationName:
          (data as any)?.organizationName || (data as any)?.user?.organizationName || "",
        email: (data as any)?.email || (data as any)?.user?.email || "",
      });
    } catch {
      // non-blocking — profile stays null and the banner falls back gracefully
    }
  }, [clientId]);

  // Initial load — fetch the client and the advisor profile together, and only
  // replace the skeleton once BOTH resolve so the welcome banner's signature
  // fields (name, designations, company) all render at the same time.
  //
  // The skeleton ALSO covers the current hub's data. A Benefit Hub page reads its
  // benefit + topic placements from its own endpoint, and those reads used to start
  // only after this gate lifted — so participants saw a full-viewport skeleton, then
  // a nearly-complete page, then a SECOND round of section skeletons (Quick Answers,
  // the documents grid) as the hub caught up. Warming that read here puts both waits
  // behind the one skeleton the participant already sees: the page mounts with the
  // hub data in the SWR cache, so its sections paint complete.
  //
  // The documents read is started (not awaited): it hits a different endpoint and is
  // merged into the plan's own embedded rows, so it must run after `fetchClient`
  // rather than gate it. Starting it now lets the hub page's effect join the same
  // in-flight request instead of issuing a fresh one on mount.
  useEffect(() => {
    if (!clientId) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);

      const entryPath = pathnameRef.current;
      const hubCategory = benefitHubCategoryForPath(entryPath);
      if (hubCategory) {
        // Marked warmed BEFORE the await, so the navigation effect below does not
        // re-issue a request this bootstrap is already making.
        warmedHubPath.current = entryPath;
        void fetchPlanDocumentsForClient(clientId);
      }

      await Promise.allSettled([
        fetchClient(false),
        fetchProfile(),
        preloadBenefitHubData(clientId, hubCategory),
      ]);
      if (!cancelled) setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [clientId, fetchClient, fetchProfile]);

  /**
   * A client-side move to another route — the plan is already on screen, so there is
   * nothing to gate. Only the destination's hub read is warmed, so its sections join
   * one request instead of each starting its own.
   */
  useEffect(() => {
    if (!clientId) return;
    if (warmedHubPath.current === pathname) return;

    const hubCategory = benefitHubCategoryForPath(pathname);
    // Record the path either way: leaving a hub and coming back must warm it again.
    warmedHubPath.current = pathname;
    if (!hubCategory) return;

    void preloadBenefitHubData(clientId, hubCategory);
    void fetchPlanDocumentsForClient(clientId);
  }, [clientId, pathname]);

  const refetch = useCallback(() => fetchClient(true), [fetchClient]);

  const patchClientData = useCallback((patch: Partial<ClientData>) => {
    setClientData((previous) =>
      previous ? { ...previous, ...patch } : previous,
    );
  }, []);

  useEffect(() => {
    if (!clientId) return;

    const refetchIfMatch = (e: Event) => {
      const d = (e as CustomEvent<{ clientId?: string }>).detail;
      if (d?.clientId && d.clientId === clientId) {
        void fetchClient(true);
      }
    };

    window.addEventListener("plan-documents-persisted", refetchIfMatch);
    window.addEventListener("benefits-updated", refetchIfMatch);

    return () => {
      window.removeEventListener("plan-documents-persisted", refetchIfMatch);
      window.removeEventListener("benefits-updated", refetchIfMatch);
    };
  }, [clientId, fetchClient]);

  // Loading skeleton — mimics the portal layout structure
  if (loading) {
    return (
      <div className="min-h-screen bg-white animate-pulse">
        {/* Fixed header skeleton */}
        <div className="fixed top-0 left-0 w-full z-50 bg-white border-b border-gray-100">
          <div className="h-16 px-6 flex items-center justify-between">
            <div className="flex items-center gap-6">
              <div className="h-8 w-8 rounded-full bg-gray-200" />
              <div className="h-4 w-24 bg-gray-200 rounded" />
              <div className="h-4 w-20 bg-gray-200 rounded" />
              <div className="h-4 w-28 bg-gray-200 rounded" />
              <div className="h-4 w-16 bg-gray-200 rounded" />
            </div>
            <div className="flex items-center gap-3">
              <div className="h-8 w-8 rounded-full bg-gray-200" />
              <div className="h-8 w-8 rounded-full bg-gray-200" />
            </div>
          </div>
        </div>

        {/* Hero banner skeleton */}
        <div className="pt-16">
          <div className="h-[320px] bg-gray-100 flex items-center justify-center">
            <div className="text-center space-y-4">
              <div className="h-8 w-64 bg-gray-200 rounded mx-auto" />
              <div className="h-4 w-96 bg-gray-200 rounded mx-auto" />
            </div>
          </div>
        </div>

        {/* Benefit cards skeleton */}
        <div className="max-w-7xl mx-auto px-6 py-12">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3].map((i) => (
              <div key={i} className="rounded-2xl bg-gray-50 p-6 space-y-4">
                <div className="h-12 w-12 rounded-xl bg-gray-200" />
                <div className="h-5 w-32 bg-gray-200 rounded" />
                <div className="space-y-2">
                  <div className="h-3 w-full bg-gray-200 rounded" />
                  <div className="h-3 w-3/4 bg-gray-200 rounded" />
                </div>
                <div className="h-10 w-full rounded-lg bg-gray-200" />
              </div>
            ))}
          </div>
        </div>

        {/* Footer skeleton */}
        <div className="border-t border-gray-100 mt-12">
          <div className="max-w-7xl mx-auto px-6 py-8">
            <div className="h-4 w-48 bg-gray-200 rounded mx-auto" />
          </div>
        </div>
      </div>
    );
  }

  if (error || (!clientData && !loading)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAFAF6]">
        <div className="text-center space-y-4">
          <div className="text-6xl">🔒</div>
          <h2 className="text-2xl font-bold text-gray-900">Page Not Found</h2>
          <p className="text-gray-600">
            The client portal you are looking for does not exist or is no
            longer available.
          </p>
        </div>
      </div>
    );
  }

  return (
    <ClientPortalContext.Provider
      value={{ clientData, profile, loading, error, refetch, patchClientData }}
    >
      {children}
    </ClientPortalContext.Provider>
  );
}
