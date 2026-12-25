import { describe, expect, it } from "vitest";

import {
  MODEL_INPUT_SIZE,
  computeLetterbox,
} from "@/lib/background-removal-geometry";

describe("computeLetterbox", () => {
  it("fills the square exactly when the image already is one", () => {
    expect(computeLetterbox(1024, 1024)).toEqual({
      x: 0,
      y: 0,
      width: 1024,
      height: 1024,
    });
  });

  it("keeps a wide wordmark wide instead of stretching it", () => {
    // The Shimano logo: 537×161. Stretching this to a square is what smeared its
    // letters, so it takes the full width and is centred vertically.
    const box = computeLetterbox(537, 161);

    expect(box.width).toBe(MODEL_INPUT_SIZE);
    expect(box.height).toBe(Math.round((161 / 537) * MODEL_INPUT_SIZE));
    expect(box.x).toBe(0);
    expect(box.y + box.height).toBeLessThanOrEqual(MODEL_INPUT_SIZE);
    expect(Math.abs(box.y * 2 + box.height - MODEL_INPUT_SIZE)).toBeLessThanOrEqual(1);
  });

  it("keeps a tall image tall and centred horizontally", () => {
    const box = computeLetterbox(200, 1000);

    expect(box.height).toBe(MODEL_INPUT_SIZE);
    expect(box.y).toBe(0);
    expect(box.width).toBe(205);
    expect(box.x).toBe(Math.floor((MODEL_INPUT_SIZE - box.width) / 2));
    expect(box.x + box.width).toBeLessThanOrEqual(MODEL_INPUT_SIZE);
  });

  it("stays inside the input for sizes that round to odd numbers", () => {
    for (const [width, height] of [
      [537, 161],
      [265, 315],
      [999, 1001],
      [1, 1024],
      [1023, 1023],
    ]) {
      const box = computeLetterbox(width, height);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(MODEL_INPUT_SIZE);
      expect(box.y + box.height).toBeLessThanOrEqual(MODEL_INPUT_SIZE);
      // Aspect ratio preserved to within rounding.
      expect(
        Math.abs(box.width / box.height - width / height),
      ).toBeLessThan(0.02);
    }
  });

  it("refuses a size it cannot frame", () => {
    expect(() => computeLetterbox(0, 100)).toThrow();
    expect(() => computeLetterbox(100, 0)).toThrow();
  });
});
