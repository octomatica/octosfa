import 'package:flutter/material.dart';

import '../tokens/tokens.dart';

/// A status line: icon and text in the status colour, never colour alone (RFC-4 principle 5).
class StatusMessage extends StatelessWidget {
  const StatusMessage({super.key, required this.status, required this.text});

  final SfaStatus status;
  final String text;

  @override
  Widget build(BuildContext context) {
    final color = status.color(SfaColors.of(context));
    return Semantics(
      liveRegion: true,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(status.icon, color: color, size: SfaSize.icon),
          const SizedBox(width: SfaSpacing.s),
          Expanded(
            child: Text(
              text,
              style: Theme.of(context).textTheme.bodyLarge
                  ?.copyWith(color: color),
            ),
          ),
        ],
      ),
    );
  }
}
