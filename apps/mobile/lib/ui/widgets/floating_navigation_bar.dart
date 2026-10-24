import 'package:flutter/material.dart';

import '../tokens/tokens.dart';

/// The bottom navigation of the main screen (ADR-0112): a dark pill floating above the content,
/// [SfaSpacing.l] from the edges, the selected tab in a light pill. Every tab keeps its label:
/// field staff should not guess an icon.
class FloatingNavigationBar extends StatelessWidget {
  const FloatingNavigationBar({
    super.key,
    required this.selectedIndex,
    required this.onDestinationSelected,
    required this.destinations,
  });

  final int selectedIndex;
  final ValueChanged<int> onDestinationSelected;
  final List<Widget> destinations;

  @override
  Widget build(BuildContext context) => SafeArea(
    top: false,
    minimum: const EdgeInsets.only(bottom: SfaSpacing.s),
    child: Padding(
      padding: const EdgeInsets.fromLTRB(
        SfaSpacing.l,
        SfaSpacing.xs,
        SfaSpacing.l,
        0,
      ),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(SfaRadius.pill),
        // The safe area is already outside the pill.
        child: MediaQuery.removePadding(
          context: context,
          removeBottom: true,
          child: NavigationBar(
            selectedIndex: selectedIndex,
            onDestinationSelected: onDestinationSelected,
            destinations: destinations,
          ),
        ),
      ),
    ),
  );
}
