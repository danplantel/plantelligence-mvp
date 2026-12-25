/**
 * Geometry of the model's square input.
 *
 * Kept apart from the inference module — and free of `sharp`, `onnxruntime-node` and
 * anything else native — so the framing can be unit-tested without loading the weights
 * or a native binding, and so the client could import the constant without dragging the
 * server runtime in with it.
 */

/** The model's fixed input, from the repo's `preprocessor_config.json`. */
export const MODEL_INPUT_SIZE = 1024;

/** Where an image sits inside the model's square input, in input pixels. */
export interface Letterbox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Centre an image inside the model's square input: long side scaled to the input size,
 * aspect ratio kept, leftover frame split evenly either side.
 *
 * The matte is cropped back out through this rect, so an off-by-one here shifts every
 * mask. Rounding is therefore applied to the content size and the offsets are floored,
 * which keeps `x + width <= MODEL_INPUT_SIZE` even when the rounded size is odd.
 */
export function computeLetterbox(
  sourceWidth: number,
  sourceHeight: number,
): Letterbox {
  const longest = Math.max(sourceWidth, sourceHeight);
  if (!sourceWidth || !sourceHeight || !Number.isFinite(longest)) {
    throw new Error("The uploaded image has no readable size.");
  }

  const scale = MODEL_INPUT_SIZE / longest;
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));
  return {
    x: Math.floor((MODEL_INPUT_SIZE - width) / 2),
    y: Math.floor((MODEL_INPUT_SIZE - height) / 2),
    width,
    height,
  };
}
