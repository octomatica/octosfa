// What scripts/brand/generate.mjs writes, shared with its test.

/** Background of the source icon, the staging build's background, and the splash screens. */
export const COLORS = { background: "#09103E", staging: "#C2410C" };

/** Android adaptive layer: the icon canvas at this share of the 72 dp the launcher shows, so the
 * pin stays inside the 66 dp safe circle (round masks crop everything outside it). */
export const ADAPTIVE_SCALE = 0.89;

export const ANDROID_DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };

/** Side of the iOS launch image, in points. */
export const IOS_LAUNCH_POINTS = 160;

const mobile = "apps/mobile";

export const paths = {
  source: "assets/brand/octosfa.svg",
  preview: "assets/brand/preview.png",
  /** Rounded tile: README, docs, the admin's favicon and logo (the admin image has only apps/admin). */
  roundedSvg: [
    "assets/brand/octosfa-rounded.svg",
    "apps/admin/public/favicon.svg",
    "apps/admin/src/assets/octosfa-logo.svg",
  ],
  appleTouchIcon: "apps/admin/public/apple-touch-icon.png",
  /** The admin's favicon and touch icon of the staging build (apps/admin/env-icons.ts picks them). */
  stagingFavicon: "apps/admin/public/favicon-staging.svg",
  stagingAppleTouchIcon: "apps/admin/public/apple-touch-icon-staging.png",
  androidRes: (flavor) => `${mobile}/android/app/src/${flavor}/res`,
  iosAppIcon: (flavor) =>
    `${mobile}/ios/Runner/Assets.xcassets/${flavor === "staging" ? "AppIcon-Staging" : "AppIcon"}.appiconset`,
  iosLaunchImage: `${mobile}/ios/Runner/Assets.xcassets/LaunchImage.imageset`,
};
