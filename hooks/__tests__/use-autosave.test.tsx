import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAutosave } from "../useAutosave";

/**
 * [`useAutosave`](../useAutosave.ts:1).
 *
 * The automatic loop is pinned elsewhere (through the pages that use it); these
 * tests cover the rules that only the hook itself can express — the quiet
 * period, the failure latch, and the manual `saveNow` escape hatch the pages
 * expose for exactly those two states.
 */

interface HarnessProps {
  isDirty: boolean;
  version: unknown;
  save: () => Promise<boolean>;
  /** Receives the latest `saveNow` so a test can call it outside the render. */
  onReady: (saveNow: () => Promise<boolean>) => void;
}

function Harness({ isDirty, version, save, onReady }: HarnessProps) {
  const { saveNow } = useAutosave({ isDirty, version, save, delayMs: 10 });
  onReady(saveNow);
  return null;
}

const saveNowRef: { current: (() => Promise<boolean>) | null } = {
  current: null,
};

function setup(
  overrides: Partial<Pick<HarnessProps, "isDirty" | "version" | "save">> = {},
) {
  const props: HarnessProps = {
    isDirty: true,
    version: "draft-a",
    save: vi.fn(async () => true),
    onReady: (saveNow) => {
      saveNowRef.current = saveNow;
    },
    ...overrides,
  };
  const view = render(<Harness {...props} />);
  return {
    props,
    rerender: (next: Partial<HarnessProps> = {}) => {
      Object.assign(props, next);
      view.rerender(<Harness {...props} />);
    },
    unmount: view.unmount,
  };
}

async function advanceQuietPeriod(ms = 20) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe("useAutosave", () => {
  beforeEach(() => {
    saveNowRef.current = null;
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("writes after the quiet period, not on every edit", async () => {
    const save = vi.fn(async () => true);
    const harness = setup({ save });

    // Two keystrokes inside one quiet period collapse into a single write.
    harness.rerender({ version: "draft-b" });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5);
    });
    expect(save).not.toHaveBeenCalled();

    await advanceQuietPeriod();
    expect(save).toHaveBeenCalledTimes(1);
    harness.unmount();
  });

  it("latches after a failed write and never retries it on its own", async () => {
    const save = vi.fn(async () => false);
    const harness = setup({ save });

    await advanceQuietPeriod();
    expect(save).toHaveBeenCalledTimes(1);

    // A re-render with the same draft must not hammer the failing endpoint.
    harness.rerender();
    await advanceQuietPeriod(60);
    expect(save).toHaveBeenCalledTimes(1);
    harness.unmount();
  });

  it("saveNow retries a latched draft and reports the server's answer", async () => {
    const save = vi
      .fn<() => Promise<boolean>>()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    const harness = setup({ save });

    await advanceQuietPeriod();
    expect(save).toHaveBeenCalledTimes(1);

    let result: boolean | undefined;
    await act(async () => {
      result = await saveNowRef.current!();
    });

    expect(save).toHaveBeenCalledTimes(2);
    expect(result).toBe(true);
    harness.unmount();
  });

  it("saveNow joins an in-flight write instead of racing it", async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    let releaseFirst: ((value: boolean) => void) | undefined;

    const save = vi.fn(async () => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        if (save.mock.calls.length === 1) {
          return await new Promise<boolean>((resolve) => {
            releaseFirst = resolve;
          });
        }
        return true;
      } finally {
        inFlight -= 1;
      }
    });

    const harness = setup({ save });

    // The debounce starts the first write, which the test holds open.
    await advanceQuietPeriod();
    expect(save).toHaveBeenCalledTimes(1);

    // The advisor clicks "Retry" while it is still in flight.
    let manual: Promise<boolean> | undefined;
    await act(async () => {
      manual = saveNowRef.current!();
      releaseFirst?.(true);
      await Promise.resolve();
    });

    let result: boolean | undefined;
    await act(async () => {
      result = await manual!;
    });

    // The queued request ran after the first one — and the draft is still
    // dirty, so it went out. Two writes, never two at once.
    expect(save).toHaveBeenCalledTimes(2);
    expect(maxInFlight).toBe(1);
    expect(result).toBe(true);
    harness.unmount();
  });

  it("writes nothing from saveNow when the draft is already clean", async () => {
    const save = vi.fn(async () => true);
    const harness = setup({ isDirty: false, save });

    let result: boolean | undefined;
    await act(async () => {
      result = await saveNowRef.current!();
    });

    expect(save).not.toHaveBeenCalled();
    expect(result).toBe(true);
    harness.unmount();
  });
});
