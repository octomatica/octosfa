# embed_host — OctoSFA as a package in a host app

A minimal host that depends on `sfa` by path, as field1.pro depends on it by git
([ADR-0145](../../../../docs/adr/0145-legacy-embed.md) p. 1, 7). Its test checks that the Lucide
icons and the assets of OctoSFA resolve under `packages/sfa/` when the host builds with
`SFA_EMBEDDED=true`, and that the notifications take the host's icon; the app's own build is checked by `test/app/package_resources_test.dart`.

The host has no `pubspec.lock` of its own (it is in `.gitignore`): CI and the commands below copy
the app's `apps/mobile/pubspec.lock` before `pub get`, so the host resolves the same versions as the
app and a new release on pub.dev does not break this check. field1.pro resolves its own versions.

`startSfa` checks the build: `SfaMode.embedded` without `--dart-define=SFA_EMBEDDED=true`, or
`SfaMode.standalone` with it, throws `StateError` at start; so does `SfaMode.embedded` without
`--dart-define=SFA_NOTIFICATION_ICON=@drawable/<name>`, the host's Android small icon of OctoSFA's
notifications (OctoSFA's own `@mipmap/ic_launcher_monochrome` is not in the host's APK).

```sh
cd apps/mobile/packages/embed_host
cp ../../pubspec.lock pubspec.lock
fvm flutter pub get
fvm flutter analyze
fvm flutter test --dart-define=SFA_EMBEDDED=true --dart-define=SFA_NOTIFICATION_ICON=@drawable/ic_stat_host
```
