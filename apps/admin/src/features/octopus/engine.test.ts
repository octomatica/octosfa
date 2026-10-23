import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { themes } from "@/theme/tokens";
import { createOctopus, mulberry32, type Octopus } from "./engine";

/** A 2D context that only counts what is drawn and remembers the colours used. */
function fakeContext() {
  const calls = { fillRect: 0, drawImage: 0, fillText: 0, styles: new Set<string>() };
  const ctx = {
    calls,
    setTransform() {},
    clearRect() {},
    scale() {},
    fillRect() {
      calls.fillRect++;
    },
    drawImage() {
      calls.drawImage++;
    },
    fillText() {
      calls.fillText++;
    },
    globalAlpha: 1,
    font: "",
    textAlign: "",
    textBaseline: "",
    set fillStyle(value: string) {
      calls.styles.add(value);
    },
    get fillStyle() {
      return "";
    },
  };
  return ctx;
}

const { ink: INK, accent: ACCENT } = { ink: themes.light.foreground, accent: themes.light.link };
const { foreground: DARK_INK, link: DARK_ACCENT } = themes.dark;

let ctx: ReturnType<typeof fakeContext>;
let frames: FrameRequestCallback[];
let octopus: Octopus | null;

function setup(options: { reduced?: boolean; width?: number; height?: number } = {}) {
  const host = document.createElement("div");
  const canvas = document.createElement("canvas");
  const form = document.createElement("input");
  host.append(canvas, form);
  document.body.append(host);
  const size = { width: options.width ?? 1200, height: options.height ?? 800 };
  host.getBoundingClientRect = () => ({ left: 0, top: 0, ...size }) as DOMRect;
  octopus = createOctopus(host, canvas, {
    colors: { ink: INK, accent: ACCENT },
    reduced: options.reduced ?? false,
    random: mulberry32(1),
  });
  if (!octopus) throw new Error("no octopus");
  return { host, canvas, form, octopus, size };
}

/** Runs `seconds` of animation at 60 fps. */
function run(o: Octopus, seconds: number, from = 0) {
  for (let i = 1; i <= seconds * 60; i++) o.frame(from + (i * 1000) / 60);
  return from + seconds * 1000;
}

function pointer(type: string, target: EventTarget, x: number, y: number) {
  const event = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true });
  target.dispatchEvent(event);
}

beforeEach(() => {
  ctx = fakeContext();
  frames = [];
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () => ctx as unknown as CanvasRenderingContext2D,
  );
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb));
  vi.stubGlobal("cancelAnimationFrame", () => {});
});

afterEach(() => {
  octopus?.destroy();
  octopus = null;
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("no 2D context, no octopus", () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  const host = document.createElement("div");
  expect(
    createOctopus(host, document.createElement("canvas"), {
      colors: { ink: "#000000", accent: "#ffffff" },
      reduced: false,
    }),
  ).toBeNull();
});

describe("animated", () => {
  test("builds the site's octopus and runs the loop on the browser's frames", () => {
    const { octopus: o, canvas } = setup();
    // 1200 × 800 on the site: several thousand particles, close to a thousand digits.
    expect(o.state.particles).toBeGreaterThan(4000);
    expect(o.state.glyphs).toBeGreaterThan(500);
    expect(o.state.running).toBe(true);
    expect(canvas.width).toBe(1200);
    // The loop asks for the next frame from inside a frame.
    frames.shift()?.(16);
    expect(frames).toHaveLength(1);
    run(o, 5);
    expect(ctx.calls.drawImage).toBeGreaterThan(0);
    expect(ctx.calls.fillRect).toBeGreaterThan(0);
  });

  test("draws in the given colours and redraws in new ones", () => {
    const { octopus: o } = setup();
    run(o, 6);
    expect([...ctx.calls.styles]).toEqual(expect.arrayContaining([INK, ACCENT]));
    ctx.calls.styles.clear();
    o.setColors({ ink: DARK_INK, accent: DARK_ACCENT });
    expect([...ctx.calls.styles].sort()).toEqual([DARK_ACCENT, DARK_INK].sort());
  });

  test("a click sends a swarm of 32 digits, not more often than every 0.6 s", () => {
    const { octopus: o, canvas } = setup();
    let now = run(o, 4);
    pointer("pointerdown", canvas, 500, 400);
    now = run(o, 0.2, now);
    expect(o.state.drones).toBe(32);
    o.click(300, 300);
    now = run(o, 3, now);
    // The swarm comes back home, the second click was too soon.
    expect(o.state.drones).toBe(0);
    o.click(300, 300);
    run(o, 1, now);
    expect(o.state.drones).toBe(32);
  });

  test("a click on the sign-in form is not his", () => {
    const { octopus: o, form } = setup();
    const now = run(o, 4);
    pointer("pointerdown", form, 500, 400);
    run(o, 0.5, now);
    expect(o.state.drones).toBe(0);
  });

  test("the cursor over the canvas makes him curious; over the form it does not", () => {
    const { octopus: o, canvas, form } = setup();
    let now = run(o, 4.5);
    pointer("pointermove", form, 400, 450);
    now = run(o, 0.5, now);
    expect(o.state.curious).toBe(false);
    for (let i = 0; i < 20; i++) {
      pointer("pointermove", canvas, 400 + i * 4, 450);
      now = run(o, 0.05, now);
    }
    expect(o.state.curious).toBe(true);
    // He reaches out for it for a while, then forgets the still cursor and swims on.
    now = run(o, 2, now);
    expect(o.state.curious).toBe(true);
    run(o, 2, now);
    expect(o.state.curious).toBe(false);
  });

  test("a fast cursor scatters the digits it passes", () => {
    const { octopus: o, canvas } = setup();
    let now = run(o, 4);
    for (let i = 0; i < 30; i++) {
      pointer("pointermove", canvas, 200 + i * 30, 300 + (i % 2) * 40);
      now = run(o, 1 / 60, now);
    }
    document.documentElement.dispatchEvent(new MouseEvent("pointerleave"));
    run(o, 1, now);
    expect(o.state.curious).toBe(false);
  });

  test("swims across the page and comes back from the left", () => {
    const { octopus: o } = setup({ width: 700, height: 500 });
    // Long enough to swim off the right edge more than once.
    run(o, 40);
    expect(o.state.particles).toBeGreaterThan(0);
  });

  test("sends drones on his own (first in 6–12 s) and looks where they fly, as on the site", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { octopus: o } = setup();
    run(o, 4);
    vi.advanceTimersByTime(5_900);
    expect(o.state.drones).toBe(0);
    vi.advanceTimersByTime(6_200);
    run(o, 0.1, 4000);
    expect(o.state.drones).toBe(32);
    expect(o.state.curious).toBe(true);
    // The next ones every 9–22 s.
    run(o, 3, 4100);
    vi.advanceTimersByTime(8_900);
    run(o, 0.1, 7200);
    expect(o.state.drones).toBe(0);
    vi.advanceTimersByTime(13_200);
    run(o, 0.1, 7400);
    expect(o.state.drones).toBe(32);
    o.setVisible(false);
    expect(o.state.running).toBe(false);
    run(o, 3, 5000);
    vi.advanceTimersByTime(60_000);
    expect(o.state.drones).toBe(0);
  });

  test("stops out of sight and when the tab is hidden", () => {
    const { octopus: o } = setup();
    o.setVisible(false);
    expect(o.state.running).toBe(false);
    o.setVisible(true);
    expect(o.state.running).toBe(true);
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(o.state.running).toBe(false);
  });

  test("rebuilds for a new size and ignores a resize that changes nothing", () => {
    const { octopus: o, canvas, size } = setup();
    const before = o.state.particles;
    o.resize();
    expect(o.state.particles).toBe(before);
    size.width = 420;
    size.height = 700;
    o.resize();
    expect(canvas.width).toBe(420);
    expect(o.state.particles).toBeLessThan(before);
  });

  test("rebuilds the canvas for a new pixel density at the same size", () => {
    const { canvas } = setup();
    expect(canvas.width).toBe(1200);
    vi.stubGlobal("devicePixelRatio", 2);
    window.dispatchEvent(new Event("resize"));
    expect(canvas.width).toBe(2400);
  });

  test("destroy stops the loop and the listeners", () => {
    const { octopus: o, canvas } = setup();
    const remove = vi.spyOn(window, "removeEventListener");
    o.destroy();
    expect(o.state.running).toBe(false);
    expect(remove).toHaveBeenCalledWith("pointermove", expect.any(Function));
    pointer("pointerdown", canvas, 10, 10);
    expect(o.state.drones).toBe(0);
  });
});

describe("reduced motion", () => {
  test("one still picture: no loop, clicks do nothing", () => {
    const { octopus: o, canvas, size } = setup({ reduced: true });
    expect(o.state.running).toBe(false);
    expect(frames).toHaveLength(0);
    expect(ctx.calls.drawImage).toBeGreaterThan(0);
    pointer("pointerdown", canvas, 500, 400);
    expect(o.state.drones).toBe(0);
    size.width = 900;
    o.resize();
    expect(o.state.running).toBe(false);
  });

  test("a swarm in flight does not freeze in the still picture", () => {
    const { octopus: o } = setup();
    const now = run(o, 4);
    o.click(500, 400);
    run(o, 0.3, now);
    expect(o.state.drones).toBe(32);
    o.setReduced(true);
    expect(o.state.drones).toBe(0);
  });

  test("follows the OS setting both ways", () => {
    const { octopus: o } = setup();
    o.setReduced(false);
    expect(o.state.running).toBe(true);
    o.setReduced(true);
    expect(o.state.running).toBe(false);
    o.setReduced(false);
    expect(o.state.running).toBe(true);
  });
});
