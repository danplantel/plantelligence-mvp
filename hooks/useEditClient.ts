import { useState, useEffect } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  KeyContact,
  CompanyBasicsData,
  DocumentData,
  ComplianceDocumentsData,
  Document,
} from "@/types/new-client-wizard";
import {
  guessLanguageFromDocument,
} from "@/lib/compliance-document-utils";
import {
  getCategoryPortalVisibility,
  DEFAULT_CATEGORY_PORTAL_VISIBILITY,
  type CategoryPortalVisibility,
} from "@/lib/portal-category-visibility";
import {
  COMPANY_NAME_MAX_LENGTH,
  COMPANY_NAME_TOO_LONG_MESSAGE,
} from "@/lib/company-name";

interface Client {
  id: string;
  companyName: string;
  companyWebsite?: string;
  companyLogo?: string;
  logoFileName?: string;
  brandColor: string;
  secondaryColor: string;
  /** Portal typography theme id (see lib/typography-themes.ts). */
  typographyTheme?: string | null;
  missionHeadline?: string;
  missionBody?: string;
  appointmentLink?: string;
  backgroundImg?: string;
  backgroundImgName?: string;
  disclaimers?: string;
  keyContacts: KeyContact[];
  spdFile?: any;
  otherDocuments?: any[];
  provideSpanishVersions?: boolean;
  status: string;
  createdAt: string;
  updatedAt: string;
}

/** Vercel caps a serverless function's request body at 4.5 MB; leave JSON headroom. */
const MAX_CLIENT_PUT_BYTES = 4_000_000;

/**
 * Drop the client-only copies of a brand image before it goes into the PUT body.
 *
 * `SimpleImageEditorModal` hands back several references to the same picture:
 * `url` (the exported crop), `previewUrl` (a second copy `BrandImagesSection`
 * keeps for instant display) and the full original (`originalUrl` /
 * `cropData.originalImage`) so the editor can re-frame it. For a wide hero photo
 * those are multi-megabyte base64 strings — doubled — and the JSON body then
 * exceeds Vercel's 4.5 MB platform limit, which rejects the request at the edge
 * with a bare 413 before this app's route ever runs.
 *
 * The Edit Client page uploads the crop to R2 and persists its key as `url`, so
 * on the normal path none of these copies are read server-side:
 *  - `previewUrl` is never read by the API;
 *  - `originalUrl` is a browser-only re-crop reference;
 *  - `cropData.originalImage` is only needed by the server's legacy base64 crop
 *    fallback, which runs only while `url` itself is a data URL.
 */
function brandImageSlotForPayload(slot: unknown): unknown {
  if (!slot || typeof slot !== "object") return slot;

  const { previewUrl: _previewUrl, ...rest } = slot as Record<string, unknown>;
  const url = typeof rest.url === "string" ? rest.url : "";
  const urlIsInlineData = url.startsWith("data:");

  if (
    typeof rest.originalUrl === "string" &&
    rest.originalUrl.startsWith("data:")
  ) {
    delete rest.originalUrl;
  }

  const cropData = rest.cropData;
  if (!urlIsInlineData && cropData && typeof cropData === "object") {
    const { originalImage: _originalImage, ...cropRest } =
      cropData as Record<string, unknown>;
    rest.cropData = cropRest;
  }

  return rest;
}

/**
 * Is this string inline file BYTES rather than a reference to a stored file?
 *
 * A document's `file` is normally a URL, an `/api/documents/…` path, an R2 key
 * (`org/…`) or the `r2:stored` marker. When the upload to R2 fails, the uploader
 * falls back to keeping the PDF itself — a `data:` URL, or the raw base64 the
 * payload used to send after `data:` was stripped. Those are the multi-megabyte
 * strings that made every save fail with a bare 413.
 */
function isInlineFileData(value: string): boolean {
  if (value.startsWith("data:")) return true;
  if (value.length < 512) return false;
  if (value.startsWith("/") || /^https?:\/\//i.test(value)) return false;
  if (value.startsWith("org/") || value.startsWith("r2:")) return false;
  // Base64 alphabet (with the line breaks some encoders insert).
  return /^[A-Za-z0-9+/=\s]+$/.test(value);
}

/**
 * The `file` value that belongs in a save payload: a reference, or nothing.
 *
 * The client PUT stores documents by `storageKey` (or keeps an existing
 * `/api/documents/<id>` link); the bytes themselves live in R2. An inline copy
 * is therefore never what persists the document — it only adds megabytes to the
 * JSON body, which the platform rejects at the edge with a 413 before the route
 * runs ("That change is too large to save. Try a smaller image…" — a message
 * about images, shown after AI naming, which is what made the failure so
 * confusing). Rows without a reference are skipped by the route, exactly as they
 * would have been when the oversized request failed.
 */
function documentFileForPayload(file: unknown): string | undefined {
  if (typeof file !== "string") return undefined;
  const value = file.trim();
  if (!value) return undefined;
  return isInlineFileData(value) ? undefined : value;
}

/**
 * Last-resort guard: replace any remaining large inline data with `undefined`
 * (which JSON serialization omits) so the payload fits. The API route treats a
 * missing brand-image URL as "keep the stored image", so a value dropped here
 * never wipes an existing picture.
 *
 * Inline base64 that never carried a `data:` prefix counts too — that is the
 * shape a failed document upload leaves behind, and the reason this guard used to
 * pass an oversized body straight through.
 */
function stripLargeDataUrlsDeep<T>(value: T, maxLength = 256 * 1024): T {
  if (typeof value === "string") {
    return (
      value.length > maxLength &&
      (value.startsWith("data:") || isInlineFileData(value))
        ? undefined
        : value
    ) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) =>
      stripLargeDataUrlsDeep(item, maxLength),
    ) as unknown as T;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = stripLargeDataUrlsDeep(item, maxLength);
    }
    return out as T;
  }
  return value;
}

export function useEditClient() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const clientId = params.id as string;

  const buildDocumentFromApi = async (
    doc: any,
    fallbackType: Document["type"] = "other",
  ): Promise<Document> => {
    const fileSource =
      typeof doc.file === "string" && doc.file
        ? doc.file
        : doc.url
          ? doc.url
          : doc.fileData
            ? doc.fileData.startsWith("data:")
              ? doc.fileData
              : `data:application/pdf;base64,${doc.fileData}`
            : doc.id
              ? `/api/documents/${doc.id}/view`
              : "";

    const baseDocument: Document = {
      id: doc.id?.toString() || `doc-${Date.now()}-${Math.random()}`,
      name: doc.title || doc.fileName || doc.name || "Document",
      file: fileSource,
      type:
        doc.type === "SPD"
          ? "spd"
          : doc.type === "spd"
            ? "spd"
            : fallbackType,
      size: doc.fileSize || doc.size || 0,
      status: "success",
      shortDescription: doc.shortDescription || doc.description,
      originalFileName: doc.fileName || doc.originalFileName || doc.title,
    };

    // Preserve the category (and related fields) that were chosen when the
    // document was uploaded on other pages (New Client step 4, Documents page,
    // Create Benefits). Previously these were dropped here, so documents edited
    // in Edit Client > Documents lost their category even though the DB row
    // still had it.
    const enriched: Document = {
      ...baseDocument,
      ...(doc.category
        ? { category: doc.category as Document["category"] }
        : {}),
      ...(doc.categorySuggested
        ? {
            categorySuggested:
              doc.categorySuggested as Document["categorySuggested"],
          }
        : {}),
      ...(doc.categoryConfidence != null
        ? { categoryConfidence: doc.categoryConfidence as number }
        : {}),
      ...(doc.storageKey ? { storageKey: doc.storageKey as string } : {}),
      ...(doc.expirationDate
        ? { expirationDate: doc.expirationDate as string }
        : {}),
    };

    return {
      ...enriched,
      // uploadedAt is not part of the wizard Document type but is read via
      // `(doc as any).uploadedAt` by the Documents tab list/preview, so keep it.
      ...(doc.uploadedAt ? { uploadedAt: doc.uploadedAt as string } : {}),
      language:
        doc.language === "ES" || doc.language === "EN"
          ? doc.language
          : await guessLanguageFromDocument(baseDocument),
    } as Document;
  };

  const [client, setClient] = useState<Client | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(false);

  // Form state
  const [companyData, setCompanyData] = useState<CompanyBasicsData>({
    companyName: "",
    companyWebsite: "",
    companyLogo: null,
    primaryColor: "",
    secondaryColor: "",
    brandImages: {
      header: null,
      thumbnail: null,
      secondaryBanner: null,
      favicon: null,
    },
    isPrimaryColorPickerOpen: false,
    isSecondaryColorPickerOpen: false,
  });

  const normalizeClientStatus = (status: unknown): "Draft" | "Active" | "Archived" => {
    const raw = (status ?? "").toString().trim().toLowerCase();
    if (raw === "draft") return "Draft";
    if (raw === "archived") return "Archived";
    // default + handles "active" / empty / unknown
    return "Active";
  };

  const [clientStatus, setClientStatus] = useState<string>("Active");

  // Welcome Statement data
  const [welcomeData, setWelcomeData] = useState({
    headline: "",
    bodyText: "",
    isAIGenerated: false,
  });

  // Documents data
  const [documentsData, setDocumentsData] = useState<ComplianceDocumentsData>({
    spdFile: null,
    otherDocuments: [],
    retirementPlanDocuments: [],
    recordkeeper: "",
  });

  // Accordion state for collapsible sections
  const [openSections, setOpenSections] = useState({
    companyInfo: true,
    mission: true,
    contacts: true,
    documents: true,
    meetings: true,
    categoryDisplay: true,
  });

  const [keyContacts, setKeyContacts] = useState<KeyContact[]>([]);
  const [keyContactsDisplayStyle, setKeyContactsDisplayStyle] = useState<number | null>(null);
  const [keyContactsMobileDisplayStyle, setKeyContactsMobileDisplayStyle] = useState<number | null>(null);
  const [categoryPortalVisibility, setCategoryPortalVisibility] = useState<CategoryPortalVisibility>(() => ({ ...DEFAULT_CATEGORY_PORTAL_VISIBILITY }));
  const [documentData, setDocumentData] = useState<DocumentData>({
    spdFile: null,
    otherDocuments: [],
  });
  const [provideSpanishVersions, setProvideSpanishVersions] = useState(false);
  const [disclaimers, setDisclaimers] = useState<string>("");

  // Fetch client data
  useEffect(() => {
    // Aborts this load when clientId changes or the page unmounts, so a slow — or
    // retried — response for plan A can never be written onto plan B.
    const controller = new AbortController();

    // A plan load can fail transiently: the route being compiled on first hit, a
    // dropped database connection, or a session cookie that has not been refreshed
    // yet. Those used to dead-end on "Failed to load client data" behind a
    // "Back to Clients" button, so retry the transient ones before giving up.
    const TRANSIENT_RETRIES = 2;
    const isTransientStatus = (status: number) =>
      status === 401 || status === 408 || status === 429 || status >= 500;

    const fetchClient = async () => {
      try {
        setLoading(true);
        let response: Response | null = null;
        for (let attempt = 0; attempt <= TRANSIENT_RETRIES; attempt++) {
          try {
            response = await fetch(`/api/clients/${clientId}`, {
              signal: controller.signal,
            });
          } catch (err) {
            // Superseded / unmounted — not a failure worth reporting.
            if ((err as { name?: string })?.name === "AbortError") return;
            response = null;
          }
          if (
            response &&
            (!isTransientStatus(response.status) ||
              attempt === TRANSIENT_RETRIES)
          ) {
            break;
          }
          if (attempt < TRANSIENT_RETRIES) {
            await new Promise((resolve) =>
              setTimeout(resolve, 400 * (attempt + 1)),
            );
            if (controller.signal.aborted) return;
          }
        }

        if (!response) {
          console.error("[Edit Client] client fetch failed: no response");
          setError("Failed to load client data");
          return;
        }

        if (!response.ok) {
          // Name the actual reason — a recurrence must be diagnosable from the UI
          // rather than reporting the uniform "Failed to load client data".
          console.error(
            "[Edit Client] client fetch failed:",
            response.status,
            await response.text().catch(() => ""),
          );
          setError(
            response.status === 404
              ? "Client not found"
              : `Failed to load client data (HTTP ${response.status})`,
          );
          return;
        }

        const result = await response.json();
        if (result.success) {

          setClient(result.data);

          // Calculate file size from base64 string
          const calculateBase64FileSize = (base64String: string): number => {
            if (!base64String) return 0;
            // Remove data URL prefix if exists (e.g., "data:image/png;base64,")
            const base64Data = base64String.includes(',')
              ? base64String.split(',')[1]
              : base64String;
            // Calculate size: base64 length * 3/4 (approximate)
            return Math.round((base64Data.length * 3) / 4);
          };

          // Process brand images with calculated file sizes
          const processBrandImage = (imageData: any) => {
            if (!imageData) return null;
            return {
              ...imageData,
              fileSize: imageData.fileSize || calculateBase64FileSize(imageData.url || "")
            };
          };

          // Build brandImages by merging the brandImages JSON field with the legacy
          // top-level image fields (backgroundImg, thumbnailImg, …). The wizard
          // stores hero/branding on the top-level Client fields, while legacy rows
          // can carry a brandImages JSON — so prefer whichever slot has a value and
          // fall back to the other so the Branding editor always populates (e.g. the
          // Step-1 hero background never appears blank after loading Edit Client).
          const jsonBrandImages = result.data.brandImages as any;
          const buildFromLegacy = (
            url: string | undefined,
            name: string | undefined,
          ) =>
            url
              ? {
                  url,
                  fileName: name || "",
                  fileSize: calculateBase64FileSize(url),
                  width: 0,
                  height: 0,
                  warnings: [],
                }
              : null;
          // Treat a JSON slot as absent when it has no usable URL so the legacy
          // top-level field can still fill it in.
          const jsonSlot = (slot: any) => {
            const p = processBrandImage(slot);
            return p && (p.url || "").trim() ? p : null;
          };

          const brandImagesData: any = {
            header:
              jsonSlot(jsonBrandImages?.header) ??
              buildFromLegacy(
                result.data.backgroundImg,
                result.data.backgroundImgName,
              ),
            thumbnail:
              jsonSlot(jsonBrandImages?.thumbnail) ??
              buildFromLegacy(
                result.data.thumbnailImg,
                result.data.thumbnailImgName,
              ),
            secondaryBanner:
              jsonSlot(jsonBrandImages?.secondaryBanner) ??
              buildFromLegacy(
                result.data.secondaryBannerImg,
                result.data.secondaryBannerImgName,
              ),
            favicon:
              jsonSlot(jsonBrandImages?.favicon) ??
              buildFromLegacy(result.data.faviconImg, result.data.faviconImgName),
            _meta: jsonBrandImages?._meta || {},
          };

          // Extract heroTitle and heroDescription from brandImages._meta or direct fields
          const heroTitle = result.data.heroTitle || brandImagesData?._meta?.heroTitle;
          const heroDescription = result.data.heroDescription || brandImagesData?._meta?.heroDescription;

          // Add heroTitle and heroDescription to brandImages._meta if they exist
          if (heroTitle || heroDescription) {
            // brandImagesData is always built above (JSON + legacy merge).
            if (!brandImagesData._meta) {
              brandImagesData._meta = {};
            }
            if (heroTitle) brandImagesData._meta.heroTitle = heroTitle;
            if (heroDescription) brandImagesData._meta.heroDescription = heroDescription;
          }

          setCompanyData({
            companyName: result.data.companyName || "",
            companyWebsite: result.data.companyWebsite || "",
            portalUrl: result.data.slug || "",
            companyLogo: result.data.companyLogo ? {
              url: result.data.companyLogo,
              fileName: result.data.logoFileName || "",
              fileSize: calculateBase64FileSize(result.data.companyLogo),
              width: 0,
              height: 0,
              hasTransparency: false,
              warnings: []
            } : null,
            primaryColor: result.data.brandColor || "",
            secondaryColor: result.data.secondaryColor || "",
            typographyTheme: result.data.typographyTheme || undefined,
            brandImages: brandImagesData,
            isPrimaryColorPickerOpen: false,
            isSecondaryColorPickerOpen: false,
            // Add heroTitle and heroDescription for Hero/Banner section (same as PortalHero on view page)
            heroTitle: result.data.heroTitle || "",
            heroDescription: result.data.heroDescription || "",
            // Add missionHeadline and missionBody for Mission Statement section (same as PortalMission on view page)
            missionHeadline: result.data.missionHeadline || "",
            missionBody: result.data.missionBody || "",
            // Add Banner Overlay Settings
            heroOverlayOpacity: (result.data as any).heroOverlayOpacity ?? 0.67,
            heroBackgroundOpacity: (result.data as any).heroBackgroundOpacity ?? 1.0,
            heroContainerOpacity: (result.data as any).heroContainerOpacity ?? 0.67,
            heroCompanyNameColor: (result.data as any).heroCompanyNameColor || "yellow",
            heroInverted: (result.data as any).heroInverted ?? false,
            heroUseGradient: (result.data as any).heroUseGradient ?? false,
            desktopHeroBackgroundPosition: (result.data as any).desktopHeroBackgroundPosition,
            mobileHeroBackgroundPosition: (result.data as any).mobileHeroBackgroundPosition,
            // The welcome banner's chosen portrait (empty = key contact headshot).
            heroPortraitImage: (result.data as any).heroPortraitImage || "",
          } as any);

          // Parse keyContacts if it's a string (JSON)
          let contactsRaw =
            typeof result.data.keyContacts === "string"
              ? JSON.parse(result.data.keyContacts)
              : result.data.keyContacts || [];

          // Handle new format: { contacts: [...], displayStyle: ..., mobileDisplayStyle: ... }
          let contacts: any[] = [];
          let displayStyle: number | null = null;
          let mobileDisplayStyle: number | null = null;
          if (Array.isArray(contactsRaw)) {
            // Old format: just an array
            contacts = contactsRaw;
          } else if (
            typeof contactsRaw === "object" &&
            contactsRaw !== null &&
            Array.isArray(contactsRaw.contacts)
          ) {
            // New format: { contacts: [...], displayStyle: ..., mobileDisplayStyle: ... }
            contacts = contactsRaw.contacts;
            displayStyle = contactsRaw.displayStyle ?? null;
            mobileDisplayStyle = contactsRaw.mobileDisplayStyle ?? null;
          } else {
            // Fallback: empty array
            contacts = [];
          }

          // Set display styles
          setKeyContactsDisplayStyle(displayStyle);
          setKeyContactsMobileDisplayStyle(mobileDisplayStyle);

          // Ensure all contacts have proper role values
          const normalizedContacts = contacts.map((contact: any) => ({
            ...contact,
            role: contact.role || "",
            customRole: contact.customRole || "",
            name: contact.name || "",
            email: contact.email || "",
            phone: contact.phone || "",
            bio: contact.bio || "",
            headshot: contact.headshot || "",
            headshotFileName: contact.headshotFileName || "",
            contactUrl: contact.contactUrl || "",
            displayEmail: contact.displayEmail || false,
            displayPhone: contact.displayPhone || false,
            contactButton: contact.contactButton || false,
            contactButtonType: contact.contactButtonType || "email",
          }));

          setKeyContacts(normalizedContacts);

          setCategoryPortalVisibility(
            getCategoryPortalVisibility((result.data as any).categoryPortalVisibility)
          );

          // Keep welcomeData independent; Mission Statement fields live in companyData.missionHeadline/missionBody
          setWelcomeData({
            headline: "",
            bodyText: "",
            isAIGenerated: false,
          });

          // ── Documents: use data already returned from the client API ──
          // The GET /api/clients/[id] route already fetches and returns all
          // documents for this client (including fileUrl).  There is no need
          // for a separate round-trip to /api/documents – doing so would
          // serialise two requests and add ~1× latency for no benefit.
          const docsFromClient = result.data.documents;
          if (Array.isArray(docsFromClient) && docsFromClient.length > 0) {
            // Map the Prisma shape to the shape buildDocumentFromApi expects.
            // The key rename is fileUrl → file so buildDocumentFromApi picks it up.
            const mappedDocs = docsFromClient.map((doc: any) => ({
              ...doc,
              file: doc.fileUrl,
            }));

            const spdDoc = mappedDocs.find((doc: any) =>
              doc.type === "SPD" ||
              (doc.title && doc.title.toLowerCase().includes("spd")),
            );

            const retirementDocs = (
              await Promise.all(
                mappedDocs
                  .filter((doc: any) => doc.id !== spdDoc?.id)
                  .map((doc: any) => buildDocumentFromApi(doc, "other")),
              )
            ).filter((doc: any, idx: number, arr: any[]) =>
              arr.findIndex((d: any) => d.id === doc.id) === idx,
            );

            setDocumentsData({
              spdFile: spdDoc
                ? await buildDocumentFromApi(spdDoc, "spd")
                : null,
              otherDocuments: [],
              retirementPlanDocuments: retirementDocs,
              recordkeeper: result.data.recordkeeper || "",
            });
          } else {
            setDocumentsData({
              spdFile: null,
              otherDocuments: [],
              retirementPlanDocuments: [],
              recordkeeper: result.data.recordkeeper || "",
            });
          }

          // Keep old format for backward compatibility
          setDocumentData({
            spdFile: result.data.spdFile || null,
            otherDocuments: result.data.otherDocuments || [],
          });
          setProvideSpanishVersions(
            result.data.provideSpanishVersions || false,
          );
          // Check if status is passed via query parameter (for Finish Setup)
          const statusFromQuery = searchParams.get("status");
          setClientStatus(
            normalizeClientStatus(statusFromQuery || result.data.status),
          );

          // Set disclaimers
          setDisclaimers(result.data.disclaimers || "");
        } else {
          console.error(
            "[Edit Client] client fetch returned success:false",
            result,
          );
          setError("Failed to load client data");
        }
      } catch (err) {
        // A superseded request (clientId changed / page unmounted) is not a
        // failure the advisor needs to see.
        if (controller.signal.aborted) return;
        console.error("Error fetching client:", err);
        setError("Failed to load client data");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };

    if (clientId) {
      fetchClient();
    }
    return () => controller.abort();
  }, [clientId]);

  const handleInputChange = (field: keyof CompanyBasicsData, value: any) => {
    setCompanyData((prev) => ({
      ...prev,
      [field]: value,
    }));
  };

  const handleWelcomeChange = (field: keyof typeof welcomeData, value: any) => {
    setWelcomeData((prev) => ({ ...prev, [field]: value }));
  };

  const handleDocumentsChange = (
    field: keyof ComplianceDocumentsData,
    value: any
  ) => {
    setDocumentsData(prev => ({ ...prev, [field]: value }));
  };

  const handleHeadshotUpload = (index: number, file: File) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const result = e.target?.result as string;
      setKeyContacts((prev) =>
        prev.map((c, i) =>
          i === index
            ? { ...c, headshot: result, headshotFileName: file.name }
            : c,
        ),
      );
    };
    reader.readAsDataURL(file);
  };

  const handleHeadshotRemove = (index: number) => {
    setKeyContacts((prev) =>
      prev.map((c, i) =>
        i === index ? { ...c, headshot: "", headshotFileName: "" } : c,
      ),
    );
  };

  const handleFileUpload = async (
    file: File,
    type: "logo" | "background" | "spd" | "sbc" | "optional",
  ) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const base64 = e.target?.result as string;

      switch (type) {
        case "logo":
          setCompanyData((prev) => ({
            ...prev,
            companyLogo: {
              url: base64,
              fileName: file.name,
              fileSize: file.size,
              width: 0,
              height: 0,
              hasTransparency: false,
              warnings: []
            },
          }));
          break;
        case "background":
          setCompanyData((prev) => ({
            ...prev,
            backgroundImg: base64,
            backgroundImgName: file.name,
          }));
          break;
        case "spd":
          setDocumentData((prev) => ({
            ...prev,
            spdFile: {
              file: base64,
              fileName: file.name,
              title: file.name.replace(/\.[^/.]+$/, ""),
            },
          }));
          break;
        case "sbc":
          setDocumentData((prev) => ({
            ...prev,
            otherDocuments: [
              ...prev.otherDocuments,
              {
                file: base64,
                fileName: file.name,
                title: file.name,
                fileObj: file,
              },
            ],
          }));
          break;
        case "optional":
          break;
      }
    };
    reader.readAsDataURL(file);
  };

  const toggleSection = (section: keyof typeof openSections) => {
    setOpenSections((prev) => ({
      ...prev,
      [section]: !prev[section],
    }));
  };

  const handleFileRemove = (
    type: "logo" | "background" | "spd" | "sbc" | "optional",
    index?: number,
  ) => {
    switch (type) {
      case "logo":
        setCompanyData((prev) => ({
          ...prev,
          companyLogo: null,
        }));
        break;
      case "background":
        setCompanyData((prev) => ({
          ...prev,
          backgroundImg: "",
          backgroundImgName: "",
        }));
        break;
      case "spd":
        setDocumentData((prev) => ({
          ...prev,
          spdFile: null,
        }));
        break;
      case "sbc":
        if (index !== undefined) {
          setDocumentData((prev) => ({
            ...prev,
            otherDocuments: prev.otherDocuments.filter((_, i) => i !== index),
          }));
        }
        break;
      case "optional":
        if (index !== undefined) {
        }
        break;
    }
  };

  // Validation function
  const validateForm = () => {
    const errors: string[] = [];

    if (!companyData.companyName.trim()) {
      errors.push("Company Name is required");
    } else if (
      companyData.companyName.trim().length > COMPANY_NAME_MAX_LENGTH
    ) {
      errors.push(COMPANY_NAME_TOO_LONG_MESSAGE);
    }
    if (!companyData.companyLogo) {
      errors.push("Company Logo is required");
    }
    if (!companyData.portalUrl || !companyData.portalUrl.trim()) {
      errors.push("Portal URL is required");
    }

    const heroTitle = ((companyData as any).heroTitle ?? "").toString().trim();
    if (!heroTitle) {
      errors.push("Banner Headline is required");
    }
    if (!companyData.heroDescription || !companyData.heroDescription.trim()) {
      errors.push("Banner Text is required");
    }
    const missionHeadline = ((companyData as any).missionHeadline ?? "")
      .toString()
      .trim();
    const missionBody = ((companyData as any).missionBody ?? "").toString();

    if (!missionHeadline) {
      errors.push("Mission Headline is required");
    }
    if (!missionBody.trim()) {
      errors.push("Mission Statement is required");
    }

    // Key Contacts validation
    if (keyContacts.length === 0) {
      errors.push("At least one Key Contact is required");
    }

    return errors;
  };

  // Check if form is valid (for UI indicators)
  const isFormValid = () => {
    // Always return true for Draft and Archived status (no validation needed)
    if (clientStatus === "Draft" || clientStatus === "Archived") {
      return true;
    }
    return validateForm().length === 0;
  };

  // Get validation errors for specific fields
  const getValidationErrors = () => {
    // Don't show validation errors for Draft and Archived status
    if (clientStatus === "Draft" || clientStatus === "Archived") {
      return {};
    }

    const errors = validateForm();
    const fieldErrors: Record<string, string[]> = {};

    // Company Basics validation
    if (!companyData.companyName.trim()) {
      fieldErrors.companyName = ["Company Name is required"];
    } else if (
      companyData.companyName.trim().length > COMPANY_NAME_MAX_LENGTH
    ) {
      fieldErrors.companyName = [COMPANY_NAME_TOO_LONG_MESSAGE];
    }
    // Company Website is not required - removed validation
    if (!companyData.companyLogo) {
      fieldErrors.companyLogo = ["Company Logo is required"];
    }
    // Portal URL validation
    if (!companyData.portalUrl || !companyData.portalUrl.trim()) {
      fieldErrors.portalUrl = ["Portal URL is required"];
    }
    // Hero Banner Image and Featured Image validation removed - no longer required

    // Hero/Banner section validation (heroTitle/heroDescription)
    if (!((companyData as any).heroTitle ?? "").toString().trim()) {
      fieldErrors.heroTitle = ["Banner Headline is required"];
    }
    if (!companyData.heroDescription || !companyData.heroDescription.trim()) {
      fieldErrors.heroDescription = ["Banner Text is required"];
    }
    // Updated validation: Banner Text max is 400 characters (as per UI)
    if (companyData.heroDescription && companyData.heroDescription.length > 400) {
      fieldErrors.heroDescription = [...(fieldErrors.heroDescription || []), "Banner Text must be 400 characters or less"];
    }

    // Mission Statement validation (missionHeadline/missionBody)
    const missionHeadline = ((companyData as any).missionHeadline ?? "").toString();
    const missionBody = ((companyData as any).missionBody ?? "").toString();

    if (!missionHeadline.trim()) {
      fieldErrors.missionHeadline = ["Mission Headline is required"];
    }
    if (!missionBody.trim()) {
      fieldErrors.missionBody = ["Mission Statement is required"];
    }
    // Mission Statement validation: 250-2000 characters
    if (
      missionBody.length > 0 &&
      (missionBody.length < 250 || missionBody.length > 2000)
    ) {
      fieldErrors.missionBody = [...(fieldErrors.missionBody || []), "Mission Statement must be between 250-2000 characters"];
    }

    // Key Contacts validation
    if (keyContacts.length === 0) {
      fieldErrors.keyContacts = ["At least one Key Contact is required"];
    }

    if (keyContacts.some(contact => !contact.organization)) {
      fieldErrors.keyContacts = ["Please fill in organization for all Key Contacts"];
    }

    // Documents validation - SPD File and Recordkeeper are no longer required
    // They have been replaced by retirementPlanDocuments which can include any documents

    return fieldErrors;
  };

  /**
   * Write the plan.
   *
   * `silent` is the autosave's mode: it must not announce every debounced write
   * (or every validation pass) with a generic toast — the page's autosave status
   * toast reports the outcome instead. The explicit Save button keeps the toasts.
   */
  const handleSave = async (
    options: { silent?: boolean } = {},
  ): Promise<boolean> => {
    if (!client) return false;

    // Validate form if status is Active
    if (clientStatus === "Active") {
      const validationErrors = validateForm();
      if (validationErrors.length > 0) {
        if (!options.silent) {
          toast.error("Please complete all required fields:", {
            description: validationErrors.join(", "),
          });
        }
        return false;
      }
    }

    let ok = false;
    try {
      setSaving(true);

      // Convert File objects to base64 before sending
      const processedDocumentsData = await (async () => {
        const result: any = { ...documentsData };

        // Process SPD file
        if (result.spdFile?.file instanceof File) {
          const base64 = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = (e) => {
              const dataUrl = e.target?.result as string;
              // Extract base64 part (remove "data:...;base64," prefix)
              const base64String = dataUrl.split(',')[1];
              resolve(base64String);
            };
            reader.readAsDataURL(result.spdFile.file);
          });

          result.spdFile = {
            file: base64,
            fileName: result.spdFile.fileName,
            fileSize: result.spdFile.fileSize,
            fileType: result.spdFile.fileType,
          };
        } else if (typeof result.spdFile?.file === "string") {
          result.spdFile = {
            ...result.spdFile,
            file: documentFileForPayload(result.spdFile.file),
          };
        }

        // Process other documents
        if (result.otherDocuments && Array.isArray(result.otherDocuments)) {
          const processedOtherDocs = await Promise.all(
            result.otherDocuments.map(async (doc: any) => {
              if (doc.file instanceof File) {
                const base64 = await new Promise<string>((resolve) => {
                  const reader = new FileReader();
                  reader.onload = (e) => {
                    const dataUrl = e.target?.result as string;
                    // Extract base64 part (remove "data:...;base64," prefix)
                    const base64String = dataUrl.split(',')[1];
                    resolve(base64String);
                  };
                  reader.readAsDataURL(doc.file);
                });

                return {
                  file: base64,
                  fileName: doc.fileName,
                  fileSize: doc.fileSize,
                  fileType: doc.fileType,
                };
              }
              // If not a File object, keep the reference (URL / key) and drop
              // inline bytes — see `documentFileForPayload`.
              if (typeof doc.file === "string") {
                return {
                  ...doc,
                  file: documentFileForPayload(doc.file),
                };
              }
              return doc;
            })
          );
          result.otherDocuments = processedOtherDocs;
        }

        if (
          result.retirementPlanDocuments &&
          Array.isArray(result.retirementPlanDocuments)
        ) {
          const processedRetirementDocs = await Promise.all(
            result.retirementPlanDocuments.map(async (doc: any) => {
              if (doc.file instanceof File) {
                const base64 = await new Promise<string>((resolve) => {
                  const reader = new FileReader();
                  reader.onload = (e) => {
                    const dataUrl = e.target?.result as string;
                    const base64String = dataUrl.split(",")[1];
                    resolve(base64String);
                  };
                  reader.readAsDataURL(doc.file);
                });

                return {
                  ...doc,
                  file: base64,
                };
              }

              if (typeof doc.file === "string") {
                return {
                  ...doc,
                  file: documentFileForPayload(doc.file),
                };
              }

              return doc;
            }),
          );

          result.retirementPlanDocuments = processedRetirementDocs;
        }

        return result;
      })();

      // Separate data for different sections:
      // - heroTitle/heroDescription from companyData (for Hero/Banner section)
      // - missionHeadline/missionBody from companyData (for Mission Statement section)
      const heroTitle = companyData.heroTitle || "";
      const heroDescription = companyData.heroDescription || "";
      const missionHeadline = ((companyData as any).missionHeadline || "") as string;
      const missionBody = ((companyData as any).missionBody || "") as string;

      // Format keyContacts with display styles
      const keyContactsPayload = {
        contacts: keyContacts,
        displayStyle: keyContactsDisplayStyle,
        mobileDisplayStyle: keyContactsMobileDisplayStyle,
      };

      // Image data URLs are preview-only: keep them out of the request body so
      // a wide photo cannot trip the platform's 413 body-size limit.
      const sanitizedCompanyData = (() => {
        const clone: Record<string, any> = { ...companyData };
        const brandImages = clone.brandImages;
        if (brandImages && typeof brandImages === "object") {
          const nextBrandImages: Record<string, unknown> = {};
          for (const [key, slot] of Object.entries(
            brandImages as Record<string, unknown>,
          )) {
            nextBrandImages[key] =
              key === "_meta" ? slot : brandImageSlotForPayload(slot);
          }
          clone.brandImages = nextBrandImages;
        }
        if (clone.companyLogo && typeof clone.companyLogo === "object") {
          const { previewUrl: _previewUrl, ...logoRest } = clone.companyLogo as
            Record<string, unknown>;
          clone.companyLogo = logoRest;
        }
        return clone;
      })();

      const payload = {
        ...sanitizedCompanyData,
        heroTitle,
        heroDescription,
        missionHeadline,
        missionBody,
        keyContacts: keyContactsPayload,
        documentsData: processedDocumentsData,
        provideSpanishVersions,
        disclaimers,
        status: clientStatus,
        // Normalize so API always receives the 4 canonical keys (Retirement, Group Health, Group Life, Other)
        categoryPortalVisibility: getCategoryPortalVisibility(categoryPortalVisibility),
      };

      let bodyText = JSON.stringify(payload);
      if (bodyText.length > MAX_CLIENT_PUT_BYTES) {
        console.warn(
          "[Edit Client] save payload is too large (%d chars) — dropping inline image data",
          bodyText.length,
        );
        bodyText = JSON.stringify(stripLargeDataUrlsDeep(payload));
      }

      const response = await fetch(`/api/clients/${clientId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        body: bodyText,
      });

      if (!response.ok) {
        if (response.status === 413) {
          // The edge rejects the body before this route runs, so there is no
          // server detail to show. Name both kinds of asset: a document used to
          // trip this, and the old copy told the advisor to shrink an image.
          throw new Error(
            "That change is too large to save. Remove the largest image or file, then save again.",
          );
        }
        throw new Error("Failed to update client");
      }

      const result = await response.json();
      if (result.success) {
        ok = true;
        if (!options.silent) toast.success("Client updated successfully");
      } else {
        throw new Error("Failed to update client");
      }
    } catch (error) {
      console.error("Error updating client:", error);
      if (!options.silent) {
        toast.error(
          error instanceof Error &&
            error.message &&
            error.message !== "Failed to update client"
            ? error.message
            : "Failed to update client",
        );
      }
    } finally {
      setSaving(false);
    }
    return ok;
  };

  return {
    // State
    client,
    clientId,
    loading,
    saving,
    error,
    showPreview,
    companyData,
    clientStatus,
    openSections,
    keyContacts,
    keyContactsDisplayStyle,
    keyContactsMobileDisplayStyle,
    welcomeData,
    documentsData,
    provideSpanishVersions,
    disclaimers,
    categoryPortalVisibility,
    setCategoryPortalVisibility,

    // Actions
    setShowPreview,
    setClientStatus,
    setKeyContacts,
    setKeyContactsDisplayStyle,
    setKeyContactsMobileDisplayStyle,
    setDisclaimers,
    isFormValid,
    getValidationErrors,
    handleInputChange,
    handleWelcomeChange,
    handleDocumentsChange,
    handleHeadshotUpload,
    handleHeadshotRemove,
    handleFileUpload,
    handleFileRemove,
    toggleSection,
    handleSave,
  };
}
