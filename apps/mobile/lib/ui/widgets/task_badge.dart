import 'package:flutter/material.dart';

import '../tokens/tokens.dart';

/// The mark of an outlet with open tasks for the worker (В2, ADR-0058 p. 4): an icon and the count
/// in words, not by colour alone (RFC-4 principle 5).
class TaskBadge extends StatelessWidget {
  const TaskBadge({super.key, required this.count});

  final int count;

  @override
  Widget build(BuildContext context) {
    final c = SfaColors.of(context);
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(
          Icons.assignment_outlined,
          color: c.accent,
          size: SfaSize.iconSmall,
        ),
        const SizedBox(width: SfaSpacing.xs),
        Text(
          count == 1 ? '1 task' : '$count tasks',
          style: TextStyle(color: c.accent),
        ),
      ],
    );
  }
}

/// How many of [expiresAt] (the ends of the due days of an outlet's open tasks) are after [now].
int openTaskCount(List<DateTime>? expiresAt, DateTime now) =>
    expiresAt?.where(now.isBefore).length ?? 0;
