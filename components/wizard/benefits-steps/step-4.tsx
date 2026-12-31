"use client";

import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useBenefitsWizardStore } from "@/lib/benefits-wizard-store";
import { Document, BenefitsCategory } from "@/types/new-client-wizard";
import { ComplianceDocumentsUpload } from "@/components/pages/documents/components/compliance-documents-upload";
import { convertToDocumentFormat, detectDocumentType } from "@/lib/compliance-document-utils";
import { resolvePersistedDocumentCategory } from "@/lib/document-category";
import { normalizePortalDocumentLanguage } from "@/lib/portal-document-language";
import { persistNewDocumentsToApi } from "@/lib/benefits-document-persist";
import { fetchPlanDocumentsForClient } from "@/lib/fetch-plan-documents-client";
import { toast } from "sonner";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { TabCount } from "@/components/ui/tab-count";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { DismissibleAlert } from "@/components/ui/dismissible-alert";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Check, ChevronRight } from "lucide-react";
import { DocumentListTab } from "@/components/pages/documents/tabs/document-list-tab";
import { DocumentCapacityStrip } from "@/components/pages/documents/components/document-capacity-strip";
import { documentCapacityBenefits } from "@/lib/documents/document-capacity";
import { customBenefitTitleFromHubs } from "@/lib/benefit-custom-name";
import { BenefitDocumentSection, RetirementDocumentItem } from "@/components/pages/client-portal/sections/benefit-document-section";
import { deleteFromR2 } from "@/lib/upload-to-r2";
import type {
    Document as DocumentsModuleDocument,
    SortColumn,
    SortDirection,
} from "@/components/pages/documents/types";

/**
 * True when the id references a persisted Prisma/MongoDB Document row
 * (24-char hex ObjectId) rather than an in-session temporary id.
 */
const isPersistedDocumentId = (id: string): boolean =>
    /^[0-9a-fA-F]{24}$/.test(String(id)) &&
    !/^(doc-|plan-doc-|optional-doc-|temp-)/.test(String(id));

export function BenefitsStep4() {
    const { stepData, saveStepData } = useBenefitsWizardStore();
    const step1Data = stepData.step1;
    const planId = step1Data?.planId;

    // Use local state effectively synced with store
    const [documents, setDocuments] = useState<Document[]>(stepData.step4?.documents || []);
    const [isLoading, setIsLoading] = useState(false);

    // Pending document deletion (awaiting confirmation dialog)
    const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
    const [isDeleting, setIsDeleting] = useState(false);

    // Document currently being edited inline in the Preview accordion
    const [editingDocId, setEditingDocId] = useState<string | null>(null);

    // Tabs state
    const [activeTab, setActiveTab] = useState("upload");
    const [sortColumn, setSortColumn] = useState<SortColumn>("uploadedAt");
    const [sortDirection, setSortDirection] = useState<SortDirection>("desc");
    const [previewLanguage, setPreviewLanguage] = useState<"EN" | "ES">("EN");
    const [selectedLanguage, setSelectedLanguage] = useState<"EN" | "ES">("EN");

    // Colors from plan — matches portal page pattern (brandColor top-level → brandColors nested)
    const primaryColor = step1Data?.selectedPlan?.brandColor
        || step1Data?.selectedPlan?.brandColors?.primary
        || "#002B5B";
    const secondaryColor = step1Data?.selectedPlan?.secondaryColor
        || step1Data?.selectedPlan?.brandColors?.secondary
        || "#E6C47A";
    const companyName = step1Data?.selectedPlan?.name || "Plan";

    const isInitialized = useRef(false);
    const previousPlanIdRef = useRef<string | undefined>(undefined);

    // Changing plans must re-run the document load; otherwise a prior plan’s init bit blocks fetch.
    useEffect(() => {
        if (previousPlanIdRef.current !== planId) {
            isInitialized.current = false;
            previousPlanIdRef.current = planId;
        }
    }, [planId]);

    // Initial load from API for existing plan documents.
    // ALWAYS re-fetch on mount (per plan) so documents uploaded from other
    // screens (e.g. the Documents page) are reflected here, instead of trusting
    // stale persisted step4 state. Any store docs that were added in this
    // session but not yet persisted (temp IDs) are merged back in so in-wizard
    // uploads are never dropped.
    useEffect(() => {
        const loadPlanDocuments = async () => {
            if (isInitialized.current || !planId) return;

            setIsLoading(true);
            try {
                const rows = await fetchPlanDocumentsForClient(planId);
                const convertedDocs = await Promise.all(
                    (rows as any[]).map((doc: any, index: number) =>
                        convertToDocumentFormat(
                            {
                                ...doc,
                                name: doc.title,
                                fileUrl: doc.fileUrl,
                                storageKey: doc.storageKey,
                            },
                            index,
                        ),
                    ),
                );

                const storeDocs = (stepData.step4?.documents || []) as any[];
                const apiIds = new Set(convertedDocs.map((d) => String(d.id)));
                const isTempId = (id: unknown) => {
                    const s = String(id ?? "");
                    return (
                        s.startsWith("temp-") ||
                        s.startsWith("doc-") ||
                        s.startsWith("plan-doc-") ||
                        s.startsWith("optional-doc-")
                    );
                };
                // Preserve only unpersisted in-session docs (temp IDs) — real-ID
                // rows missing from the API belong to another plan or were deleted.
                const unpersisted = storeDocs.filter(
                    (d) => isTempId((d as any).id) && !apiIds.has(String((d as any).id)),
                );
                const merged = [...convertedDocs, ...unpersisted];

                setDocuments(merged);
                saveStepData(4, { documents: merged });
            } catch (error) {
                console.error("Error loading documents:", error);
                toast.error("Couldn’t load existing documents", {
                    description:
                        "Check your connection, then reopen this step to try again.",
                });
            } finally {
                setIsLoading(false);
                isInitialized.current = true;
            }
        };

        loadPlanDocuments();
    }, [planId, saveStepData, stepData.step4?.documents]);

    // Save to store only when documents change significantly
    useEffect(() => {
        if (!isInitialized.current) return;

        // Simple equality check to avoid infinite loops
        const currentStoreDocs = stepData.step4?.documents || [];
        const serializedCurrent = JSON.stringify(currentStoreDocs);
        const serializedNext = JSON.stringify(documents);
        if (serializedCurrent !== serializedNext) {
            // Deduplicate by ID before saving
            const seen = new Set<string>();
            const deduped = documents.filter((d) => {
                const key = d.id || d.name || d.file || "";
                if (seen.has(key)) return false;
                seen.add(key);
                return true;
            });
            saveStepData(4, { documents: deduped });
        }
    }, [documents, saveStepData, stepData.step4?.documents]);


    // Helper: Available languages
    const availableLanguages = useMemo<("EN" | "ES")[]>(() => {
        const languages = new Set<"EN" | "ES">();
        documents.forEach((doc) => {
            languages.add(normalizePortalDocumentLanguage(doc.language, "EN"));
        });
        return Array.from(languages).sort((a, b) => {
            if (a === "EN" && b === "ES") return -1;
            if (a === "ES" && b === "EN") return 1;
            return 0;
        });
    }, [documents]);

    // Sync preview language
    useEffect(() => {
        if (availableLanguages.length > 0 && !availableLanguages.includes(previewLanguage)) {
            setPreviewLanguage(availableLanguages[0]);
        }
    }, [availableLanguages, previewLanguage]);

    /**
     * The plan's document cap, on the same terms as the Documents page.
     *
     * Counts EVERY plan document, not just this benefit's: the cap is per plan ×
     * benefit × language, and the strip has to be able to say "Group Health is full"
     * while the advisor is uploading Retirement files. The last row wears the Custom
     * benefit's own name when the plan has one, read from the plan's hub rows — the
     * same name the Documents page gets from the API.
     */
    const capacityBenefits = useMemo(
        () =>
            documentCapacityBenefits(
                customBenefitTitleFromHubs(
                    (step1Data?.selectedPlan as any)?.employeePortalPreview?.benefits,
                ),
            ),
        [step1Data?.selectedPlan],
    );

    // When creating a benefit for a specific category, only show documents for that category
    const benefitCategory = step1Data?.benefitCategory;
    const documentsForCategory = useMemo(() => {
        if (!benefitCategory) return documents;
        return documents.filter((doc) => {
            const a = resolvePersistedDocumentCategory(
                "Document",
                doc.category,
                (doc as { storageKey?: string }).storageKey,
            );
            const b = resolvePersistedDocumentCategory("Document", benefitCategory);
            return a === b;
        });
    }, [documents, benefitCategory]);

    // Format for Preview Tab
    const previewDocs = useMemo<RetirementDocumentItem[]>(() => {
        return documentsForCategory
            .filter(
                (doc) =>
                    normalizePortalDocumentLanguage(doc.language, "EN") ===
                    previewLanguage,
            )
            .map(doc => ({
                id: doc.id,
                title: doc.name,
                description: doc.shortDescription || doc.name,
                href: doc.file,
                language: normalizePortalDocumentLanguage(doc.language, "EN"),
                category: doc.category,
                categorySuggested: doc.categorySuggested,
                categoryConfidence: doc.categoryConfidence,
                meta: {
                    id: doc.id,
                    type: "Document",
                    uploadedAt: new Date().toISOString() // In a real app use doc.uploadedAt if available
                },
                onDelete: () => handleDelete(doc.id, doc.name),
                onDownload: () => handleDownload(doc),
            }));
    }, [documentsForCategory, previewLanguage]);

    // Format for List Tab
    const listDocs = useMemo<DocumentsModuleDocument[]>(() => {
        return documentsForCategory.map(doc => ({
            id: doc.id,
            title: doc.name,
            fileName: doc.originalFileName || doc.name,
            type: "Document",
            // The real upload date when the row carries one — the list shows (and
            // sorts by) it, the same as the Branding → Documents list.
            uploadedAt: (doc as any).uploadedAt || new Date().toISOString(),
            client: {
                id: planId || "current",
                companyName: companyName
            },
            category: doc.category,
            categorySuggested: doc.categorySuggested,
            categoryConfidence: doc.categoryConfidence,
            expirationDate: doc.expirationDate,
            language: (doc as any).language === "ES" ? "ES" : "EN",
        }));
    }, [documentsForCategory, planId, companyName]);

    // Sorted List Docs
    const sortedListDocs = useMemo(() => {
        return [...listDocs].sort((a, b) => {
            let aValue: any = a[sortColumn];
            let bValue: any = b[sortColumn];

            if (sortColumn === "uploadedAt") {
                aValue = new Date(aValue).getTime();
                bValue = new Date(bValue).getTime();
            } else {
                aValue = String(aValue).toLowerCase();
                bValue = String(bValue).toLowerCase();
            }

            if (sortDirection === "asc") return aValue > bValue ? 1 : -1;
            return aValue < bValue ? 1 : -1;
        });
    }, [listDocs, sortColumn, sortDirection]);

    // Handlers
    // Opening the delete "request" shows the confirmation dialog. The actual
    // deletion (see confirmDelete) also removes the persisted backend record so
    // the document does not reappear when Step 4 is re-fetched on remount.
    const handleDelete = (id: string, name: string) => {
        setDeleteTarget({ id, name });
    };

    // Perform the deletion after the user confirms:
    // 1. Persisted DB documents are deleted via DELETE /api/documents/:id and
    //    their R2 object is cleaned up.
    // 2. R2-only uploads (temp ids) just have their R2 object removed.
    // 3. Local state/store are updated so the card disappears immediately and
    //    stays deleted on the next Step 4 fetch.
    const confirmDelete = async () => {
        if (!deleteTarget) return;
        const { id, name } = deleteTarget;
        const doc = documents.find(d => d.id === id);
        const isDbDoc = doc ? isPersistedDocumentId(doc.id) : false;

        setIsDeleting(true);
        try {
            if (isDbDoc && doc) {
                const res = await fetch(`/api/documents/${doc.id}`, {
                    method: "DELETE",
                });
                if (!res.ok && res.status !== 404) {
                    console.error("Failed to delete document:", res.status);
                    toast.error(`Couldn’t delete "${name}"`, {
                        description:
                            "The document is still on this benefit. Check your connection, then try again.",
                    });
                    return;
                }
                // DB row removed (or already gone) — clean up the stored file.
                if (doc.storageKey) {
                    await deleteFromR2(doc.storageKey).catch(() => undefined);
                }
            } else if (doc?.storageKey) {
                // Uploaded to R2 but not yet persisted to the DB (temp id).
                await deleteFromR2(doc.storageKey).catch(() => undefined);
            }

            setDocuments(prev => prev.filter(d => d.id !== id));
            toast.success(`"${name}" deleted`);

            if (planId) {
                window.dispatchEvent(
                    new CustomEvent("plan-documents-persisted", {
                        detail: { clientId: planId },
                    }),
                );
            }
        } catch (error) {
            console.error("Error deleting document:", error);
            toast.error(`Couldn’t delete "${name}"`, {
                description:
                    "The document is still on this benefit. Check your connection, then try again.",
            });
        } finally {
            setIsDeleting(false);
            setDeleteTarget(null);
        }
    };

    const handleDownload = async (doc: Document) => {
        if (!doc.file) return;

        try {
            const link = document.createElement("a");
            link.href = doc.file;
            link.download = doc.originalFileName || doc.name;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
        } catch (e) {
            toast.error("Couldn’t download the document", {
                description:
                    "The document link may have expired. Refresh this step and try again.",
            });
        }
    };

    const handleSort = (col: SortColumn) => {
        if (sortColumn === col) {
            setSortDirection(prev => prev === "asc" ? "desc" : "asc");
        } else {
            setSortColumn(col);
            setSortDirection("asc");
        }
    };

    // The list's Preview / Edit actions open that document's inline editor on
    // the Preview tab — the same hand-off Branding → Documents → List makes.
    const openDocInPreview = (docId: string) => {
        const doc = documents.find((d) => d.id === docId);
        if (doc) {
            // The Preview tab only draws the language it is showing, so land on
            // the clicked document's own language before opening its editor.
            setPreviewLanguage(
                normalizePortalDocumentLanguage(doc.language, "EN"),
            );
        }
        setEditingDocId(docId);
        setActiveTab("preview");
    };

    const handleSaveEdit = async (
        docId: string,
        title: string,
        description: string,
        file?: File,
        category?: BenefitsCategory
    ) => {
        const target = documents.find(d => d.id === docId);

        setDocuments(prev => {
            const updated = prev.map(doc =>
                doc.id === docId ? {
                    ...doc,
                    name: title,
                    shortDescription: description,
                    ...(category !== undefined && { category })
                } : doc
            );
            return updated;
        });

        // Persist edits to DB-backed documents so they survive a Step 4 re-fetch.
        if (target && isPersistedDocumentId(target.id)) {
            try {
                const res = await fetch(`/api/documents/${target.id}`, {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        title,
                        shortDescription: description || null,
                        ...(category !== undefined && { category }),
                    }),
                });
                if (!res.ok) {
                    console.error("Failed to persist document edit:", res.status);
                }
            } catch (error) {
                console.error("Error persisting document edit:", error);
            }
        }

        setEditingDocId(null);
        toast.success("Document updated");
    };

    // Apply a drag/drop reorder from the Preview accordion back into the full
    // document list. Only the currently-visible docs (current category + language)
    // are dragged, so permute them in-place among their existing positions and leave
    // every other document untouched.
    const handlePreviewReorder = useCallback(
        (ordered: RetirementDocumentItem[]) => {
            setDocuments(prev => {
                const ids = ordered.map(d => String(d.id));
                const idSet = new Set(ids);
                const slots: number[] = [];
                prev.forEach((doc, i) => {
                    if (idSet.has(String(doc.id))) slots.push(i);
                });
                // Safety: ignore if the reorder doesn't map exactly to visible docs.
                if (slots.length !== ids.length) return prev;
                const docById = new Map(prev.map(doc => [String(doc.id), doc]));
                const next = [...prev];
                ids.forEach((id, k) => {
                    const doc = docById.get(id);
                    if (doc) next[slots[k]] = doc;
                });
                return next;
            });
        },
        [],
    );

    const syncDocumentsToPlan = useCallback(
        async (docs: Document[]) => {
            const id = (planId || "").trim();
            if (!id) return;

            const merged = await persistNewDocumentsToApi(id, docs);
            const next = merged !== docs ? merged : docs;
            setDocuments(next);
            saveStepData(4, { documents: next });

            try {
                const rows = await fetchPlanDocumentsForClient(id);
                if (rows.length > 0) {
                    const convertedDocs = await Promise.all(
                        (rows as any[]).map((doc: any, index: number) =>
                            convertToDocumentFormat(
                                {
                                    ...doc,
                                    name: doc.title,
                                    fileUrl: doc.fileUrl,
                                    storageKey: doc.storageKey,
                                },
                                index,
                            ),
                        ),
                    );
                    setDocuments(convertedDocs);
                    saveStepData(4, { documents: convertedDocs });
                }
            } catch (e) {
                console.error("Refetch plan documents after change failed", e);
            }

            if (typeof window !== "undefined") {
                window.dispatchEvent(
                    new CustomEvent("plan-documents-persisted", {
                        detail: { clientId: id },
                    }),
                );
            }
        },
        [planId, saveStepData],
    );

    const handleComplianceDocumentsChange = useCallback(
        (docs: Document[]) => {
            setDocuments((prev) => {
                if (docs.length > prev.length) {
                    toast.success("Document added");
                    setActiveTab("list");
                }
                return docs;
            });
            if (planId) {
                void syncDocumentsToPlan(docs);
            }
        },
        [planId, syncDocumentsToPlan],
    );

    if (!planId) {
        return (
          <div className="text-center py-10 text-muted-foreground">
            Please select a plan in Step 1 first.
          </div>
        );
    }

    return (
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500 w-full mx-auto pb-20">
            <Tabs value={activeTab} onValueChange={setActiveTab}>
                <TabsList className="grid w-full grid-cols-3">
                    <TabsTrigger value="upload">Upload</TabsTrigger>
                    <TabsTrigger value="list">
                        List
                        <TabCount count={sortedListDocs.length} />
                    </TabsTrigger>
                    <TabsTrigger value="preview">Preview</TabsTrigger>
                </TabsList>

                {/* Where this plan stands against the 9-per-benefit, per-language cap —
                    the same strip the Documents page shows, on every tab here. */}
                <DocumentCapacityStrip
                    documents={documents}
                    benefits={capacityBenefits}
                    className="mt-4"
                />

                <TabsContent value="list" className="mt-6">
                    <DismissibleAlert
                        alertKey="plan-documents-overview-benefits-list"
                        className="mb-6 border-blue-200 bg-blue-50 dark:border-blue-800 dark:bg-blue-950/30"
                    >
                        <AlertTitle className="text-sm font-semibold text-blue-800 dark:text-blue-300">
                            Plan Documents Overview
                        </AlertTitle>
                        <AlertDescription className="text-xs text-blue-700 dark:text-blue-400">
                            Review all uploaded plan documents, forms, and notices below. Use
                            the column headers to sort, and expand rows to preview or edit.
                        </AlertDescription>
                    </DismissibleAlert>
                    {/* Same list chrome as Branding → Documents → List: compact rows,
                        dates without the upload time, tooltip action buttons, and
                        Edit/Delete as direct buttons. */}
                    <DocumentListTab
                        selectedPlan={planId}
                        isLoading={false}
                        documents={sortedListDocs}
                        sortColumn={sortColumn}
                        sortDirection={sortDirection}
                        onSort={handleSort}
                        onPreview={(id) => openDocInPreview(id)}
                        getDocumentType={(doc) => detectDocumentType(doc.fileName)}
                        onDelete={handleDelete}
                        onDownload={(id, name) => {
                            const doc = documents.find(d => d.id === id);
                            if (doc) handleDownload(doc);
                        }}
                        // This flow edits ONE benefit, so its category is already known:
                        // every document uploaded here is stamped with it (Step 1's
                        // benefit category → `fixedCategory` on the uploader). The list
                        // therefore offers no per-document category — no Category column
                        // and no reclassifying — and "Edit" simply opens the inline
                        // editor on the Preview tab.
                        onEdit={(id) => openDocInPreview(id)}
                        hideCategoryColumn
                        disableCategoryEdit
                        // The tab already frames the list: no "Document List"
                        // heading and no border around it.
                        embedded
                        compact
                        hideUploadedTime
                        showActionTooltips
                        showDirectEditDelete
                    />
                </TabsContent>

                <TabsContent value="preview" className="mt-6">
                    {/* `portal-root` forces Light Mode regardless of the dashboard dark theme —
                        the preview must look like the (always-light) employee portal. */}
                    <div className="portal-root">
                        {/* Language Switcher for Preview */}
                        {availableLanguages.length > 1 && (
                            <div className="mb-6 flex gap-2">
                                {availableLanguages.map(lang => (
                                    <button
                                        key={lang}
                                        type="button"
                                        onClick={() => setPreviewLanguage(lang)}
                                        aria-pressed={previewLanguage === lang}
                                        className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-sm font-medium border-2 transition-colors ${
                                            previewLanguage === lang
                                                ? "bg-accent-blue text-white border-accent-blue shadow-sm"
                                                : "bg-white text-gray-600 border-gray-200 hover:bg-gray-50"
                                        }`}
                                    >
                                        {previewLanguage === lang && (
                                            <Check className="w-3.5 h-3.5" strokeWidth={3} aria-hidden="true" />
                                        )}
                                        {lang === "EN" ? "English" : "Español"}
                                    </button>
                                ))}
                            </div>
                        )}

                        {/* Preview using the same BenefitDocumentSection as the portal pages */}
                        <BenefitDocumentSection
                            brandColor={primaryColor}
                            accentColor={secondaryColor}
                            retirementDocs={previewDocs}
                            reorderable
                            // The preview is scoped to THIS benefit, so a document's
                            // category is already implied: no badge repeating it, and
                            // no Category select in the inline editor.
                            hideCategoryBadge
                            hideCategoryEdit
                            editingDocId={editingDocId}
                            onStartEdit={(docId) => setEditingDocId(docId)}
                            onSaveEdit={handleSaveEdit}
                            onCancelEdit={() => setEditingDocId(null)}
                            onOrderChange={handlePreviewReorder}
                            title={`${benefitCategory || "Plan"} Documents & Forms`}
                            description={`Access all your important ${(benefitCategory || "plan").toLowerCase()} plan documents, forms, and notices in one convenient location.`}
                            accordionHeaderTitle={
                                benefitCategory === "Group Health"
                                    ? "Health Plan Documents"
                                    : benefitCategory === "Group Life"
                                        ? "Life Insurance Documents"
                                        : benefitCategory === "Company / Plan Sponsor"
                                            ? "Wellness Program Documents"
                                            : "Retirement Plan Documents"
                            }
                        />
                    </div>
                </TabsContent>

                <TabsContent value="upload" className="mt-6 space-y-6">
                    <ComplianceDocumentsUpload
                        clientId={planId || undefined}
                        initialDocuments={documents}
                        onDocumentsChange={handleComplianceDocumentsChange}
                        brandColor={primaryColor}
                        accentColor={secondaryColor}
                        showPreview={false}
                        language={selectedLanguage}
                        onLanguageChange={setSelectedLanguage}
                        // Implied category: the uploader stamps every file with the benefit
                        // being edited, so there is nothing to classify. Hiding the review
                        // removes the per-document "Select category" dropdowns (and the
                        // "assign a category before saving" block) the Documents page needs.
                        fixedCategory={step1Data?.benefitCategory as BenefitsCategory | undefined}
                        hideCategoryReview
                        filterDocuments={step1Data?.benefitCategory
                            ? (doc) =>
                                  resolvePersistedDocumentCategory(
                                      "Document",
                                      doc.category,
                                      (doc as { storageKey?: string }).storageKey,
                                  ) ===
                                  resolvePersistedDocumentCategory(
                                      "Document",
                                      step1Data.benefitCategory,
                                  )
                            : undefined}
                    />
                </TabsContent>
            </Tabs>

            <ConfirmDialog
                open={deleteTarget !== null}
                onOpenChange={(open) => {
                    if (!open && !isDeleting) setDeleteTarget(null);
                }}
                onConfirm={confirmDelete}
                title="Delete Document"
                description={deleteTarget
                    ? `Are you sure you want to delete "${deleteTarget.name}"? This will permanently remove the document and its stored file.`
                    : ""}
                confirmText="Delete"
                cancelText="Cancel"
                variant="destructive"
                isLoading={isDeleting}
            />
        </div>
    );
}
