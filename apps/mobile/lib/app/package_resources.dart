/// Fonts and assets of OctoSFA in both builds (ADR-0145 p. 7).
///
/// Flutter registers the fonts and assets of the root package under their own names (`Lucide`,
/// `assets/fonts/...`) and those of a dependency under `packages/<name>/...`. OctoSFA is the root
/// package in its own build and the dependency `sfa` in a host app (field1.pro), so the prefix is
/// chosen when the app is built: the host builds with `--dart-define=SFA_EMBEDDED=true`.
/// A constant, not a parameter of `startSfa`: the icons are `const` (icon tree shaking).
library;

/// Whether OctoSFA is built into a host app as the package `sfa`.
const sfaEmbedded = bool.fromEnvironment('SFA_EMBEDDED');

/// The package that registers the fonts of OctoSFA: `fontPackage` of the Lucide icons
/// (`tool/lucide.sh`), `package` of a text style. Null in the standalone build.
const String? sfaPackage = sfaEmbedded ? 'sfa' : null;

/// The key of the asset [path] (as listed in `pubspec.yaml`) in the bundle of this build.
String sfaAsset(String path) => sfaEmbedded ? 'packages/sfa/$path' : path;

/// The Android small icon of OctoSFA's local notifications in its own app: the monochrome layer of
/// the app icon (`pnpm brand`), as the manifest's default icon of push.
const standaloneNotificationIcon = '@mipmap/ic_launcher_monochrome';

/// Whether the build names the Android small icon of the notifications: a host app must, its APK
/// has no [standaloneNotificationIcon] (`startSfa` checks it, ADR-0145 p. 7).
const sfaNotificationIconSet = bool.hasEnvironment('SFA_NOTIFICATION_ICON');

/// The Android small icon of OctoSFA's local notifications: a resource of the app being built,
/// `@mipmap/<name>` or `@drawable/<name>`. A host passes its own with
/// `--dart-define=SFA_NOTIFICATION_ICON=@drawable/<name>`. A constant, not a parameter of
/// `startSfa`: the background isolate (WorkManager, BGTask) starts without the host's code and
/// shows the end-of-day reminder too.
const sfaNotificationIcon = String.fromEnvironment(
  'SFA_NOTIFICATION_ICON',
  defaultValue: standaloneNotificationIcon,
);

/// Assets of OctoSFA loaded in code. A bare `'assets/...'` elsewhere in `lib/` does not resolve in
/// the host (`test/app/package_resources_test.dart`).
abstract final class SfaAssets {
  /// Noto Sans of the order PDF (ADR-0141).
  static final notoSansRegular = sfaAsset('assets/fonts/NotoSans-Regular.ttf');
  static final notoSansBold = sfaAsset('assets/fonts/NotoSans-Bold.ttf');

  /// Every asset above, for the test that they are in `pubspec.yaml` and in the bundle.
  static List<String> get all => [notoSansRegular, notoSansBold];
}
