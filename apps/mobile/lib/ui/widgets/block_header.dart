import 'package:flutter/material.dart';

import '../tokens/tokens.dart';

/// A block in the visit overview: its title, «X of Y required» and a mark when the finish check
/// found gaps in it (RFC-4 «Обзор визита»).
class BlockHeader extends StatelessWidget {
  const BlockHeader({
    super.key,
    required this.title,
    required this.done,
    required this.required,
    required this.hasGaps,
    required this.onTap,
  });

  final String title;

  /// Required questions answered, of [required].
  final int done;
  final int required;

  /// The finish check found unanswered questions here.
  final bool hasGaps;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = SfaColors.of(context);
    final complete = required > 0 && done >= required;
    final progress = required == 0
        ? 'No required questions'
        : '$done of $required required';
    return Card(
      child: ListTile(
        minTileHeight: SfaSize.listRow,
        onTap: onTap,
        title: Text(title, style: Theme.of(context).textTheme.titleMedium),
        subtitle: hasGaps
            ? Row(
                children: [
                  Icon(
                    SfaStatus.warning.icon,
                    color: c.warning,
                    size: SfaSize.iconSmall,
                  ),
                  const SizedBox(width: SfaSpacing.xs),
                  Flexible(
                    child: Text(
                      '$progress · has gaps',
                      style: TextStyle(color: c.warning),
                    ),
                  ),
                ],
              )
            : Text(progress),
        trailing: complete
            ? Icon(
                SfaStatus.success.icon,
                color: c.success,
                semanticLabel: 'Done',
              )
            : const Icon(Icons.chevron_right),
      ),
    );
  }
}
