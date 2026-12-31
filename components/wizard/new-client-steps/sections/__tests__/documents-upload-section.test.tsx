import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  toast: {
    loading: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  },
  suggest: vi.fn(),
  persist: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: mocks.toast }));

vi.mock("@/lib/benefits-document-persist", () => ({
  persistNewDocumentsToApi: mocks.persist,
}));

vi.mock("@/components/pages/client-portal/sections/benefit-document-section", () => ({
  BenefitDocumentSection: () => null,
}));

vi.mock("@/components/pages/documents/views/documents-cards-view", () => ({
  DocumentsCardsView: () => null,
}));

vi.mock("@/components/ui/confirm-dialog", () => ({
  ConfirmDialog: () => null,
}));

vi.mock("@/components/layout/save-status-toast", () => ({
  SAVE_STATUS_TOAST_ID: "autosave-status",
}));

vi.mock("@/lib/compliance-document-utils", () => ({
  guessLanguageFromDocument: vi.fn(async () => "EN"),
  detectBenefitsCategory: vi.fn(() => "Retirement"),
  analyzeDocumentCategory: vi.fn(() => ({
    category: "Retirement",
    confidence: 90,
  })),
  extractTextFromPDF: vi.fn(async () => ""),
  detectDocumentType: vi.fn(() => "Document"),
  getDocumentDescription: vi.fn(() => ""),
  convertToDocumentFormat: vi.fn(async (doc: any) => doc),
}));

vi.mock("@/lib/gemini-suggest-doc-name", () => ({
  suggestDocumentNamesBatch: mocks.suggest,
}));

vi.mock("@/lib/upload-to-r2", () => ({
  uploadFileToR2: vi.fn(async () => null),
  deleteFromR2: vi.fn(async () => true),
}));

vi.mock("@/hooks/useProfileLibraryAvailability", () => ({
  useProfileLibraryAvailability: () => false,
}));

vi.mock("@/lib/zip-image-extract", () => ({
  isZipFile: () => false,
  extractZipContents: vi.fn(async () => ({ documents: [], images: [] })),
  revokeZipImagePreviews: vi.fn(),
}));

vi.mock("@/lib/r2", () => ({
  toCanonicalCategory: (c: string) => c,
}));

vi.mock("@/lib/service-categories", () => ({
  getDocumentCategoryDisplayLabel: (c: string) => c,
}));

vi.mock("@/components/ui/zip-file-picker-modal", () => ({
  ZipFilePickerModal: () => null,
}));

vi.mock("@/components/ui/loading-overlay", () => ({
  LoadingOverlay: () => null,
}));

vi.mock("@/components/ui/dismissible-alert", () => ({
  DismissibleAlert: ({ children }: any) => <div>{children}</div>,
}));

vi.mock("@/components/ui/progress", () => ({
  Progress: ({ value }: any) => <div data-testid="progress" data-value={value} />,
}));

vi.mock("@/components/ui/checkbox", () => ({
  Checkbox: ({ checked, onCheckedChange, ...props }: any) => (
    <input
      type="checkbox"
      checked={!!checked}
      onChange={(e) => onCheckedChange?.(e.target.checked)}
      {...props}
    />
  ),
}));

vi.mock("@/components/ui/select", () => ({
  Select: ({ value, onValueChange, children }: any) => (
    <select
      aria-label="category-select"
      value={value ?? ""}
      onChange={(event) => onValueChange?.(event.target.value)}
    >
      {children}
    </select>
  ),
  SelectTrigger: () => null,
  SelectContent: ({ children }: any) => <>{children}</>,
  SelectItem: ({ value, children }: any) => (
    <option value={value}>{children}</option>
  ),
  SelectValue: () => null,
}));

vi.mock("@/components/ui/accordion", () => ({
  Accordion: ({ children }: any) => <div>{children}</div>,
  AccordionItem: ({ children }: any) => <div>{children}</div>,
  AccordionTrigger: ({ children }: any) => <div>{children}</div>,
  AccordionContent: ({ children }: any) => <div>{children}</div>,
}));

vi.mock("@/components/ui/alert-dialog", () => ({
  AlertDialog: ({ open, children }: any) =>
    open ? <div role="alertdialog">{children}</div> : null,
  AlertDialogContent: ({ children }: any) => <div>{children}</div>,
  AlertDialogHeader: ({ children }: any) => <div>{children}</div>,
  AlertDialogTitle: ({ children }: any) => <h2>{children}</h2>,
  AlertDialogDescription: ({ children }: any) => <div>{children}</div>,
  AlertDialogFooter: ({ children }: any) => <div>{children}</div>,
  AlertDialogCancel: ({ children, onClick }: any) => (
    <button type="button" onClick={onClick}>
      {children}
    </button>
  ),
  AlertDialogAction: ({ children, onClick }: any) => (
    <button type="button" onClick={onClick}>
      {children}
    </button>
  ),
}));

import { DocumentsUploadSection } from "../documents-upload-section";
import { ComplianceDocumentsUpload } from "@/components/pages/documents/components/compliance-documents-upload";

function pdf(name: string) {
  return new File(["hello"], name, { type: "application/pdf" });
}

function dropFile(name: string) {
  const input = document.getElementById("document-file") as HTMLInputElement;
  expect(input).toBeTruthy();
  fireEvent.change(input, {
    target: { files: [pdf(name)] },
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.fetch.mockResolvedValue({
    ok: true,
    json: async () => ({
      optionalDocuments: { retirementPlanDocuments: [] },
    }),
  });
  mocks.persist.mockImplementation(async (_clientId: string, docs: any[]) =>
    docs.map((d, index) => ({
      ...d,
      id: `cm-persisted-${index + 1}`,
    })),
  );
  mocks.suggest.mockImplementation(async (inputs: any[]) =>
    inputs.map(() => ({})),
  );
});

describe("DocumentsUploadSection review list", () => {
  it("appends new uploads to documents already staged in the review list", async () => {
    const onDocumentsChange = vi.fn();
    render(
      <DocumentsUploadSection
        documents={[]}
        onDocumentsChange={onDocumentsChange}
      />,
    );

    // First upload → category dialog → review shows 1 file.
    dropFile("first.pdf");
    const firstConfirm = await screen.findByRole("button", {
      name: /Start uploading 1 file/i,
    });
    fireEvent.click(firstConfirm);
    await waitFor(() =>
      expect(
        screen.getByText(/Review 1 file\s+before adding/i),
      ).toBeInTheDocument(),
    );

    // Second upload while the review list is still open.
    dropFile("second.pdf");
    const secondConfirm = await screen.findByRole("button", {
      name: /Start uploading 1 file/i,
    });
    fireEvent.click(secondConfirm);

    await waitFor(() =>
      expect(
        screen.getByText(/Review 2 files\s+before adding/i),
      ).toBeInTheDocument(),
    );
    expect(screen.getByText("first.pdf")).toBeInTheDocument();
    expect(screen.getByText("second.pdf")).toBeInTheDocument();
    expect(onDocumentsChange).not.toHaveBeenCalled();
  });

  it("keeps the staged review rows visible while a follow-up upload runs and scrolls to the Uploading status", async () => {
    const scrolled: HTMLElement[] = [];
    vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(
      function (this: HTMLElement) {
        scrolled.push(this);
      },
    );

    render(
      <DocumentsUploadSection documents={[]} onDocumentsChange={vi.fn()} />,
    );

    // First upload stages a row in the review list.
    dropFile("first.pdf");
    fireEvent.click(
      await screen.findByRole("button", { name: /Start uploading 1 file/i }),
    );
    await waitFor(() =>
      expect(
        screen.getByText(/Review 1 file\s+before adding/i),
      ).toBeInTheDocument(),
    );

    // Hold the next AI-naming request open so the follow-up upload is in flight.
    const pendingNaming = deferred<any[]>();
    mocks.suggest.mockImplementationOnce(() => pendingNaming.promise);
    scrolled.length = 0;

    dropFile("second.pdf");
    fireEvent.click(
      await screen.findByRole("button", { name: /Start uploading 1 file/i }),
    );

    // The "Uploading / Naming …" status card is shown while the new file is
    // processed, and the already-staged review rows keep their inputs visible.
    await screen.findByText(/Naming 1 of 1/i);
    expect(
      screen.getByText(/Review 1 file\s+before adding/i),
    ).toBeInTheDocument();
    expect(screen.getByText("first.pdf")).toBeInTheDocument();
    // Confirming is disabled until the in-flight upload finishes.
    expect(
      screen.getByRole("button", { name: "Add document" }),
    ).toBeDisabled();

    // The Uploading/Naming status card is scrolled into view, like the first
    // batch's upload.
    await waitFor(() =>
      expect(
        scrolled.some((el) => /Naming 1 of 1/.test(el.textContent || "")),
      ).toBe(true),
    );

    pendingNaming.resolve([{}]);
    await waitFor(() =>
      expect(
        screen.getByText(/Review 2 files\s+before adding/i),
      ).toBeInTheDocument(),
    );
    expect(screen.getByText("first.pdf")).toBeInTheDocument();
    expect(screen.getByText("second.pdf")).toBeInTheDocument();
    // New rows must be re-confirmed before adding.
    expect(
      screen.getByRole("button", { name: "Add both documents" }),
    ).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox"));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Add both documents" }),
      ).not.toBeDisabled(),
    );
  });

  it("appends new uploads when wrapped by ComplianceDocumentsUpload", async () => {
    render(
      <ComplianceDocumentsUpload
        clientId="plan-1"
        showPreview={false}
        showInfoCard={false}
      />,
    );

    // Fake server load resolves; wait for it to settle.
    await waitFor(() => expect(mocks.fetch).toHaveBeenCalled());

    dropFile("alpha.pdf");
    const firstConfirm = await screen.findByRole("button", {
      name: /Start uploading 1 file/i,
    });
    fireEvent.click(firstConfirm);
    await waitFor(() =>
      expect(
        screen.getByText(/Review 1 file\s+before adding/i),
      ).toBeInTheDocument(),
    );

    dropFile("beta.pdf");
    const secondConfirm = await screen.findByRole("button", {
      name: /Start uploading 1 file/i,
    });
    fireEvent.click(secondConfirm);

    await waitFor(() =>
      expect(
        screen.getByText(/Review 2 files\s+before adding/i),
      ).toBeInTheDocument(),
    );
    expect(screen.getByText("alpha.pdf")).toBeInTheDocument();
    expect(screen.getByText("beta.pdf")).toBeInTheDocument();
  });

  it("appends new uploads in the wizard-controlled wrapper (Edit Client style)", async () => {
    function Harness() {
      const [docs, setDocs] = React.useState<any[]>([]);
      const [isUploading, setIsUploading] = React.useState(false);
      const [pending, setPending] = React.useState(0);
      return (
        <ComplianceDocumentsUpload
          clientId="plan-1"
          hideCategoryReview
          initialDocuments={docs}
          onDocumentsChange={(next: any[]) => setDocs(next)}
          onUploadingChange={setIsUploading}
          onPendingReviewCountChange={setPending}
          showPreview={false}
          showInfoCard={false}
          compact
          suppressReviewConfirmToast
        />
      );
    }
    render(<Harness />);

    dropFile("gamma.pdf");
    const firstConfirm = await screen.findByRole("button", {
      name: /Start uploading 1 file/i,
    });
    fireEvent.click(firstConfirm);
    await waitFor(() =>
      expect(
        screen.getByText(/Review 1 file\s+before adding/i),
      ).toBeInTheDocument(),
    );

    dropFile("delta.pdf");
    const secondConfirm = await screen.findByRole("button", {
      name: /Start uploading 1 file/i,
    });
    fireEvent.click(secondConfirm);

    await waitFor(() =>
      expect(
        screen.getByText(/Review 2 files\s+before adding/i),
      ).toBeInTheDocument(),
    );
    expect(screen.getByText("gamma.pdf")).toBeInTheDocument();
    expect(screen.getByText("delta.pdf")).toBeInTheDocument();
  });

  it("appends a single upload after a multi-file batch is already staged", async () => {
    render(
      <DocumentsUploadSection documents={[]} onDocumentsChange={vi.fn()} />,
    );

    const input = document.getElementById("document-file") as HTMLInputElement;
    fireEvent.change(input, {
      target: { files: [pdf("one.pdf"), pdf("two.pdf")] },
    });
    const batchConfirm = await screen.findByRole("button", {
      name: /Start uploading 2 files/i,
    });
    fireEvent.click(batchConfirm);
    await waitFor(() =>
      expect(
        screen.getByText(/Review 2 files\s+before adding/i),
      ).toBeInTheDocument(),
    );

    dropFile("three.pdf");
    const singleConfirm = await screen.findByRole("button", {
      name: /Start uploading 1 file/i,
    });
    fireEvent.click(singleConfirm);

    await waitFor(() =>
      expect(
        screen.getByText(/Review 3 files\s+before adding/i),
      ).toBeInTheDocument(),
    );
    expect(screen.getByText("one.pdf")).toBeInTheDocument();
    expect(screen.getByText("two.pdf")).toBeInTheDocument();
    expect(screen.getByText("three.pdf")).toBeInTheDocument();
  });

  it("flags a single duplicate immediately at selection time, before upload and AI naming", async () => {
    render(
      <DocumentsUploadSection
        documents={[
          {
            id: "cm-existing",
            name: "Summary Plan Description",
            file: "r2:stored",
            type: "other",
            size: 10,
            status: "success",
            originalFileName: "existing.pdf",
            category: "Retirement",
          } as any,
        ]}
        onDocumentsChange={vi.fn()}
      />,
    );

    dropFile("existing.pdf");

    // Duplicate is caught right away: no category dialog, no upload, no AI naming.
    await waitFor(() =>
      expect(mocks.toast.info).toHaveBeenCalledWith(
        '"existing.pdf" is already in the documents list.',
      ),
    );
    expect(
      screen.queryByRole("button", { name: /Start uploading/i }),
    ).not.toBeInTheDocument();
    expect(mocks.suggest).not.toHaveBeenCalled();
    expect(mocks.toast.info).not.toHaveBeenCalledWith(
      "Some files were skipped as duplicates.",
    );
    expect(screen.queryByText(/Review \d+ file/)).not.toBeInTheDocument();
  });

  it("filters duplicates out of a mixed batch at selection time and uploads the rest", async () => {
    render(
      <DocumentsUploadSection
        documents={[
          {
            id: "cm-existing",
            name: "Summary Plan Description",
            file: "r2:stored",
            type: "other",
            size: 10,
            status: "success",
            originalFileName: "existing.pdf",
            category: "Retirement",
          } as any,
        ]}
        onDocumentsChange={vi.fn()}
      />,
    );

    const input = document.getElementById("document-file") as HTMLInputElement;
    fireEvent.change(input, {
      target: { files: [pdf("existing.pdf"), pdf("fresh.pdf")] },
    });

    // Only the fresh file proceeds to the category dialog.
    const confirm = await screen.findByRole("button", {
      name: /Start uploading 1 file/i,
    });
    expect(mocks.toast.info).toHaveBeenCalledWith(
      "1 of 2 files were skipped as duplicates.",
    );
    fireEvent.click(confirm);

    await waitFor(() =>
      expect(
        screen.getByText(/Review 1 file\s+before adding/i),
      ).toBeInTheDocument(),
    );
    expect(screen.getByText("fresh.pdf")).toBeInTheDocument();
    expect(screen.queryByText("existing.pdf")).not.toBeInTheDocument();
  });

  it("still flags a single duplicate when the documents list arrives mid-upload", async () => {
    let setDocsExternal: React.Dispatch<React.SetStateAction<any[]>> = () => {};
    function Harness() {
      const [docs, setDocs] = React.useState<any[]>([]);
      setDocsExternal = setDocs;
      return (
        <DocumentsUploadSection documents={docs} onDocumentsChange={vi.fn()} />
      );
    }
    render(<Harness />);

    // Hold AI naming open so the initial server load lands mid-upload.
    const pendingNaming = deferred<any[]>();
    mocks.suggest.mockImplementationOnce(() => pendingNaming.promise);

    dropFile("existing.pdf");
    fireEvent.click(
      await screen.findByRole("button", { name: /Start uploading 1 file/i }),
    );
    await screen.findByText(/Naming 1 of 1/i);

    act(() => {
      setDocsExternal([
        {
          id: "cm-existing",
          name: "Summary Plan Description",
          file: "r2:stored",
          type: "other",
          size: 10,
          status: "success",
          originalFileName: "existing.pdf",
          category: "Retirement",
        },
      ]);
    });

    pendingNaming.resolve([{}]);

    await waitFor(() =>
      expect(mocks.toast.info).toHaveBeenCalledWith(
        '"existing.pdf" is already in the documents list.',
      ),
    );
    expect(screen.queryByText(/Review \d+ file/)).not.toBeInTheDocument();
  });

  it("keeps an AI-suggested document name in Spanish for Spanish documents", async () => {
    mocks.suggest.mockImplementationOnce(async (inputs: any[]) =>
      inputs.map(() => ({
        display_title: "Folleto de Inscripción - Plan de Jubilación",
        description: "Explica los beneficios del plan.",
        language: "es",
      })),
    );

    render(
      <DocumentsUploadSection documents={[]} onDocumentsChange={vi.fn()} />,
    );

    dropFile("guia-de-inscripcion.pdf");
    fireEvent.click(
      await screen.findByRole("button", { name: /Start uploading 1 file/i }),
    );

    await waitFor(() =>
      expect(
        screen.getByText(/Review 1 file\s+before adding/i),
      ).toBeInTheDocument(),
    );
    // Spanish title is standardized in Spanish (Spanish coverage word), not
    // run through the English Title Case / English coverage rules.
    expect(
      screen.getByDisplayValue("Folleto de Inscripción - Jubilación"),
    ).toBeInTheDocument();
    expect(
      screen.getByDisplayValue("Explica los beneficios del plan."),
    ).toBeInTheDocument();
  });

  it("stops a review row that would take its benefit and language past the cap", async () => {
    const onDocumentsChange = vi.fn();
    // Nine Retirement documents already in English: that bucket is full.
    const existing = Array.from({ length: 9 }, (_, index) => ({
      id: `cm-retirement-en-${index}`,
      name: `Retirement Document ${index + 1}`,
      file: "r2:stored",
      type: "other",
      size: 10,
      status: "success",
      originalFileName: `retirement-english-${index + 1}.pdf`,
      category: "Retirement",
      language: "EN",
    }));

    render(
      <DocumentsUploadSection
        documents={existing as any}
        onDocumentsChange={onDocumentsChange}
      />,
    );

    dropFile("tenth.pdf");
    fireEvent.click(
      await screen.findByRole("button", { name: /Start uploading 1 file/i }),
    );

    await waitFor(() =>
      expect(
        screen.getByText(/Review 1 file\s+before adding/i),
      ).toBeInTheDocument(),
    );

    // The review list says which bucket is full, in the same words the API uses.
    const warning = await screen.findByTestId("review-capacity-warning");
    expect(warning).toHaveTextContent(
      "Retirement · English is at its limit of 9 documents",
    );

    // Confirming is refused even with the attestation ticked, and nothing is added.
    fireEvent.click(screen.getByRole("checkbox"));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Add document" })).toBeDisabled(),
    );
    expect(onDocumentsChange).not.toHaveBeenCalled();
  });
});

describe("DocumentsUploadSection document size limit", () => {
  /** A PDF whose reported size is `bytes` — no need to allocate 15 MB. */
  function pdfOfSize(name: string, bytes: number) {
    const file = new File(["x"], name, { type: "application/pdf" });
    Object.defineProperty(file, "size", { value: bytes });
    return file;
  }

  function dropFileObject(file: File) {
    const input = document.getElementById("document-file") as HTMLInputElement;
    expect(input).toBeTruthy();
    fireEvent.change(input, { target: { files: [file] } });
  }

  it("tells the advisor the 15 MB ceiling next to the dropzone", () => {
    render(
      <DocumentsUploadSection documents={[]} onDocumentsChange={vi.fn()} />,
    );

    expect(
      screen.getByText(/documents up to 15 MB each/i),
    ).toBeInTheDocument();
  });

  it("accepts a 15 MB PDF — a large document is sliced, not refused", async () => {
    render(
      <DocumentsUploadSection documents={[]} onDocumentsChange={vi.fn()} />,
    );

    dropFileObject(pdfOfSize("G38410 Precision Optical EB 061124.pdf", 15 * 1024 * 1024));

    // It goes on to the category prompt, i.e. the size gate let it through.
    expect(
      await screen.findByRole("button", { name: /Start uploading 1 file/i }),
    ).toBeInTheDocument();
    expect(mocks.toast.error).not.toHaveBeenCalledWith(
      expect.stringContaining("must be under 15 MB"),
    );
  });

  it("refuses a document over 15 MB and names it", async () => {
    render(
      <DocumentsUploadSection documents={[]} onDocumentsChange={vi.fn()} />,
    );

    dropFileObject(pdfOfSize("too-big.pdf", 15 * 1024 * 1024 + 1));
    // The size gate runs when the batch is confirmed.
    fireEvent.click(
      await screen.findByRole("button", { name: /Start uploading 1 file/i }),
    );

    await waitFor(() =>
      expect(mocks.toast.error).toHaveBeenCalledWith(
        "Each document must be under 15 MB: too-big.pdf",
      ),
    );
    // Nothing was staged for review.
    expect(
      screen.queryByText(/Review 1 file\s+before adding/i),
    ).not.toBeInTheDocument();
  });
});
