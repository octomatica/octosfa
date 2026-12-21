#!/usr/bin/env node
// Product icon of OctoSFA: every raster and SVG copy is generated from assets/brand/octosfa.svg
// (see assets/brand/README.md). Run after changing the source and commit the result:
//
//   node scripts/brand/generate.mjs
//
// Renders with Chromium through Playwright: the admin's e2e dependency (`pnpm install`, then
// `pnpm --filter @sfa/admin exec playwright install chromium`) or a global `playwright`.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { decode, encode } from "./png.mjs";
import { ADAPTIVE_SCALE, ANDROID_DENSITIES, COLORS, IOS_LAUNCH_POINTS, paths } from "./targets.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const at = (path) => join(root, path);

function loadChromium() {
  const candidates = [
    () => createRequire(at("apps/admin/package.json"))("@playwright/test"),
    () => createRequire(import.meta.url)("playwright"),
  ];
  for (const load of candidates) {
    try {
      return load().chromium;
    } catch {}
  }
  throw new Error("Playwright not found: run `pnpm install` (apps/admin) or install `playwright`");
}

function write(path, data) {
  mkdirSync(dirname(at(path)), { recursive: true });
  writeFileSync(at(path), data);
  console.log(path);
}

/**
 * Builds a variant of the source SVG in the page. The source is a 1024 × 1024 canvas whose content
 * is one group clipped to the canvas, with the background as its first element; the octopus is
 * drawn whole and bleeds past the bottom and left edges.
 *
 * - `background`: a color for the background, or `null` to drop it (a transparent mark);
 * - `clip`: keep the clip to the canvas (`false`: the whole octopus);
 * - `radius`: round the canvas corners (iOS-like tile for the web and the legacy Android icon);
 * - `box`: `"canvas"`, `"fit"` (the content's bounding box plus `padding`), or a scale of the
 *   canvas around its center, as the share of an Android adaptive layer's visible 72 dp
 *   (`ADAPTIVE_SCALE`);
 * - `mono`: everything white except the hole of the pin, for an alpha-only themed icon.
 */
function buildVariant({ source, background, clip, radius, box, padding, mono, size }) {
  const doc = new DOMParser().parseFromString(source, "image/svg+xml");
  const svg = doc.documentElement;
  const group = svg.querySelector(":scope > g[clip-path]");
  if (!group) throw new Error("source: expected a <g clip-path> with the content");
  const clipId = group.getAttribute("clip-path").match(/#([^)]+)/)[1];
  const backdrop = group.firstElementChild;
  if (background === null) backdrop.remove();
  else if (background) backdrop.setAttribute("fill", background);
  if (radius) {
    const clipPath = doc.getElementById(clipId);
    clipPath.innerHTML = `<rect width="1024" height="1024" rx="${radius}"/>`;
  }
  if (!clip) group.removeAttribute("clip-path");
  const title = doc.createElementNS("http://www.w3.org/2000/svg", "title");
  title.textContent = "OctoSFA";
  svg.prepend(title);
  if (mono) {
    const children = [...group.children];
    const hole = children.filter((el) => el.tagName === "circle").at(-1);
    for (const el of children) {
      if (el.tagName === "mask") continue;
      if (el.hasAttribute("fill")) el.setAttribute("fill", el === hole ? "black" : "white");
      if (el.hasAttribute("stroke")) el.setAttribute("stroke", "white");
    }
  }
  document.body.replaceChildren(svg);
  let viewBox = [0, 0, 1024, 1024];
  if (box === "fit") {
    const b = group.getBBox();
    const side = Math.max(b.width, b.height) * (1 + 2 * padding);
    viewBox = [b.x + b.width / 2 - side / 2, b.y + b.height / 2 - side / 2, side, side];
  } else if (typeof box === "number") {
    // An adaptive layer is 108 dp, the launcher shows its middle 72 dp.
    const side = (1024 * 108) / 72 / box;
    viewBox = [512 - side / 2, 512 - side / 2, side, side];
  }
  svg.setAttribute("viewBox", viewBox.map((n) => +n.toFixed(3)).join(" "));
  svg.setAttribute("width", String(size ?? 1024));
  svg.setAttribute("height", String(size ?? 1024));
  return new XMLSerializer().serializeToString(svg);
}

const source = readFileSync(at(paths.source), "utf8");
const chromium = loadChromium();
// CHROMIUM_PATH: a Chromium of your own instead of Playwright's download.
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const page = await browser.newPage({ deviceScaleFactor: 1 });
const blank = "<!doctype html><style>body{margin:0}svg{display:block}</style><body></body>";
await page.setContent(blank);

/** Renders a variant to RGBA pixels at `size` × `size`. */
async function render(size, options) {
  await page.setViewportSize({ width: size, height: size });
  const pageBackground = options.mono ? "black" : "transparent";
  await page.evaluate((bg) => {
    document.body.style.background = bg;
  }, pageBackground);
  await page.evaluate(({ fn, args }) => new Function(`return (${fn})`)()(args), {
    fn: buildVariant.toString(),
    args: { source, size, ...options },
  });
  const image = decode(await page.screenshot({ omitBackground: !options.mono }));
  if (options.mono) {
    // White on black → white with that coverage as alpha (Android uses only the alpha).
    for (let i = 0; i < image.rgba.length; i += 4) {
      const coverage = image.rgba[i];
      image.rgba.fill(255, i, i + 3);
      image.rgba[i + 3] = coverage;
    }
  }
  return image;
}

async function svgVariant(options) {
  return page.evaluate(({ fn, args }) => new Function(`return (${fn})`)()(args), {
    fn: buildVariant.toString(),
    args: { source, ...options },
  });
}

async function png(path, size, options, { alpha = true } = {}) {
  write(path, encode(await render(size, options), { alpha }));
}

// The full square icon as designed; iOS adds its own rounded mask and wants no alpha channel.
const square = (background = COLORS.background) => ({ background, clip: true });
const tile = (background = COLORS.background) => ({ background, clip: true, radius: 230 });
const adaptive = { background: null, clip: false, box: ADAPTIVE_SCALE };
const mark = { background: null, clip: false, box: "fit", padding: 0.04 };

const rounded = await svgVariant({ ...tile(), size: 1024 });
for (const path of paths.roundedSvg) write(path, `${rounded}\n`);
// The staging admin: the same tile on the staging color, like the staging mobile build.
const roundedStaging = await svgVariant({ ...tile(COLORS.staging), size: 1024 });
write(paths.stagingFavicon, `${roundedStaging}\n`);

// Android: adaptive icon (API 26+, every supported phone), legacy fallback, splash before 12.
for (const [density, scale] of Object.entries(ANDROID_DENSITIES)) {
  const res = (flavor, dir, name) => `${paths.androidRes(flavor)}/${dir}-${density}/${name}.png`;
  await png(res("main", "mipmap", "ic_launcher"), 48 * scale, tile());
  await png(res("staging", "mipmap", "ic_launcher"), 48 * scale, tile(COLORS.staging));
  await png(res("main", "mipmap", "ic_launcher_foreground"), 108 * scale, adaptive);
  await png(res("main", "mipmap", "ic_launcher_monochrome"), 108 * scale, {
    ...adaptive,
    mono: true,
  });
  await png(res("main", "drawable", "launch_image"), 144 * scale, mark);
}
const colors = (background) => `<?xml version="1.0" encoding="utf-8"?>
<!-- Generated by scripts/brand/generate.mjs from assets/brand. Do not edit by hand. -->
<resources>
    <color name="ic_launcher_background">${background}</color>
    <color name="splash_background">${COLORS.background}</color>
</resources>
`;
write(`${paths.androidRes("main")}/values/brand_colors.xml`, colors(COLORS.background));
write(`${paths.androidRes("staging")}/values/brand_colors.xml`, colors(COLORS.staging));

// iOS: every size of Contents.json, opaque; the staging scheme uses its own set.
const contents = JSON.parse(readFileSync(at(`${paths.iosAppIcon("main")}/Contents.json`), "utf8"));
const iosSizes = new Map(
  contents.images.map((image) => [
    image.filename,
    Math.round(Number.parseFloat(image.size) * Number.parseInt(image.scale, 10)),
  ]),
);
for (const [filename, size] of iosSizes) {
  await png(`${paths.iosAppIcon("main")}/${filename}`, size, square(), { alpha: false });
  await png(`${paths.iosAppIcon("staging")}/${filename}`, size, square(COLORS.staging), {
    alpha: false,
  });
}
write(`${paths.iosAppIcon("staging")}/Contents.json`, JSON.stringify(contents, null, 2));
for (const scale of [1, 2, 3]) {
  const suffix = scale === 1 ? "" : `@${scale}x`;
  await png(`${paths.iosLaunchImage}/LaunchImage${suffix}.png`, IOS_LAUNCH_POINTS * scale, mark);
}

// Admin: home-screen icon for Safari (opaque, iOS rounds it).
await png(paths.appleTouchIcon, 180, square(), { alpha: false });
await png(paths.stagingAppleTouchIcon, 180, square(COLORS.staging), { alpha: false });

// Preview of the result for reviews (assets/brand/preview.png).
const dataUrl = (path) => `data:image/png;base64,${readFileSync(at(path)).toString("base64")}`;
const androidFg = dataUrl(`${paths.androidRes("main")}/mipmap-xxxhdpi/ic_launcher_foreground.png`);
const androidMono = dataUrl(
  `${paths.androidRes("main")}/mipmap-xxxhdpi/ic_launcher_monochrome.png`,
);
const iosIcon = dataUrl(`${paths.iosAppIcon("main")}/Icon-App-1024x1024@1x.png`);
const iosStaging = dataUrl(`${paths.iosAppIcon("staging")}/Icon-App-1024x1024@1x.png`);
const launch = dataUrl(`${paths.iosLaunchImage}/LaunchImage@3x.png`);
const svgUrl = (svg) => `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
const roundedUrl = svgUrl(rounded);
const stagingUrl = svgUrl(roundedStaging);
// The adaptive layers are 108 dp; launchers show the middle 72 dp through their mask.
const adaptiveIcon = (mask, background, layer = androidFg) => `
  <div class="icon" style="border-radius:${mask};background:${background}">
    <img class="layer" src="${layer}">
  </div>`;
// Themed icons (Android 13+) paint the monochrome layer's alpha in the wallpaper's colors.
const themedIcon = `
  <div class="icon" style="border-radius:50%;background:#d7e3ff">
    <div class="layer" style="background:#1f3a73;mask:url(${androidMono}) center/100%"></div>
  </div>`;
const cell = (label, body) => `<figure>${body}<figcaption>${label}</figcaption></figure>`;
await page.setViewportSize({ width: 1200, height: 600 });
await page.setContent(`<!doctype html><style>
  body { margin: 0; padding: 32px; background: #eef0f6; font: 15px system-ui, sans-serif; color: #111; }
  h2 { margin: 0 0 12px; font-size: 17px; }
  section { display: flex; gap: 28px; align-items: flex-end; margin-bottom: 28px; flex-wrap: wrap; }
  figure { margin: 0; display: grid; justify-items: center; gap: 8px; }
  figcaption { font-size: 13px; color: #444; }
  .icon { width: 120px; height: 120px; overflow: hidden; position: relative; }
  .layer { position: absolute; inset: -25%; width: 150%; height: 150%; }
  .phone { width: 150px; height: 290px; border-radius: 22px; display: grid; place-items: center; background: ${COLORS.background}; }
  .tab { display: flex; align-items: center; gap: 8px; padding: 8px 14px; background: #fff; border-radius: 10px 10px 0 0; }
</style><body>
  <h2>Mobile app icon</h2>
  <section>
    ${cell("iOS", `<img class="icon" style="border-radius:27px" src="${iosIcon}">`)}
    ${cell("iOS staging", `<img class="icon" style="border-radius:27px" src="${iosStaging}">`)}
    ${cell("Android, circle", adaptiveIcon("50%", COLORS.background))}
    ${cell("Android, squircle", adaptiveIcon("38%", COLORS.background))}
    ${cell("Android, rounded square", adaptiveIcon("18%", COLORS.background))}
    ${cell("Android staging", adaptiveIcon("50%", COLORS.staging))}
    ${cell("Android themed", themedIcon)}
  </section>
  <h2>Splash and web</h2>
  <section>
    ${cell("Launch screen", `<div class="phone"><img src="${launch}" width="${IOS_LAUNCH_POINTS * 0.9}"></div>`)}
    ${cell("Admin favicon", `<div class="tab"><img src="${roundedUrl}" width="16"><span>OctoSFA Admin</span></div>`)}
    ${cell("Admin favicon, staging", `<div class="tab"><img src="${stagingUrl}" width="16"><span>OctoSFA Admin</span></div>`)}
    ${cell("Admin header and login", `<div class="tab" style="border-radius:10px"><img src="${roundedUrl}" width="28"><b>OctoSFA Admin</b></div>`)}
    ${cell("README", `<img src="${roundedUrl}" width="96">`)}
  </section>
</body>`);
write(paths.preview, encode(decode(await page.screenshot({ fullPage: true })), { alpha: false }));

await browser.close();
