import 'package:flutter/widgets.dart';

/// Names [child] for the Maestro flows of `maestro/` (ADR-0071): a semantics node of its own with
/// [id] as its identifier, a `resource-id` on Android and an `accessibilityIdentifier` on iOS,
/// which a flow selects with `id:`. Maestro sees the app from outside, through the accessibility
/// tree, and Flutter keys never reach it.
///
/// [id] repeats the [Key] of the child that `integration_test/` and the widget tests use, so one
/// name means one element everywhere; `test/maestro_ids_test.dart` checks that every id a flow
/// selects is named here. The node is a container: a non-container annotation would land on the
/// enclosing node, not on [child].
class TestId extends StatelessWidget {
  const TestId(this.id, {super.key, required this.child});

  final String id;
  final Widget child;

  @override
  Widget build(BuildContext context) =>
      Semantics(container: true, identifier: id, child: child);
}
