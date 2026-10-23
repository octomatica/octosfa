import 'package:flutter/material.dart';
import 'package:sfa_config/sfa_config.dart' show BlockProgress;

import '../../l10n/language.dart';
import '../tokens/tokens.dart';

/// A block in the visit overview: its title, «X of Y required» (from `visitProgress` of
/// sfa_config) and a mark when the finish check found gaps in it (RFC-4 «Обзор визита»).
class BlockHeader extends StatelessWidget {
  const BlockHeader({
    super.key,
    required this.title,
    required this.progress,
    required this.hasGaps,
    required this.onTap,
  });

  final String title;

  final BlockProgress progress;

  /// The finish check found unanswered questions here.
  final bool hasGaps;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = SfaColors.of(context);
    final p = this.progress;
    final complete = p.complete;
    final l10n = context.l10n;
    final progress = !p.needed
        ? l10n.blockOptional
        : p.total == 0
        ? l10n.blockNoRequired
        : l10n.blockProgress(p.done, p.total);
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
                      l10n.blockHasGaps(progress),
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
                semanticLabel: l10n.planDone,
              )
            : const Icon(Icons.chevron_right),
      ),
    );
  }
}
