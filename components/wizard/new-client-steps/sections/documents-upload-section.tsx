"use client";

import { useState, useRef, useEffect, useMemo } from "react";
import { FileText, Upload, X, Plus, Save, AlertTriangle } from "lucide-react";
import { AlertDescription, AlertTitle } from "@/components/ui/alert";
import { DismissibleAlert } from "@/components/ui/dismissible-alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Document, BenefitsCategory } from "@/types/new-client-wizard";
import {
  guessLanguageFromDocument,
  detectBenefitsCategory,
  analyzeDocumentCategory,
  extractTextFromPDF,
} from "@/lib/compliance-document-utils";
import { getDocumentCategoryDisplayLabel } from "@/lib/service-categories";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { LoadingOverlay } from "@/components/ui/loading-overlay";
import { Progress } from "@/components/ui/progress";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { uploadFileToR2 } from "@/lib/upload-to-r2";
import {
  CheckCircle2,
  Loader2,
  AlertCircle,
  Circle,
  Sparkles,
  Library,
} from "lucide-react";
import { toCanonicalCategory } from "@/lib/r2";
import {
  isZipFile,
  extractZipContents,
  revokeZipImagePreviews,
  type ExtractedFile,
} from "@/lib/zip-image-extract";
import { ZipFilePickerModal } from "@/components/ui/zip-file-picker-modal";
import { useProfileLibraryAvailability } from "@/hooks/useProfileLibraryAvailability";
import {
  suggestDocumentNamesBatch,
  type SuggestNameInput,
} from "@/lib/gemini-suggest-doc-name";
import {
  DOCUMENT_NAME_MAX_LENGTH,
  standardizeDocumentTitle,
} from "@/lib/document-naming";
import {
  computeBulkCategoryAssignmentHint,
  type BulkCategoryAssignmentHint,
  type BulkSuggestInputDoc,
} from "@/lib/document-bulk-category-suggest";
import {
  capacityBenefitOf,
  describeDocumentCapacityViolation,
  documentCapacityFor,
  documentLanguageLabel,
  findDocumentCapacityViolations,
  normalizeDocumentLanguage,
} from "@/lib/documents/document-capacity";
import { deleteFromR2 } from "@/lib/upload-to-r2";
import {
  MAX_DOCUMENT_BYTES,
  MAX_DOCUMENT_MB,
} from "@/lib/documents/document-limits";

const MAX_BATCH_FILE_COUNT = 10;
const MAX_BATCH_PDF_COUNT = 25;

/**
 * Largest document whose bytes may still travel INSIDE a save payload.
 *
 * Only relevant when the storage upload fails: the uploader then keeps the file
 * itself (base64, +33% in a JSON body) so the legacy inline path still works for
 * small files and when R2 is off. Past this size the base64 copy cannot fit in any
 * save — the platform rejects a serverless body over ~4.5 MB with a bare 413 — so
 * the uploader keeps the "Saving…" promise alive for a document that could never
 * be stored, and every later save fails instead (the AI naming pass is what
 * triggers one). Refuse it here, where the reason can still be explained.
 */
const MAX_INLINE_BASE64_DOCUMENT_BYTES = 2.5 * 1024 * 1024;

/** Raised when a document is too large to keep inline after a failed upload. */
class DocumentTooLargeToStoreError extends Error {
  fileName: string;
  constructor(fileName: string) {
    super(`too large to store: ${fileName}`);
    this.name = "DocumentTooLargeToStoreError";
    this.fileName = fileName;
  }
}

/**
 * Review-date fallbacks for document uploads. If the AI/Gemini naming step is
 * unavailable or a malformed value slips through, the review list must still
 * show and persist a valid date — never stray characters.
 */

/** 1 year from now, as a full ISO string (same convention the upload flow uses). */
function defaultReviewDateISO(): string {
  const d = new Date();
  d.setFullYear(d.getFullYear() + 1);
  return d.toISOString();
}

/** True when `value` parses to a real date (accepts full ISO or YYYY-MM-DD). */
function isValidDateValue(value?: string | null): boolean {
  if (value == null || String(value).trim() === "") return false;
  const d = new Date(String(value));
  return !Number.isNaN(d.getTime());
}

/**
 * Label for the review confirm button, adapted to what is staged:
 * 1 file → "Add document", 2 files → "Add both documents",
 * 3+ files → "Add all N documents". The counts update live as rows are edited
 * or removed in the review list.
 */
function describeReviewConfirmLabel(count: number): string {
  if (count <= 0) return "Add documents";
  if (count === 1) return "Add document";
  if (count === 2) return "Add both documents";
  return `Add all ${count} documents`;
}

/**
 * Announce files skipped because they duplicate documents already present
 * (committed or staged in review). Uses singular wording when a single file
 * was picked so "Some files were skipped…" never shows for one document.
 */
function notifySkippedDuplicates(total: number, skippedNames: string[]) {
  if (skippedNames.length === 0) return;
  if (total === 1) {
    toast.info(`"${skippedNames[0]}" is already in the documents list.`);
  } else if (skippedNames.length === total) {
    toast.info(`All ${total} files are already in the documents list.`);
  } else {
    toast.info(
      `${skippedNames.length} of ${total} files were skipped as duplicates.`,
    );
  }
}

interface DocumentsUploadSectionProps {
  documents: Document[];
  onDocumentsChange: (documents: Document[]) => void;
  title?: string;
  description?: string;
  editingDocument?: Document | null;
  onSaveEdit?: (document: Document) => void;
  onCancelEdit?: () => void;
  secondaryAction?: {
    label: string;
    onClick: () => void;
    disabled?: boolean;
  };
  fixedCategory?: BenefitsCategory;
  /** When true, loading overlay has no dark backdrop (used in wizard step 4) */
  hideUploadBackdrop?: boolean;
  /** When set, uploads go direct-to-R2 (presign → PUT → store key); otherwise legacy base64. */
  clientId?: string;
  /** When true, only PDF files are accepted (3b.2 Benefits Hub batch). */
  pdfOnly?: boolean;
  /** The plan's company name — sent to the AI namer so it can be stripped from titles. */
  companyName?: string;
  /** 3b.2: after a multi-file batch, emit majority / mixed AI hint for parent modal or banners. */
  onBulkCategoryAssignmentHint?: (hint: BulkCategoryAssignmentHint) => void;
  /** Shorter dropzone (Step 3 Add Contact Details) so upload does not dominate the viewport. */
  compactDropzone?: boolean;
  /** Called when upload state changes (true = uploading in progress). */
  onUploadingChange?: (isUploading: boolean) => void;
  /** Reports how many newly-uploaded documents are still awaiting the
   *  confirmation checkbox in the review step (0 = none pending). */
  onPendingReviewCountChange?: (count: number) => void;
  /**
   * When true, confirming the review does not announce "N document(s) added".
   * Used by the auto-saving uploader, which reports the real save order itself
   * ("Saving…" → "N document(s) added") once the write completes.
   */
  suppressReviewConfirmToast?: boolean;
}

export function DocumentsUploadSection({
  documents,
  onDocumentsChange,
  description = "Upload multiple documents",
  editingDocument = null,
  onSaveEdit,
  onCancelEdit,
  secondaryAction,
  fixedCategory,
  hideUploadBackdrop = false,
  clientId,
  pdfOnly = false,
  companyName,
  onBulkCategoryAssignmentHint,
  compactDropzone = false,
  onUploadingChange,
  onPendingReviewCountChange,
  suppressReviewConfirmToast = false,
}: DocumentsUploadSectionProps) {
  const [currentDocumentName, setCurrentDocumentName] = useState("");
  const [currentDocumentDescription, setCurrentDocumentDescription] =
    useState("");
  const [currentDocumentCategory, setCurrentDocumentCategory] =
    useState<BenefitsCategory>(fixedCategory || "Other Benefits");
  const [currentDocumentExpirationDate, setCurrentDocumentExpirationDate] =
    useState("");
  const [currentDocumentFile, setCurrentDocumentFile] = useState<File | null>(
    null,
  );
  const [currentDocumentFileUrl, setCurrentDocumentFileUrl] = useState<
    string | null
  >(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  // Notify parent when upload state changes (e.g. to disable tab switches)
  useEffect(() => {
    onUploadingChange?.(isUploading);
  }, [isUploading, onUploadingChange]);
  const [isCancelling, setIsCancelling] = useState(false);
  const isAddingRef = useRef(false);
  const [batchCategoryDialogOpen, setBatchCategoryDialogOpen] = useState(false);
  const [pendingBatchFiles, setPendingBatchFiles] = useState<File[]>([]);
  const [batchCategory, setBatchCategory] =
    useState<BenefitsCategory>("Retirement");
  const [batchMultipleCategories, setBatchMultipleCategories] = useState<
    string[]
  >(["Retirement"]);
  const [reviewDocuments, setReviewDocuments] = useState<Document[]>([]);
  /** Latest staged review rows — read inside async upload handlers and effects so
   *  they never act on a stale render's list. */
  const reviewDocumentsRef = useRef<Document[]>(reviewDocuments);
  reviewDocumentsRef.current = reviewDocuments;
  /** Latest committed documents — the server load / auto-persist can land while
   *  a file is uploading, so the duplicate check must not use the stale
   *  `documents` snapshot captured when the upload began. */
  const documentsRef = useRef<Document[]>(documents);
  documentsRef.current = documents;

  /**
   * Review rows that would push their benefit+language bucket past the nine-document
   * cap once added.
   *
   * Checked here rather than only by the API so the advisor is stopped in the list
   * where they can still fix it — change the category, or remove a row — instead of
   * watching a save fail with nothing to point at. Category edits inside the review
   * rows recompute this, so moving a document to a benefit with room clears the warning
   * immediately. The API enforces the same rule regardless: this is the explanation,
   * not the gate.
   */
  const reviewCapacityViolations = useMemo(
    () => findDocumentCapacityViolations(documents, reviewDocuments),
    [documents, reviewDocuments],
  );
  /** Scroll target for the review list when uploads finish. */
  const reviewSectionRef = useRef<HTMLDivElement>(null);
  /** Scroll target for the "Uploading…" status card shown while files upload/naming. */
  const uploadStatusRef = useRef<HTMLDivElement>(null);
  /** IDs of review documents that were originally uncategorized — the category dropdown
   *  stays visible until the user confirms, even after a category is selected. */
  const [uncategorizedReviewIds, setUncategorizedReviewIds] = useState<
    Set<string>
  >(new Set());
  const [isReviewing, setIsReviewing] = useState(false);
  const [confirmedReview, setConfirmedReview] = useState(false);
  const [isAnalyzingNames, setIsAnalyzingNames] = useState(false);
  const [isZipPickerOpen, setIsZipPickerOpen] = useState(false);
  // Opens the saved-library picker directly, with no .zip in hand.
  const [isLibraryPickerOpen, setIsLibraryPickerOpen] = useState(false);
  // "From Library" only makes sense once the advisor has kept some documents.
  const hasLibrary = useProfileLibraryAvailability("document");
  const [pendingZipFiles, setPendingZipFiles] = useState<
    ExtractedFile[] | null
  >(null);
  // Images found in the same archive — listed read-only by the picker so the
  // advisor knows the .zip held more than the documents they came for.
  const [pendingZipOtherFiles, setPendingZipOtherFiles] = useState<
    ExtractedFile[]
  >([]);
  const [uploadProgress, setUploadProgress] = useState<{
    total: number;
    completed: number;
    currentFile: string | null;
    /** Bytes sent for the file currently uploading to R2 */
    currentFileBytes?: { loaded: number; total: number };
    fileStatuses: {
      fileName: string;
      status: "pending" | "uploading" | "analyzing" | "ready" | "error";
    }[];
  } | null>(null);
  const [failedBatchFiles, setFailedBatchFiles] = useState<File[]>([]);
  const cancelUploadRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Stable ref so the effect below always reports to the latest callback.
  const onPendingReviewCountChangeRef = useRef(onPendingReviewCountChange);
  onPendingReviewCountChangeRef.current = onPendingReviewCountChange;

  // Report how many newly-uploaded documents are still waiting for the
  // "I confirm these documents are accurate..." checkbox. The edit-client
  // Save Changes flow uses this to block saving until uploads are confirmed.
  useEffect(() => {
    const pending =
      isReviewing && !confirmedReview ? reviewDocuments.length : 0;
    onPendingReviewCountChangeRef.current?.(pending);
    // Reset on unmount (e.g. switching away from the Documents tab) so a
    // discarded review can't leave a stale block on Save Changes.
    return () => {
      onPendingReviewCountChangeRef.current?.(0);
    };
  }, [isReviewing, confirmedReview, reviewDocuments.length]);

  // Scroll down as soon as the "Uploading …" status appears (before the
  // review list with its "Add document" button renders) so the advisor sees
  // the upload/naming progress without scrolling. When the upload finishes
  // and the review list replaces the status card, scroll the review list into
  // view too. For a follow-up upload the review list stays mounted below the
  // status card, so the effect still scrolls back up to the status card to
  // show the new files uploading/naming, then back to the merged review list.
  const hasUploadStatus = !!(uploadProgress && uploadProgress.total > 0);
  useEffect(() => {
    let target: HTMLDivElement | null = null;
    if (isUploading && hasUploadStatus) {
      target = uploadStatusRef.current;
    } else if (
      !isUploading &&
      isReviewing &&
      reviewDocumentsRef.current.length > 0
    ) {
      target = reviewSectionRef.current;
    }
    if (!target) return;
    const raf = requestAnimationFrame(() => {
      target?.scrollIntoView?.({
        behavior: "smooth",
        block: "center",
      });
    });
    return () => cancelAnimationFrame(raf);
  }, [isReviewing, isUploading, hasUploadStatus]);

  const isAutoCategorized = useMemo(() => {
    return (
      (currentDocumentFile as any)?._autoDetection?.confidence >= 70 &&
      currentDocumentCategory ===
        (currentDocumentFile as any)?._autoDetection?.category
    );
  }, [currentDocumentFile, currentDocumentCategory]);

  const ALLOWED_FILE_TYPES = pdfOnly
    ? ["application/pdf"]
    : [
        "application/pdf",
        "application/msword",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      ];

  // Load editing document data when editingDocument changes
  useEffect(() => {
    if (editingDocument) {
      setCurrentDocumentName(editingDocument.name);
      setCurrentDocumentDescription(editingDocument.shortDescription || "");
      setCurrentDocumentCategory(
        editingDocument.category || fixedCategory || "Other Benefits",
      );
      setCurrentDocumentExpirationDate(
        editingDocument.expirationDate
          ? new Date(editingDocument.expirationDate).toISOString().split("T")[0]
          : "",
      );
      setCurrentDocumentFileUrl(editingDocument.file);
      setCurrentDocumentFile(null); // Reset file input, use existing file URL
    } else {
      // Reset form when not editing
      setCurrentDocumentName("");
      setCurrentDocumentDescription("");
      setCurrentDocumentCategory(fixedCategory || "Other Benefits");
      setCurrentDocumentExpirationDate("");
      setCurrentDocumentFile(null);
      setCurrentDocumentFileUrl(null);
    }
  }, [editingDocument]);

  // Helper function to convert File to base64
  const fileToBase64 = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = (error) => reject(error);
    });
  };

  // Extract filename without extension for default name
  const getFileNameWithoutExtension = (fileName: string) => {
    return fileName.replace(/\.[^/.]+$/, "");
  };

  // Auto-detect document type from filename
  const detectDocumentType = (fileName: string): string => {
    const nameLower = fileName.toLowerCase();
    if (
      nameLower.includes("spd") ||
      nameLower.includes("summary plan description") ||
      nameLower.includes("plan highlights")
    ) {
      return "SPD";
    }
    if (
      nameLower.includes("sbc") ||
      nameLower.includes("summary of benefits")
    ) {
      return "SBC";
    }
    if (nameLower.includes("enrollment")) {
      return "Enrollment";
    }
    if (nameLower.includes("qdia")) {
      return "QDIA";
    }
    if (nameLower.includes("fee disclosure")) {
      return "Fee Disclosure";
    }
    if (nameLower.includes("beneficiary")) {
      return "Beneficiary";
    }
    return "Document";
  };

  // Get description based on document type
  const getDescriptionByType = (docType: string): string => {
    switch (docType) {
      case "SPD":
        return "Comprehensive plan benefits and features";
      case "SBC":
        return "Summary of benefits and coverage information";
      case "Enrollment":
        return "Complete guide to your retirement plan options";
      case "QDIA":
        return "Qualified Default Investment Alternative information";
      case "Fee Disclosure":
        return "Participant fee disclosure and plan expenses";
      case "Beneficiary":
        return "Beneficiary designation form and instructions";
      default:
        return "Complete guide to your retirement plan options";
    }
  };

  const detectLanguageFromMetadata = (
    name: string,
    fileName: string,
    desc: string | null,
  ): "EN" | "ES" => {
    const source = `${name} ${fileName} ${desc || ""}`.toLowerCase();

    if (
      source.includes("[es]") ||
      source.includes("(es)") ||
      source.includes("español") ||
      source.includes("espanol")
    ) {
      return "ES";
    }
    if (
      source.includes("[en]") ||
      source.includes("(en)") ||
      source.includes("english")
    ) {
      return "EN";
    }

    const spanishWords = [
      "aquí",
      "puedes",
      "guía",
      "jubilación",
      "descripción",
      "información",
      "participante",
      "inscripción",
      "formulario",
      "folleto",
      "notificación",
      "solicitud",
    ];
    const hasSpanishWords = spanishWords.some((word) => source.includes(word));
    if (hasSpanishWords) {
      return "ES";
    }

    if (/[áéíóúñüÁÉÍÓÚÑÜ]/.test(source)) {
      return "ES";
    }

    return "EN";
  };

  const resetCurrentFormState = () => {
    setCurrentDocumentFile(null);
    setCurrentDocumentFileUrl(null);
    setCurrentDocumentName("");
    setCurrentDocumentDescription("");
    setCurrentDocumentExpirationDate("");
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const validateFile = (file: File) => {
    const nameLower = file.name.toLowerCase();
    const isPdf = file.type === "application/pdf" || nameLower.endsWith(".pdf");
    if (pdfOnly) {
      if (!isPdf) {
        toast.error(
          `File ${file.name} is not supported. Only PDF files are allowed.`,
        );
        return false;
      }
      return true;
    }
    if (!ALLOWED_FILE_TYPES.includes(file.type)) {
      toast.error(
        `File ${file.name} is not supported. Only PDF and Word documents are allowed.`,
      );
      return false;
    }

    return true;
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);

    const files = Array.from(e.dataTransfer.files);
    handleFilesSelected(files);
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    handleFilesSelected(files);
  };

  const processFile = async (file: File) => {
    if (!validateFile(file)) {
      return;
    }

    const toastId = toast.loading("Analyzing document...");

    const reader = new FileReader();
    const base64 = await new Promise<string>((resolve) => {
      reader.onload = (e) => resolve(e.target?.result as string);
      reader.readAsDataURL(file);
    });

    setCurrentDocumentFile(file);
    setCurrentDocumentName(getFileNameWithoutExtension(file.name));
    const docType = detectDocumentType(file.name);
    setCurrentDocumentDescription(getDescriptionByType(docType));

    let pdfText = "";
    if (file.name.toLowerCase().endsWith(".pdf")) {
      pdfText = await extractTextFromPDF(base64);
    }

    const { category, confidence } = analyzeDocumentCategory(
      file.name,
      pdfText,
    );

    const detectedCategory = (fixedCategory ||
      (confidence >= 70 ? category : "Other Benefits")) as BenefitsCategory;
    setCurrentDocumentCategory(detectedCategory);

    const defaultExpirationDate = new Date();
    defaultExpirationDate.setFullYear(defaultExpirationDate.getFullYear() + 1);
    setCurrentDocumentExpirationDate(
      defaultExpirationDate.toISOString().split("T")[0],
    );

    (file as any)._autoDetection = { category, confidence };

    toast.dismiss(toastId);
    if (confidence >= 70) {
      toast.success(`Auto-categorized as ${category}`, { duration: 5000 });
    } else {
      toast.info("Document analysis complete", {
        description: "Please manually select a category if not detected.",
        duration: 5000,
      });
    }
  };

  /** Ref guard to prevent concurrent executions (same pattern as isAddingRef). */
  const isAddingBatchRef = useRef(false);

  const addDocumentsFromFiles = async (
    files: File[],
    groupCategory?: BenefitsCategory,
    /** When true, all documents get category = undefined so per-file assignment
     *  can happen in the review step (used when "Multiple" is selected). */
    forceNoCategory?: boolean,
  ) => {
    const validFiles = files.filter((file) => validateFile(file));
    if (validFiles.length === 0) {
      return;
    }

    const tooBig = validFiles.filter((f) => f.size > MAX_DOCUMENT_BYTES);
    if (tooBig.length > 0) {
      toast.error(
        `Each document must be under ${MAX_DOCUMENT_MB} MB: ${tooBig
          .map((f) => f.name)
          .join(", ")}`,
      );
      return;
    }

    if (pdfOnly && validFiles.length > MAX_BATCH_PDF_COUNT) {
      toast.error(
        `You can upload up to ${MAX_BATCH_PDF_COUNT} PDFs at once.`,
      );
      return;
    }

    // Prevent concurrent batch uploads — guards against any double-invocation
    // (placed after validation so early returns don't leave the lock engaged)
    if (isAddingBatchRef.current) return;
    isAddingBatchRef.current = true;

    setFailedBatchFiles([]);
    const failedFiles: File[] = [];
    cancelUploadRef.current = false;
    setIsUploading(true);
    setUploadProgress({
      total: validFiles.length,
      completed: 0,
      currentFile: null,
      fileStatuses: validFiles.map((f) => ({
        fileName: f.name,
        status: "pending" as const,
      })),
    });
    const newDocuments: Document[] = [];
    /** Parallel arrays mapping to newDocuments for Gemini name suggestion */
    const geminiInputs: SuggestNameInput[] = [];
    try {
      await new Promise((resolve) => setTimeout(resolve, 300));

      for (let i = 0; i < validFiles.length; i++) {
        if (cancelUploadRef.current) break;
        const file = validFiles[i];
        setUploadProgress((prev) =>
          prev
            ? {
                ...prev,
                currentFile: file.name,
                fileStatuses: prev.fileStatuses.map((s, j) =>
                  j === i ? { ...s, status: "uploading" as const } : s,
                ),
              }
            : null,
        );

        try {
          const docType = detectDocumentType(file.name);
          const defaultName = getFileNameWithoutExtension(file.name);
          const defaultDescription = getDescriptionByType(docType);
          const category = (groupCategory ||
            fixedCategory ||
            "Other Benefits") as string;
          const canonicalCategory = toCanonicalCategory(category);

          let filePayload: string;
          let storageKeyPayload: string | undefined;
          const base64ForAnalysis = await fileToBase64(file);

          if (clientId) {
            try {
              const key = await uploadFileToR2({
                file,
                purpose: "document",
                clientId,
                fileName: file.name,
                category: canonicalCategory,
                type: docType,
                onProgress: (loaded, total) => {
                  setUploadProgress((prev) =>
                    prev
                      ? {
                          ...prev,
                          currentFileBytes: { loaded, total },
                          currentFile: file.name,
                        }
                      : null,
                  );
                },
              });
              if (key) {
                filePayload = "r2:stored";
                storageKeyPayload = key;
              } else if (file.size > MAX_INLINE_BASE64_DOCUMENT_BYTES) {
                throw new DocumentTooLargeToStoreError(file.name);
              } else {
                filePayload = base64ForAnalysis;
              }
            } catch (uploadErr) {
              if (uploadErr instanceof DocumentTooLargeToStoreError) throw uploadErr;
              if (file.size > MAX_INLINE_BASE64_DOCUMENT_BYTES) {
                throw new DocumentTooLargeToStoreError(file.name);
              }
              filePayload = base64ForAnalysis;
            }
          } else if (file.size > MAX_INLINE_BASE64_DOCUMENT_BYTES) {
            throw new DocumentTooLargeToStoreError(file.name);
          } else {
            filePayload = base64ForAnalysis;
          }

          if (cancelUploadRef.current) break;

          setUploadProgress((prev) =>
            prev
              ? {
                  ...prev,
                  currentFileBytes: undefined,
                  fileStatuses: prev.fileStatuses.map((s, j) =>
                    j === i ? { ...s, status: "analyzing" as const } : s,
                  ),
                }
              : null,
          );

          const tempDoc: Document = {
            id: `temp-${Date.now()}-${Math.random()}`,
            name: defaultName,
            file: base64ForAnalysis,
            type: "other",
            size: file.size,
            status: "success",
            shortDescription: defaultDescription,
            originalFileName: file.name,
            // The PDF is already in storage by now, so its key travels with the
            // document: a file too big to inline is read back server-side
            // instead of being posted (the host answers 413 for that).
            ...(storageKeyPayload && { storageKey: storageKeyPayload }),
          };

          const detectedLanguage = await guessLanguageFromDocument(tempDoc);
          let pdfText = "";
          if (file.name.toLowerCase().endsWith(".pdf")) {
            pdfText = await extractTextFromPDF(base64ForAnalysis, {
              storageKey: storageKeyPayload,
            });
          }
          const { category: suggestedCategory, confidence } =
            analyzeDocumentCategory(file.name, pdfText);
          // Multi-file: require explicit category per file unless fixedCategory,
          // groupCategory (batch dialog), or high-confidence auto-detect (3b.2).
          // When forceNoCategory is true (user selected "Multiple"), don't assign
          // any category — leave undefined so the user can pick per file in review.
          const detectedCategory = (
            fixedCategory
              ? fixedCategory
              : forceNoCategory
              ? undefined
              : groupCategory
              ? groupCategory
              : confidence >= 70
              ? suggestedCategory
              : undefined
          ) as BenefitsCategory | undefined;

          // Default expiration date: 1 year from now
          const defaultExpirationDate = new Date();
          defaultExpirationDate.setFullYear(
            defaultExpirationDate.getFullYear() + 1,
          );

          newDocuments.push({
            ...tempDoc,
            id: `doc-${Date.now()}-${Math.random()}`,
            file: filePayload,
            ...(storageKeyPayload && { storageKey: storageKeyPayload }),
            language: detectedLanguage,
            category: detectedCategory,
            categorySuggested: suggestedCategory,
            categoryConfidence: confidence,
            expirationDate: defaultExpirationDate.toISOString(),
          });

          // Pass the raw base64 data URL so Gemini can read the PDF directly (handles both text and image-based PDFs)
          const isPdf = file.name.toLowerCase().endsWith(".pdf");
          if (cancelUploadRef.current) break;

          geminiInputs.push({
            pdfText,
            originalFileName: file.name,
            category: (detectedCategory ||
              groupCategory ||
              fixedCategory ||
              "Other Benefits") as string,
            pdfBase64: isPdf ? base64ForAnalysis : undefined,
            companyName: companyName || null,
            // The plan's display name is its company name in this app; both
            // must be kept out of standardized document titles.
            planName: companyName || null,
          });

          setUploadProgress((prev) =>
            prev
              ? {
                  ...prev,
                  completed: prev.completed + 1,
                  currentFile:
                    i + 1 < validFiles.length ? validFiles[i + 1].name : null,
                  fileStatuses: prev.fileStatuses.map((s, j) =>
                    j === i ? { ...s, status: "ready" as const } : s,
                  ),
                }
              : null,
          );
        } catch (error) {
          failedFiles.push(file);
          setUploadProgress((prev) =>
            prev
              ? {
                  ...prev,
                  completed: prev.completed + 1,
                  fileStatuses: prev.fileStatuses.map((s, j) =>
                    j === i ? { ...s, status: "error" as const } : s,
                  ),
                }
              : null,
          );
          if (error instanceof DocumentTooLargeToStoreError) {
            // Every upload channel failed AND the file is too big to keep
            // inline. Size is no longer the reason an upload fails — a large
            // document goes up in slices — so the honest advice is to retry.
            console.warn(
              "[documents-upload] Refusing to stage a document that cannot be stored",
              file.name,
              file.size,
            );
            toast.error("Couldn’t upload that document", {
              description: `${file.name} didn’t reach storage, and it is too big to keep inside the plan’s save. Check your connection and try adding it again.`,
            });
            continue;
          }
          console.error(`Error converting file ${file.name}:`, error);
          toast.error("Couldn’t process that file", {
            description: `${file.name} wasn’t added. Try uploading it again.`,
          });
        }
      }

      if (newDocuments.length > 0) {
        // ── Gemini LLM: suggest document names for the batch ──
        if (geminiInputs.length > 0) {
          try {
            setIsAnalyzingNames(true);
            setUploadProgress((prev) =>
              prev
                ? {
                    ...prev,
                    currentFile: "AI naming in progress...",
                    fileStatuses: prev.fileStatuses.map((s) => ({
                      ...s,
                      status: "ready" as const,
                    })),
                  }
                : null,
            );
            const suggestedResults =
              await suggestDocumentNamesBatch(geminiInputs);
            if (suggestedResults.length === newDocuments.length) {
              let applied = 0;
              for (let i = 0; i < newDocuments.length; i++) {
                // Defensive: tolerate both a parsed object and a raw JSON string
                // response, and only ever apply a plain, non-empty title string.
                // This guarantees the review name field never shows the raw JSON
                // payload (e.g. {"display_title": "..."}) as the document name.
                const rawItem = suggestedResults[i] as unknown;
                const parsed =
                  typeof rawItem === "string"
                    ? (() => {
                        try {
                          return JSON.parse(rawItem) as Record<string, unknown>;
                        } catch {
                          return null;
                        }
                      })()
                    : (rawItem as Record<string, unknown> | null | undefined);
                const candidate = parsed?.display_title;
                const title =
                  typeof candidate === "string" ? candidate.trim() : "";
                const descriptionCandidate = parsed?.description;
                const description =
                  typeof descriptionCandidate === "string"
                    ? descriptionCandidate.trim()
                    : "";
                // Standardize in the document's language: Spanish documents keep
                // a Spanish document name (Spanish casing + Spanish coverage
                // words) rather than being forced through the English rules.
                const resultLanguageRaw =
                  typeof parsed?.language === "string"
                    ? parsed.language.toLowerCase()
                    : "";
                const titleLanguage: "en" | "es" = resultLanguageRaw.startsWith(
                  "es",
                )
                  ? "es"
                  : resultLanguageRaw
                  ? "en"
                  : newDocuments[i].language === "ES"
                  ? "es"
                  : "en";
                // Enforce the standardized naming convention (no company/plan
                // names, no years/codes, `[Document Type] - [Coverage Type]`),
                // even if an older API response is in play.
                const standardizedTitle = standardizeDocumentTitle(title, {
                  companyName,
                  planName: companyName,
                  language: titleLanguage,
                });
                if (standardizedTitle) {
                  newDocuments[i] = {
                    ...newDocuments[i],
                    // The Document Name field accepts DOCUMENT_NAME_MAX_LENGTH.
                    name: standardizedTitle.slice(0, DOCUMENT_NAME_MAX_LENGTH),
                  };
                  applied++;
                }
                // Also apply Gemini's suggested description (written in the document's
                // detected language — Spanish for Spanish documents) so Documents and the
                // Portal show the correct-language description instead of an English default.
                if (description) {
                  newDocuments[i] = {
                    ...newDocuments[i],
                    // Keep within the 200-char field limit used elsewhere in this form.
                    shortDescription: description.slice(0, 200),
                  };
                }
              }
              // Gemini suggestions applied silently to document names
            }
          } catch (err) {
            console.error("[gemini] Name suggestion failed:", err);
            // Gemini naming failed silently — filenames used as fallback
          }
        }

        // Build dedup keys: when fixedCategory is set, include category so the same
        // file can exist in different categories without being flagged as a duplicate.
        // Read the LATEST committed documents + staged review rows (refs) rather
        // than the closure's `documents` snapshot: the initial server load or an
        // auto-persist response can land while the file is still uploading, which
        // made duplicate detection depend on timing (sometimes flagged, sometimes
        // not). Adding each kept key as we go also drops duplicates that share a
        // name within the same batch.
        const dedupKey = (d: Document) => {
          const name = (d.originalFileName || d.name || "").toLowerCase();
          return fixedCategory ? `${name}::${d.category || ""}` : name;
        };
        const existingKeys = new Set(
          [...documentsRef.current, ...reviewDocumentsRef.current].map(
            dedupKey,
          ),
        );
        const toAdd: Document[] = [];
        const skippedNames: string[] = [];
        for (const d of newDocuments) {
          const key = dedupKey(d);
          if (existingKeys.has(key)) {
            skippedNames.push(
              d.originalFileName || d.name || "This file",
            );
            continue;
          }
          existingKeys.add(key);
          toAdd.push(d);
        }
        notifySkippedDuplicates(newDocuments.length, skippedNames);
        if (cancelUploadRef.current) {
          // If cancelled, bail out without adding documents or showing review
          return;
        }
        if (toAdd.length > 0) {
          // Show review UI for uploads without fixed category (single + multi-file)
          if (!fixedCategory) {
            // Normalize the Review Date before showing the list: any document
            // without a valid review date (e.g. the AI/Gemini naming step was
            // skipped or unavailable) is defaulted to a valid "1 year from now"
            // date so the field never shows a malformed value.
            const normalizedToAdd = toAdd.map((d) => ({
              ...d,
              expirationDate: isValidDateValue(d.expirationDate)
                ? d.expirationDate
                : defaultReviewDateISO(),
            }));
            // Append to any rows already staged in the review list so uploading
            // more files while the review is open works without losing the
            // edits already made to the earlier rows.
            setReviewDocuments((prev) => {
              if (prev.length === 0) return normalizedToAdd;
              const prevKeys = new Set(
                prev.map((d) =>
                  (d.originalFileName || d.name || "").toLowerCase(),
                ),
              );
              const fresh = normalizedToAdd.filter(
                (d) =>
                  !prevKeys.has(
                    (d.originalFileName || d.name || "").toLowerCase(),
                  ),
              );
              return [...prev, ...fresh];
            });
            setIsReviewing(true);
            // New rows must be re-confirmed before they can be added.
            setConfirmedReview(false);
            // Track which docs were uncategorized so the category dropdown
            // stays visible even after the user selects a value.
            setUncategorizedReviewIds((prev) => {
              const next = new Set(prev);
              toAdd
                .filter((d) => !d.category?.trim())
                .forEach((d) => next.add(d.id));
              return next;
            });
          } else {
            onDocumentsChange([...documentsRef.current, ...toAdd]);
            const needsCategory = toAdd.filter((d) => !d.category?.trim());
            if (needsCategory.length > 0) {
              toast.info("Category required", {
                description: `Pick a category for ${needsCategory.length} file(s) (use "Apply to all" or each row).`,
              });
              if (
                pdfOnly &&
                onBulkCategoryAssignmentHint &&
                !fixedCategory &&
                needsCategory.length > 1
              ) {
                const hint = computeBulkCategoryAssignmentHint(
                  needsCategory as BulkSuggestInputDoc[],
                );
                if (hint) {
                  onBulkCategoryAssignmentHint(hint);
                }
              }
            }
          }
        }
        if (!cancelUploadRef.current) {
          resetCurrentFormState();
        }
      }
      if (cancelUploadRef.current) {
        setIsCancelling(false);
        toast.info("Upload cancelled");
      }
    } finally {
      if (pdfOnly && failedFiles.length > 0) {
        setFailedBatchFiles(failedFiles);
      }
      setIsUploading(false);
      setIsAnalyzingNames(false);
      setUploadProgress(null);
      isAddingBatchRef.current = false;
    }
  };

  // Routes an already-expanded list of files through the existing upload flow
  // (single-file analyze, category dialog, or direct batch add).
  const processSelectedFiles = (files: File[]) => {
    if (files.length === 0) return;

    if (editingDocument) {
      processFile(files[0]);
      return;
    }

    // Reject duplicates immediately — before the category dialog, R2 upload,
    // analysis and AI naming — so the advisor gets the answer right away
    // instead of waiting for the whole upload pipeline to finish.
    const existingKeys = new Set<string>();
    for (const d of [...documentsRef.current, ...reviewDocumentsRef.current]) {
      const name = (d.originalFileName || d.name || "").toLowerCase();
      existingKeys.add(fixedCategory ? `${name}::${d.category || ""}` : name);
    }
    const uniqueFiles: File[] = [];
    const skippedNames: string[] = [];
    for (const file of files) {
      const name = file.name.toLowerCase();
      const key = fixedCategory ? `${name}::${fixedCategory}` : name;
      if (existingKeys.has(key)) {
        skippedNames.push(file.name);
        continue;
      }
      existingKeys.add(key);
      uniqueFiles.push(file);
    }
    notifySkippedDuplicates(files.length, skippedNames);
    if (uniqueFiles.length === 0) return;

    if (uniqueFiles.length === 1) {
      // Route single file through the same flow as multi-file (category dialog + AI naming + review UI)
      if (!fixedCategory) {
        setBatchCategory("Retirement");
        setPendingBatchFiles(uniqueFiles);
        setBatchCategoryDialogOpen(true);
        return;
      }
      void addDocumentsFromFiles(uniqueFiles);
      return;
    }

    // Enforce batch limit
    if (uniqueFiles.length > MAX_BATCH_FILE_COUNT) {
      toast.error(
        `You can only upload up to ${MAX_BATCH_FILE_COUNT} documents at a time. You selected ${uniqueFiles.length}. Please upload ${MAX_BATCH_FILE_COUNT} or fewer.`,
      );
      return;
    }

    // Multiple files — show category dialog before processing
    if (!fixedCategory) {
      setBatchCategory("Retirement");
      setPendingBatchFiles(uniqueFiles);
      setBatchCategoryDialogOpen(true);
      return;
    }

    void addDocumentsFromFiles(uniqueFiles);
  };

  const handleFilesSelected = async (files: File[]) => {
    if (files.length === 0) return;
    // Prevent new file selections only while a file is actually uploading or
    // being analyzed. An open review list (documents already uploaded/staged)
    // must not block adding more: new files are processed and appended to it.
    if (isUploading || isAnalyzingNames) return;

    // If any .zip was dropped, extract its PDF/DOC/DOCX files and show a picker
    // (with thumbnails/icons) so the user chooses which ones to import.
    if (files.some((f) => isZipFile(f))) {
      const extracted: ExtractedFile[] = [];
      // Images in the same archive: this picker cannot take them, but showing
      // them read-only tells the advisor the .zip held more than documents.
      const otherKind: ExtractedFile[] = [];
      for (const f of files) {
        if (isZipFile(f)) {
          try {
            const contents = await extractZipContents(f);
            extracted.push(...contents.documents);
            otherKind.push(...contents.images);
          } catch (err) {
            toast.error(
              (err as Error).message || "Could not read that .zip file.",
            );
          }
        } else {
          extracted.push({
            file: f,
            fileName: f.name,
            width: 0,
            height: 0,
            size: f.size,
          });
        }
      }
      // Nothing readable at all (every archive already toasted its own error).
      if (extracted.length === 0 && otherKind.length === 0) return;
      // An archive holding ONLY images still opens the picker: it states that no
      // documents were found and lists the images read-only in its accordion, so
      // the advisor sees what actually arrived instead of a bare toast.
      setPendingZipOtherFiles(otherKind);
      setPendingZipFiles(extracted);
      setIsZipPickerOpen(true);
      return;
    }

    processSelectedFiles(files);
  };

  const handleZipFilesPicked = (chosen: ExtractedFile[]) => {
    setIsZipPickerOpen(false);
    setPendingZipFiles(null);
    revokeZipImagePreviews(pendingZipOtherFiles);
    setPendingZipOtherFiles([]);
    processSelectedFiles(chosen.map((c) => c.file));
  };

  const handleLibraryFilesPicked = (chosen: ExtractedFile[]) => {
    setIsLibraryPickerOpen(false);
    handleZipFilesPicked(chosen);
  };

  const handleAddDocument = async () => {
    // Prevent double-clicks / duplicate submissions
    if (isAddingRef.current) return;
    isAddingRef.current = true;

    try {
      if (!currentDocumentName.trim()) {
        toast.error("Document name is required");
        return;
      }

      // Validate character limits
      if (currentDocumentName.length > 60) {
        toast.error("Document name cannot exceed 60 characters");
        return;
      }

      if (currentDocumentDescription.length > 200) {
        toast.error("Description cannot exceed 200 characters");
        return;
      }

      // In edit mode, file can be existing (from URL) or new (from File)
      if (editingDocument) {
        if (!currentDocumentFile && !currentDocumentFileUrl) {
          toast.error("Please select a file");
          return;
        }

        // Validate character limits
        if (currentDocumentName.length > 60) {
          toast.error("Document name cannot exceed 60 characters");
          return;
        }

        if (currentDocumentDescription.length > 200) {
          toast.error("Description cannot exceed 200 characters");
          return;
        }

        try {
          let fileData = currentDocumentFileUrl || "";
          let fileSize = editingDocument.size;
          let originalFileName = editingDocument.originalFileName || "";
          let storageKeyPayload: string | undefined;

          // If new file is selected: try R2 when clientId set, else base64
          if (currentDocumentFile) {
            if (clientId) {
              try {
                const category = (currentDocumentCategory ||
                  fixedCategory ||
                  "Other Benefits") as string;
                const key = await uploadFileToR2({
                  file: currentDocumentFile,
                  purpose: "document",
                  clientId,
                  fileName: currentDocumentFile.name,
                  category: toCanonicalCategory(category),
                });
                if (key) {
                  fileData = "r2:stored";
                  storageKeyPayload = key;
                } else {
                  fileData = await fileToBase64(currentDocumentFile);
                }
              } catch {
                fileData = await fileToBase64(currentDocumentFile);
              }
            } else {
              fileData = await fileToBase64(currentDocumentFile);
            }
            fileSize = currentDocumentFile.size;
            originalFileName = currentDocumentFile.name;
          }

          // Truncate to limits if somehow exceeded
          const truncatedName = currentDocumentName.trim().substring(0, 60);
          const truncatedDescription = currentDocumentDescription
            .trim()
            .substring(0, 200);

          const updatedDocument: Document = {
            ...editingDocument,
            name: truncatedName,
            file: fileData,
            size: fileSize,
            shortDescription: truncatedDescription || undefined,
            originalFileName,
            expirationDate: currentDocumentExpirationDate
              ? new Date(currentDocumentExpirationDate).toISOString()
              : undefined,
            category: currentDocumentCategory,
            ...(storageKeyPayload && { storageKey: storageKeyPayload }),
          };

          if (onSaveEdit) {
            onSaveEdit(updatedDocument);
          }

          resetCurrentFormState();
        } catch (error) {
          console.error("Error processing file:", error);
          toast.error("Couldn’t process that file", {
            description: "Try uploading it again.",
          });
        }
      } else {
        // Add new document mode
        if (!currentDocumentFile) {
          toast.error("Please select a file");
          return;
        }

        const fileName = currentDocumentFile.name;
        setIsUploading(true);
        setUploadProgress({
          total: 1,
          completed: 0,
          currentFile: fileName,
          fileStatuses: [{ fileName, status: "uploading" as const }],
        });

        try {
          const base64ForAnalysis = await fileToBase64(currentDocumentFile);
          let filePayload: string = base64ForAnalysis;
          let storageKeyPayload: string | undefined;

          if (clientId) {
            try {
              const category = (currentDocumentCategory ||
                fixedCategory ||
                "Other Benefits") as string;
              const key = await uploadFileToR2({
                file: currentDocumentFile,
                purpose: "document",
                clientId,
                fileName: currentDocumentFile.name,
                category: toCanonicalCategory(category),
                onProgress: (loaded, total) => {
                  setUploadProgress((prev) =>
                    prev
                      ? {
                          ...prev,
                          currentFileBytes: { loaded, total },
                          currentFile: currentDocumentFile.name,
                        }
                      : null,
                  );
                },
              });
              if (key) {
                filePayload = "r2:stored";
                storageKeyPayload = key;
              }
            } catch {
              // keep filePayload as base64
            }
          }

          const tempDoc: Document = {
            id: `temp-${Date.now()}-${Math.random()}`,
            name: currentDocumentName.trim(),
            file: base64ForAnalysis,
            type: "other",
            size: currentDocumentFile.size,
            status: "success",
            shortDescription: currentDocumentDescription.trim() || undefined,
            originalFileName: currentDocumentFile.name,
          };

          const detectedLanguage = await guessLanguageFromDocument(tempDoc);

          const truncatedName = currentDocumentName.trim().substring(0, 60);
          const truncatedDescription = currentDocumentDescription
            .trim()
            .substring(0, 200);

          const newDocument: Document = {
            ...tempDoc,
            id: `doc-${Date.now()}-${Math.random()}`,
            name: truncatedName,
            file: filePayload,
            ...(storageKeyPayload && { storageKey: storageKeyPayload }),
            shortDescription: truncatedDescription || undefined,
            language: detectedLanguage, // Store detected language
            expirationDate: currentDocumentExpirationDate
              ? new Date(currentDocumentExpirationDate).toISOString()
              : undefined,
            category: currentDocumentCategory,
            categorySuggested: (currentDocumentFile as any)?._autoDetection
              ?.category,
            categoryConfidence: (currentDocumentFile as any)?._autoDetection
              ?.confidence,
          };

          // The hard cap, per benefit and language. Refused before the row is added so
          // the advisor keeps the form open and can change the category, and the file
          // just uploaded is removed from R2 rather than left orphaned.
          const capacity = documentCapacityFor(
            documentsRef.current,
            capacityBenefitOf(newDocument),
            normalizeDocumentLanguage(newDocument.language),
          );
          if (capacity.full) {
            toast.error(
              `${capacity.benefit} · ${documentLanguageLabel(capacity.language)} is at its limit`,
              {
                description: describeDocumentCapacityViolation({
                  benefit: capacity.benefit,
                  language: capacity.language,
                  used: capacity.used,
                  incoming: 1,
                  limit: capacity.limit,
                }),
              },
            );
            if (storageKeyPayload) {
              void deleteFromR2(storageKeyPayload).catch(() => {});
            }
            setUploadProgress({
              total: 1,
              completed: 1,
              currentFile: null,
              currentFileBytes: undefined,
              fileStatuses: [{ fileName, status: "error" }],
            });
            setTimeout(() => {
              setIsUploading(false);
              setUploadProgress(null);
            }, 400);
            return;
          }

          const sameFile = documents.some((d) => {
            const sameName =
              (d.originalFileName || d.name || "").toLowerCase() ===
              (
                newDocument.originalFileName ||
                newDocument.name ||
                ""
              ).toLowerCase();
            if (!sameName) return false;
            // When fixedCategory is set (e.g. create benefits for Group Health), only treat as duplicate if same category
            if (fixedCategory) return (d.category || "") === fixedCategory;
            return true;
          });
          if (!sameFile) {
            onDocumentsChange([...documents, newDocument]);
          } else {
            toast.info(
              "A document with this file name already exists in this category.",
            );
          }

          setUploadProgress({
            total: 1,
            completed: 1,
            currentFile: null,
            currentFileBytes: undefined,
            fileStatuses: [{ fileName, status: "ready" }],
          });
          resetCurrentFormState();
        } catch (error) {
          console.error("Error processing file:", error);
          setUploadProgress({
            total: 1,
            completed: 1,
            currentFile: null,
            currentFileBytes: undefined,
            fileStatuses: [{ fileName, status: "error" }],
          });
          toast.error("Couldn’t process that file", {
            description: "Try uploading it again.",
          });
        } finally {
          setTimeout(() => {
            setIsUploading(false);
            setUploadProgress(null);
          }, 400);
        }
      }
    } finally {
      isAddingRef.current = false;
    }
  };

  const handleDocumentRemove = (id: string) => {
    onDocumentsChange(documents.filter((doc) => doc.id !== id));
  };

  // Review UI handlers
  const handleReviewFieldUpdate = (
    docId: string,
    field: "name" | "shortDescription" | "expirationDate",
    value: string,
  ) => {
    setReviewDocuments((prev) =>
      prev.map((d) => (d.id === docId ? { ...d, [field]: value } : d)),
    );
  };

  const handleReviewCategoryUpdate = (
    docId: string,
    category: BenefitsCategory,
  ) => {
    setReviewDocuments((prev) =>
      prev.map((d) => (d.id === docId ? { ...d, category } : d)),
    );
  };

  const handleReviewRemoveOne = (docId: string) => {
    setReviewDocuments((prev) => prev.filter((d) => d.id !== docId));
    setUncategorizedReviewIds((prev) => {
      const next = new Set(prev);
      next.delete(docId);
      return next;
    });
  };

  const handleReviewConfirm = () => {
    // Prevent double-clicks / duplicate submissions (same pattern as handleAddDocument)
    if (isAddingRef.current) return;

    // The hard cap, refused before anything is committed. The API would refuse the
    // write as well; catching it here keeps the review list open so the advisor can
    // change a category or remove a row instead of losing the batch.
    if (reviewCapacityViolations.length > 0) {
      toast.error("Document limit reached", {
        description: describeDocumentCapacityViolation(
          reviewCapacityViolations[0],
        ),
      });
      return;
    }

    isAddingRef.current = true;

    try {
      const latestDocuments = documentsRef.current;
      const existingNames = new Set(
        latestDocuments.map((d) =>
          (d.originalFileName || d.name || "").toLowerCase(),
        ),
      );
      const unique = reviewDocuments.filter(
        (d) =>
          !existingNames.has(
            (d.originalFileName || d.name || "").toLowerCase(),
          ),
      );
      if (unique.length === 0) {
        toast.info(
          reviewDocuments.length === 1
            ? `"${
                reviewDocuments[0].originalFileName ||
                reviewDocuments[0].name ||
                "This file"
              }" is already in the documents list.`
            : `All ${reviewDocuments.length} files are already in the documents list.`,
        );
        setReviewDocuments([]);
        setIsReviewing(false);
        setConfirmedReview(false);
        setUncategorizedReviewIds(new Set());
        return;
      }
      if (unique.length < reviewDocuments.length) {
        toast.info(
          reviewDocuments.length === 1
            ? `"${
                reviewDocuments[0].originalFileName ||
                reviewDocuments[0].name ||
                "This file"
              }" is already in the documents list.`
            : `${
                reviewDocuments.length - unique.length
              } of ${reviewDocuments.length} files were skipped as duplicates.`,
        );
      }
      onDocumentsChange([...latestDocuments, ...unique]);
      // Auto-saving callers report the save lifecycle themselves once the
      // write completes; announcing "added" here would fire before the save
      // starts (and then be followed by "Saving…").
      if (!suppressReviewConfirmToast) {
        toast.success(`${unique.length} document(s) added`);
      }
      setReviewDocuments([]);
      setIsReviewing(false);
      setConfirmedReview(false);
      setUncategorizedReviewIds(new Set());
    } finally {
      isAddingRef.current = false;
    }
  };

  const handleReviewCancel = () => {
    setReviewDocuments([]);
    setIsReviewing(false);
    setConfirmedReview(false);
    setUncategorizedReviewIds(new Set());
  };

  const formatDateForInput = (isoDate?: string): string => {
    // Never surface a malformed value in the Review Date field — if it isn't a
    // real, parseable date, return an empty string so no stray characters show.
    if (!isValidDateValue(isoDate)) return "";
    try {
      const d = new Date(String(isoDate));
      if (Number.isNaN(d.getTime())) return "";
      // Normalize to a YYYY-MM-DD value (same UTC convention the flow stores).
      return d.toISOString().split("T")[0];
    } catch {
      return "";
    }
  };

  const handleButtonClick = () => {
    fileInputRef.current?.click();
  };

  return (
    <Card className="dark:bg-gray-800 dark:border-gray-700 pt-6">
      <CardContent className={compactDropzone ? "space-y-3 pt-0" : "space-y-4"}>
        {/* Drag & Drop Upload Area — always FIRST, before the upload progress,
            AI-naming and review sections, so the advisor can keep adding files
            even when documents are already uploaded. */}
        {!currentDocumentFile &&
          !currentDocumentFileUrl &&
          !editingDocument && (
            <div
              className={`relative border-2 border-dashed rounded-lg transition-colors ${
                compactDropzone ? "p-4 sm:p-5" : "p-6 sm:p-8 md:p-12"
              } ${
                isDragOver
                  ? "border-accent-blue bg-accent-blue/5"
                  : "border-gray-300 hover:border-accent-blue dark:border-gray-600 dark:hover:border-accent-blue"
              }`}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
            >
              <div className="text-center">
                <Upload
                  className={`mx-auto text-gray-400 dark:text-gray-500 ${
                    compactDropzone
                      ? "w-7 h-7 sm:w-8 sm:h-8 mb-2"
                      : "w-8 h-8 sm:w-10 sm:h-10 md:w-12 md:h-12 mb-3 sm:mb-4"
                  }`}
                />
                <p
                  className={
                    compactDropzone
                      ? "text-gray-700 font-medium mb-1.5 text-sm dark:text-gray-300"
                      : "text-gray-700 font-medium mb-2 text-sm sm:text-base dark:text-gray-300"
                  }
                >
                  Drag & Drop Files Here
                </p>
                <p
                  className={
                    compactDropzone
                      ? "text-gray-500 text-xs mb-2 dark:text-gray-400"
                      : "text-gray-500 text-xs sm:text-sm mb-3 sm:mb-4 dark:text-gray-400"
                  }
                >
                  or
                </p>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2 sm:gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleButtonClick}
                    className="border-accent-blue text-accent-blue hover:bg-accent-blue/10 w-full sm:w-auto"
                  >
                    Choose Files
                  </Button>
                  {hasLibrary && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setIsLibraryPickerOpen(true)}
                      className="border-neutral-300 bg-white text-foreground shadow-sm hover:border-accent-blue hover:bg-accent-blue/5 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:border-accent-blue dark:hover:bg-accent-blue/10 w-full sm:w-auto"
                    >
                      <Library className="w-4 h-4 mr-1.5" />
                      Choose from My Library
                    </Button>
                  )}
                  {secondaryAction && !editingDocument && (
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={secondaryAction.onClick}
                      disabled={secondaryAction.disabled}
                      className="text-accent-blue hover:text-accent-blue/80 w-full sm:w-auto"
                    >
                      {secondaryAction.label}
                    </Button>
                  )}
                </div>
                <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-2">
                  {pdfOnly ? "PDF" : "PDF or Word"} documents up to{" "}
                  {MAX_DOCUMENT_MB} MB each.
                </p>
                <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-1">
                  Tip: you can also drop a .zip folder of PDFs &mdash;
                  we&rsquo;ll extract them for you.
                </p>
              </div>

              <input
                ref={fileInputRef}
                id="document-file"
                type="file"
                className="hidden"
                accept={pdfOnly ? ".pdf,.zip" : ".pdf,.doc,.docx,.zip"}
                multiple
                onChange={handleFileSelect}
              />
            </div>
          )}

        {pdfOnly && failedBatchFiles.length > 0 && !isUploading && (
          <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 dark:border-red-800/40 dark:bg-red-900/10">
            <p className="text-sm text-destructive font-medium">
              {failedBatchFiles.length} file
              {failedBatchFiles.length === 1 ? "" : "s"} could not be uploaded
              or analyzed.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="border-destructive/50 text-destructive shrink-0 dark:border-red-800 dark:text-red-400"
              onClick={() => void addDocumentsFromFiles(failedBatchFiles)}
            >
              Retry failed
            </Button>
          </div>
        )}
        {/* Admin notice shown during upload/analyze/naming */}
        {(isUploading || isAnalyzingNames) && (
          <DismissibleAlert
            alertKey="new-client-admin-notice-upload"
            closeButtonClassName="text-amber-700 hover:bg-amber-200/70 dark:text-amber-300 dark:hover:bg-amber-900/50"
            className="border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
          >
            <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
            <AlertTitle className="text-sm font-semibold text-amber-800 dark:text-amber-300">
              Admin Notice
            </AlertTitle>
            <AlertDescription className="text-xs text-amber-700 dark:text-amber-300/90">
              Suggested names, categories, and review dates are for organization
              only. Please review before publishing.
            </AlertDescription>
          </DismissibleAlert>
        )}
        {/* Upload Loading Overlay - hidden when progress bar is shown (multi-file) */}
        <LoadingOverlay
          isLoading={isUploading && !uploadProgress}
          message="Uploading documents..."
          hideBackdrop={hideUploadBackdrop}
        />
        {/* Upload progress: bar + per-file status (multi-file only) */}
        {uploadProgress && uploadProgress.total > 0 && (
          <div
            ref={uploadStatusRef}
            className="min-w-0 rounded-lg border border-accent-blue/30 bg-accent-blue/5 p-4 space-y-3 scroll-mt-24 dark:border-accent-blue/20 dark:bg-accent-blue/10"
          >
            {/* The card is sometimes a narrow column (the portal's Editing
                Panel), so the file name is the part that gives way: it truncates
                and the Cancel button and the percentage keep their place INSIDE
                the card instead of being pushed out of it. */}
            <div className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 flex-1 items-center gap-2 text-sm font-medium text-accent-blue">
                {isAnalyzingNames && (
                  <span className="animate-spin inline-block h-4 w-4 shrink-0 rounded-full border-2 border-accent-blue border-t-transparent" />
                )}
                <span className="min-w-0 truncate">
                  {isAnalyzingNames ? "Naming" : "Uploading"}{" "}
                  {uploadProgress.completed} of {uploadProgress.total}
                  {uploadProgress.currentFile
                    ? ` — ${uploadProgress.currentFile}`
                    : ""}
                </span>
              </span>
              <div className="flex shrink-0 items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={isCancelling}
                  className="h-7 text-xs text-red-600 hover:text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:text-red-300 dark:hover:bg-red-900/20"
                  onClick={() => {
                    cancelUploadRef.current = true;
                    setIsCancelling(true);
                  }}
                >
                  {isCancelling ? "Cancelling..." : "Cancel"}
                </Button>
                <span className="text-sm tabular-nums text-muted-foreground">
                  {Math.round(
                    (uploadProgress.completed / uploadProgress.total) * 100,
                  )}
                  %
                </span>
              </div>
            </div>
            <Progress
              value={(uploadProgress.completed / uploadProgress.total) * 100}
              className="h-2"
            />
            {uploadProgress.currentFileBytes &&
              uploadProgress.currentFileBytes.total > 0 && (
                <div className="space-y-1 pt-1">
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>Current file transfer</span>
                    <span className="tabular-nums">
                      {Math.round(
                        (uploadProgress.currentFileBytes.loaded /
                          uploadProgress.currentFileBytes.total) *
                          100,
                      )}
                      %
                    </span>
                  </div>
                  <Progress
                    value={
                      (uploadProgress.currentFileBytes.loaded /
                        uploadProgress.currentFileBytes.total) *
                      100
                    }
                    className="h-1.5"
                  />
                </div>
              )}
            <ul className="min-w-0 space-y-1.5">
              {uploadProgress.fileStatuses.map((f, i) => (
                <li key={i} className="flex min-w-0 items-start gap-2 text-sm">
                  {(f.status === "ready" ||
                    (f.status as string) === "done") && (
                    <CheckCircle2 className="h-4 w-4 text-green-600 flex-shrink-0" />
                  )}
                  {f.status === "uploading" && (
                    <Loader2 className="h-4 w-4 text-accent-blue animate-spin flex-shrink-0" />
                  )}
                  {f.status === "analyzing" && (
                    <Loader2 className="h-4 w-4 text-violet-600 animate-spin flex-shrink-0" />
                  )}
                  {f.status === "error" && (
                    <AlertCircle className="h-4 w-4 text-destructive flex-shrink-0" />
                  )}
                  {f.status === "pending" && (
                    <Circle className="h-4 w-4 text-muted-foreground flex-shrink-0" />
                  )}
                  <span
                    className={
                      f.status === "error"
                        ? "min-w-0 flex-1 break-all text-destructive"
                        : "min-w-0 flex-1 break-all text-muted-foreground"
                    }
                  >
                    {f.fileName}
                    {f.status === "analyzing" && (
                      <span className="text-violet-600/80 ml-1.5 text-xs">
                        Analyzing
                      </span>
                    )}
                    {f.status === "ready" && (
                      <span className="text-green-700/80 ml-1.5 text-xs">
                        Ready
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {/* AI Naming in progress indicator — shown while Gemini processes names */}
        {isAnalyzingNames && !isUploading && !isReviewing && (
          <div className="flex min-w-0 items-center gap-4 rounded-lg border border-violet-300 bg-violet-50 p-5 dark:border-violet-700 dark:bg-violet-900/20">
            <div className="h-6 w-6 shrink-0 animate-spin rounded-full border-2 border-violet-500 border-t-transparent dark:border-violet-400 dark:border-t-transparent" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-violet-900 dark:text-violet-200">
                Generating document names with AI
              </p>
              <p className="text-xs text-violet-700/80 dark:text-violet-300/80 mt-0.5">
                Gemini is reading each document and suggesting a descriptive
                name...
              </p>
            </div>
          </div>
        )}

        {/* Batch Review UI — shown after upload processing before committing.
            Stays mounted while a follow-up upload runs so the rows already
            under review keep their inputs, edits and expanded state. */}
        {isReviewing && reviewDocuments.length > 0 && (
          <div
            ref={reviewSectionRef}
            className="min-w-0 rounded-lg border border-accent-blue/40 bg-accent-blue/5 p-4 space-y-4 scroll-mt-24 dark:border-accent-blue/30 dark:bg-accent-blue/10"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="min-w-0 text-sm font-semibold text-accent-blue">
                Review {reviewDocuments.length} file
                {reviewDocuments.length !== 1 ? "s" : ""} before adding
              </h4>
              <Badge className="bg-accent-blue/10 text-accent-blue border-transparent text-[10px] dark:bg-accent-blue/20 dark:text-accent-blue dark:bg-accent-blue-light">
                {batchCategory && String(batchCategory).includes(",")
                  ? "Multiple"
                  : batchCategory || "—"}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Adjust file names, descriptions, and review dates below. Click
              &ldquo;{describeReviewConfirmLabel(reviewDocuments.length)}&rdquo;
              when ready.
            </p>
            <Accordion
              type="multiple"
              defaultValue={[reviewDocuments[0]?.id].filter(Boolean)}
              className="space-y-3 max-h-[400px] overflow-y-auto pr-1"
            >
              {reviewDocuments.map((doc, idx) => (
                <AccordionItem
                  key={doc.id}
                  value={doc.id}
                  className="rounded-lg border bg-white dark:bg-gray-800 dark:border-gray-700 overflow-hidden"
                >
                  {/* File info header with prominent index badge — acts as accordion trigger */}
                  <AccordionTrigger className="flex items-center gap-3 px-4 py-3 bg-gray-50/80 border-b border-gray-100 hover:no-underline hover:bg-gray-100/80 dark:bg-gray-700/50 dark:border-gray-700 dark:hover:bg-gray-700/80 [&>svg]:text-gray-400 [&>svg]:dark:text-gray-500">
                    <span className="flex items-center justify-center w-7 h-7 rounded-full bg-accent-blue text-white text-xs font-bold shrink-0 shadow-sm dark:bg-accent-blue">
                      {idx + 1}
                    </span>
                    <div className="flex items-center gap-2 min-w-0 flex-1 text-left">
                      <FileText className="h-4 w-4 text-accent-blue flex-shrink-0" />
                      <span className="text-xs font-medium truncate dark:text-gray-200">
                        {doc.originalFileName || doc.name}
                      </span>
                    </div>
                    <div
                      className="flex items-center gap-2 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {(doc as any).language === "ES" ? (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-400">
                          ES
                        </span>
                      ) : (doc as any).language === "EN" ? (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-400">
                          EN
                        </span>
                      ) : (doc as any).language ? (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300">
                          {(doc as any).language}
                        </span>
                      ) : null}
                      {doc.size && (
                        <span className="text-[10px] text-gray-400 dark:text-gray-500">
                          {Math.round(doc.size / 1024)} KB
                        </span>
                      )}
                      <span
                        role="button"
                        tabIndex={0}
                        className="inline-flex items-center justify-center h-6 w-6 rounded-md text-gray-400 hover:text-red-500 hover:bg-red-50 cursor-pointer dark:text-gray-500 dark:hover:text-red-400 dark:hover:bg-red-900/20"
                        onClick={() => handleReviewRemoveOne(doc.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            handleReviewRemoveOne(doc.id);
                          }
                        }}
                      >
                        <X className="h-3.5 w-3.5" />
                      </span>
                    </div>
                  </AccordionTrigger>

                  {/* Editable fields — shown when expanded */}
                  <AccordionContent className="px-4 pb-4 pt-3 space-y-3">
                    <div className="space-y-1">
                      <Label className="text-[11px] font-medium text-gray-500 dark:text-gray-400">
                        Document Name
                      </Label>
                      <Input
                        value={doc.name}
                        onChange={(e) =>
                          handleReviewFieldUpdate(
                            doc.id,
                            "name",
                            e.target.value,
                          )
                        }
                        maxLength={DOCUMENT_NAME_MAX_LENGTH}
                        className="h-8 text-xs dark:bg-gray-700 dark:text-gray-300 dark:border-gray-600"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] font-medium text-gray-500 dark:text-gray-400">
                        Description{" "}
                        <span className="text-gray-400 font-normal">
                          (optional)
                        </span>
                      </Label>
                      <Textarea
                        value={doc.shortDescription || ""}
                        onChange={(e) =>
                          handleReviewFieldUpdate(
                            doc.id,
                            "shortDescription",
                            e.target.value,
                          )
                        }
                        maxLength={200}
                        rows={2}
                        className="text-xs dark:bg-gray-700 dark:text-gray-300 dark:border-gray-600 resize-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] font-medium text-gray-500 dark:text-gray-400">
                        Review Date{" "}
                        <span className="text-gray-400 font-normal">
                          (optional)
                        </span>
                      </Label>
                      <Input
                        type="date"
                        value={formatDateForInput(doc.expirationDate)}
                        onChange={(e) =>
                          handleReviewFieldUpdate(
                            doc.id,
                            "expirationDate",
                            e.target.value
                              ? new Date(e.target.value).toISOString()
                              : "",
                          )
                        }
                        className="h-8 text-xs dark:bg-gray-700 dark:text-gray-300 dark:border-gray-600"
                      />
                    </div>
                    {/* Category selector — shown for docs that were originally uncategorized */}
                    {uncategorizedReviewIds.has(doc.id) && (
                      <div className="space-y-1">
                        <Label className="text-[11px] font-medium text-gray-500 dark:text-gray-400">
                          Category <span className="text-red-500">*</span>
                        </Label>
                        <Select
                          value={doc.category || undefined}
                          onValueChange={(val: BenefitsCategory) =>
                            handleReviewCategoryUpdate(doc.id, val)
                          }
                        >
                          <SelectTrigger className="h-8 text-xs bg-white border-gray-200 dark:bg-gray-700 dark:border-gray-600 dark:text-gray-300">
                            <SelectValue placeholder="Select a category" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="Retirement">
                              Retirement
                            </SelectItem>
                            <SelectItem value="Group Health">
                              Group Health
                            </SelectItem>
                            <SelectItem value="Group Life">
                              Group Life
                            </SelectItem>
                            <SelectItem value="Multiple">Multiple</SelectItem>
                            <SelectItem value="Other Benefits">
                              Other
                            </SelectItem>
                          </SelectContent>
                        </Select>
                        {!doc.category && (
                          <p className="text-[10px] text-amber-600 dark:text-amber-400">
                            Please assign a category before adding.
                          </p>
                        )}
                      </div>
                    )}
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
            {reviewCapacityViolations.length > 0 && (
              <div
                role="alert"
                data-testid="review-capacity-warning"
                className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-2.5 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
                <div className="space-y-1">
                  {reviewCapacityViolations.map((violation) => (
                    <p key={`${violation.benefit}-${violation.language}`}>
                      {describeDocumentCapacityViolation(violation)}
                    </p>
                  ))}
                </div>
              </div>
            )}
            <label className="flex items-start gap-3 pt-3 pb-1 cursor-pointer">
              <Checkbox
                checked={confirmedReview}
                onCheckedChange={(checked: boolean | "indeterminate") =>
                  setConfirmedReview(checked === true)
                }
                className="mt-0.5"
              />
              <span className="text-xs text-muted-foreground leading-relaxed select-none">
                I confirm these documents are accurate, authorized for use, and
                ready to publish to this Benefits Hub.
              </span>
            </label>
            <div className="flex flex-col sm:flex-row gap-2 pt-2">
              <Button
                type="button"
                onClick={handleReviewConfirm}
                disabled={
                  isAddingRef.current ||
                  isUploading ||
                  !confirmedReview ||
                  reviewCapacityViolations.length > 0 ||
                  reviewDocuments.some(
                    (d) => !d.category?.trim() && !fixedCategory,
                  )
                }
                className="flex-1"
              >
                {describeReviewConfirmLabel(reviewDocuments.length)}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleReviewCancel}
                className="flex-1 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600"
              >
                Cancel
              </Button>
            </div>
          </div>
        )}

        {/* Document Form - shown after file is selected or when editing */}
        {(currentDocumentFile || currentDocumentFileUrl || editingDocument) && (
          <div className="space-y-4 p-3 sm:p-4 border rounded-lg dark:border-gray-600">
            {/* File Info */}
            <div className="space-y-3">
              <div className="flex items-center justify-between p-2 sm:p-3 bg-gray-50 rounded-lg gap-2 dark:bg-gray-700">
                <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
                  <FileText className="w-4 h-4 sm:w-5 sm:h-5 text-accent-blue flex-shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs sm:text-sm font-medium truncate dark:text-gray-300">
                      {currentDocumentFile
                        ? currentDocumentFile.name
                        : editingDocument?.originalFileName ||
                          editingDocument?.name ||
                          "Current file"}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      {currentDocumentFile
                        ? `${Math.round(currentDocumentFile.size / 1024)} KB`
                        : editingDocument
                        ? `${Math.round(editingDocument.size / 1024)} KB`
                        : ""}
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    resetCurrentFormState();
                    if (onCancelEdit && editingDocument) {
                      onCancelEdit();
                    }
                  }}
                  className="flex-shrink-0"
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>

              {/* Replace file option when editing */}
              {editingDocument && !currentDocumentFile && (
                <div
                  className={`relative border-2 border-dashed rounded-lg p-4 sm:p-6 transition-colors ${
                    isDragOver
                      ? "border-accent-blue bg-accent-blue/5"
                      : "border-gray-300 hover:border-accent-blue dark:border-gray-600 dark:hover:border-accent-blue"
                  }`}
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                >
                  <div className="text-center">
                    <Upload className="mx-auto w-6 h-6 sm:w-8 sm:h-8 text-gray-400 mb-2 dark:text-gray-500" />
                    <p className="text-gray-700 text-xs sm:text-sm font-medium mb-2 dark:text-gray-300">
                      Replace file (optional)
                    </p>
                    <p className="text-gray-500 text-xs mb-3 dark:text-gray-400">
                      Drag & drop or click to upload a new file
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleButtonClick}
                      className="border-accent-blue text-accent-blue hover:bg-accent-blue/10 w-full sm:w-auto"
                    >
                      Choose New File
                    </Button>
                  </div>
                </div>
              )}
            </div>

            {/* Category - hidden when fixed to the current benefit (Create Benefits flow),
                because the category is already determined by which benefit is being configured. */}
            {!fixedCategory && (
              <div className="space-y-2">
                <Label className="flex items-center justify-between dark:text-gray-300">
                  <span>Category</span>
                  {isAutoCategorized && (
                    <Badge className="bg-accent-blue/10 text-accent-blue hover:bg-accent-blue/10 border-none px-2 py-0 h-5 text-[11px] font-bold">
                      Auto-categorized
                    </Badge>
                  )}
                </Label>
                <Select
                  value={currentDocumentCategory}
                  onValueChange={(val: any) => setCurrentDocumentCategory(val)}
                >
                  <SelectTrigger className="w-full bg-white border-gray-200 h-9 dark:bg-gray-700 dark:border-gray-600 dark:text-gray-300">
                    <SelectValue placeholder="Select Category" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Retirement">
                      {getDocumentCategoryDisplayLabel("Retirement")}
                    </SelectItem>
                    <SelectItem value="Group Health">
                      {getDocumentCategoryDisplayLabel("Group Health")}
                    </SelectItem>
                    <SelectItem value="Group Life">
                      {getDocumentCategoryDisplayLabel("Group Life")}
                    </SelectItem>
                    <SelectItem value="Multiple">
                      {getDocumentCategoryDisplayLabel("Multiple")}
                    </SelectItem>
                    <SelectItem value="Other Benefits">
                      {getDocumentCategoryDisplayLabel("Other Benefits")}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* Document Name */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="document-name" className="dark:text-gray-300">
                  Document Name <span className="text-red-500">*</span>
                </Label>
                <span
                  className={`text-xs ${
                    currentDocumentName.length > DOCUMENT_NAME_MAX_LENGTH
                      ? "text-red-500"
                      : currentDocumentName.length >
                        DOCUMENT_NAME_MAX_LENGTH - 10
                      ? "text-amber-500"
                      : "text-gray-500 dark:text-gray-400"
                  }`}
                >
                  {currentDocumentName.length}/{DOCUMENT_NAME_MAX_LENGTH}
                </span>
              </div>
              <Input
                id="document-name"
                value={currentDocumentName}
                onChange={(e) => {
                  if (e.target.value.length <= DOCUMENT_NAME_MAX_LENGTH) {
                    setCurrentDocumentName(e.target.value);
                  }
                }}
                placeholder="Document name will be pre-filled from PDF"
                required
                maxLength={DOCUMENT_NAME_MAX_LENGTH}
                className={`dark:bg-gray-700 dark:text-gray-300 dark:border-gray-600 ${
                  currentDocumentName.length > DOCUMENT_NAME_MAX_LENGTH
                    ? "border-red-500 focus:border-red-500"
                    : ""
                }`}
              />
            </div>

            {/* Short Description */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label
                  htmlFor="document-description"
                  className="dark:text-gray-300"
                >
                  Short Description{" "}
                  <span className="text-gray-400 dark:text-gray-500">
                    (optional)
                  </span>
                </Label>
                <span
                  className={`text-xs ${
                    currentDocumentDescription.length > 200
                      ? "text-red-500"
                      : currentDocumentDescription.length > 180
                      ? "text-amber-500"
                      : "text-gray-500 dark:text-gray-400"
                  }`}
                >
                  {currentDocumentDescription.length}/200
                </span>
              </div>
              <Textarea
                id="document-description"
                value={currentDocumentDescription}
                onChange={(e) => {
                  if (e.target.value.length <= 200) {
                    setCurrentDocumentDescription(e.target.value);
                  }
                }}
                placeholder="Add a brief description to help employees understand this document (optional)"
                rows={3}
                maxLength={200}
                className={`dark:bg-gray-700 dark:text-gray-300 dark:border-gray-600 ${
                  currentDocumentDescription.length > 200
                    ? "border-red-500 focus:border-red-500"
                    : ""
                }`}
              />
            </div>

            {/* Review Date */}
            <div className="space-y-2">
              <Label
                htmlFor="document-expiration-date"
                className="dark:text-gray-300"
              >
                Review Date{" "}
                <span className="text-gray-400 dark:text-gray-500">
                  (optional)
                </span>
              </Label>
              <Input
                id="document-expiration-date"
                type="date"
                value={currentDocumentExpirationDate}
                onChange={(e) =>
                  setCurrentDocumentExpirationDate(e.target.value)
                }
                min={new Date().toISOString().split("T")[0]}
                className="dark:bg-gray-700 dark:text-gray-300 dark:border-gray-600"
              />
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Set a review date to receive notifications when this document is
                due for review
              </p>
            </div>

            {/* Add/Save Document Button */}
            <div className="flex flex-col sm:flex-row gap-2">
              <Button
                type="button"
                onClick={handleAddDocument}
                className="flex-1 w-full sm:w-auto"
                disabled={
                  isAddingRef.current ||
                  !currentDocumentName.trim() ||
                  currentDocumentName.length > 60 ||
                  currentDocumentDescription.length > 200
                }
              >
                {editingDocument ? (
                  <>
                    <Save className="w-4 h-4 mr-2" />
                    <span className="hidden sm:inline">Save Changes</span>
                    <span className="sm:hidden">Save</span>
                  </>
                ) : (
                  <>
                    <span className="hidden sm:inline">Add Document</span>
                    <span className="sm:hidden">Add Document</span>
                  </>
                )}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  resetCurrentFormState();
                  if (onCancelEdit && editingDocument) {
                    onCancelEdit();
                  }
                }}
                className="w-full sm:w-auto dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600"
              >
                Cancel
              </Button>
            </div>
          </div>
        )}
      </CardContent>

      {/* Batch category selection dialog — shown when multiple files are dropped */}
      <AlertDialog
        open={batchCategoryDialogOpen}
        onOpenChange={(open) => {
          if (!open) {
            setBatchCategoryDialogOpen(false);
            setPendingBatchFiles([]);
          }
        }}
      >
        <AlertDialogContent className="dark:bg-gray-800 dark:border-gray-700 max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="dark:text-gray-100">
              Assign a category
            </AlertDialogTitle>
            <AlertDialogDescription className="dark:text-gray-400">
              <span className="block mb-3">
                You&rsquo;re uploading{" "}
                <span className="font-semibold text-foreground">file(s)</span>.
                Which category should be assigned to this group of documents?
              </span>
              <span className="block text-muted-foreground text-xs">
                You can change individual categories later in the review list.
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="py-4 space-y-3">
            <Label
              htmlFor="batch-category"
              className="text-sm font-medium block dark:text-gray-300"
            >
              Category
            </Label>

            <Select
              value={batchCategory}
              onValueChange={(v: any) => {
                setBatchCategory(v);
                if (v === "Multiple") {
                  setBatchMultipleCategories(["Retirement"]);
                }
              }}
            >
              <SelectTrigger
                id="batch-category"
                className="w-full dark:bg-gray-700 dark:border-gray-600 dark:text-gray-300"
              >
                <SelectValue placeholder="Select Category" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Retirement">Retirement</SelectItem>
                <SelectItem value="Group Health">Group Health</SelectItem>
                <SelectItem value="Group Life">Group Life</SelectItem>
                <SelectItem value="Multiple">Multiple</SelectItem>
                <SelectItem value="Other Benefits">Other</SelectItem>
              </SelectContent>
            </Select>

            {batchCategory === "Multiple" && (
              <div className="mt-3 rounded-md border border-blue-200 bg-blue-50 p-3 dark:border-blue-800 dark:bg-blue-950/30">
                <p className="text-xs text-blue-700 dark:text-blue-300">
                  You&rsquo;ll assign a category to each file individually in
                  the review step after upload and AI naming are complete.
                </p>
              </div>
            )}
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel
              className="dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600"
              onClick={() => {
                setBatchCategoryDialogOpen(false);
                setPendingBatchFiles([]);
              }}
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setBatchCategoryDialogOpen(false);
                const isMultiple = batchCategory === "Multiple";
                // When "Multiple" is selected, don't pass a groupCategory and
                // set forceNoCategory=true so every file stays uncategorized
                // for per-file assignment in the review step.
                const effectiveCategory = isMultiple
                  ? undefined
                  : batchCategory;
                void addDocumentsFromFiles(
                  pendingBatchFiles,
                  effectiveCategory as BenefitsCategory | undefined,
                  isMultiple, // forceNoCategory
                );
                setPendingBatchFiles([]);
              }}
            >
              Start uploading {pendingBatchFiles.length} file
              {pendingBatchFiles.length !== 1 ? "s" : ""}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ZIP file picker — shown when a dropped .zip contains documents, with
          the saved library offered alongside for a previously used archive. */}
      <ZipFilePickerModal
        open={isZipPickerOpen}
        files={pendingZipFiles ?? []}
        libraryKind="document"
        otherKindFiles={pendingZipOtherFiles}
        multiple
        title="Choose documents from the .zip"
        description="That .zip folder contains these files. Select the ones you'd like to upload."
        onSelect={handleZipFilesPicked}
        onClose={() => {
          setIsZipPickerOpen(false);
          setPendingZipFiles(null);
          revokeZipImagePreviews(pendingZipOtherFiles);
          setPendingZipOtherFiles([]);
        }}
      />

      {/* Saved-library picker — opened directly, with no .zip in hand. */}
      <ZipFilePickerModal
        open={isLibraryPickerOpen}
        files={[]}
        libraryKind="document"
        multiple
        title="Choose documents from your library"
        description="Documents you kept from a previous .zip folder. Select the ones you'd like to upload."
        onSelect={handleLibraryFilesPicked}
        onClose={() => setIsLibraryPickerOpen(false)}
      />
    </Card>
  );
}
