import 'package:flutter/material.dart';

import '../tokens/tokens.dart';

/// The main action of a screen at the bottom, under the thumb (RFC-4 principle 3): 72 dp plus the
/// safe area.
class BottomActionBar extends StatelessWidget {
  const BottomActionBar({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final c = SfaColors.of(context);
    return DecoratedBox(
      decoration: BoxDecoration(
        color: c.surface,
        border: Border(top: BorderSide(color: c.border)),
      ),
      child: SafeArea(
        top: false,
        child: SizedBox(
          height: SfaSize.bottomBar,
          child: Padding(
            padding: const EdgeInsets.symmetric(
              horizontal: SfaSpacing.l,
              vertical: SfaSpacing.m,
            ),
            child: SizedBox.expand(child: child),
          ),
        ),
      ),
    );
  }
}
