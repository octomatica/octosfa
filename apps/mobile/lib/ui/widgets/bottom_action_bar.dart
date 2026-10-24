import 'package:flutter/material.dart';

import '../tokens/tokens.dart';

/// The main action of a screen at the bottom, under the thumb (RFC-4 principle 3): 72 dp plus the
/// safe area, on a sheet with rounded top corners (ADR-0112).
class BottomActionBar extends StatelessWidget {
  const BottomActionBar({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final c = SfaColors.of(context);
    return DecoratedBox(
      decoration: BoxDecoration(
        color: c.surface,
        borderRadius: const BorderRadius.vertical(
          top: Radius.circular(SfaRadius.sheet),
        ),
        boxShadow: [
          BoxShadow(
            color: c.shadow,
            blurRadius: SfaSpacing.l,
            offset: const Offset(0, -SfaSpacing.xs),
          ),
        ],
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
