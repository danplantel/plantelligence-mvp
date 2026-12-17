"use client";

import { useState, useRef, useEffect, useCallback, ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import { Canvas, Image as FabricImage, Rect } from "fabric";
import { Button } from "./button";
import { Label } from "./label";
import { ImageEditorControls } from "./image-editor-controls";
import { ConfirmDialog } from "./confirm-dialog";
import { buildCropMetadata, cropImageToDataUrl } from "@/lib/image-editor-crop";
import { editorOutputFileName } from "@/lib/image-editor-file-name";
import {
  handleUniformScale,
  installShiftCenteredScaling,
} from "@/hooks/use-fabric-image-editor";
import { Upload, X, Loader2 } from "lucide-react";

// Export CropMetadata type for use in other components
export interface CropMetadata {
  x: number;
  y: number;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  cropped: boolean;
  originalImage?: string;
}

/**
 * How far past the guide Auto-size pushes the image, as a fraction of the guide.
 *
 * Auto-size used to aim ~4.5px *inside* the guide (`marginPx + slackPx`), which
 * kept the bounds check quiet but left the artwork stopping short of the frame:
 * the image edge landed in the band between the dotted and the solid guide, so the
 * crop frame was never actually filled and the save took a sliver of background
 * with it. Fitting the guide and then pushing out by this fraction puts the edge
 * just past the frame instead — which is what "the image fills the crop" looks
 * like — and leaves a little headroom for repositioning.
 *
 * The overshoot is the expected result of the button, not an error, so the bounds
 * check gives it the same slack. Without that, pressing Auto-size would
 * immediately report the photo as cropped and paint the frame red on a result the
 * button itself produced.
 */
const AUTO_SIZE_OVERSHOOT = 0.04;

/**
 * Minimum size of the editing canvas, as a multiple of the crop frame.
 *
 * The frame is the crop; everything around it is pasteboard the user drags and
 * scales the artwork over. That pasteboard used to be whatever the call site's
 * `canvasWidth`/`canvasHeight` happened to leave over — 30px a side for a 580x240
 * hero in a 640x600 canvas — so a scaled-up image (and, worse, its four corner
 * handles, which are drawn just outside the artwork's bounds) ran off the canvas
 * and could not be grabbed at all. The size could then only be changed from the
 * slider.
 *
 * The canvas is therefore widened to at least this multiple of the frame (never
 * narrowed, so a caller that already allows more pasteboard keeps it). 2 covers
 * the widest mismatch that occurs in practice: a 16:9 photo covering a square
 * frame needs 1.78x the frame's width, plus room for the handles themselves. It is
 * an upper bound rather than a promise: the surface is capped to the stage it is
 * drawn in, because pasteboard beyond that is not room to work in.
 *
 * The caller's canvas still decides the *initial* framing, so the editor opens
 * exactly as it did before; this only adds room around it. Aspect ratios beyond
 * the pasteboard can still overflow it when zoomed in — no fixed margin can hold
 * a 10:1 image — and the Scale slider remains the way back.
 */
const MIN_CANVAS_TO_GUIDE_RATIO = 2;

interface SimpleImageEditorModalProps {
  value?: string;
  originalValue?: string;
  fileName?: string;
  existingCropData?: CropMetadata;
  onChange: (value: string, fileName: string, cropData?: CropMetadata) => void;
  onRemove: () => void;
  modalTitle?: string;
  modalDescription?: string;
  placeholder?: string;
  saveButtonText?: string;
  isOpen?: boolean;
  onClose?: () => void;
  onOpen?: () => void;
  canvasWidth?: number;
  canvasHeight?: number;
  showGuidelines?: boolean;
  guidelineWidth?: number;
  guidelineHeight?: number;
  guidelinePadding?: number;
  autoSizeOnOpen?: boolean;
  guidelinesTitle?: string;
  guidelinesContent?: ReactNode;
  disabled?: boolean;
  /** Optional overlay rendered centered on top of the crop canvas (e.g. a
   *  News & Events header title mockup). Non-interactive (pointer-events: none)
   *  so it never blocks dragging/scaling the image beneath it. */
  canvasOverlay?: ReactNode;
  /**
   * Shape of the right-hand Preview frame. `rect` (the default) matches the
   * crop's aspect ratio; `circle` draws it as a round portrait so the preview
   * matches surfaces that clip the image to a circle (the portal welcome
   * banner's key-contact portrait).
   */
  previewShape?: "rect" | "circle";
  /** Multiplier for the exported crop resolution (e.g. 3 exports at 3x the
   *  guideline size). The on-screen canvas stays at canvasWidth/canvasHeight
   *  for editing, but the saved image is rendered at higher resolution so large
   *  placements (e.g. a full-screen hero) don't look grainy. */
  exportScale?: number;
}

export function SimpleImageEditorModal({
  value,
  originalValue,
  fileName,
  existingCropData,
  onChange,
  onRemove,
  modalTitle = "Image",
  modalDescription = "Upload and edit your image.",
  placeholder = "Upload Image",
  saveButtonText = "Save Image",
  isOpen: externalIsOpen,
  onClose: externalOnClose,
  onOpen: externalOnOpen,
  canvasWidth = 600,
  canvasHeight = 400,
  showGuidelines = true,
  guidelineWidth,
  guidelineHeight,
  guidelinePadding,
  autoSizeOnOpen = false,
  guidelinesTitle,
  guidelinesContent,
  disabled = false,
  canvasOverlay,
  previewShape = "rect",
  exportScale = 1,
}: SimpleImageEditorModalProps) {
  const circularPreview = previewShape === "circle";
  const inputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fabricCanvasRef = useRef<Canvas | null>(null);
  const isInitializedRef = useRef(false);
  const autoSizeInitializedRef = useRef(false);
  const isAutoSizingRef = useRef(false); // Track if auto-size is currently executing

  const [internalModalOpen, setInternalModalOpen] = useState(false);
  const [imageSrc, setImageSrc] = useState<string | null>(null);
  const [originalImageSrc, setOriginalImageSrc] = useState<string | null>(null);
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const [scale, setScale] = useState(1);
  const [baseScale, setBaseScale] = useState(1);
  const [initialScale, setInitialScale] = useState(1); // Original scale when image was first loaded
  const [minScale, setMinScale] = useState(0.1);
  const [maxScale, setMaxScale] = useState(3);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  // Discard-changes confirmation dialog
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const isEditingRef = useRef(false);
  const ignoreScaleDifferenceCheckRef = useRef(false); // Flag to ignore scale difference check after auto-size
  const [
    hadLargeScaleDifferenceBeforeAutoSize,
    setHadLargeScaleDifferenceBeforeAutoSize,
  ] = useState(false); // Remember if hadLargeScaleDifference was true before auto-size
  const [guidelineError, setGuidelineError] = useState<string | null>(null);
  const [isOutsideGuidelines, setIsOutsideGuidelines] = useState(false);
  const [isPerfectlyScaled, setIsPerfectlyScaled] = useState(false);
  const [isPerfectlyScaledLenient, setIsPerfectlyScaledLenient] =
    useState(false);
  const [wasAutoSized, setWasAutoSized] = useState(false);
  const [showCropWarning, setShowCropWarning] = useState(false);
  const [hasTooMuchBlankSpace, setHasTooMuchBlankSpace] = useState(false);
  const [hasLargeScaleDifference, setHasLargeScaleDifference] = useState(false);
  /**
   * The name of the file the advisor picked in this session.
   *
   * Held in state rather than read back off the input element, so the name the
   * preview displays is the same one the save uses — see `previewFileName`.
   */
  const [pickedFileName, setPickedFileName] = useState<string | null>(null);

  // The editor overlay is portalled to <body> (below). Rendered inline it would be a
  // `fixed` child of whatever renders it — inside the Editing Panel that means a
  // `transform`ed ancestor, which becomes the containing block of `fixed` elements, so
  // `inset-0` was measured against the panel and the editor appeared confined to it.
  // `isMounted` keeps the portal out of the server render, where `document` is absent.
  const [isMounted, setIsMounted] = useState(false);
  useEffect(() => {
    setIsMounted(true);
  }, []);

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
   * artwork, so dragging the photo changes the saved result exactly as resizing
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

  const modalOpen =
    externalIsOpen !== undefined ? externalIsOpen : internalModalOpen;
  const handleClose = externalOnClose || (() => setInternalModalOpen(false));

  /**
   * The name the preview shows — the same name the save will use, so the advisor
   * can see which file they are looking at, and recognise it in the card
   * afterwards. See `editorOutputFileName`.
   */
  const previewFileName = editorOutputFileName(pickedFileName || fileName || "");

  // Set imageSrc from value prop when modal opens
  useEffect(() => {
    if (value && modalOpen) {
      setImageSrc(value);

      const originalFromCrop = existingCropData?.originalImage;
      const originalToSave = originalValue || originalFromCrop || value;

      if (!originalImageSrc) {
        setOriginalImageSrc(originalToSave);
      } else if (originalValue || originalFromCrop) {
        setOriginalImageSrc(originalValue || originalFromCrop || null);
      }
      autoSizeInitializedRef.current = false;
    }

    if (!modalOpen) {
      setImageSrc(null);
      setOriginalImageSrc(null);
      isInitializedRef.current = false;
      autoSizeInitializedRef.current = false;
    }
  }, [value, originalValue, existingCropData, modalOpen]);

  // Reset initialization flag when imageSrc changes (for new file uploads)
  const previousImageSrcRef = useRef<string | null>(null);
  useEffect(() => {
    if (imageSrc && modalOpen && imageSrc !== previousImageSrcRef.current) {
      isInitializedRef.current = false;
      previousImageSrcRef.current = imageSrc;
    }
  }, [imageSrc, modalOpen]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setError(null);
    setPickedFileName(file.name);

    // Basic validation. Size is knowable without touching the file, it is instant,
    // and it is what keeps an oversized file from replacing the preview — so it
    // stays up front and needs no busy state of its own.
    const maxFileSize = 15 * 1024 * 1024; // 15MB
    if (file.size > maxFileSize) {
      setError("File size must be less than 15MB");
      return;
    }

    // The read is local, so the editor opens with the data URL in the same tick and
    // the preview is populated immediately — no loading spinner to sit through.
    const reader = new FileReader();
    reader.onload = () => {
      const dataURL = reader.result as string;
      setImageSrc(dataURL);
      setOriginalImageSrc(dataURL);

      // Open modal after image is loaded
      if (externalIsOpen === undefined) {
        setInternalModalOpen(true);
      } else if (externalOnOpen) {
        // If controlled, call onOpen to open modal
        // Use setTimeout to ensure imageSrc is set before modal opens
        setTimeout(() => {
          externalOnOpen();
        }, 50);
      }
    };
    reader.onerror = () => setError("Could not read that file.");
    reader.readAsDataURL(file);
  };

  // Store guidelines visibility state
  const [guidelinesVisible, setGuidelinesVisibleState] = useState(true);

  // Cleanup canvas when modal closes
  useEffect(() => {
    if (!modalOpen) {
      autoSizeInitializedRef.current = false;
      pristineGeometryRef.current = null;
      if (fabricCanvasRef.current) {
        fabricCanvasRef.current.dispose();
        fabricCanvasRef.current = null;
      }
      setImageSrc(null);
      setOriginalImageSrc(null);
      setPreviewSrc(null);
      setPickedFileName(null);
      setScale(1);
      setError(null);
      setGuidelineError(null);
      setIsOutsideGuidelines(false);
      setIsPerfectlyScaled(false);
      setIsPerfectlyScaledLenient(false);
      setWasAutoSized(false);
      setShowCropWarning(false);
      setHasTooMuchBlankSpace(false);
      setHasLargeScaleDifference(false);
      setInitialScale(1);
      ignoreScaleDifferenceCheckRef.current = false;
      setHadLargeScaleDifferenceBeforeAutoSize(false);
      isInitializedRef.current = false;
    }
  }, [modalOpen]);

  // Generate preview from canvas
  const setGuidelinesVisibility = (visible: boolean) => {
    setGuidelinesVisibleState(visible);
    if (fabricCanvasRef.current) {
      fabricCanvasRef.current.renderAll();
    }
  };

  /**
   * The stage the editing surface is drawn in — the box the canvas column gives it.
   *
   * Tracked because the surface is capped to it (see `editorCanvasWidth`). A pasteboard
   * wider than the column is not room to move in, it is room painted over the info panel
   * beside it — and the corner handles the pasteboard exists for are only reachable
   * while they are inside this box.
   */
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stage, setStage] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const el = stageRef.current;
    if (!el || !modalOpen) return;
    // Only settle on a new size when it really is a new size: the surface is sized
    // from this, and re-rendering on every observer callback (or on a callback the
    // resize itself caused) is how a ResizeObserver loop starts.
    const measure = () =>
      setStage((prev) =>
        prev.width === el.clientWidth && prev.height === el.clientHeight
          ? prev
          : { width: el.clientWidth, height: el.clientHeight },
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [modalOpen, imageSrc]);

  /** The slot's padding — the gutter between the frame and the dashed line. */
  const guidePad =
    guidelinePadding ??
    Math.max(10, Math.min(canvasWidth, canvasHeight) * 0.05);

  /**
   * The crop frame's size in canvas pixels, exactly as it was derived before: the
   * slot's explicit `guidelineWidth`/`guidelineHeight`, or the caller's canvas
   * inset by the padding.
   */
  const guideFrameWidth = Math.min(
    guidelineWidth ?? canvasWidth - guidePad * 2,
    canvasWidth - guidePad * 2,
  );
  const guideFrameHeight = Math.min(
    guidelineHeight ?? canvasHeight - guidePad * 2,
    canvasHeight - guidePad * 2,
  );

  /**
   * The editing canvas — at least `MIN_CANVAS_TO_GUIDE_RATIO` times the crop frame and
   * never smaller than the canvas the caller asked for, but never larger than the stage
   * it is drawn in either.
   *
   * The frame keeps the size the caller specified (it is only re-centred on the larger
   * surface), so the crop and its resolution are untouched; what the pasteboard buys is
   * somewhere for the artwork to go when it is scaled up. See MIN_CANVAS_TO_GUIDE_RATIO
   * for why it exists.
   *
   * The stage cap is what keeps it useful. A pasteboard wider than the column it is
   * drawn in was never room to move in — the overflow is painted over the info panel
   * beside it — and it forced the whole surface to be scaled down to fit, so the crop
   * frame shrank along with it. Capped, the frame is drawn at its true size and the
   * pasteboard is exactly as large as the space that actually exists.
   */
  const editorCanvasWidth = Math.max(
    guideFrameWidth,
    Math.min(
      Math.round(
        Math.max(canvasWidth, guideFrameWidth * MIN_CANVAS_TO_GUIDE_RATIO),
      ),
      stage.width > 0 ? stage.width : Number.POSITIVE_INFINITY,
    ),
  );
  const editorCanvasHeight = Math.max(
    guideFrameHeight,
    Math.min(
      Math.round(
        Math.max(canvasHeight, guideFrameHeight * MIN_CANVAS_TO_GUIDE_RATIO),
      ),
      stage.height > 0 ? stage.height : Number.POSITIVE_INFINITY,
    ),
  );

  const getGuidelineMetrics = useCallback(() => {
    const outerLeft = (editorCanvasWidth - guideFrameWidth) / 2;
    const outerTop = (editorCanvasHeight - guideFrameHeight) / 2;

    return {
      outerLeft,
      outerTop,
      outerRight: outerLeft + guideFrameWidth,
      outerBottom: outerTop + guideFrameHeight,
    };
  }, [
    editorCanvasWidth,
    editorCanvasHeight,
    guideFrameWidth,
    guideFrameHeight,
  ]);

  /**
   * The scale Auto-size aims for — the guide covered, then pushed out by
   * `AUTO_SIZE_OVERSHOOT` — and the reference the "is this image too large?"
   * checks measure against.
   *
   * Both readings share it deliberately. While the button and the checks each did
   * their own arithmetic, Auto-size's own result came out more than 5% above the
   * check's idea of the correct size, so the "Perfect!" message that should follow
   * the button was suppressed and the image was reported as oversized.
   */
  const getAutoSizeScale = useCallback(
    (origW: number, origH: number) => {
      const { outerLeft, outerTop, outerRight, outerBottom } =
        getGuidelineMetrics();
      const guideW = Math.max(1, outerRight - outerLeft);
      const guideH = Math.max(1, outerBottom - outerTop);
      const cover = Math.max(
        guideW / Math.max(1, origW),
        guideH / Math.max(1, origH),
      );
      return cover * (1 + AUTO_SIZE_OVERSHOOT);
    },
    [getGuidelineMetrics],
  );

  /**
   * Shape of the preview frame, taken from the guide rectangle the preview
   * depicts.
   *
   * The preview is a crop of the guide area, so a frame of the same shape is the
   * only one the image can fill edge to edge — the frame it replaces was a fixed
   * 100x75 thumb, which is neither the guide's shape nor the panel's, so every
   * slot (a 580x240 background, a 400x450 thumbnail) sat small and centred
   * inside a box far wider than the image drew in. Deriving the ratio means a
   * new slot is correct without touching this component, and an unmeasurable
   * guide falls back to the wide 16:9 that background slots use.
   */
  const previewAspectRatio = (() => {
    const { outerLeft, outerTop, outerRight, outerBottom } =
      getGuidelineMetrics();
    const width = outerRight - outerLeft;
    const height = outerBottom - outerTop;
    return width > 0 && height > 0 ? width / height : 16 / 9;
  })();

  /**
   * Scale that keeps the surface inside the stage. Normally 1: the surface is already
   * capped to the stage when its size is worked out (see `editorCanvasWidth`).
   *
   * It exists for the moments that cap cannot know about — before the stage has been
   * measured, or after the window is resized while the modal is open — where drawing at
   * the raw size would push the surface over the info panel beside it. Only the
   * on-screen size changes: the canvas keeps its real dimensions, so the crop, the
   * export and the guide geometry are untouched.
   */
  const fitScale =
    stage.width > 0 && stage.height > 0
      ? Math.min(
          1,
          stage.width / editorCanvasWidth,
          stage.height / editorCanvasHeight,
        )
      : 1;
  const stageWidth = Math.max(1, Math.round(editorCanvasWidth * fitScale));
  const stageHeight = Math.max(1, Math.round(editorCanvasHeight * fitScale));

  const evaluateGuidelineBounds = useCallback(() => {
    const canvas = fabricCanvasRef.current;
    if (!canvas) return;

    const activeObject =
      canvas.getActiveObject() || canvas.getObjects()?.[0] || null;

    if (!activeObject) {
      setGuidelineError(null);
      setHasTooMuchBlankSpace(false);
      setIsPerfectlyScaled(false);
      setHasLargeScaleDifference(false);
      return;
    }

    activeObject.setCoords();
    const bounds = activeObject.getBoundingRect();

    const { outerLeft, outerTop, outerRight, outerBottom } =
      getGuidelineMetrics();

    const guidelineWidth = outerRight - outerLeft;
    const guidelineHeight = outerBottom - outerTop;

    // -----------------------------
    // tolerance for both sides
    // -----------------------------
    const tolerance = Math.max(
      5,
      Math.min(guidelineWidth, guidelineHeight) * 0.05,
    );

    // -----------------------------
    // Check blank space on EACH SIDE
    // -----------------------------
    const blankTop = bounds.top > outerTop + tolerance;
    const blankLeft = bounds.left > outerLeft + tolerance;
    const blankRight = bounds.left + bounds.width < outerRight - tolerance;
    const blankBottom = bounds.top + bounds.height < outerBottom - tolerance;

    const hasBlankSpace = blankTop || blankLeft || blankRight || blankBottom;

    // Check if image extends outside the guidelines (crop warning).
    //
    // Measured against the guide grown by `AUTO_SIZE_OVERSHOOT`, because Auto-size
    // deliberately finishes a little past the frame: without that slack the
    // button's own result would report "the photo will be cropped" and paint the
    // frame red every time it was pressed. The blank-space test above still uses
    // the true guide, so covering the frame is what clears it.
    const overshootX = guidelineWidth * AUTO_SIZE_OVERSHOOT;
    const overshootY = guidelineHeight * AUTO_SIZE_OVERSHOOT;
    const isOutsideLeft = bounds.left < outerLeft - overshootX;
    const isOutsideTop = bounds.top < outerTop - overshootY;
    const isOutsideRight =
      bounds.left + bounds.width > outerRight + overshootX;
    const isOutsideBottom =
      bounds.top + bounds.height > outerBottom + overshootY;
    const isOutsideGuidelinesBounds =
      isOutsideLeft || isOutsideTop || isOutsideRight || isOutsideBottom;

    setIsOutsideGuidelines(isOutsideGuidelinesBounds);
    setHasTooMuchBlankSpace(hasBlankSpace);
    setIsPerfectlyScaled(!hasBlankSpace);

    // -----------------------------
    // Check if image is too large (scale is significantly larger than optimal)
    // -----------------------------
    if (!ignoreScaleDifferenceCheckRef.current) {
      const origW = activeObject.width || 1;
      const origH = activeObject.height || 1;

      // The same scale Auto-size targets, so an image the button just fitted
      // reads as correctly sized rather than as oversized.
      const targetScale = getAutoSizeScale(origW, origH);

      if (isFinite(targetScale) && targetScale > 0) {
        const currentScale = activeObject.scaleX || 1;
        // Image is too large if current scale is more than 5% larger than target
        const isTooLarge = currentScale > targetScale * 1.05;
        
        setHasLargeScaleDifference(isTooLarge);
      } else {
        setHasLargeScaleDifference(false);
      }
    }

    setGuidelineError(
      hasBlankSpace
        ? "Too much blank space. Please scale up to the dotted line for optimal display."
        : null,
    );
  }, [
    getGuidelineMetrics,
    canvasWidth,
    canvasHeight,
    guidelineWidth,
    guidelineHeight,
    guidelinePadding,
  ]);

  useEffect(() => {
    evaluateGuidelineBounds();
  }, [evaluateGuidelineBounds, modalOpen]);

  // Show crop warning immediately when image is outside guidelines
  useEffect(() => {
    if (isOutsideGuidelines) {
      // Show warning after a short delay (async)
      const timeoutId = setTimeout(() => {
        setShowCropWarning(true);
      }, 300);
      return () => clearTimeout(timeoutId);
    } else {
      // Hide warning immediately when image is back within guidelines
      setShowCropWarning(false);
    }
  }, [isOutsideGuidelines]);

  // Initialize Fabric.js canvas
  useEffect(() => {
    if (
      modalOpen &&
      imageSrc &&
      canvasRef.current &&
      !isInitializedRef.current
    ) {
      // The stage's first measurement often lands a few frames after the modal
      // opens (and can change again if the layout around the portalled modal
      // resizes). That re-runs this effect and rebuilds the canvas at the new
      // size. Track a cancel flag and the preview timer so an older image load
      // or timeout can never write onto the newer canvas — that race put the
      // image off-centre and made the preview crop jump between opens.
      let cancelled = false;
      let initialPreviewTimer: ReturnType<typeof setTimeout> | null = null;

      // Dispose existing canvas if any
      if (fabricCanvasRef.current) {
        fabricCanvasRef.current.dispose();
        fabricCanvasRef.current = null;
      }

      const canvas = new Canvas(canvasRef.current, {
        width: editorCanvasWidth,
        height: editorCanvasHeight,
        backgroundColor: "transparent",
      });

      fabricCanvasRef.current = canvas;

      canvas.clear();

      FabricImage.fromURL(imageSrc)
        .then((img: FabricImage) => {
          if (cancelled || fabricCanvasRef.current !== canvas) return;
          if (!img) return;

          if (canvas.getObjects().length > 0) {
            canvas.clear();
          }
          // Calculate scale to fit image within canvas
          const scaleX = (canvasWidth * 0.9) / (img.width || 1);
          const scaleY = (canvasHeight * 0.9) / (img.height || 1);
          const initialScale = Math.min(scaleX, scaleY);

          img.scale(initialScale);
          img.set({
            // Centred on the editing canvas, which is also the crop frame's
            // centre. `canvasWidth`/`canvasHeight` are deliberately still what
            // sets the initial *scale* (the framing rule the editor has always
            // used), but they are no longer where the artwork is anchored — the
            // pasteboard made the canvas bigger than the caller's.
            left: canvas.getWidth() / 2,
            top: canvas.getHeight() / 2,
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

          setScale(initialScale);
          setBaseScale(initialScale);
          setInitialScale(initialScale);
          setMinScale(initialScale * 0.05);
          setMaxScale(initialScale * 5);

          canvas.renderAll();
          isInitializedRef.current = true;
          // The framing the editor opens with is the baseline the cancel check
          // compares against — see `pristineGeometryRef`.
          capturePristineGeometry();
          evaluateGuidelineBounds();

          // Generate initial preview. This runs from the effect that built THIS
          // canvas, so `getGuidelineMetrics()` matches the canvas dimensions; the
          // cleanup clears the timer if the effect is superseded.
          initialPreviewTimer = setTimeout(() => {
            if (cancelled || fabricCanvasRef.current !== canvas) return;
            const activeObj = canvas.getActiveObject();
            if (!activeObj) return;

            const prevControls = activeObj.hasControls;
            const prevBorders = activeObj.hasBorders;
            activeObj.hasControls = false;
            activeObj.hasBorders = false;

            setGuidelinesVisibility(false);
            canvas.discardActiveObject();
            canvas.renderAll();

            // Get guideline bounds for cropping
            const { outerLeft, outerTop, outerRight, outerBottom } =
              getGuidelineMetrics();
            const guidelineWidth = outerRight - outerLeft;
            const guidelineHeight = outerBottom - outerTop;

            // Export full canvas first
            const fullCanvasData = canvas.toDataURL({
              format: "png",
              quality: 1,
              multiplier: 1,
            });

            const previewImage = new Image();
            previewImage.onload = () => {
              if (cancelled || fabricCanvasRef.current !== canvas) return;
              // Fabric exports the canvas at the device retina scale even at
              // multiplier 1, so the crop source rect must be scaled by the
              // actual exported size — otherwise the preview crop shifts and
              // clips whenever devicePixelRatio (browser zoom / HiDPI) ≠ 1.
              const logicalW = canvas.getWidth();
              const srcScale =
                logicalW > 0 && previewImage.naturalWidth > 0
                  ? previewImage.naturalWidth / logicalW
                  : 1;
              // Draw only the guideline area from the full canvas
              const dataURL = cropImageToDataUrl({
                source: previewImage,
                sx: outerLeft * srcScale,
                sy: outerTop * srcScale,
                sw: guidelineWidth * srcScale,
                sh: guidelineHeight * srcScale,
                dw: guidelineWidth,
                dh: guidelineHeight,
                format: "image/png",
              });

              if (dataURL) {
                setPreviewSrc(dataURL);
              } else {
                // Fallback to original export if crop canvas creation fails
                const fallback = canvas.toDataURL({
                  format: "png",
                  quality: 0.9,
                  multiplier: 1,
                });
                if (fallback) setPreviewSrc(fallback);
              }

              // Restore controls
              if (fabricCanvasRef.current === canvas) {
                setGuidelinesVisibility(true);
                activeObj.hasControls = prevControls;
                activeObj.hasBorders = prevBorders;
                canvas.setActiveObject(activeObj);
                canvas.renderAll();
              }
            };
            previewImage.src = fullCanvasData;
          }, 100);
        })
        .catch((error) => {
          if (cancelled || fabricCanvasRef.current !== canvas) return;
          console.error("Error loading image:", error);
          setError("Failed to load image");
        });

      return () => {
        cancelled = true;
        if (initialPreviewTimer) clearTimeout(initialPreviewTimer);
        if (fabricCanvasRef.current === canvas) {
          fabricCanvasRef.current.dispose();
          fabricCanvasRef.current = null;
        }
        isInitializedRef.current = false;
      };
    }
  }, [
    modalOpen,
    imageSrc,
    editorCanvasWidth,
    editorCanvasHeight,
    canvasWidth,
    canvasHeight,
    evaluateGuidelineBounds,
    getGuidelineMetrics,
    capturePristineGeometry,
  ]);

  /**
   * Draw the editing surface at the size that fits the stage.
   *
   * `cssOnly` leaves the backing store — and with it the crop resolution and every
   * guide measurement — at the real pasteboard size; only how large the canvas is on
   * screen changes. Fabric reads the pointer against the element's backing size
   * (`SelectableCanvas.getPointer` divides by the CSS/backing ratio), so dragging and
   * scaling stay accurate at the fitted size.
   */
  useEffect(() => {
    const canvas = fabricCanvasRef.current;
    if (!canvas || !modalOpen) return;
    canvas.setDimensions(
      { width: stageWidth, height: stageHeight },
      { cssOnly: true },
    );
    canvas.renderAll();
  }, [modalOpen, imageSrc, stageWidth, stageHeight]);

  const generatePreview = useCallback(() => {
    if (!fabricCanvasRef.current || isEditingRef.current) return;

    const canvas = fabricCanvasRef.current;
    const activeObject = canvas.getActiveObject();
    if (!activeObject) return;

    // Use requestAnimationFrame to avoid blocking
    requestAnimationFrame(() => {
      if (!fabricCanvasRef.current || isEditingRef.current) return;

      const currentActiveObject = canvas.getActiveObject();
      if (!currentActiveObject) return;

      // Temporarily hide controls
      const prevControls = currentActiveObject.hasControls;
      const prevBorders = currentActiveObject.hasBorders;
      currentActiveObject.hasControls = false;
      currentActiveObject.hasBorders = false;

      setGuidelinesVisibility(false);
      canvas.discardActiveObject();
      canvas.renderAll();

      // Get guideline bounds for cropping
      const { outerLeft, outerTop, outerRight, outerBottom } =
        getGuidelineMetrics();
      const guidelineWidth = outerRight - outerLeft;
      const guidelineHeight = outerBottom - outerTop;

      // Export full canvas first
      const fullCanvasData = canvas.toDataURL({
        format: "png",
        quality: 1,
        multiplier: 1,
      });

      const img = new Image();
      img.onload = () => {
        // Fabric exports the canvas at the device retina scale even at
        // multiplier 1, so the crop source rect must be scaled by the actual
        // exported size — otherwise the preview crop shifts and clips whenever
        // devicePixelRatio (browser zoom / HiDPI) ≠ 1.
        const logicalW = canvas.getWidth();
        const srcScale =
          logicalW > 0 && img.naturalWidth > 0
            ? img.naturalWidth / logicalW
            : 1;
        // Draw only the guideline area from the full canvas
        const dataURL = cropImageToDataUrl({
          source: img,
          sx: outerLeft * srcScale,
          sy: outerTop * srcScale,
          sw: guidelineWidth * srcScale,
          sh: guidelineHeight * srcScale,
          dw: guidelineWidth,
          dh: guidelineHeight,
          format: "image/png",
        });

        if (dataURL) {
          // Export cropped canvas as preview
          setPreviewSrc(dataURL);
        } else {
          // Fallback to original export if crop canvas creation fails
          const fallback = canvas.toDataURL({
            format: "png",
            quality: 0.9,
            multiplier: 1,
          });
          setPreviewSrc(fallback);
        }

        // Restore controls immediately
        setGuidelinesVisibility(true);
        currentActiveObject.hasControls = prevControls;
        currentActiveObject.hasBorders = prevBorders;
        canvas.setActiveObject(currentActiveObject);
        canvas.renderAll();
      };
      img.src = fullCanvasData;
    });
  }, [getGuidelineMetrics]);

  // Handle object changes
  useEffect(() => {
    if (!fabricCanvasRef.current) return;

    const canvas = fabricCanvasRef.current;
    let previewTimeout: NodeJS.Timeout | null = null;

    const handleObjectMoving = () => {
      isEditingRef.current = true;
      // Reset auto-size flag when user manually edits
      setWasAutoSized(false);
      // Re-enable scale difference check when user starts editing
      ignoreScaleDifferenceCheckRef.current = false;
      // Reset the flag that remembers if image was too large before auto-size
      setHadLargeScaleDifferenceBeforeAutoSize(false);
      // Update scale during movement but don't generate preview
      const activeObject = canvas.getActiveObject();
      if (activeObject) {
        const currentScale = activeObject.scaleX || 1;
        setScale(currentScale);
      }
      evaluateGuidelineBounds();
    };

    const handleObjectModified = () => {
      // Reset auto-size flag when user manually edits
      setWasAutoSized(false);
      // Re-enable scale difference check when user starts editing
      ignoreScaleDifferenceCheckRef.current = false;
      // Reset the flag that remembers if image was too large before auto-size
      setHadLargeScaleDifferenceBeforeAutoSize(false);
      // Update scale immediately
      const activeObject = canvas.getActiveObject();
      if (activeObject) {
        const currentScale = activeObject.scaleX || 1;
        setScale(currentScale);
      }
      evaluateGuidelineBounds();

      // Mark editing as complete and generate preview after delay
      // Use a longer delay to ensure editing is truly complete
      if (previewTimeout) {
        clearTimeout(previewTimeout);
      }

      // Wait a bit before marking as not editing
      setTimeout(() => {
        isEditingRef.current = false;
        previewTimeout = setTimeout(() => {
          if (!isEditingRef.current) {
            generatePreview();
          }
        }, 300);
      }, 100);
    };

    const handleScaling = () => {
      isEditingRef.current = true;
      // Re-enable scale difference check when user starts editing
      ignoreScaleDifferenceCheckRef.current = false;
      // Reset the flag that remembers if image was too large before auto-size
      setHadLargeScaleDifferenceBeforeAutoSize(false);
      // Update scale during scaling but don't generate preview
      const activeObject = canvas.getActiveObject();
      if (activeObject) {
        const currentScale = activeObject.scaleX || 1;
        setScale(currentScale);
      }
      evaluateGuidelineBounds();
    };

    // Handle mouse down to mark start of editing
    const handleMouseDown = () => {
      isEditingRef.current = true;
    };

    // Handle mouse up to detect end of editing
    const handleMouseUp = () => {
      // Small delay to ensure all events are processed
      setTimeout(() => {
        isEditingRef.current = false;
        // Generate preview after mouse is released
        if (previewTimeout) {
          clearTimeout(previewTimeout);
        }
        previewTimeout = setTimeout(() => {
          if (!isEditingRef.current) {
            generatePreview();
          }
        }, 500);
      }, 100);
    };

    // Enable centered scaling when Shift is held
    const removeShiftCenteredScaling = installShiftCenteredScaling(canvas);

    canvas.on("object:modified", handleObjectModified);
    canvas.on("object:moving", handleObjectMoving);
    canvas.on("object:scaling", handleUniformScale);
    canvas.on("object:scaling", handleScaling);
    canvas.on("mouse:down", handleMouseDown);
    canvas.on("mouse:up", handleMouseUp);
    canvas.on("object:rotating", handleObjectModified);
    canvas.on("object:skewing", handleObjectModified);

    // Draw guidelines overlay on top canvas so they're always above the image
    const drawGuidelinesOverlay = () => {
      if (!showGuidelines || !guidelinesVisible) return;

      const topEl: HTMLCanvasElement | undefined = (canvas as any)
        .upperCanvasEl;
      if (!topEl) return;
      const ctx = topEl.getContext("2d");
      if (!ctx) return;

      ctx.clearRect(0, 0, topEl.width, topEl.height);

      // Measured from the same rect the crop uses, so the lines the user sees and
      // the frame the export takes cannot drift — including on the pasteboard,
      // where the frame is centred in the larger editing canvas.
      const { outerLeft, outerTop, outerRight, outerBottom } =
        getGuidelineMetrics();
      const outerWidth = outerRight - outerLeft;
      const outerHeight = outerBottom - outerTop;

      // Draw outer rectangle (solid line)
      ctx.save();
      ctx.strokeStyle = isOutsideGuidelines ? "#ef4444" : "#3b82f6";
      ctx.lineWidth = 2;
      ctx.strokeRect(outerLeft, outerTop, outerWidth, outerHeight);
      ctx.restore();

      // Draw inner rectangle (dashed line), inset from the frame by half the
      // slot's padding — `guidePad`, which is what this used to compute locally.
      ctx.save();
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle = isOutsideGuidelines ? "#ef4444" : "#9ca3af";
      ctx.lineWidth = 1;
      ctx.strokeRect(
        outerLeft + guidePad / 2,
        outerTop + guidePad / 2,
        outerWidth - guidePad,
        outerHeight - guidePad,
      );
      ctx.restore();
    };

    canvas.on("after:render", drawGuidelinesOverlay);

    return () => {
      if (previewTimeout) {
        clearTimeout(previewTimeout);
      }
      removeShiftCenteredScaling();
      canvas.off("object:modified", handleObjectModified);
      canvas.off("object:moving", handleObjectMoving);
      canvas.off("object:scaling", handleUniformScale);
      canvas.off("object:scaling", handleScaling);
      canvas.off("mouse:down", handleMouseDown);
      canvas.off("mouse:up", handleMouseUp);
      canvas.off("object:rotating", handleObjectModified);
      canvas.off("object:skewing", handleObjectModified);
      canvas.off("after:render", drawGuidelinesOverlay);
    };
  }, [
    modalOpen,
    imageSrc,
    generatePreview,
    showGuidelines,
    guidelinesVisible,
    canvasWidth,
    canvasHeight,
    guidelineWidth,
    guidelineHeight,
    guidelinePadding,
    evaluateGuidelineBounds,
    getGuidelineMetrics,
    isOutsideGuidelines,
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

    // Get guideline bounds
    const { outerLeft, outerTop, outerRight, outerBottom } =
      getGuidelineMetrics();
    const guidelineWidth = outerRight - outerLeft;
    const guidelineHeight = outerBottom - outerTop;

    // Get original image dimensions from the active object
    const originalImageWidth = activeObject.width || 1;
    const originalImageHeight = activeObject.height || 1;
    const currentScale = activeObject.scaleX || 1;

    // Calculate actual image dimensions in canvas coordinates
    const actualImageWidth = originalImageWidth * currentScale;
    const actualImageHeight = originalImageHeight * currentScale;

    // Calculate crop position relative to original image
    // We need to find where the guideline bounds are relative to the image
    const imageLeft = (activeObject.left || 0) - actualImageWidth / 2;
    const imageTop = (activeObject.top || 0) - actualImageHeight / 2;

    // Calculate crop coordinates relative to original image (before scaling)
    const cropX = Math.max(0, (outerLeft - imageLeft) / currentScale);
    const cropY = Math.max(0, (outerTop - imageTop) / currentScale);
    const cropWidth = Math.min(
      originalImageWidth - cropX,
      guidelineWidth / currentScale,
    );
    const cropHeight = Math.min(
      originalImageHeight - cropY,
      guidelineHeight / currentScale,
    );

    // Convert to percentage crop metadata relative to original image
    const cropData: CropMetadata = buildCropMetadata({
      cropX,
      cropY,
      cropWidth,
      cropHeight,
      originalWidth: originalImageWidth,
      originalHeight: originalImageHeight,
    });

    // Hide controls and guidelines before export
    activeObject.hasControls = false;
    activeObject.hasBorders = false;
    setGuidelinesVisibility(false);

    canvas.discardActiveObject();
    canvas.renderAll();

    // Export multiplier: keeps the editing canvas small (no zoomed-in display)
    // while rendering the saved crop at higher resolution.
    const exportMult = Math.max(1, exportScale || 1);

    // Get the full canvas as image data
    const fullCanvasData = canvas.toDataURL({
      format: "png",
      quality: 1,
      multiplier: exportMult,
    });

    const img = new Image();
    img.onload = async () => {
      try {
        // Fabric multiplies toDataURL() by the device retina scale on top of
        // the export multiplier, so the crop source rect must be scaled by
        // the actual exported size — otherwise the saved crop shifts and
        // clips whenever devicePixelRatio (browser zoom / HiDPI) ≠ 1.
        const logicalW = canvas.getWidth();
        // toDataURL() renders at logical × exportMult × retina, so the total
        // source scale — including the export multiplier AND the device retina
        // factor — is simply img.naturalWidth / logicalW. Scaling the crop
        // source rect by this (and keeping the destination at exportMult)
        // keeps the crop aligned at any browser zoom / HiDPI DPR.
        const srcScale =
          img.naturalWidth > 0 && logicalW > 0
            ? img.naturalWidth / logicalW
            : exportMult;
        // Draw only the guideline area from the full canvas
        const croppedPreview = cropImageToDataUrl({
          source: img,
          sx: outerLeft * srcScale,
          sy: outerTop * srcScale,
          sw: guidelineWidth * srcScale,
          sh: guidelineHeight * srcScale,
          dw: guidelineWidth * exportMult,
          dh: guidelineHeight * exportMult,
          format: "image/png",
        });

        // The same name the preview showed — see `previewFileName`.
        const newFileName = previewFileName;

        if (croppedPreview) {
          // Restore controls and guidelines
          setGuidelinesVisibility(true);
          activeObject.hasControls = true;
          activeObject.hasBorders = true;
          canvas.setActiveObject(activeObject);
          canvas.renderAll();

          const cropDataWithOriginal: CropMetadata = {
            ...cropData,
            originalImage: originalImageSrc,
          };

          // Hand the crop over straight away, as the data URL the editor produced:
          // the caller's preview paints from it immediately, so there is nothing to
          // wait for. Anything the caller returns (an R2 upload, say) is left to run
          // in the background — awaiting it here is what kept the modal open on a
          // spinner and held the preview back until the upload finished.
          void onChange(croppedPreview, newFileName, cropDataWithOriginal);
        } else {
          // Fallback to original export if crop canvas creation fails
          const dataURL = canvas.toDataURL({
            format: "png",
            quality: 0.95,
            multiplier: exportMult,
          });

          // Restore controls and guidelines
          setGuidelinesVisibility(true);
          activeObject.hasControls = true;
          activeObject.hasBorders = true;
          canvas.setActiveObject(activeObject);
          canvas.renderAll();

          // If crop failed, don't send crop data (image not cropped)
          void onChange(dataURL, newFileName);
        }
        // Close immediately: the preview already holds the data URL, so the delay
        // that used to show a spinner has nothing left to show.
        setIsSaving(false);
        handleClose();
      } catch (error) {
        console.error("Error saving image:", error);
        setIsSaving(false);
      }
    };
    img.src = fullCanvasData;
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

  /**
   * Centre the image on the crop frame, on BOTH axes.
   *
   * This used to set `left` alone — "Horizontally center the image only" — on the reasoning that
   * the framing rules are horizontal. But the button says Align Center, and an image sitting
   * against the top or bottom edge is precisely what somebody is trying to fix when they reach for
   * it, so the second axis is part of what the label promises. Only the position changes; the scale
   * is untouched, exactly as before.
   *
   * Centred on the CANVAS, which is the frame's centre: the guide is centred inside the editing
   * pasteboard (`getGuidelineMetrics` derives it from that symmetry), so the canvas centre and the
   * frame centre are the same point on both axes.
   *
   * Expressed as a delta against `getBoundingRect()` rather than an absolute `left`/`top`, so it is
   * correct whatever the object's origin is — the same arithmetic `alignImageVertically` uses.
   */
  const centerImage = () => {
    const canvas = fabricCanvasRef.current;
    if (!canvas) return;
    const activeObject = canvas.getActiveObject();
    if (!activeObject) return;

    // Reset auto-size flag when user manually centers
    setWasAutoSized(false);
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
    evaluateGuidelineBounds();
    generatePreview();
  };

  /**
   * Bring one of the image's vertical edges onto the same edge of the guide.
   *
   * The move is expressed as a delta against `getBoundingRect()` rather than an
   * absolute `top`, so it is correct whatever the object's `originY` is, and the
   * scale is never touched — aligning repositions the artwork, it does not
   * resize it. The bookkeeping matches `centerImage`: an alignment is a manual
   * edit, so the auto-size flag is cleared and the preview is regenerated.
   */
  const alignImageVertically = (edge: "top" | "bottom") => {
    const canvas = fabricCanvasRef.current;
    if (!canvas) return;

    const activeObject = canvas.getActiveObject();
    if (!activeObject) return;

    const { outerTop, outerBottom } = getGuidelineMetrics();
    const bounds = activeObject.getBoundingRect();
    const currentEdge =
      edge === "top" ? bounds.top : bounds.top + bounds.height;
    const targetEdge = edge === "top" ? outerTop : outerBottom;

    setWasAutoSized(false);
    activeObject.set({
      top: (activeObject.top || 0) + (targetEdge - currentEdge),
    });
    activeObject.setCoords();
    canvas.renderAll();
    evaluateGuidelineBounds();
    generatePreview();
  };

  const alignImageTop = () => alignImageVertically("top");
  const alignImageBottom = () => alignImageVertically("bottom");

  const resetImage = () => {
    if (fabricCanvasRef.current && originalImageSrc) {
      const canvas = fabricCanvasRef.current;

      const objects = canvas.getObjects();
      objects.forEach((obj) => {
        canvas.remove(obj);
      });
      canvas.clear();
      canvas.renderAll();

      isInitializedRef.current = true;

      FabricImage.fromURL(originalImageSrc)
        .then((img: FabricImage) => {
          if (img && fabricCanvasRef.current) {
            if (fabricCanvasRef.current.getObjects().length > 0) {
              fabricCanvasRef.current.clear();
            }

            // Calculate scale to fit image within canvas
            const scaleX = (canvasWidth * 0.9) / (img.width || 1);
            const scaleY = (canvasHeight * 0.9) / (img.height || 1);
            const initialScale = Math.min(scaleX, scaleY);

            img.scale(initialScale);
            img.set({
              // The editing canvas centre — see the note in `autoSizeImage`.
              left: canvas.getWidth() / 2,
              top: canvas.getHeight() / 2,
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

            fabricCanvasRef.current.add(img);
            fabricCanvasRef.current.setActiveObject(img);

            setScale(initialScale);
            setBaseScale(initialScale);
            setInitialScale(initialScale);
            setMinScale(initialScale * 0.05);
            setMaxScale(initialScale * 5);

            // Reset auto-size flag
            setWasAutoSized(false);
            ignoreScaleDifferenceCheckRef.current = false;
            setHadLargeScaleDifferenceBeforeAutoSize(false);

            fabricCanvasRef.current.renderAll();
            isInitializedRef.current = true;
            evaluateGuidelineBounds();

            // Generate initial preview
            setTimeout(() => {
              generatePreview();
            }, 100);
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
        // Reset auto-size flag when user manually resets
        setWasAutoSized(false);
        const scaleX = (canvasWidth * 0.9) / (activeObject.width || 1);
        const scaleY = (canvasHeight * 0.9) / (activeObject.height || 1);
        const resetScale = Math.min(scaleX, scaleY);

        activeObject.set({
          left: canvas.width! / 2,
          top: canvas.height! / 2,
          scaleX: resetScale,
          scaleY: resetScale,
          angle: 0,
        });
        activeObject.setCoords();
        canvas.renderAll();
        setScale(resetScale);
        evaluateGuidelineBounds();
        generatePreview();
      }
    }
  };

  const autoSizeImage = useCallback(() => {
    if (!fabricCanvasRef.current) return;

    const canvas = fabricCanvasRef.current;
    const activeObject = canvas.getActiveObject();
    if (!activeObject) return;

    const origW = activeObject.width || 1;
    const origH = activeObject.height || 1;

    // Cover the guide, then push out past it, so the artwork reaches over the
    // frame instead of stopping just inside it — see AUTO_SIZE_OVERSHOOT.
    const targetScale = getAutoSizeScale(origW, origH);
    if (!isFinite(targetScale) || targetScale <= 0) return;

    // Check current state before auto-size to determine if image was too large/small
    // First, temporarily enable check to get accurate current state
    const wasIgnoring = ignoreScaleDifferenceCheckRef.current;
    ignoreScaleDifferenceCheckRef.current = false;

    const currentScaleBeforeAutoSize = activeObject.scaleX || 1;
    const wasTooLargeBeforeAutoSize =
      currentScaleBeforeAutoSize > targetScale * 1.05;
    const wasTooSmallBeforeAutoSize =
      currentScaleBeforeAutoSize < targetScale * 0.95;

    // Also use current hasLargeScaleDifference state if it's set
    // This ensures we capture the state even if user manually adjusted the image
    const currentStateHasLargeDifference = hasLargeScaleDifference;

    // Restore ignore flag before setting it again
    ignoreScaleDifferenceCheckRef.current = wasIgnoring;

    const hadSignificantDifferenceBeforeAutoSize =
      wasTooLargeBeforeAutoSize ||
      wasTooSmallBeforeAutoSize ||
      currentStateHasLargeDifference;

    setHadLargeScaleDifferenceBeforeAutoSize(
      hadSignificantDifferenceBeforeAutoSize,
    );

    

    ignoreScaleDifferenceCheckRef.current = true;

    // Centred on the canvas — which is what centres it on the crop frame, since
    // the frame is centred on the canvas. This must be the *editing* canvas, not
    // the caller's: the pasteboard makes the two different, and using the caller's
    // would drop the artwork in the top-left of the larger surface.
    activeObject.set({
      scaleX: targetScale,
      scaleY: targetScale,
      left: canvas.getWidth() / 2,
      top: canvas.getHeight() / 2,
      originX: "center",
      originY: "center",
    });
    activeObject.setCoords();
    canvas.renderAll();

    setScale(targetScale);
    setBaseScale(targetScale);
    setMinScale(targetScale * 0.05);
    setMaxScale(targetScale * 5);

    // Use flushSync to force synchronous state updates so UI updates immediately
    flushSync(() => {
      setWasAutoSized(true);
      setIsPerfectlyScaled(true);
      setHasTooMuchBlankSpace(false);
      setHasLargeScaleDifference(false);
      setIsPerfectlyScaledLenient(true);
    });

    

    // Reset the ignore flag immediately so evaluation can run properly
    ignoreScaleDifferenceCheckRef.current = false;

    // Use requestAnimationFrame to ensure DOM is updated before evaluation
    requestAnimationFrame(() => {
      evaluateGuidelineBounds();
      generatePreview();
    });
  }, [generatePreview, evaluateGuidelineBounds]);

  // Auto-size on open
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
    }, 200);

    return () => window.clearTimeout(timeoutId);
  }, [autoSizeOnOpen, modalOpen, imageSrc, autoSizeImage, capturePristineGeometry]);

  const handleScaleChange = (newScale: number) => {
    isEditingRef.current = true;
    // Reset auto-size flag when user manually adjusts scale
    setWasAutoSized(false);
    // Re-enable scale difference check when user starts editing
    ignoreScaleDifferenceCheckRef.current = false;
    // Reset the flag that remembers if image was too large before auto-size
    setHadLargeScaleDifferenceBeforeAutoSize(false);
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
    evaluateGuidelineBounds();
  };

  const handleScaleCommit = () => {
    isEditingRef.current = false;
    setTimeout(() => {
      if (!isEditingRef.current) {
        generatePreview();
      }
    }, 300);
  };

  return (
    <div>
      <input
        type="file"
        ref={inputRef}
        hidden
        accept="image/*"
        onChange={handleFileChange}
        disabled={disabled}
      />

      <div
        onClick={() => {
          if (disabled) return;
          if (value) {
            // If image exists, open modal for editing
            if (externalIsOpen === undefined) {
              setInternalModalOpen(true);
            } else if (externalOnOpen) {
              // If controlled, call onOpen to open modal
              externalOnOpen();
            }
          } else {
            // If no image, open file picker
            inputRef.current?.click();
          }
        }}
        className={`w-full h-9 border rounded-lg px-3 py-1 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 flex items-center relative ${
          disabled
            ? "cursor-not-allowed opacity-50 bg-gray-100 border-gray-300 dark:bg-gray-700 dark:border-gray-600"
            : value
            ? "border-accent-blue bg-[#23919C]/10 focus-visible:ring-ring cursor-pointer"
            : "border-input bg-background focus-visible:ring-ring cursor-pointer"
        }`}
      >
        {value ? (
          <>
            <img
              src={value}
              alt="Uploaded file"
              className="w-8 h-8 object-contain mr-3"
            />
            <span className="flex-1 text-sm truncate">
              {fileName || `${placeholder} uploaded`}
            </span>
            <button
              onClick={(e) => {
                e.stopPropagation();
                if (disabled) return;
                onRemove();
                if (inputRef.current) {
                  inputRef.current.value = "";
                }
              }}
              disabled={disabled}
              className="p-1 text-red-500 hover:text-red-700 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <X className="w-4 h-4" />
            </button>
          </>
        ) : (
          <div className="flex items-center space-x-2">
            <Upload className="w-4 h-4" />
            <span>{placeholder}</span>
          </div>
        )}
      </div>

      {error && <div className="mt-2 text-sm text-red-600">{error}</div>}

      {/* Modal — portalled to <body> so a transformed ancestor (the Editing Panel)
          cannot become the containing block of this `fixed` overlay. */}
      {modalOpen &&
        isMounted &&
        createPortal(
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[9999] p-2 sm:p-4">
          <div className="bg-white dark:bg-gray-900 rounded-lg w-full max-w-6xl mx-auto max-h-[95vh] overflow-hidden flex flex-col">
            {/* Header */}
            <div className="p-3 sm:p-4 border-b dark:border-gray-700 flex-shrink-0 bg-white dark:bg-gray-900">
              <h2 className="text-base sm:text-lg font-semibold text-gray-900 dark:text-white">
                {modalTitle}
              </h2>
              <p className="text-xs sm:text-sm text-muted-foreground">
                {modalDescription}
              </p>
            </div>

            {/* Content */}
            <div className="flex-1 flex flex-row overflow-hidden min-h-0">
              {/* Left: Editing Canvas.
                  `overflow-hidden` is the backstop: the surface is drawn at the fitted
                  size below, so it should never exceed this column — but a positioned
                  element that did would paint over the info panel beside it. */}
              <div className="w-2/3 p-2 sm:p-3 md:p-4 flex items-center justify-center overflow-hidden bg-gray-50 dark:bg-gray-800">
                {imageSrc ? (
                  <div
                    ref={stageRef}
                    className="w-full h-full flex items-center justify-center"
                  >
                    <div
                      style={{
                        background: `
                          repeating-conic-gradient(#f0f0f0 0% 25%, #ffffff 0% 50%)
                          50% / 20px 20px
                        `,
                        padding: "2px",
                        // Fitted size, not the raw pasteboard size — see `fitScale`.
                        width: `${stageWidth}px`,
                        height: `${stageHeight}px`,
                        display: "inline-block",
                        position: "relative",
                      }}
                    >
                      <canvas
                        ref={canvasRef}
                        width={editorCanvasWidth}
                        height={editorCanvasHeight}
                        style={{
                          border: "1px solid #ddd",
                          display: "block",
                        }}
                      />
                      {canvasOverlay && (
                        <div className="absolute inset-0 pointer-events-none">
                          {canvasOverlay}
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="text-center text-gray-400 dark:text-gray-500">
                    <p className="text-sm">No image selected</p>
                    <p className="text-xs mt-1">
                      Upload an image to start editing
                    </p>
                  </div>
                )}
              </div>

              {/* Right: Info Panel */}
              <div className="w-1/3 ml-4 p-2 sm:p-3 md:p-4 space-y-4 flex flex-col overflow-y-auto text-xs sm:text-sm bg-white dark:bg-gray-800 dark:text-gray-100">
                {/* Preview leads the panel — it is what the user came to check,
                    and the guidance below explains it. */}
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <Label className="text-sm font-medium text-gray-600 dark:text-gray-400">
                      Preview
                    </Label>
                    {/* Which file this is, by the name it will be saved under. */}
                    {previewFileName && (
                      <span
                        className="min-w-0 truncate text-[11px] text-muted-foreground"
                        title={previewFileName}
                      >
                        {previewFileName}
                      </span>
                    )}
                  </div>
                  {/* Full panel width, shaped like the guide, so the preview is
                      as large as the column allows and the image fills the frame
                      rather than floating in the middle of it. A circular
                      preview mimics a surface that clips the image to a circle
                      (the welcome banner's portrait), so `object-cover` is used
                      there — the same fit the live page paints. */}
                  <div
                    className={`mt-2 border-2 border-gray-300 dark:border-gray-600 overflow-hidden bg-white dark:bg-gray-700 ${
                      circularPreview ? "rounded-full" : "rounded-lg"
                    }`}
                  >
                    <div
                      className={`w-full flex items-center justify-center ${
                        circularPreview ? "overflow-hidden rounded-full" : ""
                      }`}
                      style={{ aspectRatio: previewAspectRatio }}
                    >
                      {previewSrc ? (
                        <img
                          src={previewSrc}
                          alt="Preview"
                          className={`block w-full h-full ${
                            circularPreview ? "object-cover" : "object-contain"
                          }`}
                        />
                      ) : (
                        <span className="text-gray-400 dark:text-gray-500 text-xs">
                          {imageSrc ? "Preparing preview…" : "No image"}
                        </span>
                      )}
                    </div>
                  </div>
                  {(() => {
                    // Calculate target scale (same as autoSizeImage) to check if image is too large
                    let isMoreThan5PercentLargerThanAutoSize = false;
                    if (fabricCanvasRef.current) {
                      const activeObject =
                        fabricCanvasRef.current.getActiveObject() ||
                        fabricCanvasRef.current.getObjects()?.[0] ||
                        null;

                      if (activeObject) {
                        const origW = activeObject.width || 1;
                        const origH = activeObject.height || 1;

                        // Same target Auto-size uses, so its own result is not
                        // mistaken for an image that is too large.
                        const targetScale = getAutoSizeScale(origW, origH);

                        if (isFinite(targetScale) && targetScale > 0) {
                          const currentScale = activeObject.scaleX || 1;
                          isMoreThan5PercentLargerThanAutoSize =
                            currentScale > targetScale * 1.05;
                        }
                      }
                    }

                    return (
                      isPerfectlyScaledLenient &&
                      !hasTooMuchBlankSpace &&
                      !isMoreThan5PercentLargerThanAutoSize &&
                      (hasLargeScaleDifference ||
                      hadLargeScaleDifferenceBeforeAutoSize ? (
                        <div className="mt-3 rounded-md border border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-950/30 p-2 text-[11px] text-green-700 dark:text-green-300">
                          Perfect! Image is properly scaled to the safe area.
                          You can reposition or resize it as you prefer.
                        </div>
                      ) : (
                        <div className="mt-3 rounded-md border border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-950/30 p-2 text-[11px] text-green-700 dark:text-green-300">
                          Image is already sized to the acceptable range. You
                          can still adjust it manually if you prefer.
                        </div>
                      ))
                    );
                  })()}
                  {hasTooMuchBlankSpace && (
                    <div className="mt-3 rounded-md border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/30 p-2 text-[11px] text-red-700 dark:text-red-300">
                      Too much blank space. Please scale up to the dotted line
                      for optimal display.
                    </div>
                  )}
                  {isOutsideGuidelines && (
                    <div className="mt-3 rounded-md border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-2 text-[11px] text-amber-700 dark:text-amber-300">
                      Please note: the photo will only be saved within the
                      frame. Anything outside the frame will be automatically
                      cropped.
                    </div>
                  )}
                </div>

                {guidelinesContent && (
                  <div className="rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/30 p-3 text-blue-900 dark:text-blue-200 text-[11px] sm:text-xs space-y-2">
                    {guidelinesTitle && (
                      <p className="font-semibold text-blue-900 dark:text-blue-300 text-xs sm:text-sm">
                        {guidelinesTitle}
                      </p>
                    )}
                    <div className="text-blue-800 dark:text-blue-200">{guidelinesContent}</div>
                  </div>
                )}

              </div>
            </div>

            {/* Controls */}
            <div className="p-4 border-t dark:border-gray-700 space-y-3">
              <div className="flex items-center justify-between">
                <ImageEditorControls
                  scale={scale}
                  baseScale={baseScale}
                  minScale={minScale}
                  maxScale={maxScale}
                  onScaleChange={handleScaleChange}
                  onScaleCommit={handleScaleCommit}
                  onCenter={centerImage}
                  onAlignTop={alignImageTop}
                  onAlignBottom={alignImageBottom}
                  onReset={resetImage}
                  onAutoSize={autoSizeImage}
                  disabled={isLoading}
                />

                <div className="flex items-center gap-1.5 sm:gap-2">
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
                    className="flex-1 text-[10px] sm:text-xs md:text-sm h-8 sm:h-9 md:h-10"
                  >
                    {isSaving ? (
                      <div className="flex items-center justify-center gap-1.5 w-full">
                        <Loader2 className="w-3 h-3 sm:w-4 sm:h-4 animate-spin flex-shrink-0" />
                        <span className="truncate">Saving...</span>
                      </div>
                    ) : (
                      <span className="truncate">{saveButtonText}</span>
                    )}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>,
          document.body,
        )}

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
    </div>
  );
}
