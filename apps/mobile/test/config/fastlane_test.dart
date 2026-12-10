import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

/// fastlane delivers the staging app to TestFlight from the owner's Mac (ADR-0029) and to Firebase App
/// Distribution from the owner's machine; tool/release.sh runs both for a release (ADR-0095). CI never
/// runs either lane, so its files are checked against the Xcode and Gradle projects here.
void main() {
  final appfile = File('fastlane/Appfile').readAsStringSync();
  final fastfile = File('fastlane/Fastfile').readAsStringSync();
  final pbxproj = File('ios/Runner.xcodeproj/project.pbxproj')
      .readAsStringSync();

  test('fastlane delivers only the staging app of the project team', () {
    expect(appfile, contains('app_identifier("io.octomatica.sfa.staging")'));
    expect(fastfile, contains('STAGING_APP = "io.octomatica.sfa.staging"'));
    final team = RegExp(r'team_id\("(\w+)"\)').firstMatch(appfile)![1];
    expect(pbxproj, contains('"DEVELOPMENT_TEAM[sdk=iphoneos*]" = $team;'));
    expect(fastfile, isNot(contains('"io.octomatica.sfa"')));
  });

  test('the build goes through tool/staging.sh: flavor, config, Sentry', () {
    expect(fastfile, contains('"tool", "staging.sh"'));
    expect(fastfile, contains('required_env("SFA_SENTRY_DSN")'));
  });

  test('the export signs with the certificate of the App Store profile', () {
    // Several valid certificates share the name "iPhone Distribution: <team>"; by name the export
    // may pick one the profile does not include.
    expect(
      fastfile,
      contains(
        'profile_signing_certificate(lane_context[SharedValues::SIGH_PROFILE_PATH])',
      ),
    );
    expect(fastfile, contains('"signingCertificate" => certificate'));
  });

  test('tool/testflight.sh runs the staging lane through bundler', () {
    final script = File('tool/testflight.sh').readAsStringSync();
    expect(script, contains('exec bundle exec fastlane ios staging "\$@"'));
    expect(script, contains('read -rsp'));
  });

  test('version and build number come only from pubspec.yaml', () {
    expect(fastfile, isNot(contains('--build-number')));
    expect(fastfile, isNot(contains('--build-name')));
    expect(fastfile, isNot(contains('BUILD_NUMBER')));
    expect(fastfile, contains('pubspec_version'));
  });

  test('builds go to internal testers only', () {
    expect(fastfile, contains('distribute_external: false'));
  });

  test('tool/release.sh checks the version first, then runs both lanes, tag and release', () {
    final script = File('tool/release.sh').readAsStringSync();
    final check = script.indexOf('mobile-release.mjs check "\$tag"');
    final android = script.indexOf('bundle exec fastlane android staging');
    final ios = script.indexOf('bundle exec fastlane ios staging');
    final tag = script.indexOf('git push origin "\$tag"');
    final release = script.indexOf('gh release create "\$tag"');
    final admin = script.indexOf('mobile-release.mjs publish');
    for (final step in [check, android, ios, tag, release, admin]) {
      expect(step, greaterThan(0));
    }
    expect(
      check < android &&
          android < ios &&
          ios < tag &&
          tag < release &&
          release < admin,
      isTrue,
    );
    // Only from main, and secrets asked for without echo.
    expect(script, contains('git merge-base --is-ancestor HEAD origin/main'));
    expect(script, contains('read -rsp'));
    expect(script, isNot(contains('workflow')));
    expect(
      File('../../.github/workflows/mobile-release.yml').existsSync(),
      isFalse,
    );
    expect(
      File('fastlane/Pluginfile').readAsStringSync(),
      contains('gem "fastlane-plugin-firebase_app_distribution"'),
    );
    expect(File('Gemfile').readAsStringSync(), contains('eval_gemfile'));
  });

  test('Android: the lane refuses a build without the release key', () {
    final android = fastfile.substring(fastfile.indexOf('platform :android'));
    for (final name in [
      'SFA_SENTRY_DSN',
      'SFA_UPLOAD_KEYSTORE',
      'FIREBASE_APP_DISTRIBUTION_CREDENTIALS_PATH',
      'RELEASE_NOTES_FILE',
    ]) {
      expect(android, contains('required_env("$name")'), reason: name);
    }
    expect(
      android,
      contains(
        '%w[SFA_UPLOAD_KEYSTORE_PASSWORD SFA_UPLOAD_KEY_ALIAS SFA_UPLOAD_KEY_PASSWORD]',
      ),
    );
    // The same names Gradle reads to sign the release build.
    final gradle = File('android/app/build.gradle.kts').readAsStringSync();
    for (final name in [
      'SFA_UPLOAD_KEYSTORE',
      'SFA_UPLOAD_KEYSTORE_PASSWORD',
      'SFA_UPLOAD_KEY_ALIAS',
      'SFA_UPLOAD_KEY_PASSWORD',
    ]) {
      expect(gradle, contains('System.getenv("$name")'), reason: name);
    }
  });

  test('Android: the staging APK goes to App Distribution, its app from google-services.json', () {
    final android = fastfile.substring(fastfile.indexOf('platform :android'));
    expect(android, contains('firebase_android_app_id(STAGING_APP)'));
    expect(android, contains('"tool", "staging.sh"), "build", "apk"'));
    expect(android, contains('"app-staging-release.apk"'));
    expect(android, contains('android_artifact_type: "APK"'));
    expect(android, contains('service_credentials_file: credentials'));
    expect(fastfile, contains('"package_name") == package'));
  });

  test('signing keys, the App Store Connect key and fastlane output stay out of git', () {
    final ignored = File('.gitignore').readAsStringSync();
    for (final pattern in [
      '*.p8',
      '*.jks',
      '*.keystore',
      '/fastlane/report.xml',
      '/.bundle/',
    ]) {
      expect(ignored, contains(pattern), reason: pattern);
    }
  });
}
