"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  Upload,
  AlertTriangle,
  Plus,
  Edit2,
  Loader2,
  Library,
} from "lucide-react";
import { BrandImageData } from "@/types/new-client-wizard";
import { UniversalImageEditorModal } from "@/components/ui/universal-image-editor-modal";
import { ImageActionsRow } from "@/components/ui/image-actions-row";
import { useBrandingImageUrl } from "@/hooks/useBrandingImageUrl";
import { toR2BrandingKey } from "@/lib/branding-image-url";
import {
  isZipFile,
  extractZipContents,
  revokeZipImagePreviews,
  type ExtractedFile,
} from "@/lib/zip-image-extract";
import { ZipFilePickerModal } from "@/components/ui/zip-file-picker-modal";
import { useProfileLibraryAvailability } from "@/hooks/useProfileLibraryAvailability";
import { toast } from "sonner";

/**
 * One-line, copyable description of an image value for diagnostics — a data URL
 * is reported by mime type and size, never by its bytes.
 */
function summarizeImageValue(value: string | null | undefined): string {
  if (!value) return "EMPTY";
  if (value.startsWith("data:")) {
    const semi = value.indexOf(";");
    const mime = value.slice(5, semi > 0 ? semi : 30);
    const kb = Math.round(value.length / 1024);
    return `data:${mime}(${kb}KB)`;
  }
  return value.length > 160 ? `${value.slice(0, 160)}…` : value;
}

interface BrandImageUploadProps {
  slotKey: string;
  slot: {
    title: string;
    description: string;
    recommendedSize: string;
    accept: string;
    required: boolean;
    previewAspectRatio?: number;
    previewLabel?: string;
    defaultPhoteButton?: boolean;
    /**
     * Complete helper line, shown verbatim in place of the composed
     * "Recommended: … • Accepted: … • Max…" sentence. For a slot whose
     * recommendation needs more than a pixel size (the Featured Image asks for a
     * portrait shape and a minimum as well as a target).
     */
    helperText?: string;
  };
  currentImage?: BrandImageData;
  /**
   * Hand the finished image to the host.
   *
   * May return a promise: most hosts upload to R2 inside this callback and only
   * then store the key. While that promise is pending the card shows its busy
   * overlay, so the spinner starts the moment the crop is saved instead of when
   * the stored key finally loads.
   */
  onImageChange: (imageData: BrandImageData) => void | Promise<void>;
  /** Called when the image is deleted. May return a promise; while it is pending
   *  the Delete button shows a loading spinner. */
  onImageRemove: () => void | Promise<void>;
  onDefaultPhotoClick?: () => void;
  onEditClick?: () => void;
  onFileSelect?: (imageData: BrandImageData) => void | Promise<void>;
  hideButtons?: boolean; // Hide Replace, Edit, Remove buttons
  useUniversalModal?: boolean; // Use UniversalImageEditorModal instead of onFileSelect
  universalModalType?: "headshot" | "logo" | "normalizer" | "custom"; // Type for UniversalImageEditorModal
  universalModalCustomConfig?: Partial<
    import("@/components/ui/universal-image-editor-modal").ImageEditorConfig
  >; // Custom config overrides
  /**
   * Explicit opt-in / opt-out for logo background removal, forwarded to the
   * universal modal where it overrides the shared type default. Lets a slot that
   * borrows the `normalizer` type for a non-logo image (hero background, inner
   * header image) turn the action off without defining a new editor type.
   */
  universalModalAllowBackgroundRemoval?: boolean;
  /**
   * Explicit opt-in for the header-logo export crop, forwarded to the universal
   * modal. Logo slots set it; slots that borrow the `normalizer` type for
   * full-bleed images leave it off so their fit is unchanged.
   */
  universalModalNormalizeLogoForHeader?: boolean;
  maxFileSize?: number; // Max file size in MB (default: 15)
  editableDescription?: boolean; // Allow editing description
  onDescriptionChange?: (description: string) => void; // Callback when description changes
  hidePerfectMessage?: boolean; // Hide "Perfect" message in modal
  renderModalOutside?: boolean; // When true, modal will not be rendered inside this component
  onModalStateChange?: (state: {
    isOpen: boolean;
    pendingData: BrandImageData | null;
    onSave: (
      value: string,
      fileName: string,
      cropData?: import("@/components/ui/simple-image-editor-modal").CropMetadata,
    ) => void;
    onClose: () => void;
  }) => void; // Callback to get modal state for external rendering
  isHighlighted?: boolean;
  /** Called when any interactive element inside the upload area gains focus */
  onFocus?: () => void;
  /**
   * Object-fit for the thumbnail preview. Defaults to "contain" (shows the whole
   * image, appropriate for logos). Use "cover" for full-bleed assets (e.g. a hero
   * header background) so the preview fills the box exactly like the rendered banner.
   */
  previewObjectFit?: React.CSSProperties["objectFit"];
  /** Optional action rendered on the right side of the header/title row. */
  headerAction?: React.ReactNode;
  /** Render a red asterisk after the slot title to mark it required. */
  showRequiredMark?: boolean;
  /** When true, shows a loading overlay on the upload area (e.g. while an R2 upload is in flight). */
  isUploading?: boolean;
  /** Called when the rendered preview <img> finishes loading (the image is fully decoded/displayable). */
  onPreviewLoaded?: () => void;
}

export function BrandImageUpload({
  slot,
  currentImage,
  onImageChange,
  onImageRemove,
  onDefaultPhotoClick,
  onEditClick,
  onFileSelect,
  hideButtons = false,
  useUniversalModal = false,
  universalModalType = "normalizer",
  maxFileSize = 15,
  editableDescription = false,
  onDescriptionChange,
  hidePerfectMessage = false,
  renderModalOutside = false,
  onModalStateChange,
  isHighlighted = false,
  universalModalCustomConfig = {},
  universalModalAllowBackgroundRemoval,
  universalModalNormalizeLogoForHeader,
  onFocus,
  previewObjectFit = "contain",
  headerAction,
  showRequiredMark = false,
  isUploading = false,
  onPreviewLoaded,
}: BrandImageUploadProps) {
  const [isDragOver, setIsDragOver] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  /**
   * True while the host is still working on the image it was just handed — in
   * practice, while the R2 upload runs. See `runHostChange`.
   */
  const [isCommitting, setIsCommitting] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [pendingImageData, setPendingImageData] =
    useState<BrandImageData | null>(null);
  const [isEditingDescription, setIsEditingDescription] = useState(false);
  const [editedDescription, setEditedDescription] = useState(slot.description);
  const [isEditMode, setIsEditMode] = useState(false);
  const [isZipPickerOpen, setIsZipPickerOpen] = useState(false);
  // Opens the saved-library picker directly, with no .zip in hand.
  const [isLibraryPickerOpen, setIsLibraryPickerOpen] = useState(false);
  // "Choose From Library" only makes sense once the advisor has kept something.
  const hasLibrary = useProfileLibraryAvailability("image");
  const [pendingZipImages, setPendingZipImages] = useState<
    ExtractedFile[] | null
  >(null);
  // Documents found in the same archive — listed read-only by the picker so the
  // advisor knows the .zip held more than the images they came for.
  const [pendingZipDocuments, setPendingZipDocuments] = useState<
    ExtractedFile[]
  >([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastModalStateRef = useRef<{
    isOpen: boolean;
    pendingData: BrandImageData | null;
  } | null>(null);

  const storedLogoUrl = currentImage?.url ?? null;

  /**
   * Diagnostic for the intermittent "my Hero Banner Image used to work and now
   * does not" report: when the preview fails to decode, record WHICH value broke
   * (the stored key / data URL and the src actually requested) so the next
   * occurrence is readable from the console instead of guessed at. Contains no
   * image bytes.
   */
  const reportPreviewFailure = (src: string | undefined) => {
    // eslint-disable-next-line no-console
    console.warn("[brand-image] preview failed to load", {
      slot: (slot as { title?: string }).title ?? "",
      stored: summarizeImageValue(storedLogoUrl),
      src: summarizeImageValue(src),
      storedIsR2Key: toR2BrandingKey(storedLogoUrl) != null,
    });
  };
  const { url: displayUrl } = useBrandingImageUrl(storedLogoUrl);
  // Never fall back to raw org/… keys in <img src> — the browser resolves them as /org/… (404).
  const isStoredR2Key = toR2BrandingKey(storedLogoUrl) != null;
  // Use previewUrl (data URL from the editor) for instant display — no R2 proxy
  // round-trip needed. NOTE: use `||` (not `??`) — the persist layer may strip
  // the large base64 previewUrl to "" (localStorage quota), and `??` would keep
  // that empty string and render a broken <img>, whereas `||` falls back to the
  // resolved R2 proxy / data URL so the image still displays after refresh.
  const previewSrc =
    currentImage?.previewUrl ||
    (isStoredR2Key
      ? displayUrl ?? undefined
      : displayUrl ?? storedLogoUrl ?? undefined);

  /**
   * True when the preview is the finished image already — a `data:`/`blob:` URL the
   * editor handed over — rather than a stored key still being fetched.
   *
   * That is the state the card is in for the WHOLE R2 upload (the editor hands the
   * data URL over first, then the host swaps it for the key), so this must NOT
   * suppress the busy overlay — doing that is what left the upload with no spinner
   * at all and made the spinner appear seconds later, when the stored key loaded.
   */
  const previewIsInline = /^(data|blob):/.test(previewSrc || "");

  /**
   * Hand an image to the host and keep the busy overlay up until it settles.
   *
   * A synchronous host (one that only stores the value) leaves the overlay off,
   * exactly as before; an `async` one — Edit Benefit's logo, Create Benefits'
   * logo, the hero background… — awaited the R2 upload inside this callback, so
   * its promise IS the upload and the card now spins for it.
   */
  const runHostChange = (change: () => void | Promise<void>) => {
    const result = change();
    if (!result || typeof (result as Promise<void>).then !== "function") return;
    setIsCommitting(true);
    void Promise.resolve(result)
      .catch(() => undefined)
      .finally(() => setIsCommitting(false));
  };

  const isBusy = isUploading || isCommitting;

  // Show a spinner in the preview box while the image decodes. Without it, an
  // object-contain <img> has no intrinsic size during load and collapses to a
  // thin vertical line inside the centred flex container.
  //
  // Reset SYNCHRONOUSLY during render (not in an effect) when the source
  // changes, so the spinner + hidden image apply in the very same render that a
  // new previewSrc first appears. An effect-based reset leaves a frame where the
  // collapsed <img> is painted before the spinner.
  const [isPreviewLoading, setIsPreviewLoading] = useState(Boolean(previewSrc));
  const [lastPreviewSrc, setLastPreviewSrc] = useState(previewSrc);
  if (previewSrc !== lastPreviewSrc) {
    setLastPreviewSrc(previewSrc);
    setIsPreviewLoading(Boolean(previewSrc));
  }

  useEffect(() => {}, [pendingImageData]);
  // Sync editedDescription with slot.description when it changes externally
  useEffect(() => {
    if (!isEditingDescription) {
      setEditedDescription(slot.description);
    }
  }, [slot.description, isEditingDescription]);

  const processImageFile = (file: File) => {
    const allowedTypes = new Set([
      "image/png",
      "image/jpeg",
      "image/jpg",
      "image/webp",
      ...slot.accept
        .split(",")
        .map((type) => `image/${type.replace(/^\./, "").trim()}`),
    ]);
    if (!file.type || !allowedTypes.has(file.type)) {
      const fallbackImage = file.type?.startsWith("image/");
      if (!fallbackImage) {
        toast.error(
          `Unsupported file. Please upload an image (PNG, JPG, JPEG, WebP, or SVG), or a .zip folder of images.`,
        );
        return;
      }
    }

    if (file.size > maxFileSize * 1024 * 1024) {
      toast.error(
        `File too large. Please upload a file under ${maxFileSize} MB.`,
      );
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const base64String = e.target?.result as string;
      const img = new Image();
      img.onload = () => {
        const warnings: string[] = [];
        const dims = slot.recommendedSize.match(/\d+/g);
        const recWidth = dims?.[0] ? parseInt(dims[0], 10) : 0;
        const recHeight = dims?.[1] ? parseInt(dims[1], 10) : 0;
        if (
          recWidth > 0 &&
          recHeight > 0 &&
          (img.width < recWidth || img.height < recHeight)
        ) {
          warnings.push(
            `Below recommended size (${slot.recommendedSize}). May appear blurry.`,
          );
        }

        const brandImageData: BrandImageData = {
          url: base64String,
          fileName: file.name,
          fileSize: file.size,
          width: img.width,
          height: img.height,
          recommendedSize: slot.recommendedSize,
          status: warnings.length > 0 ? "warning" : "ok",
          warnings,
        };

        // Compress large images before proceeding
        const processImage = async () => {
          if (base64String.length > 200000) {
            // Compress if > 200KB
            try {
              const { compressImage } = await import("@/lib/image-compression");
              // For full-bleed slots (hero header background, inner header image,
              // etc.) never downscale below the slot's recommended size and use a
              // higher JPEG quality — the old flat 1600px cap + q0.8 left large
              // heroes pixelated/grainy when stretched to fill the banner.
              const isFullBleed = recWidth >= 1600 || recHeight >= 1080;
              const cap = isFullBleed
                ? Math.max(2560, recWidth, recHeight)
                : Math.max(1600, recWidth, recHeight);
              const compressedUrl = await compressImage(base64String, {
                maxWidth: cap,
                maxHeight: cap,
                quality: isFullBleed ? 0.92 : 0.8,
              });
              brandImageData.url = compressedUrl;
            } catch (err) {
              console.warn("Image compression failed, using original", err);
            }
          }

          if (useUniversalModal) {
            // Open UniversalImageEditorModal (from upload, not edit)
            setPendingImageData(brandImageData);
            setIsEditMode(false);
            setIsModalOpen(true);
          } else if (onFileSelect) {
            runHostChange(() => onFileSelect(brandImageData));
          } else {
            runHostChange(() => onImageChange(brandImageData));
          }
        };

        processImage();
      };

      img.src = base64String;
    };

    reader.readAsDataURL(file);
  };

  // When a .zip is dropped/selected, extract the images in the browser and use
  // the single image directly (or open a thumbnail picker for multiple).
  const handleFileSelect = async (file: File) => {
    if (isZipFile(file)) {
      try {
        const contents = await extractZipContents(file);
        const extracted = contents.images;
        // A lone image is applied straight away — unless the same archive also
        // carries documents. Those cannot be uploaded from an image slot, but the
        // advisor should still see them (read-only, in the picker's accordion)
        // before the archive is forgotten.
        if (extracted.length === 1 && contents.documents.length === 0) {
          setPendingZipDocuments([]);
          processImageFile(extracted[0].file);
          return;
        }
        setPendingZipDocuments(contents.documents);
        setPendingZipImages(extracted);
        setIsZipPickerOpen(true);
        return;
      } catch (err) {
        toast.error((err as Error).message || "Could not read that .zip file.");
        return;
      }
    }
    processImageFile(file);
  };

  const handleZipImageSelected = (image: ExtractedFile) => {
    setIsZipPickerOpen(false);
    setPendingZipImages((prev) => {
      if (prev) revokeZipImagePreviews(prev);
      return null;
    });
    // The read-only list is gone with the archive now that an image was picked.
    revokeZipImagePreviews(pendingZipDocuments);
    setPendingZipDocuments([]);
    processImageFile(image.file);
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      handleFileSelect(file);
      e.target.value = "";
    }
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
    const file = e.dataTransfer.files[0];
    if (file) {
      handleFileSelect(file);
    }
  };

  const handleRemove = () => {
    if (isRemoving) return;
    if (currentImage?.url?.startsWith?.("blob:")) {
      URL.revokeObjectURL(currentImage.url);
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }

    // Keep a spinner on the Delete button until the parent's removal chain
    // (R2 delete + state update) has finished. When removal resolves instantly
    // (e.g. the parent just clears local state), the spinner would never render,
    // so hold the button in its loading state for a short minimum before the
    // removal is actually invoked.
    const MIN_REMOVE_FEEDBACK_MS = 450;
    setIsRemoving(true);
    const run = async () => {
      try {
        await new Promise<void>((r) => setTimeout(r, MIN_REMOVE_FEEDBACK_MS));
        await Promise.resolve(onImageRemove());
      } catch (error) {
        console.error("Failed to remove image:", error);
      } finally {
        setIsRemoving(false);
      }
    };
    run();
  };

  const handleUploadClick = () => {
    fileInputRef.current?.click();
  };

  const handleModalSave = useCallback(
    (
      value: string,
      fileName: string,
      headshotData?: any,
      cropData?: import("@/components/ui/simple-image-editor-modal").CropMetadata,
    ) => {
      if (pendingImageData) {
        // Update image data with edited image
        const updatedImageData: BrandImageData = {
          ...pendingImageData,
          url: value, // Cropped image for UI
          originalUrl:
            cropData?.originalImage || pendingImageData.originalUrl || value, // Original image for reset
          fileName: fileName,
          cropData: cropData, // Save crop metadata
        };
        // Not awaited: the editor closes at once, and the card's busy overlay
        // follows the host's upload through `runHostChange`.
        runHostChange(() => onImageChange(updatedImageData));
      }
      setIsModalOpen(false);
      setPendingImageData(null);
    },
    [pendingImageData, onImageChange],
  );

  const handleModalClose = useCallback(() => {
    setIsModalOpen(false);
    setPendingImageData(null);
    setIsEditMode(false);
  }, []);

  // Notify parent about modal state changes when renderModalOutside is true
  useEffect(() => {
    if (renderModalOutside && onModalStateChange && useUniversalModal) {
      const currentState = {
        isOpen: isModalOpen,
        pendingData: pendingImageData,
      };

      // Only call onModalStateChange if state actually changed
      const lastState = lastModalStateRef.current;
      if (
        !lastState ||
        lastState.isOpen !== currentState.isOpen ||
        lastState.pendingData !== currentState.pendingData
      ) {
        lastModalStateRef.current = currentState;
        onModalStateChange({
          ...currentState,
          onSave: handleModalSave,
          onClose: handleModalClose,
        });
      }
    }
  }, [
    isModalOpen,
    pendingImageData,
    renderModalOutside,
    onModalStateChange,
    useUniversalModal,
    handleModalSave,
    handleModalClose,
  ]);

  /**
   * The trigger's Edit action.
   *
   * The editor has two possible owners, and picking the wrong one fails SILENTLY —
   * the button simply does nothing:
   *
   *  - `useUniversalModal`: this component renders the universal editor (or, with
   *    `renderModalOutside`, notifies the parent that does), so opening it is a local
   *    state flip — `isModalOpen` + `pendingImageData` drive that render.
   *  - otherwise the caller owns the editor and exposes it through `onEditClick`;
   *    nothing here reads the local state in that mode.
   *
   * The previous version always took the first path, so `onEditClick` was destructured
   * and never called: Edit was dead on every slot whose caller passes only
   * `onEditClick` — the Hero Banner Image and Featured Image rows in
   * `BrandImagesSection`, plus the hero/thumbnail/banner cards in the wizard.
   */
  const handleEditClickWithModal = () => {
    if (!currentImage) return;
    if (!useUniversalModal) {
      onEditClick?.();
      return;
    }
    setPendingImageData(currentImage);
    setIsEditMode(true);
    setIsModalOpen(true);
  };

  const handleDescriptionSave = () => {
    if (onDescriptionChange) {
      onDescriptionChange(editedDescription);
    }
    setIsEditingDescription(false);
  };

  const handleDescriptionCancel = () => {
    setEditedDescription(slot.description);
    setIsEditingDescription(false);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex-1">
          {/* A slot with no title renders no heading at all: an empty <h4> still took
              a line, leaving a stray gap above the upload area. */}
          {slot.title ? (
            <h4 className="font-medium text-sm dark:text-gray-100">
              {slot.title}
              {showRequiredMark ? (
                <span className="ml-0.5 text-red-500">*</span>
              ) : null}
            </h4>
          ) : null}
          {editableDescription ? (
            <div className="mt-1">
              {isEditingDescription ? (
                <div className="space-y-2">
                  <Textarea
                    value={editedDescription}
                    onChange={(e) => setEditedDescription(e.target.value)}
                    className="text-xs min-h-[60px]"
                    placeholder="Enter description..."
                  />
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleDescriptionSave}
                      className="h-6 text-xs px-2"
                    >
                      Save
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={handleDescriptionCancel}
                      className="h-6 text-xs px-2"
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex items-start gap-2">
                  {editedDescription && editedDescription.trim() ? (
                    <p className="text-xs text-muted-foreground mt-1 flex-1">
                      {editedDescription}
                    </p>
                  ) : null}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setIsEditingDescription(true)}
                    className="h-6 w-6 p-0 mt-0.5"
                  >
                    <Edit2 className="w-3 h-3" />
                  </Button>
                </div>
              )}
            </div>
          ) : (
            slot.description &&
            slot.description.trim() && (
              <p className="text-xs text-muted-foreground mt-1">
                {slot.description}
              </p>
            )
          )}
        </div>
        {headerAction}
      </div>

      <div
        className={`relative overflow-hidden border-2 border-dashed rounded-lg p-4 text-center transition-all duration-300 ${
          isDragOver
            ? "border-accent-blue bg-accent-blue/5"
            : isHighlighted
            ? "border-blue-500/50 bg-white dark:bg-gray-800 scale-[1.02] shadow-sm"
            : "border-gray-300 dark:border-gray-600 hover:border-gray-400 dark:hover:border-gray-500"
        }`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onMouseDown={() => onFocus?.()}
      >
        {isBusy && (
          <div
            role="status"
            aria-label="Uploading image"
            className="absolute inset-0 z-10 flex items-center justify-center bg-white/70 dark:bg-gray-900/70 rounded-lg backdrop-blur-[1px]"
          >
            <Loader2 className="w-6 h-6 animate-spin text-accent-blue" />
          </div>
        )}
        {currentImage ? (
          <div className="w-full">
            {/* A column at every width: the preview takes its own row and the actions sit
                beneath it. Deliberately no `md:flex-row` — sharing a row on desktop would
                need `md:!flex-row` to survive @uploadthing/react's prebuilt sheet (imported
                by app/layout.tsx), which ships an unprefixed `.flex-col` that lands after
                Tailwind's output in the dev server and silently beat the responsive rule. */}
            <div className="relative flex flex-col items-center gap-4 p-4 rounded-xl bg-muted/20 border border-gray-200 dark:border-gray-700">
              {/* Preview Column */}
              <div className="flex items-center justify-center flex-shrink-0">
                <div
                  className={`relative overflow-hidden border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 ${
                    universalModalType === "headshot"
                      ? "h-[140px] w-[140px] rounded-full"
                      : // Fixed width (capped to the available space) so the box never
                        // collapses to a thin line while the object-contain <img> is
                        // still decoding — a collapsed box also hides the absolutely
                        // positioned loading spinner inside it.
                        "flex items-center justify-center w-[300px] max-w-full h-[150px] rounded-xl"
                  }`}
                  // A slot that declares a preview ratio gets a box of that shape, so the
                  // card previews the *crop* — a 9:10 box for the Featured Image, showing
                  // the same framing the portal places — instead of a letterboxed whole
                  // image. `previewAspectRatio` was declared on the slot and passed by
                  // every caller, but never read, so every slot's preview stayed a fixed
                  // landscape 300×150 and a cropped 9:10 image read as "not cropped".
                  // `max-w-full` still caps the wide slots (hero, banner), where the ratio
                  // then yields to the card width and the 150px height stands.
                  style={
                    universalModalType === "headshot" ||
                    !slot.previewAspectRatio
                      ? undefined
                      : {
                          height: "150px",
                          width: "auto",
                          aspectRatio: String(slot.previewAspectRatio),
                        }
                  }
                >
                  {previewSrc ? (
                    <>
                      <img
                        src={previewSrc}
                        alt={currentImage.fileName}
                        ref={(el) => {
                          // A cached image can finish before React attaches onLoad;
                          // sync from the element so the spinner never gets stuck.
                          if (el?.complete) setIsPreviewLoading(false);
                        }}
                        onLoad={() => {
                          setIsPreviewLoading(false);
                          onPreviewLoaded?.();
                        }}
                        onError={() => {
                          setIsPreviewLoading(false);
                          reportPreviewFailure(previewSrc);
                        }}
                        className={`max-h-full max-w-full transition-opacity duration-200 ${
                          universalModalType === "headshot"
                            ? "h-full w-full object-cover rounded-full"
                            : previewObjectFit === "cover"
                            ? "w-full h-full object-cover"
                            : // `contain` is deliberate for marks — the company logo
                              // must sit whole inside its box, and covering a square
                              // frame crops its sides, which reads as "zoomed in".
                              // Photo slots ask for `cover` themselves; their shaped
                              // box already matches the crop, so it fills either way.
                              "object-contain"
                        } ${isPreviewLoading ? "opacity-0" : "opacity-100"}`}
                      />
                      {isPreviewLoading && (
                        <div className="absolute inset-0 flex items-center justify-center">
                          <Loader2 className="h-6 w-6 animate-spin text-accent-blue" />
                        </div>
                      )}
                    </>
                  ) : isStoredR2Key ? (
                    <div
                      className="absolute inset-0 flex items-center justify-center animate-pulse bg-muted/50"
                      aria-hidden
                    >
                      <Loader2 className="h-6 w-6 animate-spin text-accent-blue" />
                    </div>
                  ) : null}
                </div>
              </div>

              {/* Controls Column — the file's own name, then the three actions, beneath
                  the preview and centred under it. The name leads the column again: a
                  preview shows *an* image but not which file it came from, and the name
                  carried here is the advisor's own upload (or "Default image" for a
                  gallery pick) — see lib/image-editor-file-name.ts. */}
              <div className="flex w-full flex-col items-center gap-3 flex-1 min-w-0">
                {currentImage.fileName && (
                  <p
                    className="max-w-full truncate text-xs text-gray-500 dark:text-gray-400"
                    title={currentImage.fileName}
                  >
                    {currentImage.fileName}
                  </p>
                )}

                {/* Edit · New Image · Delete — one row that shrinks rather than
                    wraps; see `ImageActionsRow`. Edit works in both modes:
                    internally it opens this component's modal, and with
                    `renderModalOutside` the existing state-sync effect hands the
                    open request to the parent that owns the modal. */}
                <ImageActionsRow
                  onEdit={handleEditClickWithModal}
                  onNewImage={handleUploadClick}
                  onDelete={handleRemove}
                  editDisabled={isRemoving}
                  newImageDisabled={isRemoving}
                  deleteDisabled={isRemoving}
                  isDeleting={isRemoving}
                />
                {hasLibrary && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setIsLibraryPickerOpen(true)}
                    disabled={isRemoving}
                    className="border-neutral-300 bg-white text-foreground shadow-sm hover:border-accent-blue hover:bg-accent-blue/5 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:border-accent-blue dark:hover:bg-accent-blue/10"
                  >
                    <Library className="w-4 h-4 mr-1.5" />
                    Choose from My Library
                  </Button>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <Upload className="w-6 h-6 mx-auto text-gray-400 dark:text-gray-500" />
            <div>
              <p className="text-sm text-gray-600 dark:text-gray-300">
                No file selected
              </p>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {slot.helperText ?? (
                  <>
                    Recommended: {slot.recommendedSize} • Accepted:{" "}
                    {slot.accept} • Max
                    {maxFileSize} MB
                  </>
                )}
              </p>
              <p className="text-xs text-accent-blue mt-1">
                Drag & drop an image (or a .zip) here, or choose a file below
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleUploadClick}
              className="mt-2"
            >
              <Plus className="w-4 h-4 mr-1" />
              Choose File
            </Button>

            {hasLibrary && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsLibraryPickerOpen(true)}
                className="mt-2 border-neutral-300 bg-white text-foreground shadow-sm hover:border-accent-blue hover:bg-accent-blue/5 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:border-accent-blue dark:hover:bg-accent-blue/10"
              >
                <Library className="w-4 h-4 mr-1.5" />
                Choose from My Library
              </Button>
            )}

            {slot.defaultPhoteButton && onDefaultPhotoClick && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onDefaultPhotoClick}
                className="mt-2"
              >
                <Plus className="w-4 h-4 mr-1" />
                Choose Default Image
              </Button>
            )}
          </div>
        )}
      </div>

      <input
        ref={(el) => (fileInputRef.current = el)}
        type="file"
        accept={`${slot.accept},.zip`}
        onChange={handleFileInputChange}
        className="hidden"
      />

      {/* Universal Image Editor Modal */}
      {useUniversalModal && pendingImageData && !renderModalOutside && (
        <UniversalImageEditorModal
          type={universalModalType}
          customConfig={universalModalCustomConfig}
          allowBackgroundRemoval={universalModalAllowBackgroundRemoval}
          normalizeLogoForHeader={universalModalNormalizeLogoForHeader}
          value={pendingImageData.url || ""}
          originalValue={pendingImageData.originalUrl}
          fileName={pendingImageData.fileName || ""}
          existingCropData={pendingImageData.cropData}
          onChange={handleModalSave}
          onRemove={handleModalClose}
          isOpen={isModalOpen}
          onClose={handleModalClose}
          hidePerfectMessage={hidePerfectMessage || isEditMode}
        />
      )}

      {/* ZIP file picker — shown when a dropped .zip contains multiple images,
          with the saved library offered alongside so a previous archive's images
          are one click away. */}
      <ZipFilePickerModal
        open={isZipPickerOpen}
        files={pendingZipImages ?? []}
        libraryKind="image"
        otherKindFiles={pendingZipDocuments}
        multiple={false}
        onSelect={(files) => {
          const f = files[0];
          if (f) handleZipImageSelected(f);
        }}
        onClose={() => {
          setIsZipPickerOpen(false);
          setPendingZipImages((prev) => {
            if (prev) revokeZipImagePreviews(prev);
            return null;
          });
          setPendingZipDocuments([]);
        }}
      />

      {/* Saved-library picker — opened directly, with no .zip in hand. */}
      <ZipFilePickerModal
        open={isLibraryPickerOpen}
        files={[]}
        libraryKind="image"
        title="Choose from your library"
        description="Images you kept from a previous .zip folder. Pick one to use here."
        multiple={false}
        onSelect={(files) => {
          const f = files[0];
          setIsLibraryPickerOpen(false);
          if (f) processImageFile(f.file);
        }}
        onClose={() => setIsLibraryPickerOpen(false)}
      />
    </div>
  );
}
