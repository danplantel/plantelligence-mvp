"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useBenefitsWizardStore } from "@/lib/benefits-wizard-store";
import {
  beginBenefitsSave,
  failBenefitsSave,
  finishBenefitsSave,
} from "@/lib/benefits-save-status";
import {
  BenefitsActionError,
  benefitsActionErrorFromResponse,
  benefitsTooLargeError,
  describeBenefitsActionError,
  isBenefitsPayloadTooLarge,
} from "@/lib/benefits-errors";
import { sanitizeBenefitsPayloadForSave } from "@/lib/benefits-payload";
import {
  Disclaimer,
  DisclaimersData,
  PortalDisclaimerCategory,
  PORTAL_DISCLAIMER_CATEGORIES,
} from "@/types/new-client-wizard";
import {
  resolveDefaultDisclosuresText,
  ensurePlanTelligenceTrademark,
  stripDisclaimerCopyright,
  stripDisclaimerCopyrightForEditing,
} from "@/lib/disclaimer-constants";
import { parseFooterBackgroundPreference } from "@/lib/portal-footer-color";
import { Footer } from "@/components/layout/footer";
import {
  DisclosureFooterEditor,
  type DisclosureEditorMode,
} from "@/components/wizard/steps/sections/disclosure-footer-editor";
import { Skeleton } from "@/components/ui/skeleton";
import { fetchProfileOnce } from "@/lib/fetch-profile";
import { fetchClientOnce, invalidateClientCache } from "@/lib/fetch-client";
import {
  Eye,
  FileText,
  Edit2,
  X,
} from "lucide-react";

/**
 * Benefits Step 5 – Per-Category Disclaimers
 *
 * Each benefit category (Retirement, Group Health, Group Life, Other) can have
 * its own disclaimer that appears in the Footer of that category's portal page.
 * The disclaimer being edited is implied by the category selected in Step 1,
 * and each category retains its own disclaimer in the plan record.
 *
 * Persisted to the plan/client record via `PUT /api/clients/[id]` as a
 * `DisclaimersData` object: `{ byCategory: { ... } }`.
 * The portal layout at `app/(portal)/[id]/layout.tsx` reads `byCategory`,
 * matches the current category, and renders inside `<Footer disclosuresText={…} />`.
 */

// ── Map benefit-category labels to the portal page location strings ──
const CATEGORY_PORTAL_LABELS: Record<string, string> = {
  Retirement: "Retirement Plan",
  "Group Health": "Group Health / Dental / Vision",
  "Group Life": "Group Life / Disability",
  Custom: "Wellness Programs",
  Other: "Wellness Programs",
};

// Map a canonical category key to its portal page location string
function categoryKeyToPortalLabel(key: string): string {
  return CATEGORY_PORTAL_LABELS[key] || "Global";
}

// Map a canonical category key to its Hub page name (e.g. "Retirement Hub")
function categoryKeyToHubLabel(key: string): string {
  return `${key} Hub`;
}

// Map a benefit-category label (Step 1 selection) to a canonical disclaimer key
function benefitCategoryToKey(category: string): PortalDisclaimerCategory {
  const c = (category || "").trim().toLowerCase();
  if (c.includes("retirement")) return "Retirement";
  if (c.includes("health")) return "Group Health";
  if (c.includes("life")) return "Group Life";
  return "Other";
}

// ── Default disclaimer text with placeholders ──
// Benefits Hub pages include both [Organization Name] and [Company Name].
function buildDefaultDisclaimerText(
  orgName: string,
  compName: string,
): string {
  return resolveDefaultDisclosuresText(orgName, compName, true);
}

// ── Location options ──
const LOCATION_OPTIONS = [
  { value: "Retirement Plan", label: "Retirement Plan page" },
  { value: "Group Health / Dental / Vision", label: "Health Insurance page" },
  { value: "Group Life / Disability", label: "Life Insurance page" },
  { value: "Wellness Programs", label: "Wellness Programs page" },
  { value: "Global", label: "Global (all pages)" },
  { value: "Benefits Hub / Client Website", label: "Benefits Hub main page" },
  { value: "custom", label: "Custom location..." },
];

// ═══════════════════════════════════════════════════════════════════════════
//  Disclaimer Modal
// ═══════════════════════════════════════════════════════════════════════════

interface DisclaimerModalProps {
  isOpen: boolean;
  disclaimer: Disclaimer | null;
  companyName: string;
  organizationName: string;
  benefitCategory: string;
  inheritedText?: string;
  onSave: (data: Omit<Disclaimer, "id">) => Promise<void>;
  onClose: () => void;
}

function DisclaimerModal({
  isOpen,
  disclaimer,
  companyName,
  organizationName,
  benefitCategory,
  inheritedText,
  onSave,
  onClose,
}: DisclaimerModalProps) {
  const defaultLocation =
    CATEGORY_PORTAL_LABELS[benefitCategory] || "Global";

  const [text, setText] = useState(
    stripDisclaimerCopyright(
      (disclaimer?.text || "").replace(
        /\[Organization Name\]/g,
        organizationName,
      ) ||
        inheritedText ||
        buildDefaultDisclaimerText(organizationName, companyName),
    ),
  );
  const [locations, setLocations] = useState<string[]>(
    disclaimer?.locations || [defaultLocation],
  );
  const [customLocation, setCustomLocation] = useState(
    disclaimer?.customLocation || "",
  );
  const [applyAll, setApplyAll] = useState(
    disclaimer?.apply_all_benefits_categories ?? false,
  );
  const [saving, setSaving] = useState(false);

  if (!isOpen) return null;

  const selectedLocation = locations.includes("custom")
    ? "custom"
    : locations[0] || "Global";

  const handleLocationChange = (value: string) => {
    if (value === "custom") {
      setLocations(["custom"]);
    } else {
      setLocations([value]);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave({
        text,
        locations:
          selectedLocation === "custom" && customLocation.trim()
            ? [customLocation.trim()]
            : locations.filter((l) => l !== "custom"),
        customLocation:
          selectedLocation === "custom" ? customLocation : "",
        scope: disclaimer?.scope || "plan",
        apply_all_benefits_categories: applyAll,
      });
    } finally {
      setSaving(false);
    }
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50">
      <div className="bg-white dark:bg-gray-800 rounded-xl shadow-2xl max-w-2xl w-full mx-4 h-[85vh] flex flex-col">
        {/* ── Fixed header ── */}
        <div className="flex items-start gap-3 p-6 pb-0 shrink-0">
          <div className="p-2 rounded-lg bg-[#23919C]/10 text-[#23919C] shrink-0">
            <FileText className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-gray-900 dark:text-white">
              {disclaimer ? "Edit Disclosure" : "Create Disclosure"}
            </h3>
            <p className="text-sm text-muted-foreground mt-1">
              This disclosure will appear in the{" "}
              <strong className="text-gray-700 dark:text-gray-200">
                Footer
              </strong>{" "}
              of the{" "}
              <strong className="text-gray-700 dark:text-gray-200">
                {CATEGORY_PORTAL_LABELS[benefitCategory] ||
                  benefitCategory ||
                  "portal"}{" "}
                page
              </strong>
              .
            </p>
          </div>
        </div>

        {/* ── Scrollable content area ── */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4 min-h-0">
          {/* Disclosure Text */}
          <div className="space-y-2">
            <Label className="text-sm font-semibold">
              Disclosure Text <span className="text-red-500">*</span>
            </Label>
            <Textarea
              value={text}
              onChange={(e) =>
                setText(ensurePlanTelligenceTrademark(e.target.value))
              }
              rows={6}
              className="min-h-[120px] resize-y text-sm"
              placeholder="Enter disclosure text..."
            />
          </div>

          {/* Location */}
          <div className="space-y-2">
            <Label className="text-sm font-semibold">
              Location / Page <span className="text-red-500">*</span>
            </Label>
            <Select
              value={selectedLocation}
              onValueChange={handleLocationChange}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Select a location" />
              </SelectTrigger>
              <SelectContent>
                {LOCATION_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {selectedLocation === "custom" && (
              <Input
                value={customLocation}
                onChange={(e) => setCustomLocation(e.target.value)}
                placeholder="Enter custom location..."
                className="mt-2"
              />
            )}
          </div>

          {/* Apply to all benefit categories */}
          <div className="flex items-center justify-between p-3 rounded-lg border border-gray-200 dark:border-gray-600">
            <div>
              <Label className="text-sm font-semibold cursor-pointer">
                Apply to all benefit categories
              </Label>
              <p className="text-xs text-muted-foreground">
                Show this disclosure on every benefit category page
              </p>
            </div>
            <Switch checked={applyAll} onCheckedChange={setApplyAll} />
          </div>
        </div>

        {/* ── Fixed footer with actions ── */}
        <div className="flex justify-end gap-3 px-6 py-4 border-t border-gray-200 dark:border-gray-700 shrink-0 bg-white dark:bg-gray-800 rounded-b-xl">
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            onClick={handleSave}
            disabled={saving || !text.trim()}
            className="bg-[#23919C] hover:bg-[#1b727a] text-white"
          >
            {saving
              ? "Saving..."
              : disclaimer
                ? "Save Changes"
                : "Create Disclosure"}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// ═══════════════════════════════════════════════════════════════════════════
//  BenefitsStep5 — Per-Category Mandatory Disclaimers
// ═══════════════════════════════════════════════════════════════════════════

export function BenefitsStep5() {
  const { stepData, saveStepData } = useBenefitsWizardStore();

  const planId = stepData.step1?.planId;
  const benefitCategory = stepData.step1?.benefitCategory || "";

  // Canonical category for the benefit currently being created in Step 1a
  const currentCategoryKey = benefitCategoryToKey(benefitCategory);

  // Resolve organisation & company name from the selected plan
  const selectedPlan = stepData.step1?.selectedPlan;

  // ── The plan row after a page refresh ──
  // `selectedPlan` is stripped when the wizard store is persisted (see the wizard's
  // `partialize`), so a reload that RESUMES on Step 5 has no plan row at all — Step 1 is
  // not mounted, so nothing re-loads it. The brand colours below then fell back to the
  // default navy/grey and only snapped to the company's colours once something else
  // re-wrote the picker copy (5–10s later). Read the row here, the same way Step 2 does.
  // It is keyed to the plan it came from rather than cleared before the request, so a
  // plan switch can never paint the previous plan's colours.
  const [fetchedPlan, setFetchedPlan] = useState<{ planId: string; data: any } | null>(
    null,
  );
  const planDetails: any =
    selectedPlan ??
    (fetchedPlan && fetchedPlan.planId === planId ? fetchedPlan.data : null);

  useEffect(() => {
    if (!planId) return;
    // Step 1 already loaded this plan — nothing to fetch.
    if (selectedPlan) return;
    // This plan's row is already in hand.
    if (fetchedPlan?.planId === planId) return;

    let cancelled = false;
    (async () => {
      try {
        // Shared single-flight cache (lib/fetch-client): Step 1 normally already read this
        // row, and the disclaimer seed below reads it too, so the reload path coalesces
        // onto one request instead of issuing a duplicate GET /api/clients/<id>.
        const data = await fetchClientOnce(planId);
        if (cancelled || !data) return;
        setFetchedPlan({ planId, data });
      } catch {
        /* keep the defaults the store provides */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [planId, selectedPlan, fetchedPlan?.planId]);

  // Only use the plan's explicit organization name — do NOT fall back to
  // companyName, otherwise [Organization Name] and [Company Name] both
  // resolve to the same value. The user's profile organizationName (from
  // /api/profile) is used as the real fallback via disclaimerOrganizationName.
  const organizationName =
    (selectedPlan as any)?.branding?.organizationName ||
    "[Organization Name]";
  const companyName = selectedPlan?.companyName || "[Company Name]";

  // The logged-in user's organization name (User.organizationName), fetched from
  // `/api/profile`. It populates the `[Organization Name]` placeholder in the
  // disclaimer text, falling back to the plan's branding org name while the
  // profile loads or when the profile value is unavailable. `userOrgNameRef`
  // holds the value synchronously so it can be used inside async effect bodies
  // without waiting for a re-render.
  const [userOrganizationName, setUserOrganizationName] = useState<string | null>(null);
  const userOrgNameRef = useRef<string>("");
  const disclaimerOrganizationName =
    userOrganizationName || userOrgNameRef.current || organizationName;

  // ── Fetch User.organizationName independently of the disclaimer fetch ──
  // This ensures the org name is always captured, even when the User has no
  // disclaimer saved (getUserProfileDisclaimer returns null in that case).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // Reuse the page-level single-flight cache (lib/fetch-profile) — Step 1 and the
        // layout header already fetched the profile, so a raw fetch here was a duplicate
        // full GET /api/profile (measured up to 2.72 MB) on every Step 5 mount.
        const profile = await fetchProfileOnce();
        if (!profile || cancelled) return;
        const orgName = (
          profile?.organizationName ||
          profile?.user?.organizationName ||
          profile?.wizardSessions?.[0]?.clientProfile?.organizationName ||
          profile?.wizardSessions?.[0]?.branding?.organizationName ||
          ""
        ).trim();
        if (orgName) {
          userOrgNameRef.current = orgName;
          setUserOrganizationName(orgName);
        }
      } catch (err) {
        console.error("Failed to fetch user organizationName:", err);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // ── Fetch the User's disclaimer (same source as Settings > Team & Disclaimers) ──
  // The advisor's profile disclaimer is used as the default for new benefit
  // disclaimers. Returns a Disclaimer object (or null if none is saved).
  const getUserProfileDisclaimer = useCallback(async (): Promise<Disclaimer | null> => {
    try {
      // Cached single-flight — see the note in the organizationName effect above.
      const profile = await fetchProfileOnce();
      if (!profile) return null;
      // Capture User.organizationName for the `[Organization Name]` placeholder.
      // The /api/profile endpoint may return organizationName at the top level
      // or nested under `user.organizationName`.
      const orgName = (
        profile?.organizationName ||
        profile?.user?.organizationName ||
        profile?.wizardSessions?.[0]?.clientProfile?.organizationName ||
        profile?.wizardSessions?.[0]?.branding?.organizationName ||
        ""
      ).trim();
      if (orgName) {
        userOrgNameRef.current = orgName;
        setUserOrganizationName(orgName);
      }
      const raw = profile?.disclaimer;
      if (!raw) return null;

      // User.disclaimer may be a JSON string (array of disclaimers) or an array.
      let arr: any[] = [];
      if (Array.isArray(raw)) {
        arr = raw;
      } else if (typeof raw === "string") {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            arr = parsed;
          }
        } catch {
          // Not JSON — treat as plain text
          arr = [{ id: "profile", locations: [], text: raw }];
        }
      }

      const first = arr[0];
      if (!first || !first.text) return null;

      return {
        id: first.id || "profile",
        text: first.text,
        locations:
          Array.isArray(first.locations) && first.locations.length > 0
            ? first.locations
            : [categoryKeyToPortalLabel(currentCategoryKey)],
        customLocation: first.customLocation || "",
        scope: "plan",
        apply_all_benefits_categories: first.apply_all_benefits_categories ?? false,
      };
    } catch {
      return null;
    }
  }, [currentCategoryKey]);

  // ── State: one disclaimer per canonical category ──
  const [disclaimersByCategory, setDisclaimersByCategory] = useState<
    Partial<Record<PortalDisclaimerCategory, Disclaimer | null>>
  >(() => {
    const step5 = stepData.step5 as any;
    const map: Partial<Record<PortalDisclaimerCategory, Disclaimer | null>> = {};

    // Seed from persisted byCategory (per-category format)
    const byCat = step5?.byCategory || {};
    for (const key of PORTAL_DISCLAIMER_CATEGORIES) {
      if (byCat[key]) map[key] = byCat[key];
    }

    // Legacy: OLD-format clients store a flat disclaimers array (no byCategory).
    // Only fall back to it when there is no per-category data at all, so a
    // previously-configured category's disclaimer never leaks into another one.
    const hasByCategory = Object.keys(byCat).length > 0;
    if (!hasByCategory) {
      const arr = Array.isArray(step5?.disclaimers) ? step5.disclaimers : [];
      if (arr.length > 0 && !map[currentCategoryKey]) {
        map[currentCategoryKey] = arr[0];
      }
    }

    return map;
  });

  // The disclaimer is implied by the category selected in Step 1
  const disclaimer = disclaimersByCategory[currentCategoryKey] || null;
  // "Use Default" / "Add my own" for the inline editor. `null` means "derive it from the
  // loaded text"; a boolean records an explicit choice. Held separately from the text
  // because choosing "Add my own" leaves the default copy in the field until a keystroke.
  const [customModeChosen, setCustomModeChosen] = useState<boolean | null>(null);

  const [hasInitialized, setHasInitialized] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [previewFooterOpen, setPreviewFooterOpen] = useState(false);

  // The User's profile disclaimer text (Settings > Team & Disclaimers) — the
  // default inheritance source for every category.
  const [profileDisclaimerText, setProfileDisclaimerText] = useState<string | null>(null);

  // ── Load disclaimers from the plan record on first mount ──
  useEffect(() => {
    if (hasInitialized) return;
    if (Object.values(disclaimersByCategory).some(Boolean)) {
      setHasInitialized(true);
      return;
    }

    // Seed the map from a raw DisclaimersData value (plan record or API)
    const seedFromRaw = (raw: any): boolean => {
      if (!raw) return false;
      try {
        const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
        const byCat = parsed?.byCategory || {};
        const next = { ...disclaimersByCategory };
        let seeded = false;
        for (const key of PORTAL_DISCLAIMER_CATEGORIES) {
          if (byCat[key]) {
            next[key] = byCat[key];
            seeded = true;
          }
        }
        // Legacy: only seed the current category from a flat disclaimers array
        // when there is no per-category data (old format), never from another
        // category's disclaimer.
        if (Object.keys(byCat).length === 0) {
          const arr: Disclaimer[] = Array.isArray(parsed?.disclaimers)
            ? parsed.disclaimers
            : Array.isArray(parsed)
              ? parsed
              : [];
          if (arr.length > 0 && !next[currentCategoryKey]) {
            next[currentCategoryKey] = arr[0];
            seeded = true;
          }
        }
        if (seeded) {
          setDisclaimersByCategory(next);
        }
        return seeded;
      } catch {
        return false;
      }
    };

    // 1. If we have a selectedPlan with embedded disclaimers, use them
    if (seedFromRaw((selectedPlan as any)?.disclaimers)) {
      setHasInitialized(true);
      return;
    }

    // 2. Fetch from API as fallback
    if (planId) {
      (async () => {
        try {
          // Shared single-flight cache (lib/fetch-client): Step 1 already read this row,
          // so this fallback normally costs no request at all.
          const data = await fetchClientOnce(planId);
          if (data) {
            if (seedFromRaw((data as any).disclaimers)) {
              setHasInitialized(true);
              return;
            }
          }
        } catch (err) {
          console.error("Failed to load disclaimer from plan:", err);
        }

        // 3. Prefer the User's profile disclaimer (Settings > Team & Disclaimers)
        //    as the default for the current category when the plan has none.
        const userProfileDisclaimer = await getUserProfileDisclaimer();
        if (userProfileDisclaimer) {
          const d: Disclaimer = {
            ...userProfileDisclaimer,
            text: userProfileDisclaimer.text
              .replace(/\[Organization Name\]/g, userOrgNameRef.current || organizationName)
              .replace(/\[Company Name\]/g, companyName),
          };
          setDisclaimersByCategory((prev) => ({
            ...prev,
            [currentCategoryKey]: d,
          }));
          setHasInitialized(true);
          return;
        }

        setHasInitialized(true);
      })();
    } else {
      // Prefer the User's profile disclaimer even without a plan
      (async () => {
        const userProfileDisclaimer = await getUserProfileDisclaimer();
        if (userProfileDisclaimer) {
          const d: Disclaimer = {
            ...userProfileDisclaimer,
            text: userProfileDisclaimer.text
              .replace(/\[Organization Name\]/g, userOrgNameRef.current || organizationName)
              .replace(/\[Company Name\]/g, companyName),
          };
          setDisclaimersByCategory((prev) => ({
            ...prev,
            [currentCategoryKey]: d,
          }));
          setHasInitialized(true);
          return;
        }
        setHasInitialized(true);
      })();
    }
  }, [hasInitialized, planId, selectedPlan, disclaimersByCategory, saveStepData, getUserProfileDisclaimer, organizationName, companyName, currentCategoryKey]);

  // ── Fetch the User's profile disclaimer text for the inherited default ──
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const d = await getUserProfileDisclaimer();
      if (!cancelled && d?.text) {
        setProfileDisclaimerText(
          d.text
            .replace(/\[Organization Name\]/g, userOrgNameRef.current || organizationName)
            .replace(/\[Company Name\]/g, companyName),
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [getUserProfileDisclaimer, organizationName, companyName]);

  // ── Persist per-category disclaimers to plan/client record ──
  const persistToPlan = useCallback(
    async (next: Partial<Record<PortalDisclaimerCategory, Disclaimer | null>>) => {
      if (!planId) return;
      // Strip null entries so byCategory only holds real disclaimers
      const cleanByCategory = Object.entries(next).reduce<
        Partial<Record<PortalDisclaimerCategory, Disclaimer>>
      >((acc, [key, value]) => {
        if (value) {
          (acc as Record<string, Disclaimer>)[key] = value;
        }
        return acc;
      }, {});
      // Only persist `byCategory` — each category keeps its own disclaimer and no
      // flattened `disclaimers` array is written (avoids duplicating the data).
      //
      // `footerBackground` is deliberately NOT sent here: it belongs to
      // `persistFooterBg`, which writes it when the advisor actually picks a colour.
      // Re-sending the Step 1 snapshot's value on every text edit would overwrite a
      // preference saved from Edit Client (the snapshot can be older than the live
      // row) and repaint the footer on every portal page.
      const disclaimersData: DisclaimersData = {
        byCategory: cleanByCategory,
      };
      // Include Step 1 branding data so the uploaded header background image is persisted
      const step1Data = stepData.step1;
      const brandImages = step1Data?.brandImages;
      try {
        beginBenefitsSave();
        const payload = sanitizeBenefitsPayloadForSave({
          disclaimers: disclaimersData,
          // Persist brand images so the header background (uploaded in Step 2 Editor Panel)
          // appears on the live Benefit Hub pages
          ...(brandImages ? { brandImages } : {}),
        });
        const body = JSON.stringify(payload);
        if (isBenefitsPayloadTooLarge(body)) throw benefitsTooLargeError();
        const response = await fetch(`/api/clients/${planId}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body,
        });
        if (!response.ok) {
          const detail = await response
            .json()
            .then((value: any) => value?.error)
            .catch(() => null);
          throw benefitsActionErrorFromResponse({
            status: response.status,
            error: typeof detail === "string" ? detail : undefined,
          });
        }
        // The record just changed — drop the cached row so a later reader can't be
        // handed the pre-write copy.
        invalidateClientCache(planId);

        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent("benefits-updated", {
              detail: { clientId: planId },
            }),
          );
        }
        finishBenefitsSave();
      } catch (err) {
        const copy =
          err instanceof BenefitsActionError
            ? { title: err.title, description: err.description }
            : describeBenefitsActionError(err, {
                title: "Your disclosure wasn’t saved",
                description:
                  "Your edit is still on screen. Check your connection, then try again.",
              });
        failBenefitsSave(copy);
        console.error("Failed to persist disclaimer to plan:", err);
      }
    },
    [planId, stepData.step1],
  );

  // ── Create / Update handler for the current category ──
  const handleSaveDisclaimer = async (data: Omit<Disclaimer, "id">) => {
    const d: Disclaimer = {
      ...data,
      id: disclaimer?.id || Date.now().toString(),
    };
    const next = { ...disclaimersByCategory, [currentCategoryKey]: d };
    setDisclaimersByCategory(next);
    saveStepData(5, {
      byCategory: next,
    });
    await persistToPlan(next);
    setIsModalOpen(false);
  };

  // ── Inherited text for new disclaimers: every category inherits individually
  //    from the User's profile disclaimer (Settings > Team & Disclaimers) rather
  //    than from whichever category was configured first. ──
  const inheritedText =
    profileDisclaimerText || buildDefaultDisclaimerText(disclaimerOrganizationName, companyName);

  // ── Build disclosure text for the current category ──
  // Resolves any remaining `[Organization Name]` placeholders in stored
  // disclaimer text so the Footer Preview always shows the user org name.
  const buildDisclosureText = useCallback((): string => {
    const d = disclaimersByCategory[currentCategoryKey];
    if (!d) {
      return inheritedText;
    }
    return (d.text || "").replace(/\[Organization Name\]/g, disclaimerOrganizationName);
  }, [disclaimersByCategory, currentCategoryKey, inheritedText, disclaimerOrganizationName]);

  // ── Inline editor state ──
  const defaultDisclaimerText = stripDisclaimerCopyright(inheritedText);
  /**
   * The value the textarea shows. The whitespace-preserving strip matters: this
   * runs on every keystroke, and the trimming form deleted the space as soon as it
   * was typed.
   */
  const resolvedStoredText = useCallback(
    (value: string) =>
      stripDisclaimerCopyrightForEditing(
        value
          .replace(/\[Organization Name\]/g, disclaimerOrganizationName)
          .replace(/\[Company Name\]/g, companyName),
      ),
    [disclaimerOrganizationName, companyName],
  );
  const editorText = disclaimer
    ? resolvedStoredText(disclaimer.text || "")
    : "";

  // The editor is the source of truth now: a keystroke updates the current category's
  // disclaimer locally at once, then persists to the plan record behind a short debounce.
  const inlineSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const schedulePersistInline = useCallback(
    (next: Partial<Record<PortalDisclaimerCategory, Disclaimer | null>>) => {
      if (inlineSaveTimerRef.current) clearTimeout(inlineSaveTimerRef.current);
      inlineSaveTimerRef.current = setTimeout(() => {
        inlineSaveTimerRef.current = null;
        persistToPlan(next).catch(() => {});
      }, 700);
    },
    [persistToPlan],
  );
  useEffect(
    () => () => {
      if (inlineSaveTimerRef.current) clearTimeout(inlineSaveTimerRef.current);
    },
    [],
  );

  const writeCurrentDisclaimer = (patch: Partial<Disclaimer>) => {
    const existing = disclaimersByCategory[currentCategoryKey];
    const d: Disclaimer = {
      ...(existing ?? {
        id: Date.now().toString(),
        text: "",
        locations: [CATEGORY_PORTAL_LABELS[currentCategoryKey] || "Global"],
        customLocation: "",
        scope: "plan",
        apply_all_benefits_categories: false,
      }),
      ...patch,
    };
    const next = { ...disclaimersByCategory, [currentCategoryKey]: d };
    setDisclaimersByCategory(next);
    saveStepData(5, { byCategory: next });
    schedulePersistInline(next);
  };

  const handleInlineTextChange = (value: string) =>
    writeCurrentDisclaimer({ text: ensurePlanTelligenceTrademark(value) });

  const handleApplyAllChange = (checked: boolean) =>
    writeCurrentDisclaimer({ apply_all_benefits_categories: checked });

  // A new category starts from its own loaded copy; the radio follows the loaded text
  // until the advisor chooses one explicitly.
  useEffect(() => {
    setCustomModeChosen(null);
  }, [currentCategoryKey]);

  // Only a SAVED custom disclosure preselects a radio. Default/blank copy leaves
  // both radios unselected — the advisor has not made a choice yet.
  const hasCustomDisclosureText =
    !!editorText.trim() &&
    editorText.trim() !== defaultDisclaimerText.trim();
  const derivedDisclaimerMode: DisclosureEditorMode | null =
    hasCustomDisclosureText ? "custom" : null;
  const disclaimerMode: DisclosureEditorMode | null =
    customModeChosen === null
      ? derivedDisclaimerMode
      : customModeChosen
        ? "custom"
        : "default";
  const handleDisclaimerModeChange = (mode: DisclosureEditorMode) =>
    setCustomModeChosen(mode === "custom");

  // ── Brand colours from the plan row ──
  // `planDetails` is the store's picker copy when the wizard has it, otherwise the row
  // this component fetched after a refresh — so the Disclosure preview never waits on
  // another step to learn the company's colours.
  const brandColor =
    planDetails?.brandColor ||
    planDetails?.primaryColor ||
    "#1F3A60";
  const secondaryColor = planDetails?.secondaryColor || "#6B7280";

  // ── Footer background colour (persisted alongside disclaimers) ──
  // The preference is plan-wide — it paints the footer on EVERY portal page — so it
  // is read with the shared helper instead of a local copy of the rule.
  const storedFooterBg =
    parseFooterBackgroundPreference(planDetails?.disclaimers) ?? {};
  const [footerBgMode, setFooterBgMode] = useState<"primary" | "secondary" | "custom">(
    (storedFooterBg.mode as "primary" | "secondary" | "custom") || "primary",
  );
  const [footerBgCustomColor, setFooterBgCustomColor] = useState(
    storedFooterBg.customColor || "",
  );
  const resolvedFooterBgColor =
    footerBgMode === "secondary"
      ? secondaryColor
      : footerBgMode === "custom" && footerBgCustomColor.trim()
        ? footerBgCustomColor.trim()
        : brandColor;

  const persistFooterBg = useCallback(
    async (mode: string, customColor: string) => {
      // Persist alongside byCategory to the plan record so the layout reads it.
      if (!planId) return;
      const cleanByCategory = Object.entries(disclaimersByCategory).reduce<
        Partial<Record<PortalDisclaimerCategory, Disclaimer>>
      >((acc, [key, value]) => {
        if (value) (acc as Record<string, Disclaimer>)[key] = value;
        return acc;
      }, {});
      const disclaimersData: DisclaimersData & { footerBackground?: { mode: string; customColor: string } } = {
        byCategory: cleanByCategory,
        footerBackground: { mode, customColor },
      };
      try {
        beginBenefitsSave();
        const body = JSON.stringify(
          sanitizeBenefitsPayloadForSave({ disclaimers: disclaimersData }),
        );
        if (isBenefitsPayloadTooLarge(body)) throw benefitsTooLargeError();
        const response = await fetch(`/api/clients/${planId}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body,
        });
        if (!response.ok) {
          const detail = await response
            .json()
            .then((value: any) => value?.error)
            .catch(() => null);
          throw benefitsActionErrorFromResponse({
            status: response.status,
            error: typeof detail === "string" ? detail : undefined,
          });
        }
        invalidateClientCache(planId);
        finishBenefitsSave();
      } catch (err) {
        const copy =
          err instanceof BenefitsActionError
            ? { title: err.title, description: err.description }
            : describeBenefitsActionError(err, {
                title: "Your footer colour wasn’t saved",
                description:
                  "Your selection is still on screen. Check your connection, then try again.",
              });
        failBenefitsSave(copy);
        console.error("Failed to persist footer background:", err);
      }
    },
    [planId, disclaimersByCategory],
  );

  /**
   * Debounced wrapper for `persistFooterBg`.
   *
   * The custom-colour control below is an `<input type="color">` / text input whose
   * onChange fired this on EVERY keystroke — typing "#1F3A60" issued seven full
   * `PUT /api/clients/<id>` requests, and each one rewrote the client record. Coalesce
   * them into a single save once the advisor stops typing, and cancel a pending save
   * on unmount so it can't fire after the step is gone.
   *
   * The mode buttons go through here too so a mode+colour change in quick succession
   * collapses into one request.
   */
  const footerBgSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const schedulePersistFooterBg = useCallback(
    (mode: string, customColor: string) => {
      if (footerBgSaveTimerRef.current) clearTimeout(footerBgSaveTimerRef.current);
      footerBgSaveTimerRef.current = setTimeout(() => {
        footerBgSaveTimerRef.current = null;
        persistFooterBg(mode, customColor).catch(() => {});
      }, 600);
    },
    [persistFooterBg],
  );
  useEffect(
    () => () => {
      if (footerBgSaveTimerRef.current) clearTimeout(footerBgSaveTimerRef.current);
    },
    [],
  );

  return (
  <div className="space-y-6 max-w-4xl mx-auto pb-20">
    {/* ── Combined Header + Location Info ── */}
    <Card className="border-2 border-dashed border-gray-300 dark:border-gray-600 bg-gray-50/50 dark:bg-gray-800/30">
      <CardContent className="p-6">
        <div className="flex items-start gap-4">
          <div className="p-2.5 rounded-xl bg-[#23919C]/10 shrink-0">
            <FileText className="w-6 h-6 text-[#23919C]" />
          </div>
          <div className="space-y-2 flex-1 min-w-0">
            <div className="flex items-center gap-3 flex-wrap">
              <h2 className="text-lg font-bold text-gray-900 dark:text-white">
                Footer Disclosures
              </h2>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-[#23919C]/10 text-[#23919C] text-xs font-medium">
                <FileText className="w-3 h-3" />
                Per benefit category
              </span>
            </div>
            <p className="text-sm text-muted-foreground">
              Create a disclosure for the benefit category you selected in
              Step 1. It will appear in the{" "}
              <strong className="text-gray-700 dark:text-gray-200">Footer</strong>{" "}
              of that category employee portal page — visible to all employees
              who access the portal. This is a <strong>required</strong> step.
            </p>
          </div>
        </div>
      </CardContent>
    </Card>

      {/* ── Disclaimer loading skeleton ── */}
      {!hasInitialized && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <Skeleton className="h-6 w-32" />
            <div className="flex items-center gap-2">
              <Skeleton className="h-9 w-32" />
              <Skeleton className="h-9 w-20" />
            </div>
          </div>
          <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4">
            <div className="flex items-center gap-2 mb-3">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-5 w-24 rounded-full" />
            </div>
            <div className="space-y-2 border-t border-gray-100 dark:border-gray-700 pt-3">
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-3 w-11/12" />
              <Skeleton className="h-3 w-4/5" />
              <Skeleton className="h-3 w-3/4" />
            </div>
          </div>
        </div>
      )}

      {hasInitialized && (
        <div className="space-y-4">
          {/* Which category this disclosure belongs to, and the apply-all shortcut. */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                Applies to:
              </span>
              {disclaimer?.apply_all_benefits_categories ? (
                <span className="inline-flex items-center rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-blue-900/30 dark:text-blue-300">
                  All Categories
                </span>
              ) : (
                <span className="inline-flex items-center rounded-full bg-[#23919C]/10 px-2 py-0.5 text-[10px] font-semibold text-[#23919C]">
                  {categoryKeyToHubLabel(currentCategoryKey)}
                </span>
              )}
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
              <Switch
                checked={disclaimer?.apply_all_benefits_categories ?? false}
                onCheckedChange={handleApplyAllChange}
              />
              Apply to all benefit categories
            </label>
          </div>

          {/* The editor is the page's Disclosure section, so it says so. Without a
              title the surface opened straight into a textarea — the portal's
              dialog names itself "Edit Disclosure", and this one is the same
              editor for a benefit category. */}
          <div className="space-y-1">
            <h3 className="text-base font-bold text-gray-900 dark:text-white">
              Edit Disclosure
            </h3>
            <p className="text-sm text-muted-foreground">
              Use <strong className="text-gray-700 dark:text-gray-200">Default</strong>{" "}
              for the platform copy, or{" "}
              <strong className="text-gray-700 dark:text-gray-200">Add my own</strong>{" "}
              to write this category&rsquo;s disclosure. It renders exactly as
              employees will read it in the footer below.
            </p>
          </div>

          {/* The editor lives inside the real footer — same surface as Edit Plan. */}
          <DisclosureFooterEditor
            footer="benefit"
            primaryColor={brandColor}
            secondaryColor={secondaryColor}
            footerBgMode={footerBgMode}
            footerBgCustomColor={footerBgCustomColor}
            onFooterBgModeChange={(mode) => {
              setFooterBgMode(mode);
              schedulePersistFooterBg(mode, footerBgCustomColor);
            }}
            onFooterBgCustomColorChange={(value) => {
              setFooterBgCustomColor(value);
              schedulePersistFooterBg("custom", value);
            }}
            // No radio selected → the editor is blank, not pre-filled with the
            // inherited/platform copy. "Use Default" is what writes that copy in.
            text={disclaimerMode === null ? "" : editorText}
            onTextChange={handleInlineTextChange}
            mode={disclaimerMode}
            onModeChange={handleDisclaimerModeChange}
            defaultText={defaultDisclaimerText}
            companyName={companyName}
            organizationName={disclaimerOrganizationName}
            previewLabel={`${categoryKeyToPortalLabel(currentCategoryKey)} — Employee Portal`}
          />
        </div>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
//  Local helper used within the component above
// ═══════════════════════════════════════════════════════════════════════════

// (The setEditingDisclaimer helper is inlined in the JSX above)
