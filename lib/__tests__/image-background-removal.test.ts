import { describe, expect, it } from "vitest";

import {
  artworkRiskFor,
  clearBackdropColour,
  detectBorderColor,
  runBackdropPass,
  toleranceToDistance,
} from "@/lib/image-background-removal";

const WHITE: [number, number, number] = [255, 255, 255];
const NAVY: [number, number, number] = [36, 64, 96];
const GREY: [number, number, number] = [230, 230, 230];
/** White blended half-and-half with NAVY — an anti-aliased edge pixel. */
const BLEND: [number, number, number] = [128, 128, 228];

const TOLERANCE = 12;
const MAX_DISTANCE = toleranceToDistance(TOLERANCE);

/**
 * A frame to run the pipeline over. Only `data`, `width` and `height` are read by the
 * module, so a plain object stands in for `ImageData` and the tests stay free of canvas.
 */
function frame(
  width: number,
  height: number,
  paint: (x: number, y: number) => [number, number, number] | null,
): ImageData {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const colour = paint(x, y) ?? WHITE;
      const offset = (y * width + x) * 4;
      data[offset] = colour[0];
      data[offset + 1] = colour[1];
      data[offset + 2] = colour[2];
      data[offset + 3] = 255;
    }
  }
  return { data, width, height } as unknown as ImageData;
}

function alphaAt(image: ImageData, x: number, y: number): number {
  return image.data[(y * image.width + x) * 4 + 3];
}

/**
 * A 7×7 navy ring with a 3×3 white hole in the middle, on a white field: the outer white
 * touches the border, the hole is enclosed — the take-app disc and the Shimano counters
 * in one fixture.
 */
function ringWithEnclosedHole(): ImageData {
  return frame(11, 11, (x, y) => {
    const insideRing = x >= 2 && x <= 8 && y >= 2 && y <= 8;
    const insideHole = x >= 4 && x <= 6 && y >= 4 && y <= 6;
    return insideRing && !insideHole ? NAVY : null;
  });
}

describe("clearBackdropColour", () => {
  it("keys the backdrop colour whether or not it touches the border", () => {
    const image = ringWithEnclosedHole();

    const removed = clearBackdropColour(image, WHITE, MAX_DISTANCE);

    // 121 px in the frame, 40 of them the navy ring: the rest is backdrop, the 9 px hole
    // in the middle included.
    expect(removed).toBe(81);
    expect(alphaAt(image, 0, 0)).toBe(0);
    expect(alphaAt(image, 5, 5)).toBe(0);
    // The artwork is untouched, so the key cannot be what thins it.
    expect(alphaAt(image, 2, 2)).toBe(255);
    expect(alphaAt(image, 8, 8)).toBe(255);
  });

  it("leaves colours outside the tolerance alone", () => {
    const image = frame(9, 9, (x, y) => (x >= 3 && x <= 5 && y >= 3 && y <= 5 ? GREY : null));

    clearBackdropColour(image, WHITE, MAX_DISTANCE);

    expect(alphaAt(image, 4, 4)).toBe(255);
    expect(alphaAt(image, 0, 0)).toBe(0);
  });

  it("does not count or clear pixels that were already transparent", () => {
    const image = frame(9, 9, () => null);
    image.data[3] = 0;

    const removed = clearBackdropColour(image, WHITE, MAX_DISTANCE);

    expect(removed).toBe(80);
    expect(alphaAt(image, 0, 0)).toBe(0);
  });

  it("marks every cleared pixel in the map it is given", () => {
    const image = ringWithEnclosedHole();
    const cleared = new Uint8Array(image.width * image.height);

    const removed = clearBackdropColour(image, WHITE, MAX_DISTANCE, cleared);

    expect(removed).toBe(81);
    expect(cleared[0]).toBe(1);
    expect(cleared[5 * image.width + 5]).toBe(1);
    expect(cleared[2 * image.width + 2]).toBe(0);
  });
});

describe("runBackdropPass", () => {
  it("removes the backdrop and the enclosed hole, and leaves the artwork solid", () => {
    const image = ringWithEnclosedHole();

    const pass = runBackdropPass(image, { tolerance: TOLERANCE });

    expect(pass).not.toBeNull();
    expect(pass!.backdrop).toEqual(WHITE);
    expect(pass!.removed).toBe(81);
    expect(pass!.swallowedEverything).toBe(false);
    // Backdrop: gone, both outside and inside the ring.
    expect(alphaAt(image, 0, 0)).toBe(0);
    expect(alphaAt(image, 5, 5)).toBe(0);
    // Artwork: still at full alpha, not the model's partly-erased version of it.
    for (let y = 2; y <= 8; y++) {
      for (let x = 2; x <= 8; x++) {
        if (x >= 4 && x <= 6 && y >= 4 && y <= 6) continue;
        expect(alphaAt(image, x, y)).toBe(255);
      }
    }
  });

  it("solves a blended edge into a partial alpha instead of a hard cut", () => {
    const image = frame(9, 9, (x, y) => {
      if (x === 2 && y === 4) return BLEND;
      if (x >= 3 && x <= 5 && y >= 3 && y <= 5) return NAVY;
      return null;
    });

    runBackdropPass(image, { tolerance: TOLERANCE });

    const edge = alphaAt(image, 2, 4);
    expect(edge).toBeGreaterThan(40);
    expect(edge).toBeLessThan(220);
    // The white around it is gone, and the solid artwork is still solid.
    expect(alphaAt(image, 1, 4)).toBe(0);
    expect(alphaAt(image, 4, 4)).toBe(255);
  });

  it("returns null when the border is not one flat colour", () => {
    const image = frame(10, 10, (x, y) =>
      (x + y) % 2 === 0 ? [255, 0, 0] : [0, 0, 255],
    );

    expect(detectBorderColor(image).color).toBeNull();
    expect(runBackdropPass(image, { tolerance: TOLERANCE })).toBeNull();
  });

  it("reports a frame that dissolved into one colour as swallowed", () => {
    // Every pixel matches the backdrop: the "background" was the whole picture, so the
    // pass has nothing it can hand back and says so instead.
    const block = frame(10, 10, () => null);
    const swallowed = runBackdropPass(block, {
      tolerance: TOLERANCE,
      colorOverride: WHITE,
    });
    expect(swallowed!.removed).toBe(100);
    expect(swallowed!.swallowedEverything).toBe(true);

    // Artwork of a different colour survives, so the same frame is not swallowed.
    const logo = ringWithEnclosedHole();
    expect(runBackdropPass(logo, { tolerance: TOLERANCE })!.swallowedEverything).toBe(
      false,
    );
  });

  it("keys a manual backdrop colour even when the border is not uniform", () => {
    // A 50/50 checkerboard of the two colours: no modal colour the border could agree on.
    const image = frame(10, 10, (x, y) => ((x + y) % 2 === 0 ? NAVY : null));

    expect(runBackdropPass(image, { tolerance: TOLERANCE })).toBeNull();

    const pass = runBackdropPass(image, {
      tolerance: TOLERANCE,
      colorOverride: WHITE,
    });
    expect(pass).not.toBeNull();
    // (0, 1) is a white square, (0, 0) a navy one.
    expect(alphaAt(image, 0, 1)).toBe(0);
    expect(alphaAt(image, 0, 0)).toBe(255);
  });

});

describe("artworkRiskFor", () => {
  it("flags artwork the same colour as the backdrop it was removed from", () => {
    // What survives here is navy, which is nothing like the white it was keyed from.
    const image = ringWithEnclosedHole();
    runBackdropPass(image, { tolerance: TOLERANCE });
    expect(artworkRiskFor(image, WHITE)).toBe(false);

    // A grey that sits close to the backdrop it was just cleared from is the case the
    // warning exists for.
    const greyOnWhite = frame(9, 9, (x, y) => (x >= 3 && x <= 5 && y >= 3 && y <= 5 ? GREY : null));
    runBackdropPass(greyOnWhite, { tolerance: TOLERANCE });
    expect(alphaAt(greyOnWhite, 4, 4)).toBe(255);
    expect(artworkRiskFor(greyOnWhite, WHITE)).toBe(true);
  });
});
