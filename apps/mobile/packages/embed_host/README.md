# embed_host — OctoSFA as a package in a host app

A minimal host that depends on `sfa` by path, as field1.pro depends on it by git
([ADR-0145](../../../../docs/adr/0145-legacy-embed.md) p. 1, 7). Its test checks that the Lucide
icons and the assets of OctoSFA resolve under `packages/sfa/` when the host builds with
`SFA_EMBEDDED=true`; the app's own build is checked by `test/app/package_resources_test.dart`.

```sh
cd apps/mobile/packages/embed_host
fvm flutter pub get
fvm flutter analyze
fvm flutter test --dart-define=SFA_EMBEDDED=true
```
