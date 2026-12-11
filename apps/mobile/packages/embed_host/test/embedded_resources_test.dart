import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/mode.dart' show buildMode;
import 'package:sfa/app/package_resources.dart';
import 'package:sfa/app/start.dart' show checkSfaBuild;
import 'package:sfa/sfa.dart';

// The same checks as the app's own build (apps/mobile/test/app/package_resources_test.dart).
import '../../../test/helpers/package_resources.dart';

/// OctoSFA inside a host app (ADR-0145 p. 7): fonts and assets of `sfa` resolve under
/// `packages/sfa/`, the notifications take the host's icon. Run with
/// `fvm flutter test --dart-define=SFA_EMBEDDED=true --dart-define=SFA_NOTIFICATION_ICON=@drawable/ic_stat_host`.
void main() {
  test('the host builds OctoSFA with SFA_EMBEDDED=true', () {
    expect(
      sfaEmbedded,
      isTrue,
      reason: 'run with --dart-define=SFA_EMBEDDED=true',
    );
    expect(sfaPackage, 'sfa');
    expect(lucideFamily, 'packages/sfa/Lucide');
  });

  test('the host names its own notification icon: OctoSFA\'s mipmap is not '
      'in its APK', () {
    expect(
      sfaNotificationIconSet,
      isTrue,
      reason:
          'run with --dart-define=SFA_NOTIFICATION_ICON=@drawable/ic_stat_host',
    );
    expect(sfaNotificationIcon, '@drawable/ic_stat_host');
    expect(
      () => checkSfaBuild(SfaMode.embedded),
      returnsNormally,
      reason: 'the build constants of the host pass the check of startSfa',
    );
  });

  test('the build of the host does not start OctoSFA standalone', () {
    expect(
      () => startSfa(),
      throwsA(
        isA<StateError>().having(
          (e) => e.message,
          'message',
          contains('--dart-define=SFA_EMBEDDED=true'),
        ),
      ),
    );
  });

  test(
    'ADR-0145 p. 9: a background task of the host build opens <support>/sfa, '
    'where startSfa keeps the data',
    () {
      expect(buildMode, SfaMode.embedded);
      expect(buildMode.dataRoot(Directory('/support')).path, '/support/sfa');
    },
  );

  packageResourceTests();
}
