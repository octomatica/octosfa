import 'package:flutter/material.dart';

import '../../l10n/language.dart';
import '../tokens/tokens.dart';

/// The mark of an outlet with open tasks for the worker (В2, ADR-0058 p. 4): an icon and the count
/// in words, not by colour alone (RFC-4 principle 5).
class TaskBadge extends StatelessWidget {
  const TaskBadge({super.key, required this.count});

  final int count;

  @override
  Widget build(BuildContext context) {
    final c = SfaColors.of(context);
    return DecoratedBox(
      decoration: ShapeDecoration(
        color: c.accentContainer,
        shape: const StadiumBorder(),
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(
          horizontal: SfaSpacing.s,
          vertical: SfaSpacing.xs,
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(
              Icons.assignment_outlined,
              color: c.accent,
              size: SfaSize.iconSmall,
            ),
            const SizedBox(width: SfaSpacing.xs),
            Text(
              context.l10n.countTasks(count),
              style: TextStyle(
                color: c.accent,
                fontSize: SfaTypeScale.small,
                fontWeight: FontWeight.w600,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// How many of [expiresAt] (the ends of the due days of an outlet's open tasks) are after [now].
int openTaskCount(List<DateTime>? expiresAt, DateTime now) =>
    expiresAt?.where(now.isBefore).length ?? 0;
