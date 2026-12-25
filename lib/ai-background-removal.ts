/**
 * Background removal, from the browser's side of the API.
 *
 * The model runs on the server — see
 * [`lib/background-removal.server.ts`](lib/background-removal.server.ts:1) and
 * `app/api/remove-background/route.ts` — so nothing here downloads weights, and no
 * visitor pays for a 168 MB model. This module uploads a downscaled copy of the logo,
 * receives the predicted alpha matte, and applies it to the full-resolution original.
 *
 * That split is the point, not an implementation detail. The mask is 1024² because that
 * is the model's output resolution, so uploading the original would buy nothing: the
 * artwork the user sees, crops and saves never leaves the browser, and the request stays
 * a few hundred kilobytes — comfortably inside the platform's body limit, which the
 * original file would not be.
 *
 * Flat backdrop first
 * -------------------
 * A segmentation model is the right tool for a photo, a gradient or a scene behind the
 * mark, and the wrong one for a logo on a flat white or black field. There it smears the
 * backdrop into the gaps between letters, thins the letters themselves, and reads a
 * letter's counter as part of the letter — its 1024² matte is simply coarser than the
 * artwork. The colour key in [`lib/image-background-removal.ts`](lib/image-background-removal.ts:1)
 * is exact about a flat backdrop: it keys the backdrop colour everywhere (enclosed or
 * not) and solves the anti-aliased rim from the blend, so the artwork keeps full alpha.
 *
 * So this module tries the colour key FIRST, locally and without a request. The model is
 * called only when the colour key has no answer: the border is not one flat colour, or
 * the key swallowed the artwork because the subject is the same colour as its backdrop.
 * A flat-backdrop logo therefore comes back in a frame instead of a round trip.
 */

import { detectTransparency } from "@/lib/image-editor-crop";
import {
  MEANINGFUL_REMOVAL_RATIO,
  artworkRiskFor,
  loadSourceCanvas,
  runBackdropPass,
  trimTransparent,
  type RemovalResult,
} from "@/lib/image-background-removal";

/** The model's input, and therefore the size of the copy that gets uploaded. */
const MODEL_INPUT_SIZE = 1024;

/**
 * Longest side the working canvas may reach before the mask is applied.
 *
 * The mask is 1024² however big the source is, so beyond roughly double that the extra
 * pixels are interpolation — and the colour read-back used to measure and trim the
 * result grows with the square. 2048 keeps a logo edge crisp without risking a large
 * allocation on a phone.
 */
const MAX_WORKING_DIMENSION = 2048;

/**
 * Above this, the downscaled copy is re-encoded as JPEG.
 *
 * A 1024² PNG of a photograph can be several megabytes — over Vercel's 4.5 MB request
 * limit — while the same image as JPEG is a couple of hundred kilobytes. Edge quality is
 * unaffected: the matte is smooth, and JPEG artefacts at this quality are far below what
 * the model notices.
 */
const UPLOAD_PNG_LIMIT_BYTES = 3 * 1024 * 1024;

/**
 * Tolerance for the flat-backdrop key, matching the editor's
 * `BACKGROUND_REMOVAL_TOLERANCE` so every path through the feature agrees on what "the
 * backdrop colour" means.
 */
const FLAT_BACKDROP_TOLERANCE = 12;

/** Guard added around the trimmed artwork, matching the colour pipeline. */
const TRIM_PADDING_PX = 2;

/** The route this module talks to. */
export const REMOVE_BACKGROUND_ENDPOINT = "/api/remove-background";

/**
 * Whether this browser can use the route at all.
 *
 * Cheap and synchronous, so the editor can choose between the model and the colour pass
 * without a request. It cannot know whether the route will *succeed* — no server health
 * check is worth a round trip on every modal open — so failure is handled at the call
 * site instead, by falling back.
 */
export function isAiRemovalAvailable(): boolean {
  return typeof window !== "undefined" && typeof fetch === "function";
}

/** `canvas.toBlob` as a promise, rejecting rather than hanging on an encode failure. */
function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality?: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Could not prepare the image for the server."));
      },
      type,
      quality,
    );
  });
}

/** Decode a blob into an image element, revoking the object URL either way. */
function loadBlobImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("The server returned a mask that could not be read."));
    };
    image.src = url;
  });
}

/**
 * The copy that gets uploaded: the source at the model's input scale, flattened onto
 * white.
 *
 * Flattening mirrors what the server does before inference, so a logo that already
 * carries transparency is segmented as the opaque image the model was trained on rather
 * than with its transparent regions read as black. It costs nothing: the client applies
 * the returned mask to its own original, whose alpha is still intact.
 */
async function buildUpload(
  source: HTMLCanvasElement,
): Promise<{ blob: Blob; fileName: string }> {
  const scale = Math.min(
    1,
    MODEL_INPUT_SIZE / Math.max(source.width, source.height),
  );
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(source.width * scale));
  canvas.height = Math.max(1, Math.round(source.height * scale));

  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not prepare the image for the server.");

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);

  const png = await canvasToBlob(canvas, "image/png");
  if (png.size <= UPLOAD_PNG_LIMIT_BYTES) {
    return { blob: png, fileName: "logo.png" };
  }

  const jpeg = await canvasToBlob(canvas, "image/jpeg", 0.92);
  return { blob: jpeg, fileName: "logo.jpg" };
}

/** Turn a failed response into something worth putting in front of a user. */
async function describeFailure(response: Response): Promise<string> {
  if (response.status === 401) {
    return "Your session has expired, so the background model is unavailable.";
  }
  if (response.status === 413) {
    return "This image is too large for the background model.";
  }
  try {
    const body = (await response.json()) as { error?: string };
    if (body?.error) return body.error;
  } catch {
    // Not JSON — fall through to the status-based message.
  }
  return `The background model failed (HTTP ${response.status}).`;
}

/**
 * Ask the route for the matte and read it back as pixels.
 *
 * Only called once the colour key has come up empty, so a failure here is a real
 * failure of the feature and the caller is expected to fall back to the colour pipeline
 * and say so.
 */
async function fetchMask(
  source: HTMLCanvasElement,
  signal?: AbortSignal,
): Promise<{ canvas: HTMLCanvasElement; data: ImageData }> {
  const { blob, fileName } = await buildUpload(source);

  const form = new FormData();
  form.append("image", blob, fileName);

  const response = await fetch(REMOVE_BACKGROUND_ENDPOINT, {
    method: "POST",
    body: form,
    signal,
  });

  if (!response.ok) {
    throw new Error(await describeFailure(response));
  }

  const maskImage = await loadBlobImage(await response.blob());

  const canvas = document.createElement("canvas");
  canvas.width = maskImage.naturalWidth || MODEL_INPUT_SIZE;
  canvas.height = maskImage.naturalHeight || MODEL_INPUT_SIZE;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Could not read the mask the server returned.");
  ctx.drawImage(maskImage, 0, 0);

  return {
    canvas,
    data: ctx.getImageData(0, 0, canvas.width, canvas.height),
  };
}

/**
 * Crop a canvas to the artwork's box, plus a small guard for the Fabric selection
 * border, and report whether anything was actually cut.
 */
function cropToBox(
  canvas: HTMLCanvasElement,
  box: { x: number; y: number; width: number; height: number } | null,
): { canvas: HTMLCanvasElement; trimmed: boolean } {
  if (!box) return { canvas, trimmed: false };

  const cropX = Math.max(0, Math.floor(box.x) - TRIM_PADDING_PX);
  const cropY = Math.max(0, Math.floor(box.y) - TRIM_PADDING_PX);
  const cropRight = Math.min(
    canvas.width,
    Math.ceil(box.x + box.width) + TRIM_PADDING_PX,
  );
  const cropBottom = Math.min(
    canvas.height,
    Math.ceil(box.y + box.height) + TRIM_PADDING_PX,
  );
  const cropWidth = cropRight - cropX;
  const cropHeight = cropBottom - cropY;

  if (
    cropWidth <= 0 ||
    cropHeight <= 0 ||
    (cropWidth >= canvas.width && cropHeight >= canvas.height)
  ) {
    return { canvas, trimmed: false };
  }

  const cropped = document.createElement("canvas");
  cropped.width = cropWidth;
  cropped.height = cropHeight;
  const croppedCtx = cropped.getContext("2d");
  if (!croppedCtx) return { canvas, trimmed: false };

  croppedCtx.drawImage(
    canvas,
    cropX,
    cropY,
    cropWidth,
    cropHeight,
    0,
    0,
    cropWidth,
    cropHeight,
  );
  return { canvas: cropped, trimmed: true };
}

/**
 * Remove the background: flat backdrop by colour key, everything else by the model.
 *
 * Returns the same [`RemovalResult`](lib/image-background-removal.ts:88) either way, so
 * the editor cannot tell which engine ran: the offer dialog's precomputed result, the
 * re-seed, the auto-size and the save path are all unchanged.
 *
 * On a flat backdrop `detectedColor` and `artworkRisk` are the colour pipeline's own
 * values, because the colour key really did the work. Where the border is not flat the
 * model's matte is used and `detectedColor` is null, because a segmentation model has no
 * single backdrop colour to report.
 *
 * @throws Error with a user-safe message when the colour key has no answer and the model
 * cannot provide one; the caller falls back to the colour pipeline then.
 */
export async function removeBackgroundWithAi(
  src: string,
  options: { signal?: AbortSignal } = {},
): Promise<RemovalResult> {
  const source = await loadSourceCanvas(src, MAX_WORKING_DIMENSION);
  const alreadyTransparent = detectTransparency(source);

  const width = source.width;
  const height = source.height;
  const sourceCtx = source.getContext("2d", { willReadFrequently: true });
  const sourceData = sourceCtx
    ? sourceCtx.getImageData(0, 0, width, height)
    : null;

  // ---- 1. A flat backdrop: keyed exactly, locally, with no request at all ----------
  if (sourceData) {
    // A private copy: the pass writes alphas into it in place.
    const work = new ImageData(
      new Uint8ClampedArray(sourceData.data),
      width,
      height,
    );
    const pass = runBackdropPass(work, { tolerance: FLAT_BACKDROP_TOLERANCE });

    // `swallowedEverything` is the veto: the frame dissolved into one colour, so the
    // "backdrop" was really artwork (a white subject on a white field). Only the model's
    // subject knowledge can separate those, so that case goes on to the model below.
    if (pass && pass.removed > 0 && !pass.swallowedEverything) {
      const output = document.createElement("canvas");
      output.width = width;
      output.height = height;
      const outputCtx = output.getContext("2d");
      if (!outputCtx) throw new Error("Could not build the removed background.");
      outputCtx.putImageData(work, 0, 0);

      const { canvas, trimmed } = cropToBox(
        output,
        trimTransparent(work, 0),
      );

      return {
        dataUrl: canvas.toDataURL("image/png"),
        width: canvas.width,
        height: canvas.height,
        detectedColor: pass.candidate,
        removedRatio: pass.removedRatio,
        trimmed,
        alreadyTransparent,
        noChange:
          alreadyTransparent &&
          pass.removedRatio < MEANINGFUL_REMOVAL_RATIO,
        artworkRisk: artworkRiskFor(work, pass.backdrop),
      };
    }
  }

  // ---- 2. No flat backdrop to key: the model's matte is the answer ----------------
  const mask = await fetchMask(source, options.signal);
  const maskData = mask.data;

  // Measured on the mask rather than the full result: it is the model's own output size
  // in any case, and the proportion it gives is the same one the user is being told
  // about.
  let removed = 0;
  for (let index = 3; index < maskData.data.length; index += 4) {
    if (maskData.data[index] < 128) removed++;
  }
  const removedRatio = removed / (mask.canvas.width * mask.canvas.height);

  const output = document.createElement("canvas");
  output.width = width;
  output.height = height;
  const outputCtx = output.getContext("2d");
  if (!outputCtx) throw new Error("Could not build the removed background.");

  outputCtx.drawImage(source, 0, 0);
  outputCtx.globalCompositeOperation = "destination-in";
  outputCtx.imageSmoothingEnabled = true;
  outputCtx.imageSmoothingQuality = "high";
  outputCtx.drawImage(mask.canvas, 0, 0, width, height);
  outputCtx.globalCompositeOperation = "source-over";

  // The trim box is measured on the mask and scaled into source coordinates.
  const maskBox = trimTransparent(maskData, 0);
  const scaleX = width / mask.canvas.width;
  const scaleY = height / mask.canvas.height;
  const { canvas, trimmed } = cropToBox(
    output,
    maskBox
      ? {
          x: maskBox.x * scaleX,
          y: maskBox.y * scaleY,
          width: maskBox.width * scaleX,
          height: maskBox.height * scaleY,
        }
      : null,
  );

  return {
    dataUrl: canvas.toDataURL("image/png"),
    width: canvas.width,
    height: canvas.height,
    detectedColor: null,
    removedRatio,
    trimmed,
    alreadyTransparent,
    noChange: alreadyTransparent && removedRatio < MEANINGFUL_REMOVAL_RATIO,
    artworkRisk: false,
  };
}
