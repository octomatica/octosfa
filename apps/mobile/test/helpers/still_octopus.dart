import 'package:flutter_test/flutter_test.dart';

/// Turns «reduce motion» on for the test: the octopus of the sign-in screen runs a ticker for as long
/// as the screen is open, and `pumpAndSettle` would never return. Call from `setUp`.
void stillOctopus() {
  final binding = TestWidgetsFlutterBinding.ensureInitialized();
  binding.platformDispatcher.accessibilityFeaturesTestValue =
      const FakeAccessibilityFeatures(disableAnimations: true);
  addTearDown(binding.platformDispatcher.clearAccessibilityFeaturesTestValue);
}
