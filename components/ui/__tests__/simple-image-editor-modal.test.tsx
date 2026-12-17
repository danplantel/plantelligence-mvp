import React from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SimpleImageEditorModal } from "../simple-image-editor-modal";

/**
 * The crop preview is cut from the Fabric canvas using the guideline metrics.
 * The stage measures itself after the modal mounts, so the canvas is rebuilt
 * once at the measured size. A superseded image load resolving after the
 * rebuild used to clear the new canvas and re-add its image using the old
 * canvas dimensions — the artwork then sat off-centre and the preview crop
 * shifted between opens (and whenever the surrounding layout moved).
 */

const fabricMocks = vi.hoisted(() => {
  const instances: any[] = [];
  const fromUrlCalls: Array<{
    src: string;
    resolve: (img: any) => void;
    reject: (error: unknown) => void;
  }> = [];

  class MockCanvas {
    width: number;
    height: number;
    objects: any[] = [];
    activeObject: any = null;
    disposed = false;
    lowerCanvasEl: { width: number; height: number };
    upperCanvasEl: undefined;

    constructor(_element: unknown, options: { width: number; height: number }) {
      this.width = options.width;
      this.height = options.height;
      this.lowerCanvasEl = { width: options.width, height: options.height };
      instances.push(this);
    }

    getWidth() {
      return this.width;
    }
    getHeight() {
      return this.height;
    }
    getObjects() {
      return this.objects;
    }
    clear() {
      this.objects = [];
      this.activeObject = null;
    }
    add(object: any) {
      this.objects.push(object);
    }
    setActiveObject(object: any) {
      this.activeObject = object;
    }
    getActiveObject() {
      return this.activeObject;
    }
    discardActiveObject() {
      this.activeObject = null;
    }
    renderAll() {}
    dispose() {
      this.disposed = true;
    }
    setDimensions() {}
    toDataURL() {
      return `data:image/png;base64,CANVAS${this.width}x${this.height}`;
    }
    on() {}
    off() {}
  }

  return {
    instances,
    fromUrlCalls,
    MockCanvas,
    FabricImage: {
      fromURL: vi.fn(
        (src: string) =>
          new Promise((resolve, reject) => {
            fromUrlCalls.push({ src, resolve, reject });
          }),
      ),
    },
  };
});

vi.mock("fabric", () => ({
  Canvas: fabricMocks.MockCanvas,
  Image: fabricMocks.FabricImage,
  Rect: class {},
}));

const cropMocks = vi.hoisted(() => ({
  cropImageToDataUrl: vi.fn(() => "data:image/png;base64,PREVIEW"),
}));

vi.mock("@/lib/image-editor-crop", async (importOriginal) => {
  const actual = await importOriginal<any>();
  return {
    ...actual,
    cropImageToDataUrl: cropMocks.cropImageToDataUrl,
  };
});

vi.mock("@/hooks/use-fabric-image-editor", () => ({
  handleUniformScale: vi.fn(),
  installShiftCenteredScaling: vi.fn(() => () => {}),
}));

vi.mock("@/components/ui/image-editor-controls", () => ({
  ImageEditorControls: () => null,
}));

vi.mock("@/components/ui/confirm-dialog", () => ({
  ConfirmDialog: () => null,
}));

const imageMockState = { naturalWidth: 800, naturalHeight: 500 };

class MockImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  crossOrigin: string | null = null;
  naturalWidth = 0;
  naturalHeight = 0;
  width = 0;
  height = 0;
  private _src = "";

  get src() {
    return this._src;
  }

  set src(value: string) {
    this._src = value;
    this.naturalWidth = imageMockState.naturalWidth;
    this.naturalHeight = imageMockState.naturalHeight;
    this.width = imageMockState.naturalWidth;
    this.height = imageMockState.naturalHeight;
    queueMicrotask(() => this.onload?.());
  }
}

const originalClientWidth = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  "clientWidth",
);
const originalClientHeight = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  "clientHeight",
);

function makeFabricImage() {
  const img: any = {
    width: 1000,
    height: 1000,
    scaleX: 1,
    scaleY: 1,
    left: 0,
    top: 0,
    hasControls: true,
    hasBorders: true,
  };
  img.scale = vi.fn((scale: number) => {
    img.scaleX = scale;
    img.scaleY = scale;
  });
  img.set = vi.fn((props: Record<string, unknown>) => {
    Object.assign(img, props);
  });
  img.setControlsVisibility = vi.fn();
  img.setCoords = vi.fn();
  img.getBoundingRect = () => ({
    left: (img.left || 0) - (img.width * img.scaleX) / 2,
    top: (img.top || 0) - (img.height * img.scaleY) / 2,
    width: img.width * img.scaleX,
    height: img.height * img.scaleY,
  });
  return img;
}

function renderModal() {
  return render(
    <SimpleImageEditorModal
      isOpen
      value="data:image/png;base64,ORIGINAL"
      onChange={vi.fn()}
      onRemove={vi.fn()}
      canvasWidth={640}
      canvasHeight={600}
      guidelineWidth={580}
      guidelineHeight={240}
      guidelinePadding={20}
    />,
  );
}

describe("SimpleImageEditorModal preview", () => {
  beforeEach(() => {
    fabricMocks.instances.length = 0;
    fabricMocks.fromUrlCalls.length = 0;
    fabricMocks.FabricImage.fromURL.mockClear();
    cropMocks.cropImageToDataUrl.mockClear();
    imageMockState.naturalWidth = 800;
    imageMockState.naturalHeight = 500;

    Object.defineProperty(HTMLElement.prototype, "clientWidth", {
      configurable: true,
      get: () => 800,
    });
    Object.defineProperty(HTMLElement.prototype, "clientHeight", {
      configurable: true,
      get: () => 500,
    });
    vi.stubGlobal("Image", MockImage);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (originalClientWidth) {
      Object.defineProperty(
        HTMLElement.prototype,
        "clientWidth",
        originalClientWidth,
      );
    } else {
      delete (HTMLElement.prototype as any).clientWidth;
    }
    if (originalClientHeight) {
      Object.defineProperty(
        HTMLElement.prototype,
        "clientHeight",
        originalClientHeight,
      );
    } else {
      delete (HTMLElement.prototype as any).clientHeight;
    }
  });

  it("ignores a superseded image load and crops the preview from the live canvas", async () => {
    renderModal();

    await waitFor(() => expect(fabricMocks.fromUrlCalls).toHaveLength(2));
    const [firstCanvas, measuredCanvas] = fabricMocks.instances;
    expect(firstCanvas.getWidth()).toBe(1160);
    expect(measuredCanvas.getWidth()).toBe(800);
    expect(measuredCanvas.getHeight()).toBe(500);

    // The load for the measured canvas lands first.
    await act(async () => {
      fabricMocks.fromUrlCalls[1].resolve(makeFabricImage());
      await Promise.resolve();
    });
    expect(measuredCanvas.getActiveObject().left).toBe(400);
    expect(measuredCanvas.getActiveObject().top).toBe(250);

    // The superseded load resolves late: it must not clear/re-add to the live canvas.
    await act(async () => {
      fabricMocks.fromUrlCalls[0].resolve(makeFabricImage());
      await Promise.resolve();
    });
    expect(measuredCanvas.getObjects()).toHaveLength(1);
    expect(measuredCanvas.getActiveObject().left).toBe(400);
    expect(measuredCanvas.getActiveObject().top).toBe(250);
    expect(firstCanvas.getObjects()).toHaveLength(0);

    // The uncropped source is not painted in the preview while the crop is prepared.
    expect(screen.queryByAltText("Preview")).not.toBeInTheDocument();
    expect(screen.getByText("Preparing preview…")).toBeInTheDocument();

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 150));
    });

    expect(cropMocks.cropImageToDataUrl).toHaveBeenCalledWith(
      expect.objectContaining({
        sx: 110,
        sy: 130,
        sw: 580,
        sh: 240,
        dw: 580,
        dh: 240,
      }),
    );
    const preview = screen.getByAltText("Preview") as HTMLImageElement;
    expect(preview.getAttribute("src")).toBe("data:image/png;base64,PREVIEW");
  });
});
