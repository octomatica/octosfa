// The product icon (assets/brand/README.md): the PNG codec of the generator and the committed
// output of scripts/brand/generate.mjs, which no CI job regenerates.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { decode, encode, readHeader } from "./png.mjs";
import { ANDROID_DENSITIES, COLORS, IOS_LAUNCH_POINTS, paths } from "./targets.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const read = (path) => readFileSync(join(root, path));
const header = (path) => readHeader(read(path));

test("png: RGBA survives a round trip, RGB drops only the alpha channel", () => {
  const rgba = Buffer.from(Array.from({ length: 3 * 2 * 4 }, (_, i) => (i * 37) % 256));
  const image = { width: 3, height: 2, rgba };
  assert.deepEqual(decode(encode(image)), image);

  const rgb = decode(encode(image, { alpha: false }));
  assert.equal(readHeader(encode(image, { alpha: false })).hasAlpha, false);
  for (let i = 0; i < 6; i++) {
    assert.deepEqual(
      [...rgb.rgba.subarray(i * 4, i * 4 + 3)],
      [...rgba.subarray(i * 4, i * 4 + 3)],
    );
    assert.equal(rgb.rgba[i * 4 + 3], 255);
  }
  assert.throws(() => decode(Buffer.from("not a png")), /not a PNG/);
});

test("iOS: every icon of Contents.json in both sets, at its size, without alpha", () => {
  const main = JSON.parse(read(`${paths.iosAppIcon("main")}/Contents.json`));
  const staging = JSON.parse(read(`${paths.iosAppIcon("staging")}/Contents.json`));
  assert.deepEqual(staging, main);
  for (const flavor of ["main", "staging"]) {
    for (const image of main.images) {
      const size = Math.round(Number.parseFloat(image.size) * Number.parseInt(image.scale, 10));
      const png = header(`${paths.iosAppIcon(flavor)}/${image.filename}`);
      assert.deepEqual([png.width, png.height, png.hasAlpha], [size, size, false], image.filename);
    }
  }
});

test("iOS: launch screen on the brand background with the generated mark", () => {
  const storyboard = read("apps/mobile/ios/Runner/Base.lproj/LaunchScreen.storyboard").toString();
  const color = storyboard.match(
    /key="backgroundColor" red="([\d.]+)" green="([\d.]+)" blue="([\d.]+)"/,
  );
  [1, 3, 5].forEach((at, i) => {
    const channel = Number.parseInt(COLORS.background.slice(at, at + 2), 16) / 255;
    assert.ok(Math.abs(Number(color[i + 1]) - channel) < 1e-6, `channel ${i}`);
  });
  assert.match(
    storyboard,
    new RegExp(`name="LaunchImage" width="${IOS_LAUNCH_POINTS}" height="${IOS_LAUNCH_POINTS}"`),
  );
  for (const [scale, suffix] of [
    [1, ""],
    [2, "@2x"],
    [3, "@3x"],
  ]) {
    assert.equal(
      header(`${paths.iosLaunchImage}/LaunchImage${suffix}.png`).width,
      IOS_LAUNCH_POINTS * scale,
    );
  }
});

test("Android: adaptive layers, legacy icons and splash image at every density", () => {
  for (const [density, scale] of Object.entries(ANDROID_DENSITIES)) {
    const res = (flavor, dir, name) => `${paths.androidRes(flavor)}/${dir}-${density}/${name}.png`;
    const sizes = [
      [res("main", "mipmap", "ic_launcher"), 48],
      [res("staging", "mipmap", "ic_launcher"), 48],
      [res("main", "mipmap", "ic_launcher_foreground"), 108],
      [res("main", "mipmap", "ic_launcher_monochrome"), 108],
      [res("main", "drawable", "launch_image"), 144],
    ];
    for (const [path, dp] of sizes) {
      const png = header(path);
      assert.deepEqual([png.width, png.height, png.hasAlpha], [dp * scale, dp * scale, true], path);
    }
  }
  const adaptive = read(`${paths.androidRes("main")}/mipmap-anydpi-v26/ic_launcher.xml`).toString();
  for (const layer of ["ic_launcher_foreground", "ic_launcher_monochrome"]) {
    assert.match(adaptive, new RegExp(`@mipmap/${layer}"`));
  }
  const colors = (flavor) => read(`${paths.androidRes(flavor)}/values/brand_colors.xml`).toString();
  assert.match(colors("main"), new RegExp(`"ic_launcher_background">${COLORS.background}<`));
  assert.match(colors("staging"), new RegExp(`"ic_launcher_background">${COLORS.staging}<`));
});

test("web: one rounded SVG for README, favicon and the admin logo; staging favicon; opaque touch icons", () => {
  const [first, ...copies] = paths.roundedSvg.map((path) => read(path).toString());
  assert.match(first, /<title>OctoSFA<\/title>/);
  for (const copy of copies) assert.equal(copy, first);
  const touch = header(paths.appleTouchIcon);
  assert.deepEqual([touch.width, touch.hasAlpha], [180, false]);
  const staging = read(paths.stagingFavicon).toString();
  assert.match(staging, /<title>OctoSFA<\/title>/);
  assert.ok(staging.includes(COLORS.staging), "staging favicon is on the staging color");
  const stagingTouch = header(paths.stagingAppleTouchIcon);
  assert.deepEqual([stagingTouch.width, stagingTouch.hasAlpha], [180, false]);
  assert.ok(existsSync(join(root, paths.preview)));
});
