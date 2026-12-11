import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/package_resources.dart';
import 'package:sfa/sfa.dart';

// The same checks as the app's own build (apps/mobile/test/app/package_resources_test.dart).
import '../../../test/helpers/package_resources.dart';

/// OctoSFA inside a host app (ADR-0145 p. 7): fonts and assets of `sfa` resolve under
/// `packages/sfa/`. Run with `fvm flutter test --dart-define=SFA_EMBEDDED=true`.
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

  packageResourceTests();
}
