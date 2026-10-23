// The living octopus of the sign-in page (issue 143): a port of the octomatica.io header animation
// (assets/brand/octomatica-octopus.html) with the site's model, motion and reactions kept as they
// are. What differs: colours come from the admin theme (setColors), there is no debug view and no
// global object, the drones fire by a direct call instead of a fake PointerEvent, the pointer counts
// only over the canvas (not over the sign-in form), and everything stops on destroy().

export type OctopusColors = {
  /** Digits and dots. */
  ink: string;
  /** Flashes, waves and the drone swarm. */
  accent: string;
};

export type OctopusOptions = {
  colors: OctopusColors;
  /** prefers-reduced-motion: one still pose, nothing moves and clicks do nothing. */
  reduced: boolean;
  /** Random numbers; tests pass a seeded one. */
  random?: () => number;
};

export type Octopus = {
  /** One animation frame at `now` ms (requestAnimationFrame time); the loop calls it itself. */
  frame(now: number): void;
  /** A click at (x, y) in canvas pixels: a wave of bits and a swarm of digits. */
  click(x: number, y: number): void;
  setColors(colors: OctopusColors): void;
  setReduced(reduced: boolean): void;
  /** The canvas changed size. */
  resize(): void;
  /** Starts or stops the loop: the page or the canvas went out of sight. */
  setVisible(visible: boolean): void;
  readonly state: {
    readonly particles: number;
    readonly glyphs: number;
    readonly running: boolean;
    readonly curious: boolean;
    readonly drones: number;
  };
  destroy(): void;
};

/* ============================================================
   CONFIG — as on the site
   ============================================================ */
const CFG = {
  swimSpeed: 90, // средняя скорость плавания, px/s (при масштабе 1)
  jetPeriod: 1.7, // период реактивного толчка при плавании, s
  hoverJetPeriod: 2.8, // период «дыхания» при зависании, s
  introHold: 3.6, // сколько секунд висит после сборки, s
  noticeRadius: 520, // курсор ближе — осьминог заинтересовался, px
  idleForget: 2.6, // столько секунд без движения мыши — уплывает дальше
  thinkEvery: [5, 8] as const, // интервал «думающей» волны битов, s
  randomFlipsPerSec: 8, // случайные переключения 0↔1 в секунду
  scatterRadius: 70, // радиус «раздувания» быстрой мышью, px
  drones: 32, // сколько цифр улетает по клику
  flowMantle: 12, // скорость течения цифр по мантии (к щупальцам), ед/с
  flowArms: 1.1, // течение по щупальцам: «ячеек» в секунду
  firstDrones: [6, 12] as const, // первый рой сам по себе через столько секунд
  autoDrones: [9, 22] as const, // следующие — раз в столько секунд
};

const FONT =
  'ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';

/* ============================================================
   Утилиты
   ============================================================ */
const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
const angDiff = (a: number, b: number) => {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
};
export function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Pt = { x: number; y: number };
const at = <T>(list: readonly T[], i: number) => list[i] as T;

/* ============================================================
   Модель осьминога (локальные единицы, вид сбоку, «вперёд» = +x)
   ============================================================ */
const MANTLE = [
  // объединение эллипсов: мешок мантии + перемычка + голова
  { cx: 60, cy: -20, rx: 74, ry: 48, rot: -0.12 },
  { cx: 22, cy: -10, rx: 52, ry: 40, rot: -0.12 },
  { cx: -2, cy: 0, rx: 40, ry: 37, rot: 0 },
];
const EYES = [
  { x: -6, y: -12, r: 12, main: true },
  { x: 17, y: -23, r: 8, main: false },
];
const ARM_N = 22; // звеньев в щупальце
const ARM_LEN = 205; // базовая длина щупальца, ед.

function shapeF(x: number, y: number) {
  // <1 — внутри мантии; ~1 — край
  let m = Number.POSITIVE_INFINITY;
  for (const e of MANTLE) {
    const c = Math.cos(-e.rot);
    const s = Math.sin(-e.rot);
    const dx = x - e.cx;
    const dy = y - e.cy;
    const u = dx * c - dy * s;
    const v = dx * s + dy * c;
    const f = (u * u) / (e.rx * e.rx) + (v * v) / (e.ry * e.ry);
    if (f < m) m = f;
  }
  return m;
}
const nearEye = (x: number, y: number, pad: number) =>
  EYES.some((e) => Math.hypot(x - e.x, y - e.y) < e.r + pad);

type Arm = {
  i: number;
  far: boolean;
  rx: number;
  ry: number;
  fan: number;
  len: number;
  w0: number;
  ph: number;
  curl: number;
  C: Pt[];
  T: Pt[];
  F: Pt[];
  reach: number;
};
const armW = (arm: Arm, s: number) => arm.w0 * (1 - s) ** 0.85 + 1.4;

// Глубина в теле (0 центр мантии → 1 кончик щупальца) → размер цифры
function sizeForDepth(d: number) {
  if (d < 0.3) return lerp(10, 9, d / 0.3);
  if (d < 0.6) return lerp(9, 5, (d - 0.3) / 0.3);
  if (d < 0.8) return lerp(5, 3, (d - 0.6) / 0.2);
  return 0; // дальше — точки
}

const K_MANTLE = 0;
const K_ARM = 1;
const K_PUPIL = 2;

type Mission = { t0: number; dur: number; cx: number; cy: number; a0: number; r: number };
type Particle = {
  kind: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  tx: number;
  ty: number;
  flash: number;
  lastWave: number;
  bit: number;
  ph: number;
  mission: Mission | null;
  delay: number;
  da: number;
  ds: number;
  fade: number;
  flow: boolean;
  jumped: boolean;
  glyph: boolean;
  size: number;
  alpha: number;
  layer: number;
  k: number;
  // мантия
  lx: number;
  ly: number;
  xmin: number;
  xmax: number;
  // щупальце
  arm: number;
  s: number;
  v: number;
  fa: number;
  // зрачок
  eye: number;
  u: number;
  w: number;
};

type Wave = {
  id: number;
  x: number;
  y: number;
  t0: number;
  speed: number;
  band: number;
  strength: number;
};
type Sprite = { cv: HTMLCanvasElement; w: number; h: number };

/* ============================================================
   Атлас глифов 0/1 — заранее отрисованные спрайты (быстрее fillText)
   ============================================================ */
const GMIN = 3;
const GMAX = 12;

/**
 * Runs the octopus on `canvas`, sized by `host`. Returns null when the browser gives no 2D context.
 * The caller destroys it when the page goes away.
 */
export function createOctopus(
  host: HTMLElement,
  canvas: HTMLCanvasElement,
  options: OctopusOptions,
): Octopus | null {
  const context = canvas.getContext("2d");
  if (!context) return null;
  const ctx: CanvasRenderingContext2D = context;
  const random = options.random ?? Math.random;
  let reduced = options.reduced;
  // Theme colours as given; transparency goes through globalAlpha.
  let INK = options.colors.ink;
  let ACC = options.colors.accent;

  let W = 1;
  let H = 1;
  let DPR = 1;
  let S = 1;
  let gS = 1;
  let time = 0;
  let startT = 0;

  let atlas: { ink: Sprite[][]; acc: Sprite[][] } = { ink: [[], []], acc: [[], []] };
  function buildAtlas() {
    atlas = { ink: [[], []], acc: [[], []] };
    for (const key of ["ink", "acc"] as const) {
      const col = key === "ink" ? INK : ACC;
      for (let bit = 0; bit < 2; bit++) {
        for (let sz = GMIN; sz <= GMAX; sz++) {
          const w = Math.ceil(sz * 0.7) + 2;
          const h = Math.ceil(sz * 1.1) + 2;
          const cv = document.createElement("canvas");
          cv.width = Math.ceil(w * DPR);
          cv.height = Math.ceil(h * DPR);
          const g = cv.getContext("2d");
          if (g) {
            g.scale(cv.width / w, cv.height / h);
            g.font = `700 ${sz}px ${FONT}`;
            g.textAlign = "center";
            g.textBaseline = "middle";
            g.fillStyle = col;
            g.fillText(bit ? "1" : "0", w / 2, h / 2 + sz * 0.05);
          }
          at(atlas[key], bit)[sz] = { cv, w, h };
        }
      }
    }
  }

  let arms: Arm[] = [];
  let P: Particle[] = [];
  let glyphs: Particle[] = [];
  let pupils: Particle[] = [];
  let rnd = mulberry32(73311);

  function buildArms() {
    arms = [];
    for (let i = 0; i < 8; i++) {
      const th = ((105 + i * 13.5) * Math.PI) / 180;
      const far = i % 2 === 1;
      const rr = far ? 26 : 31;
      const mkPts = () => Array.from({ length: ARM_N + 1 }, () => ({ x: 0, y: 0 }));
      arms.push({
        i,
        far,
        rx: -2 + Math.cos(th) * rr,
        ry: Math.sin(th) * rr * 0.95,
        fan: lerp(-0.6, 0.32, i / 7),
        len: ARM_LEN * (0.86 + rnd() * 0.26) * (far ? 0.92 : 1),
        w0: far ? 16 : 22,
        ph: rnd() * TAU,
        curl: (i % 3 === 0 ? -1 : 1) * (0.6 + rnd() * 0.5),
        C: mkPts(),
        T: mkPts(),
        F: mkPts(),
        reach: 0,
      });
    }
  }

  function mk(o: Partial<Particle>): Particle {
    return {
      kind: K_MANTLE,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      tx: 0,
      ty: 0,
      flash: 0,
      lastWave: -1,
      bit: rnd() < 0.5 ? 0 : 1,
      ph: rnd() * TAU,
      mission: null,
      delay: 0,
      da: 0,
      ds: 0,
      fade: 1,
      flow: false,
      jumped: false,
      glyph: false,
      size: 1.5,
      alpha: 1,
      layer: 0,
      k: 0.12,
      lx: 0,
      ly: 0,
      xmin: 0,
      xmax: 0,
      arm: 0,
      s: 0,
      v: 0,
      fa: 1,
      eye: 0,
      u: 0,
      w: 0,
      ...o,
    };
  }

  function build() {
    rnd = mulberry32(73311);
    buildArms();
    P = [];

    // --- мантия: читаемые цифры, редкая сетка со сдвигом рядов
    const sp = (9.6 * gS) / S;
    const spy = (12 * gS) / S;
    let row = 0;
    for (let y = -80; y <= 42; y += spy, row++) {
      for (let x = -48 + (row % 2) * sp * 0.5; x <= 140; x += sp) {
        const jx = x + (rnd() - 0.5) * sp * 0.35;
        const jy = y + (rnd() - 0.5) * spy * 0.3;
        const f = shapeF(jx, jy);
        if (f >= 0.97 || nearEye(jx, jy, 3)) continue;
        let xmin = jx;
        let xmax = jx;
        while (shapeF(xmin - 0.5, jy) < 0.97) xmin -= 0.5;
        while (shapeF(xmax + 0.5, jy) < 0.97) xmax += 0.5;
        P.push(
          mk({
            kind: K_MANTLE,
            lx: jx,
            ly: jy,
            glyph: true,
            flow: true,
            xmin,
            xmax,
            size: sizeForDepth(0.04 + 0.24 * f) * gS,
            alpha: 1,
            layer: 2,
            k: 0.2,
          }),
        );
      }
    }
    // --- мантия: лёгкая заливка точками + контур
    const fillSp = 4.6 / S;
    for (let y = -80; y <= 42; y += fillSp)
      for (let x = -48; x <= 140; x += fillSp) {
        const jx = x + (rnd() - 0.5) * fillSp;
        const jy = y + (rnd() - 0.5) * fillSp;
        const f = shapeF(jx, jy);
        if (f >= 1 || nearEye(jx, jy, 1)) continue;
        P.push(
          mk({ kind: K_MANTLE, lx: jx, ly: jy, size: 1.5, alpha: 0.16 + 0.14 * (1 - f), layer: 1 }),
        );
      }
    const rimSp = 2.2 / S;
    for (let y = -82; y <= 44; y += rimSp)
      for (let x = -50; x <= 142; x += rimSp) {
        const jx = x + (rnd() - 0.5) * rimSp;
        const jy = y + (rnd() - 0.5) * rimSp;
        const f = shapeF(jx, jy);
        if (f < 0.88 || f >= 1) continue;
        P.push(mk({ kind: K_MANTLE, lx: jx, ly: jy, size: 1.4, alpha: 0.38, layer: 1 }));
      }

    // --- щупальца: цифры мельчают к кончику и переходят в точки
    for (const arm of arms) {
      const Lpx = arm.len * S;
      const lay = arm.far ? 0 : 3;
      const fa = arm.far ? 0.5 : 1;
      let s = 0.03;
      while (s < 0.995) {
        const d = 0.3 + 0.7 * s;
        const sz = sizeForDepth(d) * gS;
        const glyph = sz >= 3.2;
        const step = glyph ? sz * 1.15 : 2.3;
        const wpx = armW(arm, s) * S;
        const n = Math.max(1, Math.round(wpx / (glyph ? sz * 0.95 : 2.2)));
        for (let j = 0; j < n; j++) {
          const v =
            n === 1 ? (rnd() - 0.5) * 0.3 : lerp(-0.8, 0.8, j / (n - 1)) + (rnd() - 0.5) * 0.2;
          P.push(
            mk({
              kind: K_ARM,
              arm: arm.i,
              s: clamp(s + (((rnd() - 0.5) * step) / Lpx) * 0.5, 0, 0.999),
              v,
              glyph,
              flow: glyph,
              fa,
              size: glyph ? sz : 1.5,
              alpha: (glyph ? 0.9 : 0.75) * fa * (1 - 0.2 * s),
              layer: lay,
              k: glyph ? 0.2 : 0.11,
            }),
          );
        }
        s += step / Lpx;
      }
      for (let s2 = 0.02; s2 < 0.985; s2 += 2.4 / Lpx) {
        // контур + заливка
        for (const v of [-0.95, 0.95])
          P.push(
            mk({
              kind: K_ARM,
              arm: arm.i,
              s: s2,
              v: v + (rnd() - 0.5) * 0.08,
              size: 1.4,
              alpha: 0.32 * fa,
              layer: lay,
            }),
          );
        if (s2 < 0.8 && rnd() < 0.55) {
          const n = Math.max(1, Math.round((armW(arm, s2) * S) / 4.5));
          for (let j = 0; j < n; j++)
            P.push(
              mk({
                kind: K_ARM,
                arm: arm.i,
                s: s2,
                v: (rnd() * 2 - 1) * 0.85,
                size: 1.4,
                alpha: 0.14 * fa,
                layer: lay,
              }),
            );
        }
      }
      for (let s3 = 0.07; s3 < 0.9; s3 += (7 - 3 * s3) / Lpx) {
        // намёк на присоски
        P.push(
          mk({ kind: K_ARM, arm: arm.i, s: s3, v: -0.62, alpha: 0.42 * fa, layer: lay }),
          mk({
            kind: K_ARM,
            arm: arm.i,
            s: s3 + 1.2 / Lpx,
            v: -0.76,
            alpha: 0.42 * fa,
            layer: lay,
          }),
        );
      }
    }

    // --- зрачки: плотные сгустки точек, с бликом в главном глазу
    EYES.forEach((e, ei) => {
      const n = e.main ? 74 : 32;
      let c = 0;
      while (c < n) {
        const u = rnd() * 2 - 1;
        const w = rnd() * 2 - 1;
        if (u * u + w * w > 1) continue;
        if (e.main && Math.hypot(u + 0.32, w + 0.3) < 0.27) continue;
        P.push(mk({ kind: K_PUPIL, eye: ei, u, w, size: 1.7, alpha: 1, layer: 5, k: 0.35 }));
        c++;
      }
    });

    P.sort((a, b) => a.layer - b.layer);
    glyphs = P.filter((p) => p.glyph);
    pupils = P.filter((p) => p.kind === K_PUPIL);
    for (const p of P) p.delay = 0.1 + rnd() * 0.9;
  }

  /* ============================================================
     Состояние тела, мыши, событий
     ============================================================ */
  const body = {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    ang: 0,
    flip: 1,
    fv: 1,
    cos: 1,
    sin: 0,
    phase: 0,
    c: 0,
    open: 0,
    hover: 1,
    face: 1,
  };
  const home = { x: 0, y: 0 };
  const mouse = { x: -1e4, y: -1e4, inside: false, lastMove: -1e9, speed: 0, dx: 0, dy: 0, pt: 0 };
  const gaze = { x: 1, y: 0 };
  let curious = false;
  let reachIdx = -1;
  let tapT0 = -1e9;
  let lastClick = -1e9;
  const waves: Wave[] = [];
  let waveId = 0;
  let nextThink = 4;
  let nextBlink = 2;
  let blinkT0 = -1e9;
  let flipAcc = 0;
  const tmp = { x: 0, y: 0 };

  function toWorld(lx: number, ly: number, out: Pt) {
    const y2 = ly * body.fv;
    out.x = body.x + (lx * body.cos - y2 * body.sin) * S;
    out.y = body.y + (lx * body.sin + y2 * body.cos) * S;
    return out;
  }
  const eyeW: Pt[] = [
    { x: 0, y: 0 },
    { x: 0, y: 0 },
  ];
  const mainEye = at(eyeW, 0);
  const pointerActive = () => mouse.inside && time - mouse.lastMove < CFG.idleForget;

  function spawnWave(x: number, y: number, speed: number, strength: number) {
    waves.push({ id: ++waveId, x, y, t0: time, speed, band: 40, strength });
  }

  /* ---------- тело: плавание / зависание / поворот ---------- */
  function stepBody(dt: number) {
    const active = pointerActive();
    const intro = time - startT < CFG.introHold ? 1 : 0;
    const dm = Math.hypot(mouse.x - body.x, mouse.y - body.y);
    const R = CFG.noticeRadius * Math.max(S, 0.7);
    const wasCurious = curious;
    curious = active && intro === 0 && dm < (curious ? R * 1.5 : R);
    if (curious && !wasCurious) spawnWave(mainEye.x, mainEye.y, 300, 0.7); // «заметил»

    const want = Math.max(intro, curious ? 1 : 0);
    body.hover += (want - body.hover) * (1 - Math.exp(-dt * (want > body.hover ? 1.8 : 0.9)));
    const hv = body.hover;

    // реактивный цикл: сжатие → толчок → скольжение с раскрытием щупалец
    const period = lerp(CFG.jetPeriod, CFG.hoverJetPeriod, hv);
    body.phase = (body.phase + dt / period) % 1;
    const ph = body.phase;
    body.c = ph < 0.28 ? Math.sin((Math.PI * ph) / 0.28) : 0;
    body.open = smooth(0.25, 0.7, ph) - smooth(0.86, 1, ph);

    // плавание
    const thrust = CFG.swimSpeed * 9 * S * body.c;
    const tyPath = H * 0.4 + H * 0.07 * Math.sin((body.x / W) * TAU * 0.75 + 1.3);
    const axS = Math.cos(body.ang) * thrust - body.vx * 1.6;
    const ayS = Math.sin(body.ang) * thrust * 0.5 + (tyPath - body.y) * 1.0 - body.vy * 1.6;

    // зависание рядом с курсором (над ним и чуть сбоку — чтобы дотянуться щупальцем)
    let gx = home.x;
    let gy = home.y;
    if (curious) {
      gx = mouse.x - 30 * S;
      gy = mouse.y - 150 * S;
    }
    gx = clamp(gx, 60 * S, W - 200 * S);
    gy = clamp(gy, 110 * S, H - 90 * S) + Math.sin(time * 1.1) * 6 * S;
    const axH = (gx - body.x) * 1.6 - body.vx * 2.3;
    const ayH = (gy - body.y) * 1.6 - body.vy * 2.3 - body.c * 40 * S;

    body.vx += lerp(axS, axH, hv) * dt;
    body.vy += lerp(ayS, ayH, hv) * dt;
    body.x += body.vx * dt;
    body.y += body.vy * dt;

    // ориентация: при плавании — по скорости, при зависании — мантия вверх, глаза к курсору
    const swimT = clamp(Math.atan2(body.vy, Math.max(body.vx, 20 * S)), -0.22, 0.22);
    const hovT = curious
      ? clamp(Math.atan2(mouse.y - body.y, Math.abs(mouse.x - body.x) + 200 * S), -0.22, 0.22)
      : 0;
    const tgt = swimT + angDiff(swimT, hovT) * hv;
    body.ang += angDiff(body.ang, tgt) * (1 - Math.exp(-dt * 2.4));
    body.flip += (1 - body.flip) * (1 - Math.exp(-dt * 3.2));
    body.fv = (body.flip < 0 ? -1 : 1) * Math.max(Math.abs(body.flip), 0.22);
    body.cos = Math.cos(body.ang);
    body.sin = Math.sin(body.ang);

    // уплыл за правый край — появляется слева (сдвигаем всё целиком)
    if (hv < 0.05 && body.x > W + ARM_LEN * S + 80) shiftAll(-150 * S - body.x, 0);
  }

  function shiftAll(dx: number, dy: number) {
    body.x += dx;
    body.y += dy;
    for (const a of arms)
      for (const k of [a.C, a.T])
        for (const p of k) {
          p.x += dx;
          p.y += dy;
        }
    for (const p of P) {
      p.x += dx;
      p.y += dy;
      p.tx += dx;
      p.ty += dy;
      p.mission = null;
    }
  }

  /* ---------- щупальца: процедурная поза → (IK к курсору) → инерция ---------- */
  function stepArms(dt: number, instant: boolean) {
    const hv = body.hover;
    const spread = lerp(lerp(0.3, 1.0, body.open), 1.25 + 0.15 * body.open, hv);
    const droop = -0.35 * hv;
    const wAmp = lerp(0.18 + 0.14 * body.open, 0.42, hv);
    const om = lerp(4.4, 1.7, hv);
    const curlA = lerp(0.12, 0.6, hv);
    const active = pointerActive();

    for (const arm of arms) toWorld(arm.rx, arm.ry, at(arm.T, 0));

    // какое щупальце тянется к курсору
    let best = -1;
    let bestD = Number.POSITIVE_INFINITY;
    let curD = Number.POSITIVE_INFINITY;
    if (curious && active && hv > 0.6) {
      for (const arm of arms) {
        if (arm.far) continue;
        const base = at(arm.T, 0);
        const d = Math.hypot(base.x - mouse.x, base.y - mouse.y);
        if (arm.i === reachIdx) curD = d;
        if (d < bestD && d < arm.len * S * 1.15) {
          bestD = d;
          best = arm.i;
        }
      }
      if (reachIdx >= 0 && curD < at(arms, reachIdx).len * S * 1.15 && curD < bestD * 1.25)
        best = reachIdx;
    }
    reachIdx = best;

    for (const arm of arms) {
      const seg = (arm.len * S) / ARM_N;
      const T = arm.T;
      const C = arm.C;
      for (let k = 1; k <= ARM_N; k++) {
        const s = (k - 0.5) / ARM_N;
        const a =
          Math.PI +
          droop +
          arm.fan * spread +
          wAmp * s ** 1.3 * Math.sin(TAU * 0.9 * s - om * time + arm.ph) +
          curlA * arm.curl * s ** 2.4;
        const lx = Math.cos(a);
        const ly = Math.sin(a) * body.fv;
        const wx = lx * body.cos - ly * body.sin;
        const wy = lx * body.sin + ly * body.cos;
        const l = Math.hypot(wx, wy) || 1;
        const prev = at(T, k - 1);
        const cur = at(T, k);
        cur.x = prev.x + (wx / l) * seg;
        cur.y = prev.y + (wy / l) * seg;
      }

      arm.reach += ((arm.i === reachIdx ? 1 : 0) - arm.reach) * (1 - Math.exp(-dt * 3));
      if (arm.reach > 0.002) reachFor(arm, seg);

      // инерция: кончики отстают сильнее, длина звеньев сохраняется
      const c0 = at(C, 0);
      const t0 = at(T, 0);
      c0.x = t0.x;
      c0.y = t0.y;
      for (let k = 1; k <= ARM_N; k++) {
        const ck = at(C, k);
        const tk = at(T, k);
        if (instant) {
          ck.x = tk.x;
          ck.y = tk.y;
          continue;
        }
        const s = k / ARM_N;
        const f = Math.min(0.8, lerp(0.45, 0.11, s) + arm.reach * 0.3);
        const a = 1 - (1 - f) ** (dt * 60);
        ck.x += (tk.x - ck.x) * a;
        ck.y += (tk.y - ck.y) * a;
        const prev = at(C, k - 1);
        const dx = ck.x - prev.x;
        const dy = ck.y - prev.y;
        const l = Math.hypot(dx, dy) || 1;
        ck.x = prev.x + (dx / l) * seg;
        ck.y = prev.y + (dy / l) * seg;
      }
    }
  }

  // FABRIK: кончик к курсору, основание закреплено
  function reachFor(arm: Arm, seg: number) {
    const { F, T } = arm;
    const total = seg * ARM_N;
    const base = at(T, 0);
    let gx = mouse.x;
    let gy = mouse.y;
    const rdx = gx - base.x;
    const rdy = gy - base.y;
    const rd = Math.hypot(rdx, rdy) || 1;
    const tp = (time - tapT0) / 0.35;
    if (tp >= 0 && tp < 1) {
      gx += (rdx / rd) * 14 * S * Math.sin(Math.PI * tp);
      gy += (rdy / rd) * 14 * S * Math.sin(Math.PI * tp);
    }
    gx += Math.sin(time * 5.1) * 3 * S;
    gy += Math.cos(time * 4.3) * 3 * S;
    const gd = Math.hypot(gx - base.x, gy - base.y);
    if (gd > total * 0.96) {
      gx = base.x + ((gx - base.x) / gd) * total * 0.96;
      gy = base.y + ((gy - base.y) / gd) * total * 0.96;
    }
    for (let k = 0; k <= ARM_N; k++) {
      at(F, k).x = at(T, k).x;
      at(F, k).y = at(T, k).y;
    }
    const tip = at(F, ARM_N);
    const root = at(F, 0);
    for (let it = 0; it < 4; it++) {
      tip.x = gx;
      tip.y = gy;
      for (let k = ARM_N - 1; k >= 0; k--) {
        const p = at(F, k);
        const n = at(F, k + 1);
        const dx = p.x - n.x;
        const dy = p.y - n.y;
        const l = Math.hypot(dx, dy) || 1;
        p.x = n.x + (dx / l) * seg;
        p.y = n.y + (dy / l) * seg;
      }
      root.x = base.x;
      root.y = base.y;
      for (let k = 1; k <= ARM_N; k++) {
        const p = at(F, k);
        const b = at(F, k - 1);
        const dx = p.x - b.x;
        const dy = p.y - b.y;
        const l = Math.hypot(dx, dy) || 1;
        p.x = b.x + (dx / l) * seg;
        p.y = b.y + (dy / l) * seg;
      }
    }
    const r = arm.reach * arm.reach * (3 - 2 * arm.reach);
    for (let k = 1; k <= ARM_N; k++) {
      const t = at(T, k);
      const f = at(F, k);
      t.x = lerp(t.x, f.x, r);
      t.y = lerp(t.y, f.y, r);
    }
  }

  /* ---------- глаза: взгляд и моргание ---------- */
  let blinkScale = 1;
  function stepEyes(dt: number) {
    EYES.forEach((e, i) => {
      toWorld(e.x, e.y, at(eyeW, i));
    });
    let lx: number;
    let ly: number;
    if (pointerActive()) {
      lx = mouse.x;
      ly = mouse.y;
    } else {
      const fx = lerp(body.cos, body.face, body.hover);
      const fy = lerp(body.sin, 0.15, body.hover);
      lx = mainEye.x + fx * 300 + Math.sin(time * 0.5) * 120;
      ly = mainEye.y + fy * 300 + Math.sin(time * 0.37 + 1) * 80;
    }
    const gx = lx - mainEye.x;
    const gy = ly - mainEye.y;
    const gl = Math.hypot(gx, gy) || 1;
    const m = Math.min(1, gl / 120);
    const a = 1 - Math.exp(-dt * 8);
    gaze.x += ((gx / gl) * m - gaze.x) * a;
    gaze.y += ((gy / gl) * m - gaze.y) * a;

    if (time > nextBlink) {
      blinkT0 = time;
      nextBlink = time + (random() < 0.2 ? 0.28 : 2.5 + random() * 3.5); // иногда двойное моргание
    }
    const bp = (time - blinkT0) / 0.17;
    blinkScale = bp >= 0 && bp < 1 ? 1 - 0.92 * Math.sin(Math.PI * bp) : 1;
  }

  /* ---------- течение цифр: по мантии к щупальцам, по щупальцам к кончикам ---------- */
  function stepFlow(dt: number) {
    const boost = 1 + body.c * 1.2; // на толчке поток ускоряется
    for (const p of glyphs) {
      if (!p.flow || p.mission) continue;
      if (p.kind === K_MANTLE) {
        p.lx -= CFG.flowMantle * boost * dt;
        if (p.lx < p.xmin) {
          p.lx += p.xmax - p.xmin;
          p.bit = random() < 0.5 ? 0 : 1;
          p.jumped = true;
        }
        const f = Math.min(1, shapeF(p.lx, p.ly));
        p.size = sizeForDepth(0.04 + 0.24 * f) * gS * lerp(1, 0.8, smooth(0.55, 1, f));
        p.alpha = 1 - 0.3 * smooth(0.5, 1, f);
        let fe = smooth(p.xmin, p.xmin + 8, p.lx) * (1 - smooth(p.xmax - 8, p.xmax, p.lx));
        for (const e of EYES) fe *= smooth(e.r + 1, e.r + 6, Math.hypot(p.lx - e.x, p.ly - e.y));
        p.fade = fe;
      } else {
        const arm = at(arms, p.arm);
        const cell = Math.max(sizeForDepth(0.3 + 0.7 * p.s) * gS, 2.2) * 1.15; // скорость ∝ шагу — плотность сохраняется
        p.s += ((CFG.flowArms * boost * cell) / (arm.len * S)) * dt;
        if (p.s > 0.74) {
          p.s -= 0.71;
          p.bit = random() < 0.5 ? 0 : 1;
          p.jumped = true;
        }
        p.size = sizeForDepth(0.3 + 0.7 * p.s) * gS;
        p.alpha = 0.9 * p.fa * (1 - 0.2 * p.s);
        p.fade = smooth(0.03, 0.09, p.s) * (1 - smooth(0.62, 0.74, p.s));
      }
    }
  }

  /* ---------- целевые позиции частиц ---------- */
  function computeTargets() {
    const sq = body.c * lerp(1, 0.45, body.hover);
    const br = 0.025 * Math.sin(time * 1.5);
    const sgn = body.fv < 0 ? -1 : 1;
    for (const p of P) {
      if (p.kind === K_MANTLE) {
        let lx = p.lx;
        let ly = p.ly;
        if (lx > 12) {
          lx = 12 + (lx - 12) * (1 + 0.1 * sq + br);
          ly = -16 + (ly + 16) * (1 - 0.17 * sq + br);
        }
        toWorld(lx, ly, tmp);
        const wob = p.glyph ? 0.5 : 0.9;
        p.tx = tmp.x + Math.sin(time * 1.3 + p.ph) * wob;
        p.ty = tmp.y + Math.cos(time * 1.1 + p.ph * 1.7) * wob;
      } else if (p.kind === K_ARM) {
        const arm = at(arms, p.arm);
        const fs = p.s * ARM_N;
        const k = Math.min(ARM_N - 1, fs | 0);
        const fr = fs - k;
        const a = at(arm.C, k);
        const b = at(arm.C, k + 1);
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const l = Math.hypot(dx, dy) || 1;
        const hw = armW(arm, p.s) * S * 0.5 * p.v * sgn;
        const wob = p.glyph ? 0.5 : 0.9;
        p.tx = a.x + dx * fr - (dy / l) * hw + Math.sin(time * 1.3 + p.ph) * wob;
        p.ty = a.y + dy * fr + (dx / l) * hw + Math.cos(time * 1.1 + p.ph * 1.7) * wob;
      } else {
        const e = at(EYES, p.eye);
        const ew = at(eyeW, p.eye);
        const off = 0.3 * e.r * S;
        // зрачки горизонтальные всегда — как у настоящего осьминога
        p.tx = ew.x + gaze.x * off + p.u * e.r * 0.62 * S;
        p.ty = ew.y + gaze.y * off + p.w * e.r * 0.5 * S * blinkScale;
      }
      if (p.jumped) {
        p.jumped = false;
        if (!p.mission) {
          p.x = p.tx;
          p.y = p.ty;
          p.vx = 0;
          p.vy = 0;
        }
      }
      if (p.mission) {
        const m = p.mission;
        const pr = time - m.t0;
        if (pr > m.dur) p.mission = null;
        else if (pr >= 0) {
          const a = m.a0 + pr * 2.4;
          p.tx = m.cx + Math.cos(a) * m.r;
          p.ty = m.cy + Math.sin(a) * m.r * 0.85;
          p.flash = Math.max(p.flash, 0.85);
        }
      }
    }
  }

  /* ---------- физика частиц ---------- */
  function integrate(dt: number) {
    const dtf = Math.min(dt * 60, 3);
    const asmT = time - startT;
    const ms = mouse.speed;
    const scatter = mouse.inside && ms > 6;
    const R = CFG.scatterRadius;
    const R2 = R * R;
    const dampG = 0.7 ** dtf;
    const dampD = 0.75 ** dtf;
    const fl = 0.955 ** dtf;
    for (const p of P) {
      let k = p.k;
      if (p.mission) k *= 0.45;
      if (asmT < 3) k *= 0.04 + 0.96 * smooth(p.delay, p.delay + 1.3, asmT);
      p.vx += (p.tx - p.x) * k * dtf;
      p.vy += (p.ty - p.y) * k * dtf;
      if (scatter) {
        const dx = p.x - mouse.x;
        const dy = p.y - mouse.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < R2 && d2 > 0.01) {
          const d = Math.sqrt(d2);
          const fall = 1 - d / R;
          const f = fall * Math.min(ms, 40) * 0.12 * dtf;
          p.vx += (dx / d) * f + mouse.dx * fall * 0.08 * dtf;
          p.vy += (dy / d) * f + mouse.dy * fall * 0.08 * dtf;
        }
      }
      const damp = p.glyph ? dampG : dampD;
      p.vx *= damp;
      p.vy *= damp;
      p.x += p.vx * dtf;
      p.y += p.vy * dtf;
      p.flash *= fl;
    }
    const md = 0.82 ** dtf;
    mouse.speed *= md;
    mouse.dx *= md;
    mouse.dy *= md;
  }

  /* ---------- волны битов, случайные переключения, «мысли» ---------- */
  function stepBits(dt: number) {
    if (time > nextThink && time - startT > 2.5) {
      spawnWave(mainEye.x, mainEye.y, 240, 0.55);
      nextThink = time + CFG.thinkEvery[0] + random() * (CFG.thinkEvery[1] - CFG.thinkEvery[0]);
    }
    for (let wi = waves.length - 1; wi >= 0; wi--) {
      const w = at(waves, wi);
      const r = (time - w.t0) * w.speed;
      if (r > 1000) {
        waves.splice(wi, 1);
        continue;
      }
      const r2 = r * r;
      const rin = Math.max(0, r - w.band);
      const rin2 = rin * rin;
      for (const p of P) {
        if (p.lastWave === w.id || p.kind === K_PUPIL) continue;
        const dx = p.x - w.x;
        const dy = p.y - w.y;
        const d2 = dx * dx + dy * dy;
        if (d2 <= r2 && d2 >= rin2) {
          p.lastWave = w.id;
          if (p.glyph) {
            p.bit ^= 1;
            p.flash = Math.max(p.flash, w.strength);
          } else p.flash = Math.max(p.flash, w.strength * 0.7);
        }
      }
    }
    flipAcc += CFG.randomFlipsPerSec * dt;
    while (flipAcc >= 1 && glyphs.length) {
      flipAcc -= 1;
      const g = at(glyphs, (random() * glyphs.length) | 0);
      g.bit ^= 1;
      g.flash = Math.max(g.flash, 0.3);
    }
  }

  function launchDrones(x: number, y: number) {
    const cand = glyphs.filter((p) => p.kind === K_MANTLE && p.size >= 7 && !p.mission);
    for (let i = cand.length - 1; i > 0; i--) {
      const j = (random() * (i + 1)) | 0;
      [cand[i], cand[j]] = [at(cand, j), at(cand, i)];
    }
    const n = Math.min(CFG.drones, cand.length);
    for (let i = 0; i < n; i++) {
      at(cand, i).mission = {
        t0: time + i * 0.025,
        dur: 2.2,
        cx: x,
        cy: y,
        a0: (i / n) * TAU,
        r: (40 + random() * 16) * Math.max(S, 0.7),
      };
    }
  }

  /* ============================================================
     Отрисовка
     ============================================================ */
  const NB = 24;
  const bx: number[][] = Array.from({ length: NB }, () => []);
  const by: number[][] = Array.from({ length: NB }, () => []);
  const accX: number[] = [];
  const accY: number[] = [];
  const accA: number[] = [];

  function render() {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);
    for (let b = 0; b < NB; b++) {
      at(bx, b).length = 0;
      at(by, b).length = 0;
    }
    accX.length = 0;
    accY.length = 0;
    accA.length = 0;
    const asmT = time - startT;

    for (const p of P) {
      if (p.kind === K_PUPIL) continue;
      let a = p.alpha * p.fade * (0.84 + 0.16 * Math.sin(time * 1.7 + p.ph));
      if (asmT < 3) a *= 0.25 + 0.75 * smooth(p.delay, p.delay + 1.3, asmT);
      a = Math.min(1, a + p.flash * 0.25);
      let sz = p.size;
      if (p.glyph) {
        const disp = Math.hypot(p.x - p.tx, p.y - p.ty);
        sz = p.size * (0.6 + 0.4 * p.fade) * clamp(1 - (disp - 5) / 38, 0.2, 1); // при разлёте цифра мельчает до точки
        if (p.mission) sz = Math.max(sz, 7);
      }
      p.da = a;
      p.ds = sz;
      if (!p.glyph || sz < 3) {
        const b = Math.min(NB - 1, (a * NB) | 0);
        at(bx, b).push(p.x);
        at(by, b).push(p.y);
        if (p.flash > 0.08) {
          accX.push(p.x);
          accY.push(p.y);
          accA.push(p.flash);
        }
      }
    }
    ctx.fillStyle = INK;
    for (let b = 0; b < NB; b++) {
      const X = at(bx, b);
      const Y = at(by, b);
      if (!X.length) continue;
      ctx.globalAlpha = (b + 0.5) / NB;
      for (let i = 0; i < X.length; i++) ctx.fillRect(at(X, i) - 0.8, at(Y, i) - 0.8, 1.6, 1.6);
    }
    ctx.fillStyle = ACC;
    for (let i = 0; i < accX.length; i++) {
      ctx.globalAlpha = Math.min(1, at(accA, i));
      ctx.fillRect(at(accX, i) - 0.9, at(accY, i) - 0.9, 1.8, 1.8);
    }

    for (const p of glyphs) {
      if (p.ds < 3) continue;
      const si = clamp(Math.round(p.ds), GMIN, GMAX);
      const g = at(at(atlas.ink, p.bit), si);
      ctx.globalAlpha = p.da;
      ctx.drawImage(g.cv, p.x - g.w / 2, p.y - g.h / 2, g.w, g.h);
      if (p.flash > 0.05) {
        const g2 = at(at(atlas.acc, p.bit), si);
        ctx.globalAlpha = Math.min(1, p.flash);
        ctx.drawImage(g2.cv, p.x - g2.w / 2, p.y - g2.h / 2, g2.w, g2.h);
      }
    }
    ctx.globalAlpha = 1;

    ctx.fillStyle = INK;
    const pa = asmT < 3 ? smooth(1.2, 2.6, asmT) : 1;
    if (pa > 0.01) {
      ctx.globalAlpha = pa * 0.95;
      for (const p of pupils) ctx.fillRect(p.x - 0.85, p.y - 0.85, 1.7, 1.7);
      ctx.globalAlpha = 1;
    }
  }

  /* ============================================================
     Жизненный цикл
     ============================================================ */
  let raf = 0;
  let last = 0;
  let running = false;
  let visible = true;
  let built = false;
  let autoTimer: ReturnType<typeof setTimeout> | undefined;

  function setSize() {
    const r = host.getBoundingClientRect();
    W = Math.max(1, r.width);
    H = Math.max(1, r.height);
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    S = clamp(Math.min(W / 1050, H / 640), 0.5, 1.6);
    gS = clamp(Math.sqrt(S), 0.85, 1.12);
    home.x = W * 0.32;
    home.y = H * 0.38;
  }

  function snapAll() {
    EYES.forEach((e, i) => {
      toWorld(e.x, e.y, at(eyeW, i));
    });
    stepArms(1 / 60, true);
    computeTargets();
    for (const p of P) {
      p.x = p.tx;
      p.y = p.ty;
      p.vx = 0;
      p.vy = 0;
    }
  }

  function init(first: boolean) {
    const relX = built ? body.x / W : 0.5;
    const relY = built ? body.y / H : 0.36;
    setSize();
    buildAtlas();
    build();
    body.x = relX * W;
    body.y = relY * H;
    body.cos = Math.cos(body.ang);
    body.sin = Math.sin(body.ang);
    snapAll();
    if (first && !reduced) {
      for (const p of P) {
        // сборка с рассыпанных точек
        p.x = random() * W;
        p.y = random() * H;
      }
      startT = time;
    } else startT = time - 10;
    built = true;
  }

  function frame(now: number) {
    const dt = last ? clamp((now - last) / 1000, 0, 1 / 20) : 1 / 60;
    last = now;
    time += dt;
    stepBody(dt);
    stepEyes(dt);
    stepArms(dt, false);
    stepFlow(dt);
    computeTargets();
    integrate(dt);
    stepBits(dt);
    render();
  }

  function loop(now: number) {
    raf = requestAnimationFrame(loop);
    frame(now);
  }

  function shouldRun() {
    return visible && !document.hidden && !reduced;
  }
  function sync() {
    if (shouldRun() && !running) {
      running = true;
      last = 0;
      raf = requestAnimationFrame(loop);
      scheduleDrones();
    } else if (!shouldRun() && running) {
      running = false;
      cancelAnimationFrame(raf);
      clearTimeout(autoTimer);
    }
  }

  function drawStatic() {
    // prefers-reduced-motion: спокойная поза без анимации
    body.hover = 1;
    body.face = 1;
    body.ang = 0;
    body.flip = 1;
    body.fv = 1;
    body.cos = Math.cos(body.ang);
    body.sin = Math.sin(body.ang);
    body.x = W * 0.45;
    body.y = H * 0.36;
    startT = time - 10;
    // A swarm or a wave in flight would freeze in the still picture.
    waves.length = 0;
    for (const p of P) {
      p.mission = null;
      p.flash = 0;
    }
    snapAll();
    render();
  }

  // Drones on their own while the octopus is on screen (first after 6–12 s, then every 9–22 s):
  // the same thing a click does, so he also looks and reaches at the spot, as on the site.
  let autoDronesSent = false;
  function scheduleDrones() {
    clearTimeout(autoTimer);
    const [from, to] = autoDronesSent ? CFG.autoDrones : CFG.firstDrones;
    autoTimer = setTimeout(
      () => {
        if (!running) return;
        autoDronesSent = true;
        const x = Math.min(W - 40, Math.max(40, body.x + lerp(-160, 160, random())));
        const y = Math.min(H - 40, Math.max(40, body.y + lerp(-40, 160, random())));
        pointAt(x, y);
        click(x, y);
        scheduleDrones();
      },
      lerp(from, to, random()) * 1000,
    );
  }

  function click(x: number, y: number) {
    if (reduced || time - lastClick < 0.6) return;
    lastClick = time;
    spawnWave(x, y, 420, 0.75);
    tapT0 = time;
    launchDrones(x, y);
  }

  /* ---------- события ---------- */
  function localXY(e: PointerEvent): [number, number] {
    const r = host.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }
  // The pointer counts only over the canvas itself: over the sign-in form he does not follow it.
  const onMove = (e: PointerEvent) => {
    const [x, y] = localXY(e);
    const inside = e.target === canvas;
    const now = performance.now();
    if (mouse.inside && inside) {
      const dtm = Math.max(8, now - mouse.pt);
      const sp = (Math.hypot(x - mouse.x, y - mouse.y) / dtm) * 16.7;
      mouse.speed = Math.max(mouse.speed, sp);
      mouse.dx = ((x - mouse.x) / dtm) * 16.7;
      mouse.dy = ((y - mouse.y) / dtm) * 16.7;
    }
    mouse.x = x;
    mouse.y = y;
    mouse.inside = inside;
    mouse.pt = now;
    if (inside) mouse.lastMove = time;
  };
  const onLeave = () => {
    mouse.inside = false;
  };
  function pointAt(x: number, y: number) {
    mouse.x = x;
    mouse.y = y;
    mouse.inside = true;
    mouse.lastMove = time;
  }
  const onDown = (e: PointerEvent) => {
    if (e.target !== canvas) return;
    const [x, y] = localXY(e);
    pointAt(x, y);
    click(x, y);
  };
  const onVisibility = () => sync();
  // Browser zoom or another screen changes the pixel density without resizing the canvas box.
  const onWindowResize = () => resize();

  window.addEventListener("pointermove", onMove, { passive: true });
  document.documentElement.addEventListener("pointerleave", onLeave);
  host.addEventListener("pointerdown", onDown);
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("resize", onWindowResize);

  function resize() {
    const r = host.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    // The window moved to a screen with another pixel density: same size, sharper canvas.
    if (Math.abs(r.width - W) < 1 && Math.abs(r.height - H) < 1 && dpr === DPR && built) return;
    init(!built);
    if (reduced) drawStatic();
  }

  init(true);
  if (reduced) drawStatic();
  sync();

  return {
    frame,
    click,
    resize,
    setColors(colors) {
      INK = colors.ink;
      ACC = colors.accent;
      buildAtlas();
      render();
    },
    setReduced(value) {
      if (value === reduced) return;
      reduced = value;
      sync();
      if (reduced) drawStatic();
    },
    setVisible(value) {
      visible = value;
      sync();
    },
    get state() {
      return {
        particles: P.length,
        glyphs: glyphs.length,
        running,
        curious,
        drones: P.filter((p) => p.mission).length,
      };
    },
    destroy() {
      running = false;
      cancelAnimationFrame(raf);
      clearTimeout(autoTimer);
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      host.removeEventListener("pointerdown", onDown);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("resize", onWindowResize);
    },
  };
}
