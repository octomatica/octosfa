import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

/// fastlane delivers the staging app to TestFlight from the owner's Mac (ADR-0029); CI does not
/// run it (ADR-0013), so its files are checked against the Xcode project here.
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
    expect(fastfile, contains('required_env("SENTRY_DSN")'));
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

  test('the App Store Connect key and fastlane output stay out of git', () {
    final ignored = File('.gitignore').readAsStringSync();
    for (final pattern in ['*.p8', '/fastlane/report.xml', '/.bundle/']) {
      expect(ignored, contains(pattern), reason: pattern);
    }
  });
}
