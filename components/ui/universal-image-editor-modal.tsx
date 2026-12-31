"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import { Canvas, Image as FabricImage } from "fabric";
import { Button } from "./button";
import { Label } from "./label";
import { ImageEditorControls } from "./image-editor-controls";
import { ConfirmDialog } from "./confirm-dialog";
import { ImageActionsRow } from "./image-actions-row";
import {
  FlipHorizontal,
  FlipVertical,
  Upload,
  AlertTriangle,
  Eraser,
  Info,
  Maximize2,
  Loader2,
  Plus,
  RotateCcw,
  Wand2,
  Library,
} from "lucide-react";
import { CropMetadata } from "./simple-image-editor-modal";
import {
  buildCropMetadata,
  computeLogoExportRect,
  detectTransparency,
  drawCroppedImage,
  getBackingScale,
} from "@/lib/image-editor-crop";
import { editorOutputFileName } from "@/lib/image-editor-file-name";
import {
  handleUniformScale,
  installShiftCenteredScaling,
} from "@/hooks/use-fabric-image-editor";
import { uploadFileToR2 } from "@/lib/upload-to-r2";
import {
  isR2BrandingKey,
  toR2BrandingKey,
  toFabricImageLoadUrl,
} from "@/lib/branding-image-url";
import { useBrandingImageUrl } from "@/hooks/useBrandingImageUrl";
import {
  HEADER_LOGO_BAND_PX,
  HEADER_LOGO_BAR_HEIGHT_PX,
  HEADER_LOGO_MAX_WIDTH_PX,
  HEADER_LOGO_OUTLINE_RATIO,
} from "@/lib/header-logo-band";
import { Headshot } from "@/components/ui/headshot";
import { ScanCard, ScanLine } from "@/components/ui/scanning-indicator";
import {
  isZipFile,
  extractZipContents,
  revokeZipImagePreviews,
  type ExtractedFile,
} from "@/lib/zip-image-extract";
import { ZipFilePickerModal } from "@/components/ui/zip-file-picker-modal";
import { useProfileLibraryAvailability } from "@/hooks/useProfileLibraryAvailability";
import {
  MEANINGFUL_REMOVAL_RATIO,
  detectImageBackground,
  removeImageBackground,
  type BackgroundDetection,
  type RemovalResult,
} from "@/lib/image-background-removal";
import {
  isAiRemovalAvailable,
  removeBackgroundWithAi,
} from "@/lib/ai-background-removal";

/**
 * Checkerboard backdrop shown behind any transparent image. Shared between the
 * editing canvas and the previews so a logo with a removed background is visible
 * rather than blending into the surface — and so the two cannot drift apart.
 */
const TRANSPARENCY_CHECKERBOARD =
  "repeating-conic-gradient(#f0f0f0 0% 25%, #ffffff 0% 50%) 50% / 20px 20px";

/**
 * Scale of the header mock in the info panel.
 *
 * The real portal header is a wide bar, so shrinking it to fit the panel left the
 * thing the preview exists to show — the logo — almost unreadable: at the previous
 * 0.3 the bar was 24px tall and the band the artwork sits in only 14px.
 *
 * At 1:1 both dimensions of the logo's box are the real ones (`HEADER_LOGO_BAND_PX`
 * tall, capped at `HEADER_LOGO_MAX_WIDTH_PX` wide), so the logo renders in the panel
 * at exactly the size the portal renders it: a true size check rather than a shrunken
 * decoration. Only the bar's own width is the panel's, not the portal's.
 */
const PREVIEW_HEADER_SCALE = 1;

/**
 * Side of the square frame the logo preview is drawn in, in px.
 *
 * Deliberately the real header bar height: the frame is then exactly as tall as the bar
 * the logo renders in, so the logo is contained in the band at its true height without
 * the frame taking the info column's full length. Both a bar spanning the column and a
 * large square spent that space on area the logo never uses.
 *
 * Capped by the panel's own width, so a narrow viewport shrinks the frame rather than
 * pushing the column wider.
 */
const PREVIEW_FRAME_PX = HEADER_LOGO_BAR_HEIGHT_PX;

/**
 * How far past the guide line Auto-size pushes the image, as a fraction of that
 * line.
 *
 * Auto-size used to aim ~4.5px *inside* the line it fitted (`marginPx + slackPx`),
 * so the fitted edge came to rest in the band between the two guides — the frame
 * was never quite filled, and the dotted line stopped reading as "reached".
 * Fitting the line and then pushing out by this fraction puts the edge just past
 * it instead, which is what filling the frame looks like.
 *
 * Two things depend on the size of this number, so it is one constant rather than
 * a literal at each site:
 *
 *  - The bounds check measures against the line grown by the same margin, so the
 *    button's own result is not reported as outside the recommended frame (which
 *    would clear the green "Perfect!" state and untint the dotted guide).
 *  - It must stay inside the gap between the dotted line and the solid safe zone,
 *    or auto-sizing a logo would tip `handleSave` into the "image may be cropped"
 *    confirmation. That gap is `0.1 × min(cw, ch)`, and the dotted line is
 *    `cw - 0.3 × min(cw, ch)`, so the limit is `0.1m / (cw - 0.3m)` — 9.7% on the
 *    600×450 canvas but only 4.9% in compact mode (700×300), where a wide upload
 *    is edited. 4% clears both.
 */
const AUTO_SIZE_OVERSHOOT = 0.04;

/**
 * Background-removal settings, fixed rather than offered.
 *
 * The editor is aimed at people who do not think in terms of colour distance, so the
 * pipeline runs on one considered default instead of asking them to judge it:
 *
 * - Tolerance 12 maps to a ~13/255 RGB distance — enough to absorb the compression
 *   noise around a nominally solid white or black backdrop, not enough to eat light
 *   artwork.
 * - Trimming the transparent margin is what makes the result usable at all: it is
 *   what re-fits the logo to the artwork instead of to the backdrop frame.
 *
 * These are constants, not state, because nothing can change them — a control that
 * cannot move is not state.
 */
const BACKGROUND_REMOVAL_TOLERANCE = 12;
const BACKGROUND_REMOVAL_TRIM = true;

/**
 * Floor on how long the scanning pass stays on screen.
 *
 * A flat backdrop is keyed locally, so a removal can land in a few milliseconds — far
 * faster than the eye reads a sweep, which would leave the scan flickering in and out
 * in a single frame. This holds the result back until the pass has been seen once, the
 * same reason the Brand Colors extraction floors its own sequence
 * (`EXTRACTION_MIN_MS`). The work is not slowed down, only the hand-over is paced.
 */
const BG_REMOVAL_SCAN_MIN_MS = 900;

/**
 * Plain-language name for a backdrop colour — "white", "dark blue", "light gray".
 *
 * Used by the "Background Detected" offer, where the point is to confirm *which*
 * part of the image we mean rather than to act as a colour picker.
 *
 * Naming by nearest reference colour (in RGB or in Lab) misfiles ordinary brand
 * colours: pure blue is an outlier in Lab, so realistic navies such as #1F3A60 land
 * nearer "teal" or "dark gray", and off-whites drift to "beige" on the strength of a
 * single channel. Reading the hue family first and then the shade keeps the cases
 * that actually occur exact — every near-white backdrop reads "white".
 */

/** Saturation (HSV) below which a colour carries no meaningful hue. */
const NEUTRAL_MAX_SATURATION = 0.12;

/** Hue-family boundaries, in degrees on the HSV wheel. */
const HUE_RED_TO_ORANGE = 15;
const HUE_ORANGE_TO_YELLOW = 45;
const HUE_YELLOW_TO_GREEN = 70;
const HUE_GREEN_TO_TEAL = 160;
const HUE_TEAL_TO_BLUE = 190;
const HUE_BLUE_TO_PURPLE = 255;
const HUE_PURPLE_TO_PINK = 320;
const HUE_PINK_TO_RED = 345;

/** sRGB (0-255) → HSV, plus the HSL lightness used to pick a shade. */
function toHsv(rgb: [number, number, number]): {
  hue: number;
  saturation: number;
  value: number;
  lightness: number;
} {
  const [r, g, b] = [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;

  let hue = 0;
  if (delta > 0) {
    if (max === r) hue = 60 * (((g - b) / delta) % 6);
    else if (max === g) hue = 60 * ((b - r) / delta + 2);
    else hue = 60 * ((r - g) / delta + 4);
  }
  if (hue < 0) hue += 360;

  return {
    hue,
    saturation: max === 0 ? 0 : delta / max,
    value: max,
    lightness: (max + min) / 2,
  };
}

/** Greyscale shade from brightness — near-white backdrops all read "white". */
function describeNeutralShade(brightness: number): string {
  if (brightness >= 0.93) return "white";
  if (brightness <= 0.08) return "black";
  if (brightness >= 0.72) return "light gray";
  if (brightness >= 0.35) return "gray";
  return "dark gray";
}

function describeRgbColour(colour: [number, number, number]): string {
  const rgb = colour.map((channel) =>
    Math.max(0, Math.min(255, Math.round(channel))),
  ) as [number, number, number];

  const { hue, saturation, value, lightness } = toHsv(rgb);

  // A near-grey has no meaningful hue, so naming it after one would be misleading.
  if (saturation < NEUTRAL_MAX_SATURATION) {
    return describeNeutralShade(value);
  }

  if (hue < HUE_RED_TO_ORANGE || hue >= HUE_PINK_TO_RED) {
    if (lightness >= 0.8) return "pink";
    if (lightness <= 0.32) return "dark red";
    return "red";
  }

  if (hue < HUE_ORANGE_TO_YELLOW) {
    if (lightness >= 0.85 && hue >= 30) return "beige";
    if (lightness < 0.45) return "brown";
    return "orange";
  }

  if (hue < HUE_YELLOW_TO_GREEN) {
    return lightness >= 0.85 ? "beige" : "yellow";
  }

  if (hue < HUE_GREEN_TO_TEAL) {
    if (lightness <= 0.2) return "dark green";
    if (lightness >= 0.7) return "light green";
    return "green";
  }

  if (hue < HUE_TEAL_TO_BLUE) {
    return lightness >= 0.42 ? "cyan" : "teal";
  }

  if (hue < HUE_BLUE_TO_PURPLE) {
    if (lightness <= 0.32) return "dark blue";
    if (lightness >= 0.75) return "light blue";
    return "blue";
  }

  if (hue < HUE_PURPLE_TO_PINK) return "purple";

  return lightness <= 0.35 ? "purple" : "pink";
}

// Types for different use cases
export type ImageEditorType = "headshot" | "logo" | "normalizer" | "custom";

export type PreviewFormat = "circle" | "square" | "rectangular" | "custom";

export interface ImageEditorConfig {
  // Canvas settings
  canvasWidth: number;
  canvasHeight: number;

  // Preview settings
  previewFormats: PreviewFormat[];
  previewSizes: {
    circle?: { width: number; height: number };
    square?: { width: number; height: number };
    rectangular?: { width: number; height: number };
    custom?: { width: number; height: number };
  };

  // Functionality
  allowFlipping: boolean;
  allowScaling: boolean;

  // Validation
  minResolution: number;
  maxFileSize: number;
  acceptedTypes: string[];

  // UI
  modalTitle: string;
  modalDescription: string;
  buttonText: string;
  saveButtonText: string;

  // Features
  showFileDetails: boolean;
  showWarnings: boolean;
  showLayoutButtons: boolean;
  saveToAPI: boolean;
  // Fit behavior
  fitByHeight?: boolean; // If true, scale to fit height only (not width)
  fitToSolidLine?: boolean; // If true, scale to fit solid line instead of dotted line
  // Custom padding for guidelines
  safeZonePadding?: number; // Custom padding for solid line (default: 10% of canvas)
  innerPadding?: number; // Custom padding for dotted line (default: 50% of safeZonePadding)
  outlinePadding?: number; // Padding around the image in the crop output (default: 0.1 = 10%)
  // Separate recommended display size (e.g. for background images: 1920×1080)
  recommendedDisplaySize?: { width: number; height: number };
  /**
   * Overrides the "Recommended: …" segment of the editor's empty-state helper
   * line. Use it when a pixel size alone is not the right guidance — e.g. a
   * company logo wants "landscape orientation, transparent PNG, at least 600px
   * wide" rather than a canvas dimension.
   */
  recommendedText?: string;
  // Background removal (logo and normalizer only). Shows the Background card
  // with the button-driven Remove Background action.
  allowBackgroundRemoval?: boolean;
  /**
   * Export logo slots with a crop windowed tightly on the artwork, so the logo
   * fills the header band instead of the header band being spent on an empty box.
   *
   * Opt-in per call site, because the `normalizer` type is also borrowed for
   * full-bleed images (hero photos, 1920×1080 section backgrounds) that must keep
   * their existing fit. The `logo` type opts in by default.
   */
  normalizeLogoForHeader?: boolean;
}

// Default configurations for different use cases
export const IMAGE_EDITOR_CONFIGS: Record<ImageEditorType, ImageEditorConfig> =
  {
    headshot: {
      canvasWidth: 500,
      canvasHeight: 500,
      previewFormats: ["circle"],
      previewSizes: {
        circle: { width: 200, height: 200 },
      },
      allowFlipping: false,
      allowScaling: true,
      minResolution: 400,
      maxFileSize: 5 * 1024 * 1024,
      acceptedTypes: [".jpg", ".jpeg", ".png", ".webp"],
      modalTitle: "Headshot",
      modalDescription:
        "Upload a clear, front-facing photo. Keep your face inside the circle guide for best results.",
      buttonText: "Upload Headshot",
      saveButtonText: "Save Headshot",
      showFileDetails: false,
      showWarnings: false,
      showLayoutButtons: false,
      saveToAPI: false,
    },

    logo: {
      canvasWidth: 600,
      canvasHeight: 450,
      previewFormats: ["rectangular"],
      previewSizes: {
        rectangular: { width: 300, height: 250 },
      },
      allowFlipping: false,
      allowScaling: true,
      minResolution: 0,
      maxFileSize: 5 * 1024 * 1024,
      acceptedTypes: [".jpg", ".jpeg", ".png", ".webp", ".svg"],
      recommendedText:
        "landscape orientation, transparent PNG, at least 600px wide",
      modalTitle: "Company Logo",
      modalDescription:
        "Upload your company logo. Keep it centered and clear for best results.",
      buttonText: "Upload Logo",
      saveButtonText: "Save Logo",
      showFileDetails: false,
      showWarnings: false,
      showLayoutButtons: true,
      saveToAPI: false,
      allowBackgroundRemoval: true,
      normalizeLogoForHeader: true,
    },

    normalizer: {
      canvasWidth: 600,
      canvasHeight: 550,
      previewFormats: ["custom"],
      previewSizes: {
        rectangular: { width: 300, height: 200 },
        custom: { width: 152, height: 90 }, // Header bar preview - dynamically updated based on mode (120×90 normal, 150×60 compact)
      },
      allowFlipping: false,
      allowScaling: true,
      minResolution: 200,
      maxFileSize: 5 * 1024 * 1024,
      acceptedTypes: [".jpg", ".jpeg", ".png", ".webp", ".svg"],
      recommendedText:
        "landscape orientation, transparent PNG, at least 600px wide",
      modalTitle: "Company Logo",
      modalDescription:
        "Fit your logo inside the safe zone so it works across headers, cards, and PDFs. You can fine-tune later.",
      buttonText: "Upload Logo",
      saveButtonText: "Save Logo",
      showFileDetails: true,
      showWarnings: true,
      showLayoutButtons: true,
      saveToAPI: false,
      allowBackgroundRemoval: true,
    },

    custom: {
      canvasWidth: 500,
      canvasHeight: 500,
      previewFormats: ["rectangular"],
      previewSizes: {
        rectangular: { width: 300, height: 200 },
      },
      recommendedDisplaySize: { width: 1920, height: 1080 },
      allowFlipping: true,
      allowScaling: true,
      minResolution: 200,
      maxFileSize: 5 * 1024 * 1024,
      acceptedTypes: [".jpg", ".jpeg", ".png", ".webp"],
      modalTitle: "Image",
      modalDescription: "Upload and edit your image.",
      buttonText: "Upload Image",
      saveButtonText: "Save Image",
      showFileDetails: false,
      showWarnings: false,
      showLayoutButtons: false,
      saveToAPI: false,
    },
  };

interface UniversalImageEditorModalProps {
  // Core props
  value?: string;
  originalValue?: string;
  fileName?: string;
  existingCropData?: CropMetadata;
  /**
   * Hand the finished image to the host.
   *
   * May return a promise: a host that owns the upload (`uploadToR2={false}` —
   * Create Plan's logo) awaits it here. The modal keeps its trigger preview's
   * busy overlay up while that promise is pending, so the spinner covers the
   * upload instead of appearing afterwards, when the stored key loads.
   */
  onChange: (
    value: string,
    fileName: string,
    headshotData?: any,
    cropData?: CropMetadata,
  ) => void | Promise<void>;
  onRemove: () => void;
  modalDescription?: string;
  // Configuration
  type?: ImageEditorType;
  customConfig?: Partial<ImageEditorConfig>;
  tip?: string;
  previewTitle?: string;
  previewText?: string;
  modalTitle?: string; // Custom modal title
  // UI props
  placeholder?: string;
  destructive?: boolean;
  icon?: React.ReactNode;
  saveButtonText?: string; // Custom save button text

  // Modal state
  isOpen?: boolean;
  onClose?: () => void;
  // Default scale multiplier (e.g., 1.4 for 140%)
  defaultScale?: number;
  autoSizeOnOpen?: boolean;
  // Hide "Perfect" message
  hidePerfectMessage?: boolean;
  forceCircularGuidelines?: boolean;

  /**
   * Explicit per-call-site opt-in / opt-out for logo background removal.
   *
   * Wins over `customConfig.allowBackgroundRemoval` and over the shared type
   * default, so a slot that reuses the `normalizer` type for a non-logo image
   * (a hero background, an inner header image) can switch it off, and a logo slot
   * can assert it on, without inventing a new editor type.
   */
  allowBackgroundRemoval?: boolean;

  /**
   * Explicit per-call-site opt-in for the header-logo export crop. See
   * `ImageEditorConfig.normalizeLogoForHeader`. Wins over
   * `customConfig.normalizeLogoForHeader` and over the shared type default.
   */
  normalizeLogoForHeader?: boolean;

  /**
   * Immediate data URL for the trigger-area preview.
   * When provided, the trigger shows this data URL instead of waiting for
   * the async R2 URL resolution via useBrandingImageUrl(value).
   * This eliminates the preview delay when the caller already has a data URL
   * (e.g. from a previous upload or the editor crop output).
   */
  previewDataUrl?: string;
  /** Fired when the modal starts/finishes uploading the edited image to R2. */
  onUploadStateChange?: (uploading: boolean) => void;

  /**
   * Whether the modal should upload the crop itself, to the ADVISOR folder
   * (`uploads/advisor/…`), and hand the caller that key with a second `onChange`.
   *
   * Plan branding (a plan's Company Logo) must NOT take that key: its caller
   * uploads through `uploadBrandingToR2` into `plans/{planId}/branding/logo/…`,
   * and the modal's second `onChange` used to overwrite that plan-scoped key
   * with the advisor-folder one. Those callers pass `false` and own the upload.
   *
   * Default `true` — a contact logo or an advisor headshot/logo has no plan, so
   * the modal is the only thing that can store it.
   */
  uploadToR2?: boolean;
}

async function validateImage(
  file: File,
  maxFileSize: number,
  minResolution: number,
  acceptedTypes: string[],
): Promise<{ valid: boolean; message?: string }> {
  // Check file type
  const fileExtension = "." + file.name.split(".").pop()?.toLowerCase();
  if (!acceptedTypes.includes(fileExtension)) {
    return {
      valid: false,
      message: `Please upload a ${acceptedTypes.join(", ")} file.`,
    };
  }

  // Check file size
  if (file.size > maxFileSize) {
    return {
      valid: false,
      message: `File size must be less than ${Math.round(
        maxFileSize / 1024 / 1024,
      )}MB`,
    };
  }

  // Skip resolution check for SVG
  if (file.type === "image/svg+xml") {
    return { valid: true };
  }

  if (minResolution === 0) {
    return { valid: true };
  }

  // Check image resolution
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      if (img.width < minResolution || img.height < minResolution) {
        resolve({
          valid: false,
          message: `Image must be at least ${minResolution}x${minResolution} pixels`,
        });
      } else {
        resolve({ valid: true });
      }
    };
    img.onerror = () => {
      resolve({ valid: false, message: "Invalid image file" });
    };
    img.src = URL.createObjectURL(file);
  });
}

export function UniversalImageEditorModal({
  value,
  originalValue,
  fileName,
  existingCropData,
  onChange,
  onRemove,
  modalDescription,
  tip,
  previewTitle,
  previewText,
  modalTitle,
  type = "custom",
  customConfig = {},
  placeholder = "Upload Image",
  destructive = false,
  icon,
  saveButtonText,
  isOpen: externalIsOpen,
  onClose: externalOnClose,
  defaultScale = 1,
  autoSizeOnOpen = false,
  hidePerfectMessage = false,
  forceCircularGuidelines = false,
  allowBackgroundRemoval,
  normalizeLogoForHeader: normalizeLogoForHeaderProp,
  previewDataUrl,
  onUploadStateChange,
  uploadToR2 = true,
}: UniversalImageEditorModalProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fabricCanvasRef = useRef<Canvas | null>(null);
  const isInitializedRef = useRef(false);
  const autoSizeInitializedRef = useRef(false);
  // Set when the user picks a file in this session. It makes the freshly chosen
  // image win over the parent's `value`, which would otherwise overwrite it the
  // moment the modal opens — see the value effect below. Reset on close so the
  // next open loads `value` again.
  const fileSelectionRef = useRef(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const [originalImageSrc, setOriginalImageSrc] = useState<string | null>(null);

  // Canvas layout mode state (must be declared before config)
  const [canvasMode, setCanvasMode] = useState<"normal" | "compact">("normal");

  // Merge config with custom overrides
  const baseConfig = {
    ...IMAGE_EDITOR_CONFIGS[type],
    ...customConfig,
  };

  // Update preview sizes based on canvas mode
  const config: ImageEditorConfig = {
    ...baseConfig,
    // Precedence: this call site's prop > customConfig > the shared type default.
    // `baseConfig` already folds in customConfig, so a single nullish coalesce
    // gives the prop the final say while leaving every existing call site on the
    // type-based behaviour.
    allowBackgroundRemoval:
      allowBackgroundRemoval ?? baseConfig.allowBackgroundRemoval,
    // Same precedence: this call site's prop > customConfig > the shared type
    // default (which opts the `logo` type in and leaves `normalizer` out).
    normalizeLogoForHeader:
      normalizeLogoForHeaderProp ?? baseConfig.normalizeLogoForHeader ?? false,
    previewSizes: {
      ...baseConfig.previewSizes,
      rectangular: { width: 300, height: 250 },
      custom:
        canvasMode === "compact"
          ? { width: 500, height: 80 }
          : { width: 300, height: 250 },
    },
  };

  // Internal modal state (for standalone usage)
  const [internalModalOpen, setInternalModalOpen] = useState(false);
  const [imageSrc, setImageSrc] = useState<string | null>(null);
  const [scale, setScale] = useState(1);
  const [flipHorizontal, setFlipHorizontal] = useState(false);
  const [flipVertical, setFlipVertical] = useState(false);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isZipPickerOpen, setIsZipPickerOpen] = useState(false);
  // Opens the saved-library picker directly, with no .zip in hand.
  const [isLibraryPickerOpen, setIsLibraryPickerOpen] = useState(false);
  // "From Library" only makes sense once the advisor has kept something.
  const hasLibrary = useProfileLibraryAvailability("image");
  const [pendingZipImages, setPendingZipImages] = useState<
    ExtractedFile[] | null
  >(null);
  // Documents found in the same archive — listed read-only by the picker.
  const [pendingZipDocuments, setPendingZipDocuments] = useState<
    ExtractedFile[]
  >([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  /**
   * True while the BACKGROUND R2 upload runs after Save.
   *
   * The modal hands the data URL over and closes immediately, so without this the
   * trigger's preview showed the finished image with no hint that the upload was
   * still going — the spinner only appeared when the stored key loaded. The
   * overlay below sits on the trigger preview for the whole upload.
   */
  const [isUploadingToR2, setIsUploadingToR2] = useState(false);
  // Confirmation dialog states
  const [showBoundaryConfirm, setShowBoundaryConfirm] = useState(false);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  // Lets handleSave skip the boundary confirm after the user confirms in the dialog
  const boundarySaveRef = useRef(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [showGuidelines, setShowGuidelines] = useState(true);
  const [isBeyondMaxAspectRatio, setIsBeyondMaxAspectRatio] = useState(false);
  const [detectedAspectRatio, setDetectedAspectRatio] = useState<number | null>(
    null,
  );

  const [minScale, setMinScale] = useState(1);
  const [maxScale, setMaxScale] = useState(1);
  const [isHeadshotCropped, setIsHeadshotCropped] = useState(false);
  const [isOutsideSafeZone, setIsOutsideSafeZone] = useState(false);
  const [isNearDottedLine, setIsNearDottedLine] = useState(false);
  const [isTooSmall, setIsTooSmall] = useState(false);
  const [isOutsideDottedLine, setIsOutsideDottedLine] = useState(false);
  const [hasTooMuchBlankSpace, setHasTooMuchBlankSpace] = useState(false);
  const [isNotScaledEnough, setIsNotScaledEnough] = useState(false);
  const [baseScale, setBaseScale] = useState(1);

  // --- Logo background removal ---
  // Button-driven: the removal runs from the Remove Background button and from the
  // offer dialog's confirm, nowhere else. What used to be the user's two knobs —
  // tolerance and trim — are now the locked BACKGROUND_REMOVAL_* constants, so this
  // state holds only what the last run reported. The model itself is on the server, so
  // there is no download to track here either. See plans/logo-background-removal.md.
  const [bgRemoval, setBgRemoval] = useState<{
    isProcessing: boolean;
    isRemoved: boolean;
    artworkRisk: boolean;
    info: string | null;
    error: string | null;
  }>({
    isProcessing: false,
    isRemoved: false,
    artworkRisk: false,
    info: null,
    error: null,
  });

  // True when the source file is an SVG. Vector logos already carry their own
  // transparency, so the control is replaced by an explanatory note.
  const [sourceIsSvg, setSourceIsSvg] = useState(false);

  /**
   * True when the currently loaded image already contains transparent pixels.
   *
   * Read from the source's alpha channel up front so the toolbar can hide Remove
   * Background for a logo that is already transparent — there would be nothing to
   * remove — rather than inviting a run that can only report a no-op. Ignored
   * once a removal has been applied (`bgRemoval.isRemoved`), so the toolbar keeps
   * offering Undo.
   */
  const [sourceIsTransparent, setSourceIsTransparent] = useState(false);

  /**
   * The name of the file the advisor picked in this session.
   *
   * Held in state rather than read back off the input element: `handleFileChange`
   * clears the input (so the same file can be re-picked), which would have taken
   * the name with it — the display name and the saved name both read from here
   * now. Set in `processImageFile`, so the drag-and-drop path is covered too.
   */
  const [pickedFileName, setPickedFileName] = useState<string | null>(null);

  /**
   * Set when an uploaded logo arrives with a detectable backdrop, so the offer
   * dialog can name the colour it found. Null means nothing to ask about — it is
   * never populated for an image that was not just picked.
   */
  const [bgPrompt, setBgPrompt] = useState<BackgroundDetection | null>(null);

  /** Source string already offered the prompt. Records the upload as soon as the
   *  question is asked, and each processed source in `applySourceImage`, so the
   *  question is asked once per picked file and never for a re-seeded canvas. */
  const bgPromptedForRef = useRef<string | null>(null);

  /**
   * Before/after pair shown inside the offer dialog. `before` is the untouched
   * upload; `result` is the removal the dialog is offering, kept whole rather than
   * as a bare data URL so confirming can apply precisely what was previewed.
   *
   * `status` describes the pair's own work. The removal takes long enough to see on
   * a large logo, so the dialog is told the panes are pending from the first frame
   * rather than rendering an empty slot that fills in late; and when the work fails
   * the dialog can say so instead of showing nothing. A preview is an aid, not the
   * feature — a failure is reported, never allowed to block the offer.
   */
  const [bgPromptPreview, setBgPromptPreview] = useState<{
    before: string;
    status: "loading" | "ready" | "failed";
    result: RemovalResult | null;
    /**
     * Which engine produced `result`. The confirm only reuses it when it matches the
     * engine the confirm itself will run, so a quick colour preview can never be
     * passed off as the model's result.
     */
    engine: "ai" | "colour";
  } | null>(null);

  // Gates the canvas-init effect while a re-seed is pending, so the canvas is not
  // rebuilt with the previous bitmap's dimensions before the mode-detection
  // effect has measured the new bitmap's aspect ratio.
  const reseedPendingRef = useRef(false);

  // Set when a re-seed should be followed by an auto-size. A re-seed rebuilds the
  // Fabric canvas asynchronously, so the fit has to wait until the new object
  // exists — see the effect next to `autoSizeImage`.
  const pendingAutoSizeRef = useRef(false);

  // Responsive canvas dimensions
  const [responsiveCanvasWidth, setResponsiveCanvasWidth] = useState(
    config.canvasWidth, // Always 600px
  );
  const [responsiveCanvasHeight, setResponsiveCanvasHeight] = useState(
    canvasMode === "compact" ? 300 : config.canvasHeight,
  );

  // Resolve R2 branding keys to displayable URLs for the trigger area preview.
  // If the caller provides a previewDataUrl (e.g. a cached data URL from initial
  // upload or the editor crop output), use it immediately to avoid waiting for
  // the async R2 URL resolution — which can cause a visible flash/delay.
  const { url: displayUrl } = useBrandingImageUrl(value);
  const isStoredR2Key = toR2BrandingKey(value) != null;
  // Use `||` (not `??`) for previewDataUrl so an empty string falls through to
  // the R2 proxy / value resolution. An empty previewDataUrl would otherwise
  // produce src="" and a broken image when the caller has no cached preview
  // (e.g. returning to Step 3 before the preview cache is populated).
  const previewSrc =
    previewDataUrl ||
    (isStoredR2Key
      ? displayUrl ?? undefined
      : displayUrl ?? value ?? undefined);

  // Track whether the trigger-area preview image has decoded so a spinner can
  // show until it's ready. Reset synchronously when the source changes (an
  // effect-based reset leaves a frame where the collapsed <img> is painted).
  const [triggerPreviewLoaded, setTriggerPreviewLoaded] = useState(false);
  const [lastPreviewSrc, setLastPreviewSrc] = useState(previewSrc);
  if (previewSrc !== lastPreviewSrc) {
    setLastPreviewSrc(previewSrc);
    setTriggerPreviewLoaded(false);
  }

  // Check if headshot image is cropped (for headshot type only)
  const checkHeadshotCropping = useCallback(() => {
    if (type !== "headshot") return false;

    const canvas = fabricCanvasRef.current;
    if (!canvas) return false;

    const activeObject = canvas.getActiveObject();
    if (!activeObject) return false;

    const canvasWidth = responsiveCanvasWidth;
    const canvasHeight = responsiveCanvasHeight;
    const objBoundingRect = activeObject.getBoundingRect();

    // Check if the image fills the circular area adequately
    // Since we use 0.65 scale factor in preview, the image needs to be large enough
    // to fill the circle without empty spaces
    const circleRadius = Math.min(canvasWidth, canvasHeight) / 2;
    const imageCenterX = objBoundingRect.left + objBoundingRect.width / 2;
    const imageCenterY = objBoundingRect.top + objBoundingRect.height / 2;
    const canvasCenterX = canvasWidth / 2;
    const canvasCenterY = canvasHeight / 2;

    // Calculate the distance from image center to canvas center
    const distanceFromCenter = Math.sqrt(
      Math.pow(imageCenterX - canvasCenterX, 2) +
        Math.pow(imageCenterY - canvasCenterY, 2),
    );

    // Get the actual scale from the fabric object
    const actualScale = activeObject.scaleX || 1;

    // Calculate the actual image dimensions after scaling
    const actualImageWidth = objBoundingRect.width;
    const actualImageHeight = objBoundingRect.height;

    // Calculate how much of the circle the image covers
    const imageCoverageRatio =
      Math.min(actualImageWidth, actualImageHeight) / (circleRadius * 2);

    // Calculate how far the image center is from the canvas center
    const centerOffsetRatio = distanceFromCenter / circleRadius;

    // Calculate if the scaled image (with 0.65 factor) will cover the circle
    const previewScaleFactor = 0.65;
    const previewImageWidth = actualImageWidth / previewScaleFactor;
    const previewImageHeight = actualImageHeight / previewScaleFactor;

    // Calculate the preview image center position
    const previewImageCenterX =
      canvasCenterX + (imageCenterX - canvasCenterX) / previewScaleFactor;
    const previewImageCenterY =
      canvasCenterY + (imageCenterY - canvasCenterY) / previewScaleFactor;

    // Check if preview image covers the circle
    const previewLeft = previewImageCenterX - previewImageWidth / 2;
    const previewRight = previewImageCenterX + previewImageWidth / 2;
    const previewTop = previewImageCenterY - previewImageHeight / 2;
    const previewBottom = previewImageCenterY + previewImageHeight / 2;

    const circleLeft = canvasCenterX - circleRadius;
    const circleRight = canvasCenterX + circleRadius;
    const circleTop = canvasCenterY - circleRadius;
    const circleBottom = canvasCenterY + circleRadius;

    // Check if preview image covers the circle (with small tolerance)
    const previewCoversCircle =
      previewLeft <= circleLeft + 10 &&
      previewRight >= circleRight - 10 &&
      previewTop <= circleTop + 10 &&
      previewBottom >= circleBottom - 10;

    // Show warning only if:
    // 1. Image is very small (covers less than 30% of circle)
    // 2. Image is very far from center (offset more than 70% of radius)
    // 3. Preview won't cover the circle
    const isTooSmall = imageCoverageRatio < 0.3;
    const isTooFarFromCenter = centerOffsetRatio > 0.7;

    return isTooSmall || isTooFarFromCenter || !previewCoversCircle;
  }, [type, responsiveCanvasWidth, responsiveCanvasHeight]);

  // Use external modal state if provided, otherwise use internal.
  // Also allow internal modal open to override external closed state
  // (e.g., when a file is selected via the trigger in controlled mode).
  const modalOpen =
    externalIsOpen !== undefined
      ? externalIsOpen || internalModalOpen
      : internalModalOpen;
  const handleClose = () => {
    setInternalModalOpen(false);
    if (externalOnClose) externalOnClose();
  };

  /**
   * The geometry the editor opened with — the baseline for the "did the advisor
   * actually change anything?" check.
   *
   * Captured once the canvas is framed (after an auto-size-on-open, when there
   * is one) rather than on every edit, so an untouched editor cancels silently
   * while a real drag or resize asks first.
   */
  const pristineGeometryRef = useRef<{
    scale: number;
    left: number;
    top: number;
  } | null>(null);

  const capturePristineGeometry = useCallback(() => {
    const object = fabricCanvasRef.current?.getActiveObject();
    if (!object) return;
    pristineGeometryRef.current = {
      scale: object.scaleX || 1,
      left: object.left || 0,
      top: object.top || 0,
    };
  }, []);

  /**
   * Whether the crop or the scale has changed since the editor opened.
   *
   * Position counts as much as scale: the crop is where the guide meets the
   * artwork, so dragging the image changes the saved result exactly as resizing
   * does. Comparing against the opening geometry — rather than latching a
   * "dirty" flag — also means a Reset back to that framing is correctly not a
   * change.
   */
  const hasUnsavedEdits = useCallback(() => {
    const pristine = pristineGeometryRef.current;
    const object = fabricCanvasRef.current?.getActiveObject();
    if (!pristine || !object) return false;
    const MOVE_TOLERANCE_PX = 1;
    return (
      Math.abs((object.scaleX || 1) - pristine.scale) > 0.0001 ||
      Math.abs((object.left || 0) - pristine.left) > MOVE_TOLERANCE_PX ||
      Math.abs((object.top || 0) - pristine.top) > MOVE_TOLERANCE_PX
    );
  }, []);

  /**
   * The name the preview shows — the same name the save will use, so the advisor
   * can see which file they are looking at, and recognise it in the card
   * afterwards. See `editorOutputFileName`.
   */
  const previewFileName = editorOutputFileName(
    pickedFileName || fileName || "",
    type === "headshot"
      ? "headshot.png"
      : type === "logo"
      ? "logo.png"
      : "image.png",
  );

  /**
   * The name shown on the trigger's preview — the stored name for this slot,
   * which is already the advisor's own file (or "Default image" for a gallery
   * pick) because the save path writes it through `editorOutputFileName`. The
   * helper still runs over it so a legacy `default-image.<ext>` stored before
   * that rule existed reads properly too. Empty when nothing is stored, so the
   * line simply doesn't render.
   */
  const triggerFileName = editorOutputFileName(fileName || "", "");

  // Canvas dimensions are fixed to the type's configured size (set by the
  // canvas-mode detection effect below). We intentionally do NOT size the canvas
  // from the viewport / window.resize — browser zoom changes innerWidth/innerHeight,
  // which re-ran this calc and produced stale dimensions that positioned the image
  // off-center on re-open.

  // Set imageSrc when modal opens. R2 keys use same-origin /api/r2/object so Fabric avoids CORS failures on presigned R2 URLs.
  useEffect(() => {
    if (!modalOpen) {
      isInitializedRef.current = false;
      fileSelectionRef.current = false;
      setOriginalImageSrc(null);
      setImageSrc(null);
      return;
    }
    if (!value) return;

    // A file the user just selected must not be replaced by the value already
    // saved against this slot. Opening the modal for that selection flips
    // `modalOpen` (a dependency below), which used to re-apply `value` and show
    // the current logo instead of the one just chosen.
    if (fileSelectionRef.current) return;

    const loadable = toFabricImageLoadUrl(value);
    if (!loadable) return;

    setImageSrc(loadable);
    const originalFromCrop = existingCropData?.originalImage;
    const persistedOriginal = originalValue || originalFromCrop || value;
    const loadableOriginal =
      toFabricImageLoadUrl(persistedOriginal) || loadable;
    setOriginalImageSrc(loadableOriginal);
    if (!isInitializedRef.current) {
      generateWarnings(loadable);
    }
  }, [value, originalValue, existingCropData, modalOpen]);

  // Generate warnings based on image properties
  const generateWarnings = (imageSrc: string) => {
    const warnings: string[] = [];

    // Create image to analyze
    const img = new Image();
    img.onload = () => {
      // Check recommended size (900x900+)
      if (img.width < 900 || img.height < 900) {
        warnings.push("Recommendation: 900+ pixels wide");
      }

      // Check for transparency (PNG/SVG have transparency, JPEG doesn't)
      const hasTransparency =
        imageSrc.includes("data:image/png") ||
        imageSrc.includes("data:image/svg");

      // Only warn about transparency for JPEG files
      if (imageSrc.includes("data:image/jpeg")) {
        warnings.push("No transparency — will render on white");
        warnings.push("Background may not be white");
      }

      setWarnings(warnings);
    };

    img.src = imageSrc;
  };

  const computeScaleRange = (
    img: FabricImage,
    baseScale: number,
    hasDefaultScale: boolean = false,
  ) => {
    const photoWidth = img.width || 1;
    const photoHeight = img.height || 1;

    const scaleBase = baseScale;

    // If defaultScale is used, allow larger scaling range
    const maxMultiplier = hasDefaultScale ? 2.5 : 1.4;
    const maxMultiplierWide = hasDefaultScale ? 2.5 : 1.5;

    let maxScale = scaleBase * maxMultiplier;
    let minScale = scaleBase * 0.4;
    if (photoWidth / photoHeight > 2.5) {
      maxScale = scaleBase * maxMultiplierWide;
      minScale = scaleBase * 0.5;
    }

    return { minScale, maxScale, scaleBase };
  };

  const processImageFile = async (file: File) => {
    setError(null);
    setPickedFileName(file.name);

    // Read the file to a data URL FIRST and open the editor with it. The read is
    // local, so the preview is on screen in the same tick and no busy state is
    // needed — validation used to run before this (`await validateImage(...)`),
    // which decodes the image to measure it and therefore held the preview back
    // behind a spinner.
    const reader = new FileReader();
    reader.onload = () => {
      const dataURL = reader.result as string;

      // Claim the working image for this selection before the modal opens, so the
      // value effect (triggered by `modalOpen`) cannot restore the old image.
      fileSelectionRef.current = true;
      setImageSrc(dataURL);
      setOriginalImageSrc(dataURL);
      setSourceIsSvg(
        file.type === "image/svg+xml" || /\.svg$/i.test(file.name || ""),
      );
      generateWarnings(dataURL);
      // Open the modal regardless of mode (standalone or controlled)
      setInternalModalOpen(true);

      // Everything that is not the preview happens in the background, off the
      // critical path: type, size and resolution. Validation only *reports* — a
      // rejected file surfaces its message in the trigger area while the editor
      // stays usable, and nothing has to wait for it either way.
      void validateImage(
        file,
        config.maxFileSize,
        config.minResolution,
        config.acceptedTypes,
      ).then((validation) => {
        if (!validation.valid) setError(validation.message || "Invalid file");
      });
    };
    reader.onerror = () => setError("Could not read that file.");
    reader.readAsDataURL(file);
  };

  // Shared entry point for the file picker AND drag-and-drop. Handles .zip
  // extraction (auto-pick single, thumbnail picker for multiple) and routes the
  // resulting image through the existing validation → crop → save flow.
  const handleFile = async (file: File) => {
    setError(null);

    if (isZipFile(file)) {
      // Unpacking a .zip is genuine work, so this is the one path that keeps a busy
      // state; a plain image goes straight to the preview instead.
      setIsLoading(true);
      try {
        const contents = await extractZipContents(file);
        const extracted = contents.images;
        setIsLoading(false);
        // A lone image is applied straight away — unless the archive also carries
        // documents. Those cannot be uploaded into an image editor, but the
        // advisor should still see them (read-only, in the picker's accordion)
        // before the archive is forgotten.
        if (extracted.length === 1 && contents.documents.length === 0) {
          setPendingZipDocuments([]);
          await processImageFile(extracted[0].file);
          return;
        }
        setPendingZipDocuments(contents.documents);
        setPendingZipImages(extracted);
        setIsZipPickerOpen(true);
        return;
      } catch (err) {
        setError((err as Error).message || "Could not read that .zip file.");
        setIsLoading(false);
        return;
      }
    }

    await processImageFile(file);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Clear the input value to prevent re-triggering
    e.target.value = "";
    await handleFile(file);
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
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleFile(file);
    }
  };

  const handleZipImageSelect = async (image: ExtractedFile) => {
    setIsZipPickerOpen(false);
    setPendingZipImages((prev) => {
      if (prev) revokeZipImagePreviews(prev);
      return null;
    });
    // The read-only list is gone with the archive now that an image was picked.
    revokeZipImagePreviews(pendingZipDocuments);
    setPendingZipDocuments([]);
    await processImageFile(image.file);
  };

  // Generate previews based on configuration
  const generatePreviews = useCallback(() => {
    try {
      const canvas = fabricCanvasRef.current;
      if (!canvas) return;

      const activeObject = canvas.getActiveObject();
      if (!activeObject) return;

      // Temporarily hide guidelines before export
      const objects = canvas.getObjects();
      const guidelines: any[] = [];
      objects.forEach((obj: any) => {
        if (obj.isGuideline) {
          guidelines.push(obj);
          obj.visible = false;
        }
      });

      // Export entire canvas
      const dataURL = canvas.toDataURL({
        format: "png",
        quality: 0.9,
        multiplier: 1,
      });

      // Restore guidelines visibility
      guidelines.forEach((obj) => {
        obj.visible = true;
      });
      canvas.renderAll();

      const newPreviews: Record<string, string> = {};

      config.previewFormats.forEach((format) => {
        const size = config.previewSizes[format];
        if (size) {
          // Header logo: preview the exact image the save path will store, using
          // the same helper and outline, so the preview and the stored logo cannot
          // drift apart.
          if (format === "custom" && config.normalizeLogoForHeader) {
            const rect = computeLogoExportRect({
              artworkBounds: activeObject.getBoundingRect(),
              canvasWidth: canvas.getWidth(),
              canvasHeight: canvas.getHeight(),
              outlineRatio: HEADER_LOGO_OUTLINE_RATIO,
            });
            const headerMultiplier = 3;
            const headerCanvas = document.createElement("canvas");
            headerCanvas.width = Math.max(
              1,
              Math.round(rect.dw * headerMultiplier),
            );
            headerCanvas.height = Math.max(
              1,
              Math.round(rect.dh * headerMultiplier),
            );
            const headerCtx = headerCanvas.getContext("2d");
            if (headerCtx) {
              const headerImg = new Image();
              headerImg.onload = () => {
                headerCtx.imageSmoothingEnabled = true;
                headerCtx.imageSmoothingQuality = "high";
                headerCtx.drawImage(
                  headerImg,
                  rect.sx,
                  rect.sy,
                  rect.sw,
                  rect.sh,
                  0,
                  0,
                  headerCanvas.width,
                  headerCanvas.height,
                );
                newPreviews[format] = headerCanvas.toDataURL("image/png", 0.9);
                setPreviews({ ...newPreviews });
              };
              headerImg.src = dataURL;
            }
            return;
          }
          // For rectangular, preserve existing preview in compact mode (but generate first time)
          if (
            format === "rectangular" &&
            canvasMode === "compact" &&
            previews["rectangular"]
          ) {
            // Preserve existing rectangular preview in compact mode
            newPreviews["rectangular"] = previews["rectangular"];
            return;
          }

          // Create preview with specific size
          const tempCanvas = document.createElement("canvas");
          const tempCtx = tempCanvas.getContext("2d");
          if (tempCtx) {
            // Use 3x multiplier for higher resolution and better quality
            const multiplier = 3;
            tempCanvas.width = size.width * multiplier;
            tempCanvas.height = size.height * multiplier;

            const img = new Image();
            img.onload = () => {
              // Enable high quality image smoothing
              tempCtx.imageSmoothingEnabled = true;
              tempCtx.imageSmoothingQuality = "high";

              // Scale context for high-res rendering
              tempCtx.scale(multiplier, multiplier);

              if (format === "circle") {
                const scaleFactor = 0.65;
                const scaledWidth = size.width / scaleFactor;
                const scaledHeight = size.height / scaleFactor;

                // Center the scaled image
                const offsetX = (size.width - scaledWidth) / 2;
                const offsetY = (size.height - scaledHeight) / 2;

                // Create circular mask
                tempCtx.beginPath();
                tempCtx.arc(
                  size.width / 2,
                  size.height / 2,
                  size.width / 2,
                  0,
                  2 * Math.PI,
                );
                tempCtx.clip();

                // Draw the scaled image (showing more of the original)
                tempCtx.drawImage(
                  img,
                  offsetX,
                  offsetY,
                  scaledWidth,
                  scaledHeight,
                );
              } else if (format === "square") {
                // For square, also use a larger source area to get more photo content
                // Use 0.6 scale factor to show more of the original image (zoom out effect)
                const scaleFactor = 0.65;
                const scaledWidth = size.width / scaleFactor;
                const scaledHeight = size.height / scaleFactor;

                // Center the scaled image
                const offsetX = (size.width - scaledWidth) / 2;
                const offsetY = (size.height - scaledHeight) / 2;

                // Draw the scaled image (showing more of the original)
                tempCtx.drawImage(
                  img,
                  offsetX,
                  offsetY,
                  scaledWidth,
                  scaledHeight,
                );
              } else {
                // For rectangular format, maintain aspect ratio
                const imgAspectRatio = img.width / img.height;
                const previewAspectRatio = size.width / size.height;

                let drawWidth = size.width;
                let drawHeight = size.height;
                let offsetX = 0;
                let offsetY = 0;

                if (imgAspectRatio > previewAspectRatio) {
                  // Image is wider than preview - fit to width
                  drawHeight = size.width / imgAspectRatio;
                  offsetY = (size.height - drawHeight) / 2;
                } else {
                  // Image is taller than preview - fit to height
                  drawWidth = size.height * imgAspectRatio;
                  offsetX = (size.width - drawWidth) / 2;
                }

                tempCtx.drawImage(img, offsetX, offsetY, drawWidth, drawHeight);
              }
              newPreviews[format] = tempCanvas.toDataURL("image/png", 0.9);
              setPreviews({ ...newPreviews });
            };
            img.src = dataURL;
          }
        }
      });
    } catch (error) {
      console.error("Error generating previews:", error);
    }
  }, [
    config.previewFormats,
    config.previewSizes,
    config.normalizeLogoForHeader,
  ]);

  // Draw safe zone and guidelines
  const drawSafeZoneAndGuidelines = useCallback(() => {
    const canvas = fabricCanvasRef.current;
    if (!canvas) return;

    // Remove existing guidelines
    const objects = canvas.getObjects();
    objects.forEach((obj: any) => {
      if (obj.isGuideline) {
        canvas.remove(obj);
      }
    });

    const canvasWidth = responsiveCanvasWidth;
    const canvasHeight = responsiveCanvasHeight;

    // Import Rect and Line from fabric
    const { Rect, Line } = require("fabric");

    // 3. Draw center guidelines if enabled
    if (showGuidelines) {
      // Horizontal center line
      const hLine = new Line(
        [0, canvasHeight / 2, canvasWidth, canvasHeight / 2],
        {
          stroke: "#9ca3af",
          strokeWidth: 1,
          strokeDashArray: [3, 3],
          selectable: false,
          evented: false,
          isGuideline: true,
        },
      );
      canvas.add(hLine);
      if (typeof (canvas as any).bringObjectToFront === "function") {
        (canvas as any).bringObjectToFront(hLine);
      }

      // Vertical center line
      const vLine = new Line(
        [canvasWidth / 2, 0, canvasWidth / 2, canvasHeight],
        {
          stroke: "#9ca3af",
          strokeWidth: 1,
          strokeDashArray: [3, 3],
          selectable: false,
          evented: false,
          isGuideline: true,
        },
      );
      canvas.add(vLine);
      if (typeof (canvas as any).bringObjectToFront === "function") {
        (canvas as any).bringObjectToFront(vLine);
      }
    }

    canvas.renderAll();
  }, [
    config,
    type,
    showGuidelines,
    isOutsideSafeZone,
    isNearDottedLine,
    isTooSmall,
    isOutsideDottedLine,
    responsiveCanvasWidth,
    responsiveCanvasHeight,
  ]);

  const checkSafeZone = useCallback(() => {
    const canvas = fabricCanvasRef.current;
    if (!canvas) return;

    const obj = canvas.getActiveObject();
    if (!obj) return;

    const cw = responsiveCanvasWidth;
    const ch = responsiveCanvasHeight;

    const r = obj.getBoundingRect();
    const baseW = Math.max(1, r.width);
    const baseH = Math.max(1, r.height);
    const ar = baseW / baseH;

    // Use custom padding if provided, otherwise calculate defaults
    const safePad = config.safeZonePadding ?? Math.min(cw, ch) * 0.1;
    const innerPad = config.innerPadding ?? safePad * 0.5;

    // Stationary guideline boundaries — computed from canvas dimensions only,
    // never from the image's current size. This keeps the guidelines fixed
    // while the user scales/repositions the image.
    const dottedW = Math.round(cw - 2 * (safePad + innerPad));
    const dottedH = Math.round(ch - 2 * (safePad + innerPad));
    const dottedLeft = Math.round((cw - dottedW) / 2);
    const dottedTop = Math.round((ch - dottedH) / 2);
    const dottedRight = dottedLeft + dottedW;
    const dottedBottom = dottedTop + dottedH;

    /**
     * The dotted rect grown by `AUTO_SIZE_OVERSHOOT` — what the comparisons below
     * measure against.
     *
     * Auto-size deliberately finishes a little *past* the dotted line, so an image
     * the button just fitted would otherwise read as outside the recommended
     * frame: `isPerfect` would go false, the green "Perfect!" confirmation would
     * vanish and the dotted guide would lose its green tint even though the image
     * covers it. Measuring against the grown rect keeps all of those states
     * meaning "the image reaches the line". The line the user actually sees is
     * unchanged — it is painted from its own geometry in `drawGuidelinesOverlay`.
     */
    const fitSlackX = dottedW * AUTO_SIZE_OVERSHOOT;
    const fitSlackY = dottedH * AUTO_SIZE_OVERSHOOT;
    const fitLeft = dottedLeft - fitSlackX;
    const fitTop = dottedTop - fitSlackY;
    const fitRight = dottedRight + fitSlackX;
    const fitBottom = dottedBottom + fitSlackY;

    const solidLeft = Math.round(safePad);
    const solidTop = Math.round(safePad);
    const solidW = Math.round(cw - 2 * safePad);
    const solidH = Math.round(ch - 2 * safePad);
    const solidRight = solidLeft + solidW;
    const solidBottom = solidTop + solidH;

    const objLeft = r.left;
    const objTop = r.top;
    const objW = r.width;
    const objH = r.height;
    const objRight = objLeft + objW;
    const objBottom = objTop + objH;
    const tol = Math.max(
      2,
      Math.round((0.001 * Math.min(cw, ch)) / (window.devicePixelRatio || 1)),
    );

    const isTouchingSolidLine =
      objLeft <= solidLeft ||
      objTop <= solidTop ||
      objRight >= solidRight ||
      objBottom >= solidBottom;

    // Measured to the grown rect — see `fitLeft` above.
    const isOutsideDottedLine =
      objLeft < fitLeft ||
      objTop < fitTop ||
      objRight > fitRight + tol ||
      objBottom > fitBottom + tol;

    const baseDim = Math.min(cw, ch);
    const posTol = Math.max(3, 0.012 * baseDim);
    const sizeTolX = Math.max(3, 0.012 * dottedW);
    const sizeTolY = Math.max(3, 0.012 * dottedH);
    const centerTol = Math.max(3, 0.012 * baseDim);

    // Measured to the grown rect — see `fitLeft` above.
    const dL = Math.abs(objLeft - fitLeft);
    const dR = Math.abs(objRight - fitRight);
    const dT = Math.abs(objTop - fitTop);
    const dB = Math.abs(objBottom - fitBottom);

    const nearXEdges = dL <= posTol && dR <= posTol;
    const nearYEdges = dT <= posTol && dB <= posTol;

    const nearW = Math.abs(objW - dottedW) <= sizeTolX;
    const nearH = Math.abs(objH - dottedH) <= sizeTolY;

    const objCX = (objLeft + objRight) / 2;
    const objCY = (objTop + objBottom) / 2;
    const dotCX = (dottedLeft + dottedRight) / 2;
    const dotCY = (dottedTop + dottedBottom) / 2;
    const nearCenter =
      Math.abs(objCX - dotCX) <= centerTol &&
      Math.abs(objCY - dotCY) <= centerTol;

    const objCenter = (obj as any).getCenterPoint
      ? (obj as any).getCenterPoint()
      : { x: r.left + r.width / 2, y: r.top + r.height / 2 };

    const EDGE_INSET_ASSUMED = 5;
    // For wide images, use larger tolerance since they scale to fit height
    const edgeTolerance =
      ar > 2.5
        ? Math.max(EDGE_INSET_ASSUMED, Math.min(15, dottedH * 0.05))
        : EDGE_INSET_ASSUMED;

    // For normal images (ar <= 2.5), use relaxed tolerance for left/right edges after auto-size
    const normalImageTolerance =
      ar <= 2.5
        ? Math.max(edgeTolerance, Math.min(20, dottedW * 0.08))
        : edgeTolerance;

    const touchesLeft = dL <= normalImageTolerance;
    const touchesRight = dR <= normalImageTolerance;
    const touchesLR = touchesLeft && touchesRight;
    const touchesLRRelaxed =
      ar <= 2.5
        ? dL <= normalImageTolerance && dR <= normalImageTolerance
        : touchesLR;

    const touchesTop = dT <= edgeTolerance;
    const touchesBottom = dB <= edgeTolerance;
    const touchesTB = touchesTop && touchesBottom;

    const objCY1 = objCenter.y;

    // For normal images, use larger tolerance for vertical centering
    const centerTolY =
      ar <= 2.5 ? Math.max(5, 0.03 * dottedH) : Math.max(3, 0.02 * dottedH);
    // For wide images, use larger tolerance for horizontal centering
    const centerTolX =
      ar > 2.5 ? Math.max(5, 0.03 * dottedW) : Math.max(3, 0.02 * dottedW);

    const nearCenterY = Math.abs(objCY1 - dotCY) <= centerTolY;
    const nearCenterX = Math.abs(objCX - dotCX) <= centerTolX;

    // For wide images (ar > 2.5), check if it touches top/bottom edges and is centered horizontally
    // For normal images, check if it touches left/right edges and is centered vertically
    // Use relaxed tolerance for wide images after auto-size
    const wideImageTolerance =
      ar > 2.5
        ? Math.max(edgeTolerance, Math.min(20, dottedH * 0.08))
        : edgeTolerance;
    const touchesTBRelaxed =
      ar > 2.5
        ? dT <= wideImageTolerance && dB <= wideImageTolerance
        : touchesTB;

    const isPerfect =
      !isTouchingSolidLine &&
      !isOutsideDottedLine &&
      ((ar > 2.5 && touchesTBRelaxed && nearCenterX) ||
        (ar <= 2.5 && touchesLRRelaxed && nearCenterY));

    // For wide images (ar > 2.5), check if it's properly positioned
    // (touches top/bottom edges and is centered horizontally)
    const isWideImageProperlySized =
      ar > 2.5 && touchesTBRelaxed && nearCenterX;

    // For normal images (ar <= 2.5), check if it's properly positioned
    // (touches left/right edges and is centered vertically)
    const isNormalImageProperlySized =
      ar <= 2.5 && touchesLRRelaxed && nearCenterY;

    const largeAndOutsideSafe = isOutsideDottedLine && isTouchingSolidLine;
    const largeButNotCentered =
      isOutsideDottedLine && !isTouchingSolidLine && !nearCenter;

    // For wide images (ar > 2.5), check if it's too small based on vertical edges
    // For normal images, check if it's too small based on horizontal edges
    const tooSmallInsideDotted =
      (type === "logo" || type === "normalizer") &&
      !isTouchingSolidLine &&
      !isOutsideDottedLine &&
      !isPerfect &&
      !isWideImageProperlySized &&
      !isNormalImageProperlySized &&
      ((ar > 2.5 && (!touchesTBRelaxed || !nearCenterX)) ||
        (ar <= 2.5 && (!touchesLRRelaxed || !nearCenterY)));

    // For wide images (ar > 2.5), check if it touches top/bottom edges
    // For normal images, check if it touches left/right edges
    const notTouchingTwoEdges =
      (type === "logo" || type === "normalizer") &&
      !isTouchingSolidLine &&
      !isOutsideDottedLine &&
      ((ar > 2.5 && !touchesTBRelaxed) || (ar <= 2.5 && !touchesLRRelaxed));

    setIsOutsideSafeZone(isTouchingSolidLine); // SOLID
    setIsOutsideDottedLine(largeButNotCentered || largeAndOutsideSafe); // DOTTED
    // For both wide and normal images, consider properly sized as "near dotted line" (perfect)
    setIsNearDottedLine(
      isPerfect || isWideImageProperlySized || isNormalImageProperlySized,
    );

    setIsTooSmall(type === "headshot" ? false : !!tooSmallInsideDotted);

    // Don't show "too much blank space" if:
    // 1. It's perfect
    // 2. For wide images: it touches top/bottom and is centered horizontally
    // 3. For normal images: it touches left/right and is centered vertically
    const shouldShowTooMuchBlankSpace =
      type !== "headshot" &&
      tooSmallInsideDotted &&
      !isPerfect &&
      !isWideImageProperlySized &&
      !isNormalImageProperlySized;

    setHasTooMuchBlankSpace(shouldShowTooMuchBlankSpace);
    setIsNotScaledEnough(
      type === "headshot"
        ? false
        : !!(
            notTouchingTwoEdges &&
            !isPerfect &&
            !isWideImageProperlySized &&
            !isNormalImageProperlySized
          ),
    );

    if (type === "headshot") {
      setIsHeadshotCropped(checkHeadshotCropping());
    } else {
      setIsHeadshotCropped(false);
    }
  }, [
    fabricCanvasRef,
    responsiveCanvasWidth,
    responsiveCanvasHeight,
    type,
    checkHeadshotCropping,
  ]);

  // Auto-detect image orientation and set canvas mode BEFORE canvas initialization
  const [isDetectingMode, setIsDetectingMode] = useState(true);

  useEffect(() => {
    if (imageSrc && !fabricCanvasRef.current) {
      setIsDetectingMode(true);
      const img = new Image();
      img.onload = () => {
        const imageAspectRatio = img.width / img.height;
        // If image is significantly wider than tall (aspect ratio > 1.5), use compact mode
        if (imageAspectRatio > 1.5) {
          setCanvasMode("compact");
          // Update responsive canvas dimensions for compact mode
          setResponsiveCanvasWidth(700);
          setResponsiveCanvasHeight(300);
        } else {
          setCanvasMode("normal");
          // Update responsive canvas dimensions for normal mode
          setResponsiveCanvasWidth(config.canvasWidth);
          setResponsiveCanvasHeight(config.canvasHeight);
        }
        // Dimensions are now correct, so a pending re-seed may build the canvas.
        reseedPendingRef.current = false;
        setIsDetectingMode(false);
      };
      img.onerror = () => {
        reseedPendingRef.current = false;
        setIsDetectingMode(false);
      };
      img.src = imageSrc;
    }
  }, [imageSrc, type, config.canvasWidth, config.canvasHeight]);

  // Initialize Fabric.js canvas
  useEffect(() => {
    if (
      modalOpen &&
      imageSrc &&
      canvasRef.current &&
      !fabricCanvasRef.current &&
      !isDetectingMode &&
      !reseedPendingRef.current
    ) {
      // Ignore a load that resolves after this effect was cleaned up (e.g. the
      // canvas was rebuilt at a new size or the modal closed).
      let cancelled = false;
      const canvas = new Canvas(canvasRef.current, {
        width: responsiveCanvasWidth,
        height: responsiveCanvasHeight,
        backgroundColor: "transparent",
      });

      fabricCanvasRef.current = canvas;

      FabricImage.fromURL(imageSrc).then((img: FabricImage) => {
        if (img && !cancelled && fabricCanvasRef.current === canvas) {
          // Compute aspect ratio and set max-AR warning for logos/normalizer
          if (type === "logo" || type === "normalizer") {
            const originalW = img.width || 1;
            const originalH = img.height || 1;
            const objAR = originalW / originalH;
            const maxAR = 350 / 140; // ≈ 2.5
            setDetectedAspectRatio(objAR);
            setIsBeyondMaxAspectRatio(objAR > maxAR);
          } else {
            setDetectedAspectRatio(null);
            setIsBeyondMaxAspectRatio(false);
          }

          const canvasWidth = responsiveCanvasWidth;
          const canvasHeight = responsiveCanvasHeight;
          // Use custom padding if provided, otherwise calculate defaults
          const safeZonePadding =
            config.safeZonePadding ?? Math.min(canvasWidth, canvasHeight) * 0.1; // solid border
          const innerPadding = config.innerPadding ?? safeZonePadding * 0.5; // Additional padding for dotted line

          const dottedLeft = safeZonePadding + innerPadding;
          const dottedTop = safeZonePadding + innerPadding;
          const dottedRight = canvasWidth - (safeZonePadding + innerPadding);
          const dottedBottom = canvasHeight - (safeZonePadding + innerPadding);

          const dottedWidth = dottedRight - dottedLeft;
          const dottedHeight = dottedBottom - dottedTop;

          // Calculate solid line dimensions
          const solidWidth = canvasWidth - 2 * safeZonePadding;
          const solidHeight = canvasHeight - 2 * safeZonePadding;

          // --- Auto scale to dotted or solid area ---
          const marginPx = 2;
          // If fitToSolidLine is true, use solid dimensions; otherwise use dotted
          const targetWidth = config.fitToSolidLine ? solidWidth : dottedWidth;
          const targetHeight = config.fitToSolidLine
            ? solidHeight
            : dottedHeight;
          const adjustedWidth = Math.max(0, targetWidth - marginPx * 2);
          const adjustedHeight = Math.max(0, targetHeight - marginPx * 2);

          const scaleX = adjustedWidth / (img.width || 1);
          const scaleY = adjustedHeight / (img.height || 1);

          // Calculate image aspect ratio
          const imageAspectRatio = (img.width || 1) / (img.height || 1);

          // For square canvas (thumbnail), use max scale to fill entire area (cover behavior)
          // For other canvas types, use min scale to fit within area (contain behavior)
          const isSquareCanvas = Math.abs(canvasWidth - canvasHeight) < 10;
          const shouldFitByHeight =
            (config.fitByHeight && imageAspectRatio >= 1) ||
            (config.fitToSolidLine && imageAspectRatio > 2.7);

          let fitScale;
          if (isSquareCanvas) {
            // For square canvas, always use the larger scale to ensure full coverage
            fitScale = Math.max(scaleX, scaleY);
          } else if (shouldFitByHeight) {
            fitScale = scaleY;
          } else {
            fitScale = Math.min(scaleX, scaleY);
          }

          // If defaultScale is provided and not 1, first fit image normally, then apply defaultScale
          let adjustedScale = fitScale;
          let finalBaseScale = fitScale;

          if (defaultScale !== 1) {
            // First, scale image to fit normally (touching top and bottom lines in dotted area)
            // Then apply defaultScale multiplier, but ensure it still fits within dotted area
            adjustedScale = fitScale * defaultScale;

            // Calculate maximum scale that still fits within dotted or solid area
            // This ensures image doesn't exceed the lines
            const maxFitScaleX =
              (config.fitToSolidLine ? solidWidth : dottedWidth) /
              (img.width || 1);
            const maxFitScaleY =
              (config.fitToSolidLine ? solidHeight : dottedHeight) /
              (img.height || 1);
            // Calculate image aspect ratio for dynamic fitByHeight
            const imageAspectRatio = (img.width || 1) / (img.height || 1);
            // For square canvas, use max scale; otherwise use fitByHeight logic
            const isSquareCanvas = Math.abs(canvasWidth - canvasHeight) < 10;
            const shouldFitByHeight =
              (config.fitByHeight && imageAspectRatio >= 1) ||
              (config.fitToSolidLine && imageAspectRatio > 2.7);

            let maxFitScale;
            if (isSquareCanvas) {
              maxFitScale = Math.max(maxFitScaleX, maxFitScaleY);
            } else if (shouldFitByHeight) {
              maxFitScale = maxFitScaleY;
            } else {
              maxFitScale = Math.min(maxFitScaleX, maxFitScaleY);
            }

            // Don't exceed maxFitScale to ensure image fits within dotted lines
            adjustedScale = Math.min(adjustedScale, maxFitScale);

            // baseScale should be adjustedScale so percentages show correctly from the new base
            finalBaseScale = adjustedScale;
          }

          img.scale(adjustedScale);
          img.set({
            left: canvasWidth / 2,
            top: canvasHeight / 2,
            originX: "center",
            originY: "center",
            selectable: true,
            hasControls: true,
            hasBorders: true,
            borderColor: "#3b82f6",
            cornerColor: "#3b82f6",
            cornerStyle: "circle",
            transparentCorners: false,
            lockRotation: true,
            lockScalingFlip: true,
            uniformScaling: true,
          });

          img.setControlsVisibility({
            mt: false,
            mb: false,
            ml: false,
            mr: false,
            tl: true,
            tr: true,
            bl: true,
            br: true,
            mtr: false,
          });

          canvas.add(img);
          canvas.setActiveObject(img);
          // The framing the editor opens with is the baseline the cancel check
          // compares against — see `pristineGeometryRef`.
          capturePristineGeometry();

          setBaseScale(finalBaseScale);

          const { minScale, maxScale, scaleBase } = computeScaleRange(
            img,
            adjustedScale,
            defaultScale !== 1,
          );
          setMinScale(minScale);
          setMaxScale(maxScale);
          setScale(scaleBase);
          // --- Draw and render ---
          drawSafeZoneAndGuidelines();
          canvas.renderAll();

          // Ensure controls are visible and canvas is rendered
          setTimeout(() => {
            const activeObj = canvas.getActiveObject();
            if (activeObj) {
              activeObj.setCoords();
              canvas.renderAll();
            }
          }, 100);

          // --- Update previews ---
          generatePreviews();
        }
      });

      return () => {
        cancelled = true;
        if (fabricCanvasRef.current === canvas) {
          fabricCanvasRef.current.dispose();
          fabricCanvasRef.current = null;
        }
      };
    }
  }, [
    modalOpen,
    imageSrc,
    responsiveCanvasWidth,
    responsiveCanvasHeight,
    isDetectingMode,
    capturePristineGeometry,
  ]);

  // Cleanup canvas when modal closes
  useEffect(() => {
    if (!modalOpen) {
      autoSizeInitializedRef.current = false;
      pristineGeometryRef.current = null;
      setPickedFileName(null);
      if (fabricCanvasRef.current) {
        fabricCanvasRef.current.dispose();
        fabricCanvasRef.current = null;
      }
      // Reset all state when modal closes
      setImageSrc(null);
      setOriginalImageSrc(null);
      setScale(1);
      setFlipHorizontal(false);
      setFlipVertical(false);
      setPreviews({});
      setError(null);
      setShowGuidelines(true);
      setIsOutsideSafeZone(false);
      setIsNearDottedLine(false);
      setIsTooSmall(false);
      setIsOutsideDottedLine(false);
      setIsNotScaledEnough(false);
      setCanvasMode("normal");
      setResponsiveCanvasWidth(config.canvasWidth);
      setResponsiveCanvasHeight(config.canvasHeight);
      reseedPendingRef.current = false;
      setSourceIsSvg(false);
      setBgRemoval({
        isProcessing: false,
        isRemoved: false,
        artworkRisk: false,
        info: null,
        error: null,
      });
    }
  }, [modalOpen, config.canvasWidth, config.canvasHeight]);

  // Generate previews when canvas changes
  useEffect(() => {
    if (!fabricCanvasRef.current) return;

    const canvas = fabricCanvasRef.current;

    const handleObjectChange = () => {
      generatePreviews();
      checkSafeZone();

      // Update scale state when object is scaled manually
      const activeObject = canvas.getActiveObject();
      if (activeObject) {
        const currentScale = activeObject.scaleX || 1;
        setScale(currentScale);
      }
    };

    // Enable centered scaling while Shift is held; keep scaling proportional.
    const removeShiftCenteredScaling = installShiftCenteredScaling(canvas);

    canvas.on("object:modified", handleObjectChange);
    canvas.on("object:moving", handleObjectChange);
    canvas.on("object:scaling", handleUniformScale);
    canvas.on("object:scaling", handleObjectChange);
    canvas.on("object:rotating", handleObjectChange);
    canvas.on("object:skewing", handleObjectChange);

    // Draw guidelines overlay on top canvas so they're always above the image
    const drawGuidelinesOverlay = () => {
      const topEl: HTMLCanvasElement | undefined = (canvas as any)
        .upperCanvasEl;
      if (!topEl) return;
      const ctx = topEl.getContext("2d");
      if (!ctx) return;

      ctx.clearRect(0, 0, topEl.width, topEl.height);

      const cw = canvas.getWidth();
      const ch = canvas.getHeight();
      const safePad = Math.min(cw, ch) * 0.1;
      const innerPad = safePad * 0.5;
      const activeObject = canvas.getActiveObject();
      if (!activeObject) return;

      // Stationary solid (safe-zone) line — fixed 10% inset from canvas edges.
      ctx.save();
      ctx.strokeStyle = isOutsideSafeZone ? "#ef4444" : "#3b82f6";
      ctx.lineWidth = 2;
      if (type === "headshot" || forceCircularGuidelines) {
        const radius = Math.min(cw, ch) / 2 - safePad - 36;
        ctx.beginPath();
        ctx.arc(cw / 2, ch / 2, radius, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.strokeRect(
          Math.round(safePad),
          Math.round(safePad),
          Math.round(cw - 2 * safePad),
          Math.round(ch - 2 * safePad),
        );
      }
      ctx.restore();

      // Stationary dotted (recommended) line — fixed 15% inset from canvas edges.
      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.lineWidth = 1;
      ctx.strokeStyle = isNearDottedLine
        ? "#22c55e"
        : isOutsideSafeZone
        ? "#ef4444"
        : isTooSmall || isOutsideDottedLine
        ? "#f97316"
        : "#9ca3af";
      if (type === "headshot" || forceCircularGuidelines) {
        // No dotted line for headshot — circle acts as the guideline.
      } else {
        ctx.strokeRect(
          Math.round(safePad + innerPad),
          Math.round(safePad + innerPad),
          Math.round(cw - (safePad + innerPad) * 2),
          Math.round(ch - (safePad + innerPad) * 2),
        );
      }
      ctx.restore();

      // Draw center guidelines
      if (showGuidelines) {
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1;
        ctx.strokeStyle = "#9ca3af";
        // Horizontal
        ctx.beginPath();
        ctx.moveTo(0, ch / 2);
        ctx.lineTo(cw, ch / 2);
        ctx.stroke();
        // Vertical
        ctx.beginPath();
        ctx.moveTo(cw / 2, 0);
        ctx.lineTo(cw / 2, ch);
        ctx.stroke();
        ctx.restore();
      }
    };

    canvas.on("after:render", drawGuidelinesOverlay);

    return () => {
      removeShiftCenteredScaling();
      canvas.off("object:modified", handleObjectChange);
      canvas.off("object:moving", handleObjectChange);
      canvas.off("object:scaling", handleUniformScale);
      canvas.off("object:scaling", handleObjectChange);
      canvas.off("object:rotating", handleObjectChange);
      canvas.off("object:skewing", handleObjectChange);
      canvas.off("after:render", drawGuidelinesOverlay);
    };
  }, [
    modalOpen,
    imageSrc,
    generatePreviews,
    checkSafeZone,
    checkHeadshotCropping,
    isOutsideSafeZone,
    isNearDottedLine,
    isTooSmall,
    isOutsideDottedLine,
    isNotScaledEnough,
    showGuidelines,
    canvasMode, // Add canvasMode dependency to trigger preview regeneration
  ]);

  useEffect(() => {
    if (fabricCanvasRef.current && modalOpen) {
      drawSafeZoneAndGuidelines();
    }
  }, [
    showGuidelines,
    isOutsideSafeZone,
    isNearDottedLine,
    isTooSmall,
    isOutsideDottedLine,
    isNotScaledEnough,
    modalOpen,
    drawSafeZoneAndGuidelines,
  ]);

  const handleSave = async () => {
    if (!fabricCanvasRef.current || !imageSrc || !originalImageSrc) return;

    // Set saving state to show spinner
    setIsSaving(true);

    const canvas = fabricCanvasRef.current;
    const activeObject = canvas.getActiveObject();
    if (!activeObject) {
      setIsSaving(false);
      return;
    }

    if (
      (type === "logo" || type === "normalizer") &&
      isOutsideSafeZone &&
      !boundarySaveRef.current
    ) {
      // Ask for confirmation before saving a logo that may get cropped.
      setShowBoundaryConfirm(true);
      setIsSaving(false);
      return;
    }
    // Consume the one-shot bypass once the user has confirmed in the dialog.
    boundarySaveRef.current = false;

    const objects = canvas.getObjects();
    const hiddenObjects: any[] = [];
    objects.forEach((obj: any) => {
      if (obj.isGuideline || obj.type === "rect" || obj.type === "line") {
        hiddenObjects.push(obj);
        obj.visible = false;
      }
    });

    const prevSelection = activeObject.hasControls;
    activeObject.hasControls = false;
    activeObject.hasBorders = false;

    canvas.discardActiveObject();
    canvas.renderAll();

    const cw = canvas.getWidth();
    const ch = canvas.getHeight();
    const safePad = Math.min(cw, ch) * 0.1;

    // Use current bounding rect for calculation
    const currentRect = activeObject.getBoundingRect();
    const photoWidth = currentRect.width;
    const photoHeight = currentRect.height;
    const ar = photoWidth / photoHeight;

    const outlinePct = config.outlinePadding ?? 0.1;

    let cropX = 0,
      cropY = 0,
      cropWidth = 0,
      cropHeight = 0;

    if (
      (type === "logo" || type === "normalizer") &&
      config.normalizeLogoForHeader
    ) {
      // Header logo: window the export on the artwork itself with one uniform
      // outline. The header fits this box into a fixed band with object-contain,
      // so slack here would be paid for by shrinking the artwork.
      const logoExportRect = computeLogoExportRect({
        artworkBounds: {
          left: currentRect.left,
          top: currentRect.top,
          width: currentRect.width,
          height: currentRect.height,
        },
        canvasWidth: cw,
        canvasHeight: ch,
        outlineRatio: HEADER_LOGO_OUTLINE_RATIO,
      });
      cropX = logoExportRect.sx;
      cropY = logoExportRect.sy;
      cropWidth = logoExportRect.dw;
      cropHeight = logoExportRect.dh;
    } else if (type === "logo" || type === "normalizer") {
      if (ar > 2) {
        const solidHeight = Math.round(ch - safePad * 2);
        const solidWidth = Math.round(
          photoWidth + outlinePct * photoWidth * 0.5,
        );

        cropWidth = Math.min(solidWidth, cw - 2);
        cropHeight = Math.min(solidHeight, ch - 2);

        cropX = Math.round((cw - cropWidth) / 2);
        cropY = Math.round((ch - cropHeight) / 2);
      } else {
        const solidWidth = Math.round(photoWidth + outlinePct * photoWidth);
        const solidHeight = Math.round(
          photoHeight + outlinePct * photoHeight * 1.5,
        );

        cropWidth = Math.min(solidWidth, cw - 2);
        cropHeight = Math.min(solidHeight, ch - 2);

        cropX = Math.round((cw - cropWidth) / 2);
        cropY = Math.round((ch - cropHeight) / 2);
      }
    } else if (type === "headshot") {
      // Match the circle preview zoom level (scaleFactor = 0.65 in
      // generatePreviews).  The preview shows 65 % of the canvas area
      // centred; crop the same region so the saved output matches what
      // the user sees in the editor preview panel.
      const scaleFactor = 0.65;
      const cropSize = Math.round(Math.min(cw, ch) * scaleFactor);

      cropWidth = cropSize;
      cropHeight = cropSize;

      cropX = Math.round((cw - cropWidth) / 2);
      cropY = Math.round((ch - cropHeight) / 2);

      // Clamp to canvas edges (should never be needed for a centred square
      // on a square canvas, but kept as a safety net).
      if (cropX < 0) cropX = 0;
      if (cropY < 0) cropY = 0;
      if (cropX + cropWidth > cw) cropX = cw - cropWidth;
      if (cropY + cropHeight > ch) cropY = ch - cropHeight;
    } else {
      const innerPad = safePad * 0.5;
      cropX = Math.round(safePad + innerPad);
      cropY = Math.round(safePad + innerPad);
      cropWidth = Math.round(cw - (safePad + innerPad) * 2);
      cropHeight = Math.round(ch - (safePad + innerPad) * 2);
    }

    // The crop rect above is expressed in Fabric logical (CSS) pixels, but the
    // backing canvas Fabric renders into is scaled by the browser's
    // devicePixelRatio (clamped to >= 1) at the moment the canvas is created.
    // Browser zoom changes devicePixelRatio AND fires a window "resize", but
    // Fabric does NOT resize its backing canvas on that event (its resize
    // handler only recalculates the offset). Reading window.devicePixelRatio
    // here at save time can therefore be stale relative to the actual backing
    // canvas — e.g. zooming out below 100% yields a DPR < 1 that Fabric clamped
    // to 1 when sizing the backing canvas — which shifts the source rect and
    // produces an off-center crop that is "cut off" on the sides. The shift
    // grows with the zoom level. Deriving the scale from the backing canvas
    // itself guarantees the exported crop always matches the on-screen canvas
    // at any browser zoom.
    const sourceCanvas = (canvas as any).lowerCanvasEl as HTMLCanvasElement;
    const ratio = getBackingScale(canvas);

    const exportCanvas = drawCroppedImage({
      source: sourceCanvas,
      sx: cropX * ratio,
      sy: cropY * ratio,
      sw: cropWidth * ratio,
      sh: cropHeight * ratio,
      dw: cropWidth * ratio,
      dh: cropHeight * ratio,
    })!;

    // Check for transparency to decide between PNG and JPEG
    const hasTransparency = detectTransparency(exportCanvas);

    const exportFormat = hasTransparency ? "image/png" : "image/jpeg";
    const exportQuality = hasTransparency ? 1.0 : 0.85;
    const croppedPreview = exportCanvas.toDataURL(exportFormat, exportQuality);

    hiddenObjects.forEach((obj) => (obj.visible = true));
    activeObject.hasControls = prevSelection;
    activeObject.hasBorders = true;
    canvas.renderAll();

    // The same name the preview showed — see `previewFileName`.
    const newFileName = previewFileName;

    const originalImageWidth = activeObject.width || 1;
    const originalImageHeight = activeObject.height || 1;
    const currentScale = activeObject.scaleX || 1;

    const actualImageWidth = originalImageWidth * currentScale;
    const actualImageHeight = originalImageHeight * currentScale;

    const imageCenterX = activeObject.left || cw / 2;
    const imageCenterY = activeObject.top || ch / 2;
    const imageLeft = imageCenterX - actualImageWidth / 2;
    const imageTop = imageCenterY - actualImageHeight / 2;
    const imageRight = imageLeft + actualImageWidth;
    const imageBottom = imageTop + actualImageHeight;

    const cropLeft = Math.max(cropX, imageLeft);
    const cropTop = Math.max(cropY, imageTop);
    const cropRight = Math.min(cropX + cropWidth, imageRight);
    const cropBottom = Math.min(cropY + cropHeight, imageBottom);

    const cropXInImage = (cropLeft - imageLeft) / currentScale;
    const cropYInImage = (cropTop - imageTop) / currentScale;
    const cropWidthInImage = (cropRight - cropLeft) / currentScale;
    const cropHeightInImage = (cropBottom - cropTop) / currentScale;

    const cropMeta = buildCropMetadata({
      cropX: cropXInImage,
      cropY: cropYInImage,
      cropWidth: cropWidthInImage,
      cropHeight: cropHeightInImage,
      originalWidth: originalImageWidth,
      originalHeight: originalImageHeight,
    });

    const finalize = async () => {
      try {
        // `uploadToR2={false}` hands the upload to the caller (plan branding, which
        // must land in plans/{planId}/branding/{slot}/… rather than the advisor's
        // own folder). See UniversalImageEditorModalProps.uploadToR2.
        const shouldStoreInR2 =
          uploadToR2 &&
          (type === "headshot" || type === "logo" || type === "custom");

        /**
         * Hand the crop over NOW, as the data URL the editor just produced.
         *
         * Every preview the caller owns paints from this value, so the image appears
         * the instant Save is pressed — no spinner, nothing to wait for. Compressing
         * the original and uploading to R2 both happen in the background below; the
         * R2 key replaces this data URL through a second `onChange` once it lands.
         *
         * `cropMeta.originalImage` is the uncompressed source here on purpose: it is
         * the "reset to original" copy, and the compressed version arrives with the
         * second call, which is the one persisted last.
         */
        const hostChange = onChange(
          croppedPreview,
          newFileName,
          { previewDataUrl: croppedPreview },
          { ...cropMeta, originalImage: originalImageSrc },
        );
        // An async host is still uploading (see `onChange`): keep the trigger
        // preview's spinner up until it settles.
        if (
          hostChange &&
          typeof (hostChange as Promise<void>).then === "function"
        ) {
          setIsUploadingToR2(true);
          void Promise.resolve(hostChange)
            .catch(() => undefined)
            .finally(() => setIsUploadingToR2(false));
        }
        setIsSaving(false);
        handleClose();
        // Scroll to bottom after modal closes (only for custom type like background images)
        if (type === "custom") {
          window.scrollTo({
            top: document.body.scrollHeight,
            behavior: "smooth",
          });
        }

        if (!shouldStoreInR2) return;

        // ── Background: nothing below can hold the preview back ──
        onUploadStateChange?.(true);
        setIsUploadingToR2(true);
        try {
          let finalOriginalImage = originalImageSrc;
          if (originalImageSrc.length > 300000) {
            // Compress if > 300KB
            try {
              const { compressImage } = await import("@/lib/image-compression");
              finalOriginalImage = await compressImage(originalImageSrc, {
                maxWidth: 1600,
                maxHeight: 1600,
                quality: 0.8,
              });
            } catch (err) {
              console.warn("Failed to compress original image in modal", err);
            }
          }

          const res = await fetch(croppedPreview);
          const blob = await res.blob();
          const mime =
            exportFormat === "image/png" ? "image/png" : "image/jpeg";
          const file = new File([blob], newFileName, { type: mime });
          let subPath: string;
          if (type === "headshot") {
            subPath = "advisor/headshot";
          } else if (type === "logo") {
            subPath = "advisor/logo";
          } else {
            subPath = "advisor/background";
          }
          const r2Key = await uploadFileToR2({
            file,
            purpose: "upload",
            subPath,
            fileName: newFileName,
          });
          if (r2Key) {
            // Second call: swap the data URL for the stored key, which is what the
            // plan keeps. Pass croppedPreview DataURL as headshotData so callers can
            // use it for logo preview and color extraction without fetching R2.
            onChange(
              r2Key,
              newFileName,
              { previewDataUrl: croppedPreview },
              {
                ...cropMeta,
                originalImage: finalOriginalImage,
              },
            );
          }
        } catch (err) {
          // The data URL handed over above stands, so the image is never lost.
          console.warn(`[${type}] R2 upload failed, keeping the data URL`, err);
        } finally {
          setIsUploadingToR2(false);
          onUploadStateChange?.(false);
        }
      } catch (error) {
        console.error("Error saving image:", error);
        setIsSaving(false);
      }
    };

    finalize();
  };

  /**
   * Cancel asks before discarding only when there is something to discard.
   *
   * The prompt used to appear whenever an image was loaded, so it fired even
   * when the advisor opened the editor and changed nothing. It is now tied to
   * the crop or scale actually differing from the framing the editor opened
   * with.
   */
  const handleCancel = () => {
    if (hasUnsavedEdits()) {
      setShowCancelConfirm(true);
    } else {
      handleClose();
    }
  };

  const handleCancelConfirmed = () => {
    setShowCancelConfirm(false);
    handleClose();
  };

  const handleBoundarySaveConfirmed = async () => {
    setShowBoundaryConfirm(false);
    boundarySaveRef.current = true;
    await handleSave();
    boundarySaveRef.current = false;
  };

  /**
   * Centre the image on the crop frame, on BOTH axes.
   *
   * This used to set `left` alone — "Horizontally center the image only" — on the reasoning that
   * the framing rules are horizontal. But the button says Align Center, and an image sitting
   * against the top or bottom edge is precisely what somebody is trying to fix when they reach for
   * it, so the second axis is part of what the label promises. Only the position changes; the
   * scale is untouched, exactly as before.
   *
   * Centred on the CANVAS, which is the frame's centre: the safe-zone and dotted guides are
   * symmetric insets from the canvas edges, so the two centres coincide on every editor type —
   * including a headshot, whose circular guide is concentric for the same reason.
   *
   * Expressed as a delta against `getBoundingRect()` rather than an absolute `left`/`top`, so it is
   * correct whatever the object's origin is — the same arithmetic the Align Top / Align Bottom
   * buttons already use.
   */
  const centerImage = () => {
    const canvas = fabricCanvasRef.current;
    if (!canvas) return;
    const activeObject = canvas.getActiveObject();
    if (!activeObject) return;

    const bounds = activeObject.getBoundingRect();
    activeObject.set({
      left:
        (activeObject.left || 0) +
        (canvas.getWidth() / 2 - (bounds.left + bounds.width / 2)),
      top:
        (activeObject.top || 0) +
        (canvas.getHeight() / 2 - (bounds.top + bounds.height / 2)),
    });
    activeObject.setCoords();
    canvas.renderAll();
    checkSafeZone();
    generatePreviews();
  };

  /**
   * The rectangle `autoSizeImage` fits the image into: the dotted guide, or the
   * solid one when `fitToSolidLine` is set. Alignment targets the same rectangle
   * so an Align Top followed by an Auto-size cannot disagree about where the
   * frame is.
   *
   * The padding is read exactly the way `autoSizeImage` reads it (10% then 5% of
   * the shorter canvas edge) rather than through `config.safeZonePadding`: the
   * auto-size path does not consult that override, so honouring it here would put
   * the two in different places on the call sites that set it.
   *
   * Headshots have no drawn dotted line (the circle is the guide) and this is
   * still the nearest sensible vertical frame — the same reading as Align Center,
   * which already centres on the canvas rather than on the circle.
   */
  const getFitGuide = () => {
    const canvas = fabricCanvasRef.current;
    if (!canvas) return null;

    const cw = canvas.getWidth();
    const ch = canvas.getHeight();
    const safePad = Math.min(cw, ch) * 0.1;
    const innerPad = safePad * 0.5;
    const inset = config.fitToSolidLine ? safePad : safePad + innerPad;

    return { top: inset, bottom: ch - inset };
  };

  /**
   * Bring one of the image's vertical edges onto the same edge of the guide.
   *
   * Expressed as a delta against `getBoundingRect()` rather than an absolute
   * `top`, so it is correct whatever the object's `originY` is, and the scale is
   * never touched — aligning repositions the artwork, it does not resize it.
   */
  const alignImageVertically = (edge: "top" | "bottom") => {
    const canvas = fabricCanvasRef.current;
    if (!canvas) return;

    const activeObject = canvas.getActiveObject();
    if (!activeObject) return;

    const guide = getFitGuide();
    if (!guide) return;

    const bounds = activeObject.getBoundingRect();
    const currentEdge =
      edge === "top" ? bounds.top : bounds.top + bounds.height;
    const targetEdge = edge === "top" ? guide.top : guide.bottom;

    activeObject.set({
      top: (activeObject.top || 0) + (targetEdge - currentEdge),
    });
    activeObject.setCoords();
    canvas.renderAll();
    checkSafeZone();
    generatePreviews();
  };

  const alignImageTop = () => alignImageVertically("top");
  const alignImageBottom = () => alignImageVertically("bottom");

  /**
   * Clear the background-removal state: the toolbar toggle label and whatever the
   * last run had to say about itself.
   *
   * Shared by the toolbar Undo and by Reset. Reset rebuilds the image from
   * `originalImageSrc` — the untouched upload — so it undoes a removal by
   * definition, and leaving this state behind would strand the toolbar button on
   * "Undo Background Removal" with nothing left to undo.
   */
  const clearBgRemovalState = () => {
    pendingAutoSizeRef.current = false;
    setBgRemoval((prev) => ({
      ...prev,
      isRemoved: false,
      artworkRisk: false,
      info: null,
      error: null,
    }));
  };

  const resetImage = () => {
    if (fabricCanvasRef.current && originalImageSrc) {
      const canvas = fabricCanvasRef.current;

      clearBgRemovalState();

      const objects = canvas.getObjects();
      objects.forEach((obj) => {
        canvas.remove(obj);
      });
      canvas.clear();
      canvas.renderAll();

      // Update imageSrc to original for proper initialization
      setImageSrc(originalImageSrc);
      isInitializedRef.current = true;

      FabricImage.fromURL(originalImageSrc)
        .then((img: FabricImage) => {
          if (img && fabricCanvasRef.current) {
            if (fabricCanvasRef.current.getObjects().length > 0) {
              fabricCanvasRef.current.clear();
            }

            // Compute aspect ratio and set max-AR warning for logos/normalizer
            if (type === "logo" || type === "normalizer") {
              const originalW = img.width || 1;
              const originalH = img.height || 1;
              const objAR = originalW / originalH;
              const maxAR = 350 / 140; // ≈ 2.5
              setDetectedAspectRatio(objAR);
              setIsBeyondMaxAspectRatio(objAR > maxAR);
            } else {
              setDetectedAspectRatio(null);
              setIsBeyondMaxAspectRatio(false);
            }

            const canvasWidth = responsiveCanvasWidth;
            const canvasHeight = responsiveCanvasHeight;
            const safeZonePadding =
              config.safeZonePadding ??
              Math.min(canvasWidth, canvasHeight) * 0.1;
            const innerPadding = config.innerPadding ?? safeZonePadding * 0.5;

            const dottedLeft = safeZonePadding + innerPadding;
            const dottedTop = safeZonePadding + innerPadding;
            const dottedRight = canvasWidth - (safeZonePadding + innerPadding);
            const dottedBottom =
              canvasHeight - (safeZonePadding + innerPadding);

            const dottedWidth = dottedRight - dottedLeft;
            const dottedHeight = dottedBottom - dottedTop;

            const solidWidth = canvasWidth - 2 * safeZonePadding;
            const solidHeight = canvasHeight - 2 * safeZonePadding;

            const marginPx = 2;
            const targetWidth = config.fitToSolidLine
              ? solidWidth
              : dottedWidth;
            const targetHeight = config.fitToSolidLine
              ? solidHeight
              : dottedHeight;
            const adjustedWidth = Math.max(0, targetWidth - marginPx * 2);
            const adjustedHeight = Math.max(0, targetHeight - marginPx * 2);

            const scaleX = adjustedWidth / (img.width || 1);
            const scaleY = adjustedHeight / (img.height || 1);

            const imageAspectRatio = (img.width || 1) / (img.height || 1);
            const isSquareCanvas = Math.abs(canvasWidth - canvasHeight) < 10;
            const shouldFitByHeight =
              (config.fitByHeight && imageAspectRatio >= 1) ||
              (config.fitToSolidLine && imageAspectRatio > 2.7);

            let fitScale;
            if (isSquareCanvas) {
              fitScale = Math.max(scaleX, scaleY);
            } else if (shouldFitByHeight) {
              fitScale = scaleY;
            } else {
              fitScale = Math.min(scaleX, scaleY);
            }

            let adjustedScale = fitScale;
            let finalBaseScale = fitScale;

            if (defaultScale !== 1) {
              adjustedScale = fitScale * defaultScale;

              const maxFitScaleX =
                (config.fitToSolidLine ? solidWidth : dottedWidth) /
                (img.width || 1);
              const maxFitScaleY =
                (config.fitToSolidLine ? solidHeight : dottedHeight) /
                (img.height || 1);

              let maxFitScale;
              if (isSquareCanvas) {
                maxFitScale = Math.max(maxFitScaleX, maxFitScaleY);
              } else if (shouldFitByHeight) {
                maxFitScale = maxFitScaleY;
              } else {
                maxFitScale = Math.min(maxFitScaleX, maxFitScaleY);
              }

              adjustedScale = Math.min(adjustedScale, maxFitScale);
              finalBaseScale = adjustedScale;
            }

            img.scale(adjustedScale);
            img.set({
              left: canvasWidth / 2,
              top: canvasHeight / 2,
              originX: "center",
              originY: "center",
              selectable: true,
              hasControls: true,
              hasBorders: true,
              borderColor: "#3b82f6",
              cornerColor: "#3b82f6",
              cornerStyle: "circle",
              transparentCorners: false,
              lockRotation: true,
              lockScalingFlip: true,
              uniformScaling: true,
              angle: 0,
              flipX: false,
              flipY: false,
            });

            img.setControlsVisibility({
              mt: false,
              mb: false,
              ml: false,
              mr: false,
              tl: true,
              tr: true,
              bl: true,
              br: true,
              mtr: false,
            });

            fabricCanvasRef.current.add(img);
            fabricCanvasRef.current.setActiveObject(img);

            setBaseScale(finalBaseScale);

            const { minScale, maxScale, scaleBase } = computeScaleRange(
              img,
              adjustedScale,
              defaultScale !== 1,
            );
            setMinScale(minScale);
            setMaxScale(maxScale);
            setScale(scaleBase);
            setFlipHorizontal(false);
            setFlipVertical(false);

            isInitializedRef.current = true;

            drawSafeZoneAndGuidelines();
            canvas.renderAll();

            setTimeout(() => {
              const activeObj = canvas.getActiveObject();
              if (activeObj) {
                activeObj.setCoords();
                canvas.renderAll();
              }
            }, 100);

            checkSafeZone();
            generatePreviews();
          }
        })
        .catch((error) => {
          console.error("Error loading original image:", error);
          setError("Failed to load original image");
        });
    } else if (fabricCanvasRef.current) {
      const canvas = fabricCanvasRef.current;
      const activeObject = canvas.getActiveObject();
      if (activeObject) {
        const canvasWidth = responsiveCanvasWidth;
        const canvasHeight = responsiveCanvasHeight;
        const safeZonePadding = Math.min(canvasWidth, canvasHeight) * 0.1;

        const safeZoneLeft = safeZonePadding;
        const safeZoneTop = safeZonePadding;
        const safeZoneRight = canvasWidth - safeZonePadding;
        const safeZoneBottom = canvasHeight - safeZonePadding;

        const safeZoneWidth = safeZoneRight - safeZoneLeft;
        const safeZoneHeight = safeZoneBottom - safeZoneTop;

        const originalWidth = activeObject.width || 0;
        const originalHeight = activeObject.height || 0;

        const margin = 0.15; // 15% margin from safe zone boundaries (smaller than auto-size)
        const adjustedWidth = safeZoneWidth * (1 - margin);
        const adjustedHeight = safeZoneHeight * (1 - margin);

        const scaleX = adjustedWidth / originalWidth;
        const scaleY = adjustedHeight / originalHeight;
        const fitScale = Math.min(scaleX, scaleY);

        // If defaultScale is provided and not 1, first fit image normally, then apply defaultScale
        let initialScale = fitScale;

        if (defaultScale !== 1) {
          // First, scale image to fit normally (touching top and bottom lines)
          // Then apply defaultScale multiplier, but ensure it still fits within adjusted area
          initialScale = fitScale * defaultScale;

          // Calculate maximum scale that still fits within adjusted area (not entire canvas)
          // This ensures image doesn't exceed the boundaries
          const maxFitScaleX = adjustedWidth / originalWidth;
          const maxFitScaleY = adjustedHeight / originalHeight;
          const maxFitScale = Math.min(maxFitScaleX, maxFitScaleY);

          // Don't exceed maxFitScale to ensure image fits within boundaries
          initialScale = Math.min(initialScale, maxFitScale);

          // Update baseScale so percentages show correctly from the new base
          setBaseScale(initialScale);
        }

        activeObject.set({
          left: canvas.width! / 2,
          top: canvas.height! / 2,
          scaleX: initialScale,
          scaleY: initialScale,
          angle: 0,
          flipX: false,
          flipY: false,
        });
        activeObject.setCoords();
        canvas.renderAll();
        setScale(initialScale);
        setFlipHorizontal(false);
        setFlipVertical(false);
        checkSafeZone();
        generatePreviews();
      }
    }
  };

  /**
   * Hand a freshly processed bitmap back to the existing mode-detection and
   * canvas-init effects by disposing the current Fabric canvas and swapping
   * `imageSrc`.
   *
   * Re-seeding this way means the auto-fit scale, the safe-zone state, the
   * aspect-ratio cap, the normalizer header metrics and the save crop rect are all
   * recomputed against the new artwork bounds — without duplicating the ~170-line
   * canvas-init block that `resetImage` above had to clone.
   *
   * `reseedPendingRef` holds the init effect back until the mode-detection effect
   * has measured the new bitmap, otherwise the canvas would be rebuilt at the
   * previous bitmap's dimensions.
   */
  const applySourceImage = (nextSrc: string) => {
    if (fabricCanvasRef.current) {
      fabricCanvasRef.current.dispose();
      fabricCanvasRef.current = null;
    }
    reseedPendingRef.current = true;
    setPreviews({});
    setImageSrc(nextSrc);
    // The re-seeded source must never re-open the "Background Detected" prompt:
    // a removal result is not a new upload, and its backdrop was just removed.
    bgPromptedForRef.current = nextSrc;
  };

  /**
   * The single entry point into the removal pipeline — wired only to the
   * Remove Background button and to the offer dialog's confirm.
   *
   * Always reads from `originalImageSrc` (the untouched upload) rather than the
   * current `imageSrc`, so undoing and running again re-derives from a clean source
   * instead of compounding one removal on top of another. Both options come from the
   * locked BACKGROUND_REMOVAL_* constants — the user is never asked to judge a
   * colour distance.
   *
   * `precomputed` carries the result the offer dialog already produced for its
   * "After" pane, so the applied image is exactly the previewed one and the pixels
   * are not processed a second time.
   */
  const handleRemoveBackground = async (precomputed?: RemovalResult) => {
    if (!originalImageSrc || bgRemoval.isProcessing) return;

    const startedAt = Date.now();

    setBgRemoval((prev) => ({
      ...prev,
      isProcessing: true,
      error: null,
      info: null,
    }));

    // Set inside the AI branch when the model cannot run, and reported once the removal
    // has finished either way.
    let aiFailureReason: string | null = null;

    try {
      let result: RemovalResult;
      let usedAi = false;

      if (precomputed) {
        result = precomputed;
      } else if (isAiRemovalAvailable()) {
        // `removeBackgroundWithAi` keys a flat backdrop locally and only asks the model
        // when there is none to key — a gradient, a shadow, a scene behind the mark. The
        // colour pipeline is still the fallback if even that fails, and when it takes
        // over the card says so instead of quietly delivering a different result than
        // the button promises.
        try {
          result = await removeBackgroundWithAi(originalImageSrc);
          usedAi = true;
        } catch (aiError) {
          result = await removeImageBackground(originalImageSrc, {
            tolerance: BACKGROUND_REMOVAL_TOLERANCE,
            trim: BACKGROUND_REMOVAL_TRIM,
          });
          // The card reports this after the run; carrying it out of the catch keeps the
          // "what actually happened" note in one place.
          aiFailureReason =
            aiError instanceof Error
              ? aiError.message
              : "The background model could not run.";
        }
      } else {
        result = await removeImageBackground(originalImageSrc, {
          tolerance: BACKGROUND_REMOVAL_TOLERANCE,
          trim: BACKGROUND_REMOVAL_TRIM,
        });
      }

      // Let the scan be seen before the artwork changes under it — see
      // BG_REMOVAL_SCAN_MIN_MS. Applying first would swap the picture mid-sweep.
      const stillToScan = BG_REMOVAL_SCAN_MIN_MS - (Date.now() - startedAt);
      if (stillToScan > 0) {
        await new Promise((resolve) => setTimeout(resolve, stillToScan));
      }

      applySourceImage(result.dataUrl);
      // The trimmed artwork has a different aspect ratio, so fit it back to the
      // guide immediately rather than leaving it at the pre-removal scale.
      pendingAutoSizeRef.current = true;

      let info: string | null = null;
      if (result.noChange) {
        info = result.trimmed
          ? "This logo already had a transparent background, so there were no background pixels to remove. The empty edges have been trimmed."
          : "This logo already had a transparent background, so there were no background pixels to remove.";
      } else if (result.removedRatio < MEANINGFUL_REMOVAL_RATIO) {
        // There is no slider to point at any more, so this explains instead of
        // instructing — and it has to explain the right engine: the colour pass looks
        // for a flat backdrop, the model looks for a subject.
        info = usedAi
          ? "The model found nothing to remove — this image may already have a transparent background."
          : "Nothing could be removed automatically. This logo's edges may not be one flat colour.";
      }

      if (aiFailureReason) {
        info = `Used the quick colour method instead — ${aiFailureReason}`;
      }

      setBgRemoval((prev) => ({
        ...prev,
        isProcessing: false,
        isRemoved: true,
        artworkRisk: result.artworkRisk,
        info,
        error: null,
      }));
    } catch (err) {
      setBgRemoval((prev) => ({
        ...prev,
        isProcessing: false,
        error:
          err instanceof Error
            ? err.message
            : "Could not remove the background from this image.",
      }));
    }
  };

  /** Restore the original upload, discarding the removal. */
  const handleResetBackground = () => {
    if (!originalImageSrc) return;
    clearBgRemovalState();
    applySourceImage(originalImageSrc);
  };

  /**
   * Offer the removal feature when an upload arrives with a solid backdrop.
   *
   * `detectImageBackground()` is a dry run — pixels are read and reported, never
   * written — so running it here does not alter the brand asset. The user still has
   * to accept the offer, and the manual button remains available either way.
   *
   * Gated twice so it asks exactly once per uploaded file:
   *  - `fileSelectionRef` is true only for a file the user just picked, so
   *    re-opening the editor on an existing image never triggers it;
   *  - `bgPromptedForRef` records the source string, so re-seeding the canvas
   *    mid-edit, and undoing a removal back to the original, do not ask again.
   */
  useEffect(() => {
    if (!config.allowBackgroundRemoval) return;
    if (!imageSrc || sourceIsSvg) return;
    if (!fileSelectionRef.current) return;
    if (bgPromptedForRef.current === imageSrc) return;
    bgPromptedForRef.current = imageSrc;

    let cancelled = false;
    void (async () => {
      const detection = await detectImageBackground(imageSrc, {
        tolerance: BACKGROUND_REMOVAL_TOLERANCE,
      });
      if (cancelled || !detection.hasBackground) return;
      setBgPrompt(detection);
    })();

    return () => {
      cancelled = true;
    };
    // Only a new source re-runs this. With the tolerance locked there is no control
    // left that could invalidate a previous answer, so nothing else needs to re-run
    // it — and re-asking about a file the user has already answered for would be
    // exactly the nagging the gating above exists to prevent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageSrc, sourceIsSvg, config.allowBackgroundRemoval]);

  /**
   * Whether the loaded image is already transparent.
   *
   * Sampling the alpha channel on every source change (a fresh upload, a removal,
   * or Undo) keeps the flag describing the pixels actually on screen. A tainted or
   * undecodable source is treated as opaque, so the button stays available rather
   * than the feature silently disappearing.
   */
  useEffect(() => {
    if (!config.allowBackgroundRemoval || !imageSrc || sourceIsSvg) {
      setSourceIsTransparent(false);
      return;
    }

    let cancelled = false;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (cancelled) return;
      try {
        // Sample a downscaled copy: reading every pixel of a full-size logo is
        // unnecessary, and the alpha channel survives the scale.
        const maxDimension = 512;
        const ratio = Math.min(
          1,
          maxDimension / Math.max(img.width, img.height),
        );
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * ratio));
        canvas.height = Math.max(1, Math.round(img.height * ratio));
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) {
          setSourceIsTransparent(false);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        setSourceIsTransparent(detectTransparency(canvas));
      } catch {
        setSourceIsTransparent(false);
      }
    };
    img.onerror = () => {
      if (!cancelled) setSourceIsTransparent(false);
    };
    img.src = imageSrc;

    return () => {
      cancelled = true;
    };
  }, [imageSrc, sourceIsSvg, config.allowBackgroundRemoval]);

  /**
   * Build the before/after pair while the offer is on screen: the untouched upload
   * beside the removal being offered, so the user sees what changes rather than
   * having to take the wording on trust.
   *
   * Runs the same call the confirm action would, and keeps the whole result so the
   * preview and the applied image cannot diverge.
   */
  useEffect(() => {
    if (!bgPrompt || !originalImageSrc) {
      setBgPromptPreview(null);
      return;
    }

    // Render the pair immediately with the "After" pane pending, so the dialog has
    // its final shape while the pixels are processed rather than growing under the
    // user's cursor when they land. The engine is filled in below; with no result on
    // screen yet, the provisional value is invisible.
    setBgPromptPreview({
      before: originalImageSrc,
      status: "loading",
      result: null,
      engine: isAiRemovalAvailable() ? "ai" : "colour",
    });

    let cancelled = false;
    const startedAt = Date.now();
    void (async () => {
      // The model when the route is reachable — its result is exactly what the confirm
      // will apply, so the pair shows the real thing — and the colour pass otherwise.
      // Nothing here downloads anything: the weights live on the server, so this costs a
      // request instead of 168 MB. The caption under the pair still names the engine, so
      // a colour pass can never be read as the model's work.
      const engine: "ai" | "colour" = isAiRemovalAvailable() ? "ai" : "colour";
      const useModel = engine === "ai";
      if (cancelled) return;

      try {
        const result = useModel
          ? await removeBackgroundWithAi(originalImageSrc)
          : await removeImageBackground(originalImageSrc, {
              tolerance: BACKGROUND_REMOVAL_TOLERANCE,
              trim: BACKGROUND_REMOVAL_TRIM,
            });

        // One pass of the sweep before the result replaces it — see
        // BG_REMOVAL_SCAN_MIN_MS. A flat backdrop keys in milliseconds, and without
        // the floor the "After" pane spends a single frame on "Scanning…".
        const stillToScan = BG_REMOVAL_SCAN_MIN_MS - (Date.now() - startedAt);
        if (stillToScan > 0) {
          await new Promise((resolve) => setTimeout(resolve, stillToScan));
        }

        if (cancelled) return;
        setBgPromptPreview({
          before: originalImageSrc,
          status: "ready",
          result,
          engine,
        });
      } catch {
        // The preview is an aid, not the feature — the offer still stands without it.
        if (cancelled) return;
        setBgPromptPreview({
          before: originalImageSrc,
          status: "failed",
          result: null,
          engine,
        });
      }
    })();

    return () => {
      cancelled = true;
    };
    // Built once per offer. The engine choice is settled at that moment and the card's
    // own controls are behind the dialog, so nothing can change what it refers to.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bgPrompt, originalImageSrc]);

  const autoSizeImage = () => {
    if (!fabricCanvasRef.current) return;

    const canvas = fabricCanvasRef.current;
    const activeObject = canvas.getActiveObject();
    if (!activeObject) return;

    const cw = responsiveCanvasWidth;
    const ch = responsiveCanvasHeight;

    if (type === "headshot") {
      const canvasCenterX = cw / 2;
      const canvasCenterY = ch / 2;
      const circleRadius = Math.min(cw, ch) / 2;

      const previewScaleFactor = 0.65;
      const objBoundingRect = activeObject.getBoundingRect();
      const actualImageWidth = objBoundingRect.width;
      const actualImageHeight = objBoundingRect.height;

      const circleDiameter = circleRadius * 2;

      const requiredScaleForWidth =
        (circleDiameter * previewScaleFactor) / actualImageWidth;
      const requiredScaleForHeight =
        (circleDiameter * previewScaleFactor) / actualImageHeight;

      const scaleMultiplier = Math.max(
        requiredScaleForWidth,
        requiredScaleForHeight,
      );

      const currentScale = activeObject.scaleX || 1;
      let targetScale = currentScale * scaleMultiplier;

      activeObject.set({
        scaleX: targetScale,
        scaleY: targetScale,
        left: canvasCenterX,
        top: canvasCenterY,
        originX: "center",
        originY: "center",
      });

      activeObject.setCoords();
      canvas.renderAll();

      setScale(targetScale);
      setBaseScale(targetScale);
      checkSafeZone();
      generatePreviews();

      return;
    }

    const safePad = Math.min(cw, ch) * 0.1;
    const innerPad = safePad * 0.5;

    const dottedLeft = safePad + innerPad;
    const dottedTop = safePad + innerPad;
    const dottedRight = cw - (safePad + innerPad);
    const dottedBottom = ch - (safePad + innerPad);
    const dottedW = dottedRight - dottedLeft;
    const dottedH = dottedBottom - dottedTop;

    // Calculate solid line dimensions
    const solidW = cw - 2 * safePad;
    const solidH = ch - 2 * safePad;

    const origW = activeObject.width || 1;
    const origH = activeObject.height || 1;

    // If fitToSolidLine is true, use solid dimensions; otherwise use dotted
    const targetW = config.fitToSolidLine ? solidW : dottedW;
    const targetH = config.fitToSolidLine ? solidH : dottedH;

    // Fit the line, then push out past it — see AUTO_SIZE_OVERSHOOT. The guide is
    // advisory here (a logo's exported crop is windowed on the artwork, not on the
    // guide), so covering the line costs nothing and stops the fitted edge being
    // left a sliver *inside* the frame. The overshoot is deliberately small enough
    // to stay within the solid safe zone, so fitting a logo does not tip the save
    // into the "may be cropped" confirmation.
    const constraintW = Math.max(1, targetW) * (1 + AUTO_SIZE_OVERSHOOT);
    const constraintH = Math.max(1, targetH) * (1 + AUTO_SIZE_OVERSHOOT);

    // Calculate image aspect ratio for dynamic fitByHeight
    const imageAspectRatio = origW / origH;
    // If fitByHeight is true (and image isn't portrait), or if fitToSolidLine is true and aspect ratio > 2.7, scale to fit height only
    const shouldFitByHeight =
      (config.fitByHeight && imageAspectRatio >= 1) ||
      (config.fitToSolidLine && imageAspectRatio > 2.7);

    // If shouldFitByHeight is true, scale to fit height only
    // If defaultScale is used, scale to fit width (side lines) only, not height
    let targetScale: number;
    if (shouldFitByHeight) {
      // Scale to fit height only
      targetScale = constraintH / origH;
    } else if (defaultScale !== 1) {
      // Scale to fit side lines (left/right) only
      targetScale = constraintW / origW;
    } else {
      // Normal behavior: scale to fit both width and height
      targetScale = Math.min(constraintW / origW, constraintH / origH);
    }

    if (!isFinite(targetScale) || targetScale <= 0) targetScale = 1;

    activeObject.set({
      scaleX: targetScale,
      scaleY: targetScale,
      left: cw / 2,
      top: ch / 2,
      originX: "center",
      originY: "center",
    });
    activeObject.setCoords();

    canvas.renderAll();
    setScale(targetScale);

    checkSafeZone();
    generatePreviews();

    // Always show "Perfect!" after auto-size
    setIsNearDottedLine(true);
    setHasTooMuchBlankSpace(false);
    setIsTooSmall(false);
    setIsNotScaledEnough(false);
  };

  /**
   * Fit the artwork to the guide once a re-seed has landed.
   *
   * Deliberately has no dependency array: the rebuilt canvas arrives a render or
   * two after the re-seed (mode detection, then the Fabric image load) and no
   * piece of state signals that readiness. The guards make repeat runs free.
   */
  useEffect(() => {
    if (!pendingAutoSizeRef.current) return;
    const canvas = fabricCanvasRef.current;
    if (!canvas || !canvas.getActiveObject()) return;
    pendingAutoSizeRef.current = false;
    autoSizeImage();
  });

  useEffect(() => {
    if (imageSrc) {
      autoSizeInitializedRef.current = false;
    }
  }, [imageSrc]);

  useEffect(() => {
    if (!autoSizeOnOpen) return;
    if (!modalOpen || !imageSrc) return;
    if (!fabricCanvasRef.current) return;
    if (autoSizeInitializedRef.current) return;

    const timeoutId = window.setTimeout(() => {
      if (!fabricCanvasRef.current) return;
      autoSizeImage();
      autoSizeInitializedRef.current = true;
      // Auto-size-on-open is the editor's own framing, not an edit: re-baseline
      // so cancelling straight after opening does not ask to discard it.
      capturePristineGeometry();
    }, 100);

    return () => window.clearTimeout(timeoutId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSizeOnOpen, modalOpen, imageSrc]);

  const flipHorizontalImage = () => {
    if (fabricCanvasRef.current && config.allowFlipping) {
      const canvas = fabricCanvasRef.current;
      const activeObject = canvas.getActiveObject();
      if (activeObject) {
        activeObject.set({
          flipX: !flipHorizontal,
        });
        activeObject.setCoords();
        canvas.renderAll();
        setFlipHorizontal(!flipHorizontal);
        generatePreviews();
      }
    }
  };

  const flipVerticalImage = () => {
    if (fabricCanvasRef.current && config.allowFlipping) {
      const canvas = fabricCanvasRef.current;
      const activeObject = canvas.getActiveObject();
      if (activeObject) {
        activeObject.set({
          flipY: !flipVertical,
        });
        activeObject.setCoords();
        canvas.renderAll();
        setFlipVertical(!flipVertical);
        generatePreviews();
      }
    }
  };

  const toggleCanvasMode = () => {
    const newMode = canvasMode === "normal" ? "compact" : "normal";
    setCanvasMode(newMode);

    // Update canvas dimensions
    const newWidth = newMode === "compact" ? 700 : config.canvasWidth; // Always 600px
    const newHeight = newMode === "compact" ? 300 : config.canvasHeight;

    setResponsiveCanvasWidth(newWidth);
    setResponsiveCanvasHeight(newHeight);

    // Update fabric canvas if it exists
    if (fabricCanvasRef.current) {
      const canvas = fabricCanvasRef.current;
      canvas.setDimensions({
        width: newWidth,
        height: newHeight,
      });

      // Re-center the image if it exists
      const activeObject = canvas.getActiveObject();
      if (activeObject) {
        activeObject.set({
          left: newWidth / 2,
          top: newHeight / 2,
        });
        activeObject.setCoords();
      }

      // Redraw guidelines and update previews
      drawSafeZoneAndGuidelines();
      canvas.renderAll();
      checkSafeZone();
      generatePreviews();
    }
  };

  const handleScaleChange = (newScale: number) => {
    setScale(newScale);

    const canvas = fabricCanvasRef.current;
    if (!canvas) return;

    const activeObject = canvas.getActiveObject();
    if (!activeObject) return;

    activeObject.set({
      scaleX: newScale,
      scaleY: newScale,
    });

    activeObject.setCoords();
    canvas.renderAll();
    generatePreviews();
    checkSafeZone();
  };

  /**
   * Preview panel body. Rendered first in the info column — the preview is what
   * the advisor came to check — and sized to use that column, so it is a usable
   * check on the framing rather than a thumbnail sitting beside the guidance.
   */
  const previewsPanel = (
    <>
      {/* The file being previewed, by the name it will be saved under, so the
          advisor can tell which upload they are checking. */}
      <p
        className="mb-2 truncate text-[11px] text-muted-foreground"
        title={previewFileName}
      >
        {previewFileName}
      </p>
      {config.previewFormats.map((format) => {
        const size = config.previewSizes[format];
        if (!size) return null;

        // Special styling for Header Bar preview in normalizer
        const isHeaderBarPreview = type === "normalizer" && format === "custom";

        // 1:1 mock of the real header geometry — see PREVIEW_HEADER_SCALE.
        const bandHeight = HEADER_LOGO_BAND_PX * PREVIEW_HEADER_SCALE;
        const bandMaxWidth = HEADER_LOGO_MAX_WIDTH_PX * PREVIEW_HEADER_SCALE;

        return (
          <div key={format}>
            <Label className="text-sm font-medium text-gray-400">
              {type === "logo" && format === "rectangular"
                ? "Logo Preview"
                : previewText ||
                  previewTitle ||
                  modalTitle ||
                  config.modalTitle}
            </Label>
            <div className="mt-2">
              {isHeaderBarPreview ? (
                <div className="space-y-2">
                  {/* The header bar, cropped to a square the size of the bar itself.
                      A bar the length of the panel, and a large square, each spent the
                      column on area the logo never uses. The logo is centred in the
                      square, where it is easiest to judge. */}
                  <div
                    className="border-[1px] border-gray-200 rounded-lg bg-white relative overflow-hidden flex items-center justify-center px-2"
                    style={{
                      width: `100%`,
                      maxWidth: `${PREVIEW_FRAME_PX}px`,
                      aspectRatio: "1 / 1",
                    }}
                  >
                    {previews[format] ? (
                      <div
                        className="relative inline-flex shrink-0 items-center justify-center overflow-hidden"
                        style={{
                          height: `${bandHeight}px`,
                          minHeight: `${bandHeight}px`,
                          // Capped at the real logo width, but never wider than the
                          // frame it sits in — a fixed cap would let a wide logo
                          // overflow and be clipped by the frame's `overflow-hidden`.
                          maxWidth: `min(${bandMaxWidth}px, 100%)`,
                        }}
                      >
                        <img
                          src={previews[format]}
                          alt="Header Bar Preview"
                          className="block h-auto w-auto max-h-full max-w-full object-contain object-center"
                        />
                      </div>
                    ) : (
                      <span className="text-gray-400 text-xs">
                        Adjusting...
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] text-gray-400">
                    The logo as it sits in the portal header.
                  </p>
                </div>
              ) : (
                // Standard preview for other formats
                <div
                  className={`w-full overflow-hidden flex items-center justify-center border-2 border-gray-300 dark:border-gray-600 ${
                    format === "circle" ? "rounded-full" : "rounded-lg"
                  }`}
                  style={{
                    // Fill the info column — a preview scaled down to a fraction of
                    // its own size was too small to check anything in. The box is
                    // capped at the preview's designed size (the bitmap is generated
                    // at exactly those dimensions) and takes its height from the same
                    // ratio, so the artwork's proportions survive at any column width.
                    maxWidth: `${size.width}px`,
                    aspectRatio: `${size.width} / ${size.height}`,
                    background: TRANSPARENCY_CHECKERBOARD,
                  }}
                >
                  {previews[format] ? (
                    <img
                      src={previews[format]}
                      alt={`${format} Preview`}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <span className="text-gray-400 text-xs">Adjusting...</span>
                  )}
                </div>
              )}
            </div>
            {previewTitle === "Thumbnail image" && (
              <div className="flex items-start space-x-1.5 sm:space-x-2 p-2 sm:p-2.5 md:p-3 bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-800 rounded-md mt-3">
                <AlertTriangle className="h-3 w-3 sm:h-3.5 sm:w-3.5 md:h-4 md:w-4 text-orange-600 dark:text-orange-400 mt-0.5 flex-shrink-0" />
                <p className="text-[9px] sm:text-[10px] md:text-xs text-orange-600 dark:text-orange-400">
                  The preview is square (900×900). Make sure your image fits
                  well within these dimensions for best results.
                </p>
              </div>
            )}
          </div>
        );
      })}
    </>
  );

  return (
    <div>
      <input
        type="file"
        ref={inputRef}
        hidden
        accept={[...config.acceptedTypes, ".zip"].join(",")}
        onChange={handleFileChange}
      />

      {/* BrandImageUpload-style trigger — click to browse OR drag & drop */}
      <div
        onClick={() => !value && inputRef.current?.click()}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`border-2 border-dashed rounded-lg p-4 text-center transition-all duration-300 cursor-pointer ${
          isDragOver
            ? "border-accent-blue bg-accent-blue/10"
            : destructive
            ? "border-red-500"
            : value
            ? "border-accent-blue bg-[#23919C]/5"
            : "border-gray-300 hover:border-gray-400"
        }`}
      >
        {value ? (
          <div className="w-full">
            <div
              className={
                // A column at EVERY width, deliberately: the preview takes its own row and
                // the three actions (Edit · New Image · Delete) sit on the row beneath it.
                // `items-center` keeps the preview, the file name and the buttons on one
                // centre line.
                //
                // There is also no responsive `md:` switch here on purpose. To share a row on
                // desktop the class would have to be `md:!flex-row`, because
                // @uploadthing/react/dist/index.css is a prebuilt Tailwind sheet that ships an
                // unprefixed `.flex-col` with no responsive variants — in the dev server it
                // lands after Tailwind's output, so its `.flex-col` beat `.md:flex-row` and
                // the two environments disagreed. A layout that only holds with `!important`
                // is not worth the trap; the column needs no such defence, since that sheet's
                // `.flex-col` declares exactly what we want here.
                "relative flex flex-col items-center gap-4 p-4 rounded-xl bg-muted/20 border border-gray-200 " +
                (type === "headshot" ? "" : "min-h-[180px]")
              }
            >
              {/* Preview Column */}
              <div className="flex items-center justify-center flex-shrink-0">
                <div
                  className={
                    "relative overflow-hidden border border-gray-200 " +
                    (type === "headshot"
                      ? "h-[140px] w-[140px] rounded-full"
                      : // Fixed width (capped to the available space) so the box
                        // never collapses to a thin line while the object-contain
                        // image is still decoding.
                        "flex items-center justify-center w-[300px] max-w-full h-[150px] rounded-xl")
                  }
                  // Checkerboard rather than a flat surface so a logo with a
                  // removed background stays visible in light and dark mode.
                  style={{ background: TRANSPARENCY_CHECKERBOARD }}
                >
                  <img
                    src={previewSrc}
                    alt={fileName || "Uploaded file"}
                    ref={(el) => {
                      // A cached image can finish before React attaches onLoad.
                      if (el?.complete) setTriggerPreviewLoaded(true);
                    }}
                    onLoad={() => setTriggerPreviewLoaded(true)}
                    onError={() => setTriggerPreviewLoaded(true)}
                    className={
                      "max-h-full max-w-full transition-opacity duration-200" +
                      (type === "headshot"
                        ? " h-full w-full object-cover rounded-full"
                        : " object-contain") +
                      (triggerPreviewLoaded ? " opacity-100" : " opacity-0")
                    }
                  />
                  {!triggerPreviewLoaded && (
                    <div className="absolute inset-0 flex items-center justify-center">
                      <Loader2 className="h-6 w-6 animate-spin text-accent-blue" />
                    </div>
                  )}
                  {isUploadingToR2 && (
                    <div
                      role="status"
                      aria-label="Uploading image"
                      className="absolute inset-0 flex items-center justify-center bg-white/70 dark:bg-gray-900/70"
                    >
                      <Loader2 className="h-6 w-6 animate-spin text-accent-blue" />
                    </div>
                  )}
                </div>
              </div>

              {/* Controls Column — the file's own name, then the three actions, beneath
                  the preview and centred under it. The name leads the column again: a
                  preview shows *an* image but not which file it came from, and the name
                  stored against this slot is the advisor's own upload (or "Default
                  image" for a gallery pick) — see lib/image-editor-file-name.ts. */}
              <div className="flex w-full flex-col items-center gap-3 flex-1 min-w-0">
                {triggerFileName && (
                  <p
                    className="max-w-full truncate text-xs text-gray-500 dark:text-gray-400"
                    title={triggerFileName}
                  >
                    {triggerFileName}
                  </p>
                )}

                {/* Edit · New Image · Delete — one row that shrinks rather than
                    wraps; see `ImageActionsRow`. Edit reopens the editor that
                    already owns the crop, scale and background-removal controls;
                    New Image picks a replacement file; Delete clears it. */}
                <ImageActionsRow
                  onEdit={() => setInternalModalOpen(true)}
                  onNewImage={() => inputRef.current?.click()}
                  onDelete={async () => {
                    setIsDeleting(true);
                    try {
                      await onRemove();
                    } finally {
                      setIsDeleting(false);
                    }
                    if (inputRef.current) {
                      inputRef.current.value = "";
                    }
                  }}
                  editDisabled={isLoading || isSaving}
                  newImageDisabled={isLoading || isSaving || isDeleting}
                  deleteDisabled={isDeleting}
                  isDeleting={isDeleting}
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {icon || <Upload className="w-6 h-6 mx-auto text-gray-400" />}
            <div>
              <p className="text-sm text-gray-600">No file selected</p>
              <p className="text-xs text-gray-500">
                Recommended:{" "}
                {config.recommendedText ??
                  `${
                    (config as any).recommendedDisplaySize?.width ??
                    config.previewSizes.rectangular?.width ??
                    300
                  }×${
                    (config as any).recommendedDisplaySize?.height ??
                    config.previewSizes.rectangular?.height ??
                    250
                  }`}{" "}
                • Accepted: {config.acceptedTypes.join(", ").toUpperCase()} •
                Max 15 MB
              </p>
              <p className="text-xs text-accent-blue mt-1">
                Drag & drop an image (or a .zip) here, or choose a file below
              </p>
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  inputRef.current?.click();
                }}
                className="inline-flex items-center justify-center rounded-md text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 border border-input bg-background hover:bg-accent hover:text-accent-foreground h-9 px-4 py-2"
              >
                <Plus className="w-4 h-4 mr-1" />
                Choose File
              </button>
              {hasLibrary && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsLibraryPickerOpen(true);
                  }}
                  disabled={isLoading || isSaving}
                  className="inline-flex items-center justify-center rounded-md text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 border border-input bg-background shadow-sm hover:border-accent-blue hover:bg-accent-blue/5 hover:text-accent-blue dark:hover:border-accent-blue dark:hover:bg-accent-blue/10 h-9 px-4 py-2"
                >
                  <Library className="w-4 h-4 mr-1.5" />
                  Choose from My Library
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {error && <div className="mt-2 text-sm text-red-600">{error}</div>}

      {/* Modal */}
      {modalOpen &&
        mounted &&
        createPortal(
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[9999] p-2 sm:p-4">
            <div className="bg-white dark:bg-gray-900 rounded-lg w-full max-w-6xl mx-auto max-h-[95vh] overflow-hidden flex flex-col">
              {/* Header */}
              <div className="p-3 sm:p-4 border-b dark:border-gray-700 flex-shrink-0 bg-white dark:bg-gray-900">
                <h2 className="text-base sm:text-lg font-semibold text-gray-900 dark:text-white">
                  {modalTitle || previewTitle || config.modalTitle}
                </h2>
                <p className="text-xs sm:text-sm text-gray-600 text-muted-foreground mt-1">
                  {modalDescription
                    ? modalDescription
                    : config.modalDescription}
                </p>
              </div>

              {/* Content */}
              <div className="flex-1 flex flex-row overflow-hidden min-h-0">
                {/* Left: Editing Canvas */}
                <div className="w-2/3 p-2 sm:p-3 md:p-4 flex items-center justify-center bg-gray-50 dark:bg-gray-800">
                  {imageSrc && (
                    <div className="w-full h-full flex items-center justify-center">
                      <div
                        className="relative"
                        style={{
                          width: `${responsiveCanvasWidth}px`,
                          height: `${responsiveCanvasHeight}px`,
                        }}
                      >
                        <div
                          style={{
                            background: TRANSPARENCY_CHECKERBOARD,
                            padding: "2px",
                            width: "100%",
                            height: "100%",
                            display: "inline-block",
                          }}
                        >
                          <canvas
                            ref={canvasRef}
                            className="w-full h-full"
                            style={{ border: "1px solid #ddd" }}
                          />
                        </div>

                        {/* Scanning pass over the artwork while a removal is in
                            flight — the same sweep the Brand Colors extraction
                            runs over the logo, so a wait here reads as the same
                            kind of wait. It sits above the canvas but takes no
                            pointer events, so the image can still be dragged
                            while the server works. */}
                        {bgRemoval.isProcessing && (
                          <div
                            data-testid="bg-removal-scan"
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 overflow-hidden rounded-sm bg-accent-blue/[0.06] ring-2 ring-inset ring-accent-blue/50"
                          >
                            <ScanLine />
                            <span className="absolute inset-x-0 bottom-3 flex justify-center">
                              <span className="rounded-full bg-white/90 px-2.5 py-1 text-[10px] font-medium text-accent-blue shadow-sm dark:bg-gray-900/90">
                                Scanning for background…
                              </span>
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Right: Info Panel */}
                <div className="w-1/3 p-2 sm:p-3 md:p-4 space-y-1.5 sm:space-y-2 md:space-y-3 flex flex-col overflow-y-auto text-xs sm:text-sm bg-white dark:bg-gray-800 dark:text-gray-100">
                  <div className="space-y-1.5 sm:space-y-2 md:space-y-3">
                    {/* Preview leads the panel — it is what the advisor came to
                        check, and everything below explains or refines it. */}
                    {previewsPanel}

                    {/* Logo Background Removal — button-driven, inert until pressed */}
                    {config.allowBackgroundRemoval && (
                      <div className="p-2 sm:p-2.5 md:p-3 bg-gray-50 dark:bg-gray-800/60 border border-gray-200 dark:border-gray-700 rounded-md space-y-2 sm:space-y-2.5">
                        <div className="flex items-center gap-1.5">
                          <Wand2 className="h-3 w-3 sm:h-3.5 sm:w-3.5 md:h-4 md:w-4 text-accent-blue flex-shrink-0" />
                          <h4 className="text-[10px] sm:text-xs md:text-sm font-semibold text-gray-900 dark:text-gray-100">
                            Remove Background
                          </h4>
                        </div>

                        {sourceIsSvg ? (
                          <p className="text-[9px] sm:text-[10px] md:text-xs text-gray-600 dark:text-gray-400">
                            This is a vector logo, so it already carries its own
                            transparency and scales cleanly. Background removal
                            does not apply.
                          </p>
                        ) : sourceIsTransparent && !bgRemoval.isRemoved ? (
                          <p className="text-[9px] sm:text-[10px] md:text-xs text-gray-600 dark:text-gray-400">
                            This logo already has a transparent background, so
                            there is no background to remove. Use the toolbar to
                            resize or reposition it.
                          </p>
                        ) : (
                          <>
                            <p className="text-[9px] sm:text-[10px] md:text-xs text-gray-600 dark:text-gray-400">
                              Removes the background — a solid colour, a
                              gradient or a photo behind the logo — trims the
                              empty space around the artwork and fits the result
                              to the guide, so the logo is sized by the artwork
                              itself.
                            </p>

                            {/* The scan over the artwork being examined. The note under
                                it stays because the model runs on the server, so a
                                removal really is a request: saying so is the honest
                                version of the wait, on the first run of a cold instance
                                most of all. Nothing is downloaded here — that was the
                                point of moving it. */}
                            {bgRemoval.isProcessing && (
                              <div className="space-y-1.5" role="status">
                                <ScanCard
                                  compact
                                  src={originalImageSrc}
                                  label="Scanning your logo…"
                                  placeholder={
                                    <Eraser
                                      className="h-6 w-6 text-blue-400"
                                      aria-hidden="true"
                                    />
                                  }
                                />
                                <p className="text-[9px] sm:text-[10px] md:text-xs text-muted-foreground text-center">
                                  This runs on the server — the first one can
                                  take a few seconds.
                                </p>
                              </div>
                            )}

                            {bgRemoval.artworkRisk && (
                              <div className="flex items-start space-x-1.5 sm:space-x-2 p-1.5 sm:p-2 bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-800 rounded-md">
                                <AlertTriangle className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-orange-600 dark:text-orange-400 mt-0.5 flex-shrink-0" />
                                <p className="text-[9px] sm:text-[10px] md:text-xs text-orange-600 dark:text-orange-400">
                                  This logo&rsquo;s artwork may use the same
                                  colour as the background. Check the preview,
                                  and press Undo Background Removal if anything
                                  disappeared.
                                </p>
                              </div>
                            )}

                            {bgRemoval.error && (
                              <div className="flex items-start space-x-1.5 sm:space-x-2 p-1.5 sm:p-2 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-md">
                                <AlertTriangle className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-red-600 dark:text-red-400 mt-0.5 flex-shrink-0" />
                                <p className="text-[9px] sm:text-[10px] md:text-xs text-red-600 dark:text-red-400">
                                  {bgRemoval.error}
                                </p>
                              </div>
                            )}

                            {bgRemoval.info && !bgRemoval.error && (
                              <div className="flex items-start space-x-1.5 sm:space-x-2 p-1.5 sm:p-2 bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 rounded-md">
                                <Info className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-blue-600 dark:text-blue-400 mt-0.5 flex-shrink-0" />
                                <p className="text-[9px] sm:text-[10px] md:text-xs text-blue-800 dark:text-blue-200">
                                  {bgRemoval.info}
                                </p>
                              </div>
                            )}

                            {/* A removal rewrites fine pixels, so it is never
                                silently correct. Undo stays in the toolbar
                                alongside this note so checking and reverting are
                                one press apart. */}
                            {bgRemoval.isRemoved && !bgRemoval.error && (
                              <div className="flex items-start space-x-1.5 sm:space-x-2 p-1.5 sm:p-2 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-md">
                                <AlertTriangle className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-amber-600 dark:text-amber-400 mt-0.5 flex-shrink-0" />
                                <p className="text-[9px] sm:text-[10px] md:text-xs text-amber-700 dark:text-amber-300">
                                  Background removal can alter fine details like
                                  script lettering or thin lines. Check your
                                  logo before saving.
                                </p>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    )}

                    {/* Logo Guidelines */}
                    {(type === "logo" || type === "normalizer") &&
                      (tip === "no-text" ? null : (
                        <div className="p-2 sm:p-2.5 md:p-3 bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 rounded-md space-y-1 sm:space-y-1.5">
                          <h4 className="text-[10px] sm:text-xs md:text-sm font-semibold text-blue-900 dark:text-blue-300">
                            {previewTitle ? previewTitle : "Logo"} Guidelines
                          </h4>
                          <ul className="space-y-1 sm:space-y-1.5 text-[9px] sm:text-[10px] md:text-xs text-blue-800 dark:text-blue-200">
                            <li className="flex items-start gap-2">
                              <span className="text-blue-600 dark:text-blue-400 mt-0.5">
                                •
                              </span>
                              <span>
                                Resize your{" "}
                                {previewTitle ? previewTitle : "logo"} so it
                                fits inside the <strong>dashed line</strong>.
                              </span>
                            </li>
                            <li className="flex items-start gap-2">
                              <span className="text-blue-600 dark:text-blue-400 mt-0.5">
                                •
                              </span>
                              <span>
                                The dashed line marks the recommended{" "}
                                {previewTitle ? previewTitle : "logo"} area (for
                                best display on all devices).
                              </span>
                            </li>
                            <li className="flex items-start gap-2">
                              <span className="text-blue-600 dark:text-blue-400 mt-0.5">
                                •
                              </span>
                              <span>
                                The solid border line marks the safe zone –
                                anything beyond it may be cropped or hidden.
                              </span>
                            </li>
                          </ul>
                        </div>
                      ))}

                    {/* Background Image Guidelines */}
                    {type === "custom" && (
                      <div className="p-2 sm:p-2.5 md:p-3 bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 rounded-md space-y-1 sm:space-y-1.5">
                        <h4 className="text-[10px] sm:text-xs md:text-sm font-semibold text-blue-900 dark:text-blue-300">
                          Background Image Guidelines
                        </h4>
                        <ul className="space-y-1 sm:space-y-1.5 text-[9px] sm:text-[10px] md:text-xs text-blue-800 dark:text-blue-200">
                          <li className="flex items-start gap-2">
                            <span className="text-blue-600 dark:text-blue-400 mt-0.5">
                              •
                            </span>
                            <span>
                              Recommended size:{" "}
                              <strong>
                                {(config as any).recommendedDisplaySize
                                  ?.width ?? 1920}
                                ×
                                {(config as any).recommendedDisplaySize
                                  ?.height ?? 1080}
                              </strong>{" "}
                              for best results.
                            </span>
                          </li>
                          <li className="flex items-start gap-2">
                            <span className="text-blue-600 dark:text-blue-400 mt-0.5">
                              •
                            </span>
                            <span>
                              Resize the image so it fills the preview and
                              covers the entire background.
                            </span>
                          </li>
                          <li className="flex items-start gap-2">
                            <span className="text-blue-600 dark:text-blue-400 mt-0.5">
                              •
                            </span>
                            <span>
                              The solid border line marks the safe zone –
                              anything beyond it may be cropped or hidden.
                            </span>
                          </li>
                          <li className="flex items-start gap-2">
                            <span className="text-blue-600 dark:text-blue-400 mt-0.5">
                              •
                            </span>
                            <span>
                              Accepted formats:{" "}
                              {config.acceptedTypes.join(", ").toUpperCase()}.
                            </span>
                          </li>
                        </ul>
                      </div>
                    )}

                    {/* Background Image Perfect Indicator - GREEN (after Auto Size) */}
                    {type === "custom" &&
                      !hidePerfectMessage &&
                      isNearDottedLine &&
                      !isOutsideSafeZone &&
                      !isOutsideDottedLine && (
                        <div className="flex items-start space-x-1.5 sm:space-x-2 p-2 sm:p-2.5 md:p-3 bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800 rounded-md">
                          <svg
                            className="h-3 w-3 sm:h-3.5 sm:w-3.5 md:h-4 md:w-4 text-green-600 dark:text-green-400 mt-0.5 flex-shrink-0"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={2}
                              d="M5 13l4 4L19 7"
                            />
                          </svg>
                          <p className="text-[9px] sm:text-[10px] md:text-xs text-green-600 dark:text-green-400">
                            Perfect! Background image is properly scaled to fill
                            the preview.
                          </p>
                        </div>
                      )}

                    {type === "headshot" && (
                      <div className="p-2 sm:p-2.5 md:p-3 bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 rounded-md space-y-1 sm:space-y-1.5">
                        <h4 className="text-[10px] sm:text-xs md:text-sm font-semibold text-blue-900 dark:text-blue-300">
                          Photo Adjustment Tips
                        </h4>
                        <ul className="space-y-1 sm:space-y-1.5 text-[9px] sm:text-[10px] md:text-xs text-blue-800 dark:text-blue-200">
                          <li className="flex items-start gap-2">
                            <span className="text-blue-600 dark:text-blue-400 mt-0.5">
                              •
                            </span>
                            <span>
                              Grab the blue circles at the edges of your photo
                              to resize.
                            </span>
                          </li>
                          <li className="flex items-start gap-2">
                            <span className="text-blue-600 dark:text-blue-400 mt-0.5">
                              •
                            </span>
                            <span>
                              Use the Scale slider below for fine-tuning.
                            </span>
                          </li>
                          <li className="flex items-start gap-2">
                            <span className="text-blue-600 dark:text-blue-400 mt-0.5">
                              •
                            </span>
                            <span>
                              Center your face inside the dotted circle for best
                              results.
                            </span>
                          </li>
                          <li className="flex items-start gap-2">
                            <span className="text-blue-600 dark:text-blue-400 mt-0.5">
                              •
                            </span>
                            <span>
                              photo sizes and formats vary, please review
                              carefully to make sure there&rsquo;s no blank
                              space or cutoff areas in the preview.
                            </span>
                          </li>
                        </ul>
                      </div>
                    )}

                    {/* Safe Zone Warnings - Only for logo and normalizer types */}
                    {(type === "logo" || type === "normalizer") && (
                      <>
                        {/* Max Aspect Ratio Warning */}
                        {isBeyondMaxAspectRatio && (
                          <div className="flex items-start space-x-1.5 sm:space-x-2 p-2 sm:p-2.5 md:p-3 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-md">
                            <AlertTriangle className="h-3 w-3 sm:h-3.5 sm:w-3.5 md:h-4 md:w-4 text-yellow-600 dark:text-yellow-400 mt-0.5 flex-shrink-0" />
                            <p className="text-[9px] sm:text-[10px] md:text-xs text-yellow-600 dark:text-yellow-400">
                              Image is wider than the supported max aspect ratio
                              (2.5:1). It will be cropped to fit the header
                              constraints.
                            </p>
                          </div>
                        )}

                        {/* Safe Zone Warning - RED (touching solid line) */}
                        {isOutsideSafeZone && (
                          <div className="flex items-start space-x-1.5 sm:space-x-2 p-2 sm:p-2.5 md:p-3 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-md">
                            <AlertTriangle className="h-3 w-3 sm:h-3.5 sm:w-3.5 md:h-4 md:w-4 text-red-600 dark:text-red-400 mt-0.5 flex-shrink-0" />
                            <p className="text-[9px] sm:text-[10px] md:text-xs text-red-600 dark:text-red-400">
                              {previewTitle ? previewTitle : "Logo"} is touching
                              the solid line boundary. Scale down or reposition
                              to stay within the safe zone.
                            </p>
                          </div>
                        )}

                        {/* Outside Dotted Line Warning - ORANGE (between dotted and solid) */}
                        {isOutsideDottedLine && !isOutsideSafeZone && (
                          <div className="flex items-start space-x-1.5 sm:space-x-2 p-2 sm:p-2.5 md:p-3 bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-800 rounded-md">
                            <AlertTriangle className="h-3 w-3 sm:h-3.5 sm:w-3.5 md:h-4 md:w-4 text-orange-600 dark:text-orange-400 mt-0.5 flex-shrink-0" />
                            <p className="text-[9px] sm:text-[10px] md:text-xs text-orange-600 dark:text-orange-400">
                              {previewTitle ? previewTitle : "Logo"} extends
                              beyond the dotted line. Scale down to fit within
                              the dotted boundary for optimal display.
                            </p>
                          </div>
                        )}

                        {/* Too Small Warning - ORANGE (inside dotted but too small) */}
                        {isTooSmall &&
                          !isOutsideSafeZone &&
                          !isOutsideDottedLine && (
                            <div className="flex items-start space-x-1.5 sm:space-x-2 p-2 sm:p-2.5 md:p-3 bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-800 rounded-md">
                              <AlertTriangle className="h-3 w-3 sm:h-3.5 sm:w-3.5 md:h-4 md:w-4 text-orange-600 dark:text-orange-400 mt-0.5 flex-shrink-0" />
                              <p className="text-[9px] sm:text-[10px] md:text-xs text-orange-600 dark:text-orange-400">
                                Too much blank space. Please scale up to the
                                dotted line for optimal display.
                              </p>
                            </div>
                          )}

                        {/* Not Scaled Enough Warning - ORANGE (specific scaling warning) */}
                        {isNotScaledEnough &&
                          !isOutsideSafeZone &&
                          !isOutsideDottedLine &&
                          !isTooSmall && (
                            <div className="flex items-start space-x-1.5 sm:space-x-2 p-2 sm:p-2.5 md:p-3 bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-800 rounded-md">
                              <AlertTriangle className="h-3 w-3 sm:h-3.5 sm:w-3.5 md:h-4 md:w-4 text-orange-600 dark:text-orange-400 mt-0.5 flex-shrink-0" />
                              <p className="text-[9px] sm:text-[10px] md:text-xs text-orange-600 dark:text-orange-400">
                                Image is not scaled enough. Increase the scale
                                to fit within the dotted guidelines.
                              </p>
                            </div>
                          )}

                        {/* Good Position Indicator - GREEN (perfect alignment) */}
                        {!hidePerfectMessage &&
                          isNearDottedLine &&
                          !isOutsideSafeZone &&
                          !isOutsideDottedLine && (
                            <div className="flex items-start space-x-1.5 sm:space-x-2 p-2 sm:p-2.5 md:p-3 bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800 rounded-md">
                              <svg
                                className="h-3 w-3 sm:h-3.5 sm:w-3.5 md:h-4 md:w-4 text-green-600 dark:text-green-400 mt-0.5 flex-shrink-0"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth={2}
                                  d="M5 13l4 4L19 7"
                                />
                              </svg>
                              <p className="text-[9px] sm:text-[10px] md:text-xs text-green-600 dark:text-green-400">
                                Perfect! {previewTitle ? previewTitle : "Logo"}{" "}
                                is properly scaled to the dotted line.
                              </p>
                            </div>
                          )}
                      </>
                    )}

                    {/* Headshot Crop Warning - Show under previews for headshot type */}
                    {type === "headshot" && isHeadshotCropped && (
                      <div className="flex items-start space-x-1.5 sm:space-x-2 p-2 sm:p-2.5 md:p-3 bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-800 rounded-md mt-3">
                        <AlertTriangle className="h-3 w-3 sm:h-3.5 sm:w-3.5 md:h-4 md:w-4 text-orange-600 dark:text-orange-400 mt-0.5 flex-shrink-0" />
                        <p className="text-[9px] sm:text-[10px] md:text-xs text-orange-600 dark:text-orange-400">
                          Image may not fill the circular preview completely.
                          Increase the scale or center the image better.
                        </p>
                      </div>
                    )}

                    {/* File Details */}
                    {config.showFileDetails && imageSrc && (
                      <div className="space-y-2 text-sm dark:text-gray-200">
                        <h4 className="font-medium dark:text-gray-100">
                          File Details
                        </h4>
                        <div className="flex justify-between">
                          <span className="text-gray-600 dark:text-gray-400">
                            Type:
                          </span>
                          <span className="font-medium">PNG</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-gray-600 dark:text-gray-400">
                            Size:
                          </span>
                          <span className="font-medium">
                            {type === "normalizer" || type === "logo"
                              ? canvasMode === "compact"
                                ? `${700}×${300}px`
                                : `${config.canvasWidth}×${config.canvasHeight}px`
                              : `${config.canvasWidth}×${config.canvasHeight}px`}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-gray-600 dark:text-gray-400">
                            File Size:
                          </span>
                          <span className="font-medium">~18 KB</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-gray-600 dark:text-gray-400">
                            Transparency:
                          </span>
                          <span className="font-medium">Yes</span>
                        </div>
                      </div>
                    )}

                    {/* Warnings */}
                    {config.showWarnings && warnings.length > 0 && (
                      <div className="space-y-2">
                        <h4 className="font-medium dark:text-gray-100">
                          Warnings
                        </h4>
                        <div className="space-y-1">
                          {warnings.map((warning, index) => (
                            <div
                              key={index}
                              className="flex items-center gap-2 text-yellow-600 dark:text-yellow-400"
                            >
                              <AlertTriangle className="w-4 h-4" />
                              <span className="text-sm">{warning}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Controls */}
              <div className="p-4 border-t space-y-3">
                {/* flex-wrap: this row carries the alignment, Reset and Auto-size
                    buttons plus the scale slider, the guidelines checkbox and (for
                    logos) Remove Background. Without wrapping, the left group
                    overflows the row and its last child is clipped by the modal's
                    `overflow-hidden` wrapper — which silently hid the Remove
                    Background button. */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <ImageEditorControls
                    scale={scale}
                    baseScale={baseScale}
                    minScale={minScale}
                    maxScale={maxScale}
                    onScaleChange={handleScaleChange}
                    onCenter={centerImage}
                    onAlignTop={alignImageTop}
                    onAlignBottom={alignImageBottom}
                    onReset={resetImage}
                    onAutoSize={autoSizeImage}
                    disabled={isLoading}
                    showScale={config.allowScaling}
                    actions={
                      config.allowBackgroundRemoval &&
                      !sourceIsSvg &&
                      (!sourceIsTransparent || bgRemoval.isRemoved) ? (
                        // One button, two modes: remove, then undo. Undoing
                        // restores the original upload, so a second press with a
                        // different tolerance re-runs from a clean source.
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={
                            bgRemoval.isRemoved
                              ? handleResetBackground
                              : // Wrapped so the click event is not read as the
                                // optional precomputed result.
                                () => void handleRemoveBackground()
                          }
                          disabled={
                            isSaving || isLoading || bgRemoval.isProcessing
                          }
                          title={
                            bgRemoval.isRemoved
                              ? "Restore the original background"
                              : "Remove a solid white or black backdrop, trim the empty space around the artwork, then fit it to the guide"
                          }
                          className="flex-1 text-[9px] sm:text-[10px] md:text-xs h-7 sm:h-8 md:h-9 whitespace-nowrap"
                        >
                          {bgRemoval.isProcessing ? (
                            <span className="flex items-center gap-1">
                              <Loader2 className="w-3 h-3 sm:w-3.5 sm:h-3.5 animate-spin flex-shrink-0" />
                              <span>Scanning…</span>
                            </span>
                          ) : bgRemoval.isRemoved ? (
                            <span className="flex items-center gap-1">
                              <RotateCcw className="w-3 h-3 sm:w-3.5 sm:h-3.5 flex-shrink-0" />
                              <span>Undo Background Removal</span>
                            </span>
                          ) : (
                            <span className="flex items-center gap-1">
                              <Eraser className="w-3 h-3 sm:w-3.5 sm:h-3.5 flex-shrink-0" />
                              <span>Remove Background</span>
                            </span>
                          )}
                        </Button>
                      ) : null
                    }
                  >
                    {/* Show Guidelines Checkbox */}
                    <div className="flex items-center space-x-1.5 sm:space-x-2">
                      <input
                        type="checkbox"
                        id="showGuidelines"
                        checked={showGuidelines}
                        onChange={(e) => setShowGuidelines(e.target.checked)}
                        className="h-3 w-3 sm:h-3.5 sm:w-3.5 md:h-4 md:w-4 rounded border-gray-300 text-primary focus:ring-primary"
                      />
                      <label
                        htmlFor="showGuidelines"
                        className="text-[10px] sm:text-xs md:text-sm font-medium"
                      >
                        Show Guidelines
                      </label>
                    </div>
                  </ImageEditorControls>

                  {/* `ml-auto` because this row wraps: once the alignment,
                      Reset, Auto-size and Remove Background buttons plus the
                      slider and the guidelines checkbox have taken the first
                      line, Cancel/Save become the *only* child of the second
                      line — and `justify-between` has nothing to distribute
                      across a single item, so it would sit hard left. An auto
                      left margin absorbs that line's free space and pins the
                      pair right. On one line it is equivalent to the
                      `justify-between` already on the parent. */}
                  <div className="ml-auto mt-6 flex items-center gap-1.5 sm:gap-2">
                    <Button
                      variant="outline"
                      onClick={handleCancel}
                      disabled={isLoading}
                      className="flex-1 text-[10px] sm:text-xs md:text-sm h-8 sm:h-9 md:h-10 whitespace-nowrap"
                    >
                      Cancel
                    </Button>
                    <Button
                      onClick={handleSave}
                      disabled={isSaving}
                      className="flex-1 text-[10px] sm:text-xs md:text-sm h-8 sm:h-9 md:h-10 bg-accent-blue hover:bg-accent-blue/90 text-white dark:bg-accent-blue dark:hover:bg-accent-blue/80"
                    >
                      {isSaving ? (
                        <div className="flex items-center justify-center gap-1.5 w-full">
                          <Loader2 className="w-3 h-3 sm:w-4 sm:h-4 animate-spin flex-shrink-0" />
                          <span className="truncate">Saving...</span>
                        </div>
                      ) : (
                        <span className="truncate">
                          {saveButtonText || config.saveButtonText}
                        </span>
                      )}
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* ZIP file picker — shown when a dropped .zip contains multiple images */}
      <ZipFilePickerModal
        open={isZipPickerOpen}
        files={pendingZipImages ?? []}
        libraryKind="image"
        otherKindFiles={pendingZipDocuments}
        multiple={false}
        onSelect={(files) => {
          const f = files[0];
          if (f) void handleZipImageSelect(f);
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
          if (f) void processImageFile(f.file);
        }}
        onClose={() => setIsLibraryPickerOpen(false)}
      />

      {/* Discard changes confirmation */}
      <ConfirmDialog
        open={showCancelConfirm}
        onOpenChange={setShowCancelConfirm}
        onConfirm={handleCancelConfirmed}
        title="Discard Changes"
        description="Are you sure you want to cancel? Your changes will be lost."
        confirmText="Discard Changes"
        cancelText="Keep Editing"
        variant="warning"
      />

      {/* Boundary crop save confirmation */}
      <ConfirmDialog
        open={showBoundaryConfirm}
        onOpenChange={setShowBoundaryConfirm}
        onConfirm={handleBoundarySaveConfirmed}
        title="Continue Saving?"
        description={
          previewTitle
            ? `Your ${previewTitle} touches the boundary and may get cropped. Continue?`
            : "Your logo touches the boundary and may get cropped. Continue?"
        }
        confirmText="Continue"
        cancelText="Cancel"
        variant="warning"
      />

      {/* Uploaded logo with a solid backdrop — ask before altering a brand asset.
          Declining leaves the image exactly as uploaded; the Remove Background
          button stays available for a manual press. Two ways to say no, because
          "no" means two things here: Keep Original answers the offer ("don't touch
          my logo") while Cancel just closes the question. Both are byte-for-byte
          no-ops on the asset. */}
      <ConfirmDialog
        open={!!bgPrompt}
        onOpenChange={(open) => {
          if (!open) setBgPrompt(null);
        }}
        onConfirm={async () => {
          // Apply the previewed pixels only when they came from the engine the confirm
          // will itself use — otherwise the dialog would show the colour pass while
          // promising the model's result. Awaited so the dialog's busy state covers real
          // work rather than closing over a removal that has not finished.
          const preview = bgPromptPreview;
          const engineNow: "ai" | "colour" = isAiRemovalAvailable()
            ? "ai"
            : "colour";
          const precomputed =
            preview?.status === "ready" && preview.engine === engineNow
              ? preview.result ?? undefined
              : undefined;
          setBgPrompt(null);
          await handleRemoveBackground(precomputed);
        }}
        title="Background Detected"
        description={
          bgPrompt?.color
            ? `This logo was uploaded with a solid ${describeRgbColour(
                bgPrompt.color,
              )} background covering about ${Math.max(
                1,
                Math.round(bgPrompt.coverage * 100),
              )}% of the image. Remove it?`
            : "This logo was uploaded with a solid background. Remove it?"
        }
        confirmText="Remove Background"
        cancelText="Keep Original"
        extraCancelText="Cancel"
        loadingText="Removing…"
        variant="info"
      >
        {/* Side-by-side pair, so the offer shows the change it is describing. The
            "After" pane keeps the checkerboard used elsewhere in the editor, which
            is what makes the removed backdrop legible. Both panes are rendered at
            their final height from the first frame: the pair is what the dialog is
            sized around, so the "After" pane holds a spinner until the removal lands
            instead of leaving an empty slot that fills in late. */}
        {bgPromptPreview && (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-3">
              <figure className="m-0 space-y-1.5">
                <div className="flex h-28 items-center justify-center overflow-hidden rounded-lg border border-gray-200 bg-white p-2 dark:border-gray-700 dark:bg-gray-800">
                  <img
                    src={bgPromptPreview.before}
                    alt="Logo as uploaded"
                    className="max-h-full max-w-full object-contain"
                  />
                </div>
                <figcaption className="text-center text-xs font-medium text-gray-600 dark:text-gray-400">
                  Before
                </figcaption>
              </figure>
              <figure className="m-0 space-y-1.5">
                <div
                  className="relative flex h-28 items-center justify-center overflow-hidden rounded-lg border border-gray-200 p-2 dark:border-gray-700"
                  style={{ background: TRANSPARENCY_CHECKERBOARD }}
                >
                  {bgPromptPreview.status === "ready" &&
                  bgPromptPreview.result ? (
                    <img
                      src={bgPromptPreview.result.dataUrl}
                      alt="Logo with the background removed"
                      className="max-h-full max-w-full object-contain"
                    />
                  ) : bgPromptPreview.status === "failed" ? (
                    <span className="px-2 text-center text-[11px] leading-tight text-gray-500 dark:text-gray-400">
                      Preview unavailable
                    </span>
                  ) : (
                    // Scanning the upload while the matte is built: the same sweep
                    // the editor shows over the canvas, with the image it is reading
                    // dimmed under it rather than a bare spinner.
                    <>
                      <img
                        src={bgPromptPreview.before}
                        alt=""
                        aria-hidden="true"
                        className="max-h-full max-w-full object-contain opacity-40"
                      />
                      <ScanLine />
                    </>
                  )}
                </div>
                <figcaption className="text-center text-xs font-medium text-gray-600 dark:text-gray-400">
                  {bgPromptPreview.status === "loading" ? "Scanning…" : "After"}
                </figcaption>
              </figure>
            </div>
            {bgPromptPreview.status === "failed" && (
              <p className="text-center text-[11px] text-gray-500 dark:text-gray-400">
                The preview could not be generated, but the background can still
                be removed.
              </p>
            )}
            {/* Says which engine the pair shows, because confirm runs the model: a
                colour-key approximation must not read as the promise. */}
            {bgPromptPreview.status === "ready" &&
              bgPromptPreview.engine === "colour" &&
              isAiRemovalAvailable() && (
                <p className="text-center text-[11px] text-gray-500 dark:text-gray-400">
                  Quick preview. The background model runs when you confirm.
                </p>
              )}
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}
