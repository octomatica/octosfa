import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { setThemePreference } from "@/theme/preference";
import * as engine from "./engine";
import { OctopusBackdrop, octopusColors } from "./octopus-backdrop";

/** A fake octopus that records what the component asks of it. */
function fakeOctopus() {
  return {
    frame: vi.fn(),
    click: vi.fn(),
    resize: vi.fn(),
    setColors: vi.fn(),
    setReduced: vi.fn(),
    setVisible: vi.fn(),
    destroy: vi.fn(),
    state: { particles: 0, glyphs: 0, running: true, curious: false, drones: 0 },
  };
}

let reducedListeners: (() => void)[];
let reducedNow: boolean;

beforeEach(() => {
  reducedListeners = [];
  reducedNow = false;
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() {
      return query.includes("reduced-motion") ? reducedNow : false;
    },
    addEventListener: (_: string, listener: () => void) => reducedListeners.push(listener),
    removeEventListener: () => {},
  }));
});

afterEach(() => {
  act(() => setThemePreference("system"));
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("the octopus takes the theme's text and link colours", () => {
  expect(octopusColors("light")).toEqual({ ink: "#09103E", accent: "#484BF2" });
  expect(octopusColors("dark").ink).toBe("#F3F4FA");
});

test("decoration only, in the theme's colours, following the theme and the motion setting", () => {
  const octopus = fakeOctopus();
  const create = vi.spyOn(engine, "createOctopus").mockReturnValue(octopus);
  const observed: string[] = [];
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly callback: () => void) {}
      observe() {
        observed.push("resize");
        this.callback();
      }
      disconnect() {}
    },
  );
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(private readonly callback: IntersectionObserverCallback) {}
      observe(target: Element) {
        observed.push("seen");
        this.callback(
          [{ isIntersecting: false, target } as IntersectionObserverEntry],
          this as unknown as IntersectionObserver,
        );
      }
      disconnect() {}
    },
  );
  act(() => setThemePreference("light"));
  const { container, unmount } = render(<OctopusBackdrop hint="Move the cursor" />);
  // The hint is inside the box screen readers skip.
  expect(screen.getByText("Move the cursor").closest("[aria-hidden]")).toBe(
    container.firstElementChild,
  );

  expect(container.firstElementChild?.getAttribute("aria-hidden")).toBe("true");
  expect(screen.getByTestId("octopus").tagName).toBe("CANVAS");
  expect(create).toHaveBeenCalledWith(expect.any(HTMLDivElement), expect.any(HTMLCanvasElement), {
    colors: octopusColors("light"),
    reduced: false,
  });
  expect(observed).toEqual(["resize", "seen"]);
  expect(octopus.resize).toHaveBeenCalled();
  expect(octopus.setVisible).toHaveBeenCalledWith(false);

  act(() => setThemePreference("dark"));
  expect(octopus.setColors).toHaveBeenLastCalledWith(octopusColors("dark"));

  reducedNow = true;
  act(() => {
    for (const listener of reducedListeners) listener();
  });
  expect(octopus.setReduced).toHaveBeenLastCalledWith(true);
  // Standing still, he invites nothing.
  expect(screen.queryByText("Move the cursor")).toBeNull();

  unmount();
  expect(octopus.destroy).toHaveBeenCalled();
});

test("without a 2D context or the observers the page still renders", () => {
  vi.spyOn(engine, "createOctopus").mockReturnValue(null);
  vi.stubGlobal("matchMedia", undefined);
  render(<OctopusBackdrop hint="Move the cursor" />);
  expect(screen.getByTestId("octopus")).toBeTruthy();
  // No octopus on screen, no hint about him.
  expect(screen.queryByText("Move the cursor")).toBeNull();
});

test("runs without ResizeObserver and IntersectionObserver", () => {
  const octopus = fakeOctopus();
  vi.spyOn(engine, "createOctopus").mockReturnValue(octopus);
  vi.stubGlobal("ResizeObserver", undefined);
  vi.stubGlobal("IntersectionObserver", undefined);
  const { unmount } = render(<OctopusBackdrop />);
  expect(octopus.setVisible).not.toHaveBeenCalled();
  unmount();
  expect(octopus.destroy).toHaveBeenCalled();
});
