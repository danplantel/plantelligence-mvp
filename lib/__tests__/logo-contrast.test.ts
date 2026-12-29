import { afterEach, describe, expect, it, vi } from "vitest";

import {
  analyseLogoArtwork,
  classifyLogoArtwork,
  clearLogoArtworkCache,
  logoPlateClass,
  relativeLuminance,
  summariseLogoArtwork,
} from "@/lib/logo-contrast";

/**
 * Logo contrast for the Plans tables.
 *
 * The rule is calibrated against real logos: a white wordmark on a transparent
 * PNG (melles_cleaning_light_logo.png) samples at 24% coverage and mean
 * luminance 0.80 → "light"; a full-bleed white-background logo samples at 100%
 * coverage → "opaque"; a black-background logo → "opaque" as well, because its
 * own backdrop already paints the contrast.
 */

type Pixel = [r: number, g: number, b: number, a?: number];

function pixels(...entries: Pixel[]): Uint8ClampedArray {
  const out = new Uint8ClampedArray(entries.length * 4);
  entries.forEach(([r, g, b, a = 255], index) => {
    out[index * 4] = r;
    out[index * 4 + 1] = g;
    out[index * 4 + 2] = b;
    out[index * 4 + 3] = a;
  });
  return out;
}

/** `count` copies of one pixel. */
function repeat(pixel: Pixel, count: number): Pixel[] {
  return Array.from({ length: count }, () => pixel);
}

describe("relativeLuminance", () => {
  it("puts white at 1, black at 0, and mid grey near 0.22", () => {
    expect(relativeLuminance(255, 255, 255)).toBe(1);
    expect(relativeLuminance(0, 0, 0)).toBe(0);
    expect(relativeLuminance(128, 128, 128)).toBeCloseTo(0.2159, 3);
  });

  it("weights green far above blue", () => {
    expect(relativeLuminance(0, 255, 0)).toBeGreaterThan(
      relativeLuminance(0, 0, 255),
    );
  });
});

describe("summariseLogoArtwork", () => {
  it("counts only pixels at or above the opacity threshold", () => {
    const summary = summariseLogoArtwork(
      pixels([255, 255, 255, 255], [0, 0, 0, 0], [255, 255, 255, 127]),
    );

    expect(summary.opaque).toBe(1);
    expect(summary.total).toBe(3);
    expect(summary.opaqueShare).toBeCloseTo(1 / 3, 5);
    expect(summary.meanLuminance).toBeCloseTo(1, 5);
  });

  it("splits artwork into bright and dark shares", () => {
    const summary = summariseLogoArtwork(
      pixels(
        ...repeat([255, 255, 255], 3),
        ...repeat([0, 0, 0], 1),
      ),
    );

    expect(summary.brightShare).toBeCloseTo(0.75, 5);
    expect(summary.darkShare).toBeCloseTo(0.25, 5);
    expect(summary.meanLuminance).toBeCloseTo(0.75, 5);
  });

  it("reports an empty canvas as zeroed", () => {
    expect(summariseLogoArtwork(new Uint8ClampedArray(0))).toEqual({
      opaque: 0,
      total: 0,
      opaqueShare: 0,
      meanLuminance: 0,
      brightShare: 0,
      darkShare: 0,
    });
  });
});

describe("classifyLogoArtwork", () => {
  it("calls a white wordmark on a transparent PNG light", () => {
    const data = pixels(
      ...repeat([255, 255, 255], 24),
      ...repeat([0, 0, 0, 0], 76),
    );

    expect(classifyLogoArtwork(data)).toBe("light");
  });

  it("calls a dark wordmark on a transparent PNG dark", () => {
    const data = pixels(
      ...repeat([12, 12, 12], 24),
      ...repeat([0, 0, 0, 0], 76),
    );

    expect(classifyLogoArtwork(data)).toBe("dark");
  });

  it("calls an even split between white and black mixed", () => {
    const data = pixels(
      ...repeat([255, 255, 255], 20),
      ...repeat([0, 0, 0], 20),
      ...repeat([0, 0, 0, 0], 60),
    );

    expect(classifyLogoArtwork(data)).toBe("mixed");
  });

  it("calls a full-bleed white-background logo opaque, whatever its letters are", () => {
    const data = pixels(
      ...repeat([255, 255, 255], 70),
      ...repeat([20, 20, 20], 30),
    );

    expect(classifyLogoArtwork(data)).toBe("opaque");
  });

  it("calls a fully transparent PNG unknown", () => {
    expect(classifyLogoArtwork(new Uint8ClampedArray(40 * 4))).toBe("unknown");
  });
});

describe("logoPlateClass", () => {
  it("is the inverse of the artwork, one theme at a time", () => {
    expect(logoPlateClass("light")).toBe("bg-slate-900 dark:bg-transparent");
    expect(logoPlateClass("dark")).toBe("bg-transparent dark:bg-white");
  });

  it("draws nothing for artwork it cannot judge", () => {
    expect(logoPlateClass("opaque")).toBe("bg-transparent");
    expect(logoPlateClass("mixed")).toBe("bg-transparent");
    expect(logoPlateClass("unknown")).toBe("bg-transparent");
  });
});

describe("analyseLogoArtwork", () => {
  afterEach(() => {
    clearLogoArtworkCache();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** An `Image` stand-in that resolves or rejects as soon as `src` is set. */
  function stubImage(outcome: "load" | "error") {
    const state = { loads: 0 };
    class FakeImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      crossOrigin: string | null = null;
      naturalWidth = 400;
      naturalHeight = 200;
      width = 400;
      height = 200;
      set src(_value: string) {
        state.loads += 1;
        queueMicrotask(() => {
          if (outcome === "load") this.onload?.();
          else this.onerror?.();
        });
      }
    }
    vi.stubGlobal("Image", FakeImage);
    return state;
  }

  it("is unknown for a missing source and never touches the DOM", async () => {
    const state = stubImage("error");

    await expect(analyseLogoArtwork(null)).resolves.toBe("unknown");
    await expect(analyseLogoArtwork("   ")).resolves.toBe("unknown");

    expect(state.loads).toBe(0);
  });

  it("reads the sampled pixels once and remembers the answer", async () => {
    const state = stubImage("load");
    const sampled = pixels(
      ...repeat([255, 255, 255], 12),
      ...repeat([0, 0, 0, 0], 52),
    );
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      drawImage: vi.fn(),
      getImageData: () => ({ data: sampled }),
    } as unknown as CanvasRenderingContext2D);

    await expect(
      analyseLogoArtwork("https://cdn.test/melles.png"),
    ).resolves.toBe("light");
    await expect(
      analyseLogoArtwork("https://cdn.test/melles.png"),
    ).resolves.toBe("light");

    expect(state.loads).toBe(1);
  });

  it("is unknown when the image will not load, and retries next time", async () => {
    const state = stubImage("error");

    await expect(
      analyseLogoArtwork("https://cdn.test/broken.png"),
    ).resolves.toBe("unknown");
    await expect(
      analyseLogoArtwork("https://cdn.test/broken.png"),
    ).resolves.toBe("unknown");

    expect(state.loads).toBe(2);
  });

  it("is unknown when the canvas cannot be read (cross-origin artwork)", async () => {
    stubImage("load");
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);

    await expect(
      analyseLogoArtwork("https://elsewhere.test/logo.png"),
    ).resolves.toBe("unknown");
  });
});
