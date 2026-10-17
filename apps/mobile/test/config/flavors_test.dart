import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/config/app_config.dart';

/// The iOS variant of the staging build is checked only by a build on a Mac (ADR-0013), so the
/// project files are checked here: Flutter matches `--flavor` to the Android product flavor and to
/// the Xcode scheme of the same name, and the scheme to the `<mode>-<flavor>` configurations.
void main() {
  const schemes = 'ios/Runner.xcodeproj/xcshareddata/xcschemes';
  final gradle = File('android/app/build.gradle.kts').readAsStringSync();
  final pbxproj = File('ios/Runner.xcodeproj/project.pbxproj')
      .readAsStringSync();

  test('the default flavor is the normal app on both platforms', () {
    expect(
      File('pubspec.yaml').readAsStringSync(),
      contains('default-flavor: production'),
    );
    expect(gradle, contains('create("production")'));
    expect(File('$schemes/production.xcscheme').existsSync(), isTrue);
    expect(gradle, contains('applicationId = "io.octomatica.sfa"'));
  });

  test('Android: the staging flavor is io.octomatica.sfa.staging', () {
    expect(gradle, contains('create("${AppConfig.stagingFlavor}")'));
    expect(gradle, contains('applicationIdSuffix = ".staging"'));
    expect(
      gradle,
      contains('manifestPlaceholders["appLabel"] = "SFA Staging"'),
    );
  });

  test('iOS: the staging scheme builds io.octomatica.sfa.staging', () {
    final scheme = File('$schemes/${AppConfig.stagingFlavor}.xcscheme')
        .readAsStringSync();
    final used = RegExp(r'buildConfiguration = "([^"]+)"')
        .allMatches(scheme)
        .map((m) => m[1])
        .toSet();
    expect(used, {'Debug-staging', 'Release-staging', 'Profile-staging'});

    for (final configuration in used) {
      // Every list (project, Runner, RunnerTests) has the configuration.
      expect(
        '/* $configuration */,'.allMatches(pbxproj).length,
        3,
        reason: configuration,
      );
    }
    expect(
      'PRODUCT_BUNDLE_IDENTIFIER = io.octomatica.sfa.staging;'
          .allMatches(pbxproj)
          .length,
      3,
    );
    expect('APP_DISPLAY_NAME = "SFA Staging";'.allMatches(pbxproj).length, 3);
    expect(
      File('ios/Runner/Info.plist').readAsStringSync(),
      contains('<string>\$(APP_DISPLAY_NAME)</string>'),
    );
  });
}
