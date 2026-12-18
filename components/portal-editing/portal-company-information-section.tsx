"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  ExternalLink,
  Globe,
  Loader2,
  XCircle,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  clampCompanyName,
  COMPANY_NAME_MAX_LENGTH,
  COMPANY_NAME_TOO_LONG_MESSAGE,
} from "@/lib/company-name";
import { isValidDomain, normalizeCleanDomain } from "@/lib/url-utils";

const MAX_PORTAL_URL_LENGTH = 30;

export type PortalUrlAvailability = "idle" | "checking" | "available" | "taken";

function slugifyCompanyName(value: string): string {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_PORTAL_URL_LENGTH);
}

function sanitizePortalUrlInput(value: string): string {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "-")
    .replace(/-+/g, "-")
    .slice(0, MAX_PORTAL_URL_LENGTH);
}

function validateCompanyName(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return "Company name is required";
  if (trimmed.length < 2) return "Company name must be at least 2 characters";
  if (trimmed.length > COMPANY_NAME_MAX_LENGTH) {
    return COMPANY_NAME_TOO_LONG_MESSAGE;
  }
  return null;
}

function validateCompanyWebsite(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null; // optional
  if (!isValidDomain(trimmed)) {
    return "Please enter a valid domain (e.g., example.com)";
  }
  return null;
}

function validatePortalUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return "Portal URL is required";
  if (trimmed.length < 2) return "Portal URL must be at least 2 characters";
  return null;
}

interface PortalCompanyInformationSectionProps {
  companyName: string;
  companyWebsite: string;
  portalUrl: string;
  /**
   * The plan id or slug passed to `/api/check-portal-url` so the plan's own
   * slug (and its retired aliases) are excluded from the "taken" answer.
   */
  clientId?: string;
  onCompanyNameChange: (value: string) => void;
  onCompanyWebsiteChange: (value: string) => void;
  onPortalUrlChange: (value: string) => void;
  /** Reports the latest availability check to the host (slug + status). */
  onPortalUrlValidationChange?: (validation: {
    slug: string;
    status: PortalUrlAvailability;
  }) => void;
  /**
   * A saved slug that differs from the route this tab is still on. Set after a
   * rename is accepted so the panel can offer to move the tab to the new URL
   * instead of making the advisor edit the address bar.
   */
  redirectToSlug?: string | null;
  onGoToNewPortalUrl?: () => void;
}

/**
 * Section 1 of the Landing Page Editing Panel: the same Company Name, Company
 * Website and Portal URL fields Create Client's Step 1 shows.
 *
 * The host owns the draft (and its optimistic portal patch + autosave), so this
 * component only renders the fields, validates them on blur, and mirrors Step 1's
 * Portal URL availability check. The existing plan's slug is loaded as the field
 * value; changing the company name never rewrites a live slug (only a missing one
 * is seeded from the name, like Step 1).
 */
export function PortalCompanyInformationSection({
  companyName,
  companyWebsite,
  portalUrl,
  clientId,
  onCompanyNameChange,
  onCompanyWebsiteChange,
  onPortalUrlChange,
  onPortalUrlValidationChange,
  redirectToSlug,
  onGoToNewPortalUrl,
}: PortalCompanyInformationSectionProps) {
  const portalRootDomain = (
    process.env.NEXT_PUBLIC_ROOT_DOMAIN || "plantel.pro"
  ).replace(/^\./, "");

  const [touchedFields, setTouchedFields] = useState<Record<string, boolean>>(
    {},
  );
  const markTouched = (field: string) =>
    setTouchedFields((previous) => ({ ...previous, [field]: true }));

  const companyNameError = touchedFields.companyName
    ? validateCompanyName(companyName)
    : null;
  const companyWebsiteError = touchedFields.companyWebsite
    ? validateCompanyWebsite(companyWebsite)
    : null;
  const portalUrlError = touchedFields.portalUrl
    ? validatePortalUrl(portalUrl || "")
    : null;

  // ── Portal URL availability check (same endpoint + debounce as Step 1) ──
  const [portalUrlAvailability, setPortalUrlAvailability] =
    useState<PortalUrlAvailability>("idle");
  const [checkedPortalUrl, setCheckedPortalUrl] = useState("");
  const portalUrlTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastPortalUrlCheckedRef = useRef("");
  /** Skip the mount-time check: the field starts on this plan's own slug. */
  const hasEditedPortalUrlRef = useRef(false);
  /**
   * Only a plan with no slug at all seeds its Portal URL from the company name.
   * An existing plan already has a live URL; renaming the company must not
   * silently change it.
   */
  const autoSeedsPortalUrlRef = useRef(!String(portalUrl || "").trim());
  const portalUrlManuallyEditedRef = useRef(false);

  useEffect(() => {
    if (portalUrlTimerRef.current) {
      clearTimeout(portalUrlTimerRef.current);
    }

    if (!hasEditedPortalUrlRef.current) {
      setPortalUrlAvailability("idle");
      setCheckedPortalUrl("");
      lastPortalUrlCheckedRef.current = "";
      return;
    }

    const slug = String(portalUrl || "").trim();
    if (!slug || slug.length < 2) {
      setPortalUrlAvailability("idle");
      setCheckedPortalUrl("");
      lastPortalUrlCheckedRef.current = "";
      return;
    }

    if (slug === lastPortalUrlCheckedRef.current) return;

    portalUrlTimerRef.current = setTimeout(async () => {
      lastPortalUrlCheckedRef.current = slug;
      setPortalUrlAvailability("checking");
      setCheckedPortalUrl(slug);
      try {
        const params = new URLSearchParams({ slug });
        if (clientId) params.set("clientId", clientId);
        const response = await fetch(
          `/api/check-portal-url?${params.toString()}`,
        );
        if (!response.ok) {
          setPortalUrlAvailability("available");
          return;
        }
        const data = await response.json();
        setPortalUrlAvailability(data.available ? "available" : "taken");
      } catch {
        setPortalUrlAvailability("available");
      }
    }, 600);

    return () => {
      if (portalUrlTimerRef.current) {
        clearTimeout(portalUrlTimerRef.current);
      }
    };
  }, [portalUrl, clientId]);

  useEffect(() => {
    onPortalUrlValidationChange?.({
      slug: checkedPortalUrl,
      status: portalUrlAvailability,
    });
  }, [checkedPortalUrl, portalUrlAvailability, onPortalUrlValidationChange]);

  const handleCompanyNameChange = (rawValue: string) => {
    const value = clampCompanyName(rawValue);
    onCompanyNameChange(value);

    // Seed a missing Portal URL from the name — never rewrite an existing slug.
    if (autoSeedsPortalUrlRef.current && !portalUrlManuallyEditedRef.current) {
      const slug = slugifyCompanyName(value);
      if (slug) {
        hasEditedPortalUrlRef.current = true;
        onPortalUrlChange(slug);
      }
    }
  };

  const handlePortalUrlChange = (rawValue: string) => {
    hasEditedPortalUrlRef.current = true;
    portalUrlManuallyEditedRef.current = true;
    onPortalUrlChange(sanitizePortalUrlInput(rawValue));
  };

  const derivedPortalUrl = slugifyCompanyName(companyName) || "your-plan";
  const portalUrlValue = String(portalUrl || "");

  return (
    <div className="space-y-4">
      <Card className="dark:bg-gray-800">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm dark:text-gray-100">
            Company Information
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Company Name */}
          <div className="space-y-2">
            <Label htmlFor="companyName" className="dark:text-gray-300">
              Company Name <span className="text-red-500">*</span>
            </Label>
            <div className="relative">
              <Input
                icon={<Building2 className="h-4 w-4" />}
                id="companyName"
                name="companyName"
                data-field="companyName"
                value={companyName}
                onChange={(e) => handleCompanyNameChange(e.target.value)}
                onBlur={() => markTouched("companyName")}
                placeholder="Enter company name"
                maxLength={COMPANY_NAME_MAX_LENGTH}
                required
                destructive={!!companyNameError}
              />
              {touchedFields.companyName &&
                companyName.trim() &&
                !companyNameError && (
                  <CheckCircle2 className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-green-500 dark:text-green-400 pointer-events-none" />
                )}
            </div>
            <div className="flex items-start justify-between gap-2">
              {companyNameError ? (
                <p className="text-xs text-red-500 dark:text-red-400 flex items-center gap-1 mt-1">
                  <AlertCircle className="w-3 h-3" />
                  {companyNameError}
                </p>
              ) : (
                <span />
              )}
              {companyName.length >= 45 && (
                <span
                  className={`text-xs text-right transition-colors duration-300 ${
                    companyName.length >= COMPANY_NAME_MAX_LENGTH
                      ? "text-red-500 dark:text-red-400"
                      : "text-muted-foreground dark:text-gray-400"
                  }`}
                >
                  {companyName.length}/{COMPANY_NAME_MAX_LENGTH} characters
                </span>
              )}
            </div>
          </div>

          {/* Company Website */}
          <div className="space-y-2">
            <Label htmlFor="companyWebsite" className="dark:text-gray-300">
              Company Website
              <span className="text-xs text-muted-foreground dark:text-gray-400 ml-1">
                (optional)
              </span>
            </Label>
            <div className="relative">
              <Input
                icon={<Globe className="h-4 w-4" />}
                id="companyWebsite"
                name="companyWebsite"
                data-field="companyWebsite"
                value={companyWebsite}
                onChange={(e) => onCompanyWebsiteChange(e.target.value)}
                onBlur={() => {
                  markTouched("companyWebsite");
                  const value = companyWebsite?.trim() || "";
                  if (value) {
                    // Normalize: strip protocol only (www. is preserved).
                    const clean = normalizeCleanDomain(value);
                    if (clean !== value) {
                      onCompanyWebsiteChange(clean);
                    }
                  }
                }}
                placeholder="example.com"
                type="text"
                destructive={!!companyWebsiteError}
              />
              {touchedFields.companyWebsite &&
                companyWebsite.trim() &&
                !companyWebsiteError && (
                  <CheckCircle2 className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-green-500 dark:text-green-400 pointer-events-none" />
                )}
            </div>
            {companyWebsiteError && (
              <p className="text-xs text-red-500 dark:text-red-400 flex items-center gap-1 mt-1">
                <AlertCircle className="w-3 h-3" />
                {companyWebsiteError}
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      <Card className="dark:bg-gray-800">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-sm dark:text-gray-100">
            <Globe className="w-4 h-4 text-accent-blue" />
            Portal URL <span className="text-red-500">*</span>
          </CardTitle>
          <p className="text-xs text-muted-foreground dark:text-gray-400">
            Customize the URL where employees will access your benefits portal.
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-center gap-2 text-sm text-muted-foreground dark:text-gray-400 bg-muted/50 dark:bg-gray-900/50 rounded-lg px-3 py-2">
            <span className="shrink-0">https://</span>
            <span className="shrink-0">{portalRootDomain}/</span>
            <span className="font-medium text-foreground dark:text-gray-200 break-all">
              {portalUrlValue || derivedPortalUrl}
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground dark:text-gray-400 bg-muted/50 dark:bg-gray-900/50 rounded px-2.5 py-2 leading-relaxed">
            This is your plan&rsquo;s live portal URL. If you change it, the old
            URL keeps working &mdash; we automatically redirect it to the new one
            &mdash; and the old URL stays reserved to this plan.
          </p>
          {redirectToSlug && onGoToNewPortalUrl ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent-blue/30 bg-accent-blue/5 px-3 py-2 dark:border-accent-blue/40 dark:bg-accent-blue/10">
              <p className="text-xs leading-relaxed text-gray-700 dark:text-gray-200">
                Your portal now lives at{" "}
                <span className="font-semibold break-all">
                  {portalRootDomain}/{redirectToSlug}
                </span>
                . You&rsquo;re still viewing the old URL.
              </p>
              <Button
                type="button"
                size="sm"
                className="shrink-0 gap-1.5"
                onClick={onGoToNewPortalUrl}
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Go to new URL
              </Button>
            </div>
          ) : null}
          <div className="relative">
            <Input
              id="portalUrl"
              name="portalUrl"
              data-field="portalUrl"
              aria-label="Portal URL"
              value={portalUrlValue}
              onChange={(e) => handlePortalUrlChange(e.target.value)}
              onBlur={() => markTouched("portalUrl")}
              placeholder={derivedPortalUrl}
              maxLength={MAX_PORTAL_URL_LENGTH}
              required
              destructive={!!portalUrlError}
            />
          </div>
          <div className="flex items-start justify-between gap-2">
            {portalUrlError ? (
              <p className="text-xs text-red-500 dark:text-red-400 flex items-center gap-1 mt-1">
                <AlertCircle className="w-3 h-3" />
                {portalUrlError}
              </p>
            ) : (
              <span />
            )}
            <span
              className={`text-xs text-right transition-colors duration-300 ${
                portalUrlValue.length >= MAX_PORTAL_URL_LENGTH
                  ? "text-red-500 dark:text-red-400"
                  : "text-muted-foreground dark:text-gray-400"
              }`}
            >
              {portalUrlValue.length}/{MAX_PORTAL_URL_LENGTH} characters
            </span>
          </div>
          {portalUrlAvailability !== "idle" &&
            portalUrlValue.trim().length >= 2 && (
              <div className="flex items-center gap-1.5 mt-1.5">
                {portalUrlAvailability === "checking" ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
                    <span className="text-xs text-muted-foreground">
                      Checking availability...
                    </span>
                  </>
                ) : portalUrlAvailability === "available" ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5 text-green-500" />
                    <span className="text-xs text-green-600 dark:text-green-400">
                      &ldquo;{checkedPortalUrl}&rdquo; is available
                    </span>
                  </>
                ) : (
                  <>
                    <XCircle className="h-3.5 w-3.5 text-red-500" />
                    <span className="text-xs text-red-600 dark:text-red-400">
                      &ldquo;{checkedPortalUrl}&rdquo; is already taken
                    </span>
                  </>
                )}
              </div>
            )}
          <p className="text-xs text-muted-foreground dark:text-gray-400">
            Only lowercase letters, numbers, and hyphens allowed. Max 30
            characters.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
