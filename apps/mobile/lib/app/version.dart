/// Version of OctoSFA as the API sees it: `version+build` of `pubspec.yaml` (ADR-0145 p. 8). Goes in
/// `X-App-Version` of every request and in the device registration, and is compared with the
/// minimum version of the server (ADR-0044).
///
/// A constant, not `package_info`: inside the field1.pro app the platform gives the version of that
/// app. A release changes it together with `version:` of `pubspec.yaml`
/// (`test/app/version_test.dart`).
const sfaVersion = '1.7.0+20';
