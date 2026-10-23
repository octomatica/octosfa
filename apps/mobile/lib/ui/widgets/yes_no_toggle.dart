import 'package:flutter/material.dart';

import '../../l10n/language.dart';
import '../tokens/tokens.dart';
import 'test_id.dart';

/// Answer to a `boolean` question: two large segments «Yes» / «No», nothing selected until the
/// worker picks one (RFC-4 «Поля по типам вопросов»).
class YesNoToggle extends StatelessWidget {
  const YesNoToggle({super.key, required this.value, required this.onChanged});

  final bool? value;
  final ValueChanged<bool> onChanged;

  @override
  Widget build(BuildContext context) => Row(
    children: [
      Expanded(child: _segment(context, true, context.l10n.yes)),
      const SizedBox(width: SfaSpacing.s),
      Expanded(child: _segment(context, false, context.l10n.no)),
    ],
  );

  Widget _segment(BuildContext context, bool option, String label) {
    final selected = value == option;
    final key = Key(option ? 'answer.yes' : 'answer.no');
    final child = Row(
      mainAxisAlignment: MainAxisAlignment.center,
      mainAxisSize: MainAxisSize.min,
      children: [
        if (selected) ...[
          const Icon(Icons.check, size: SfaSize.icon),
          const SizedBox(width: SfaSpacing.xs),
        ],
        Text(label),
      ],
    );
    final segment = Semantics(
      selected: selected,
      inMutuallyExclusiveGroup: true,
      child: selected
          ? FilledButton(
              key: key,
              onPressed: () => onChanged(option),
              child: child,
            )
          : OutlinedButton(
              key: key,
              onPressed: () => onChanged(option),
              child: child,
            ),
    );
    // Not unique on a screen of several questions: a flow picks it inside `question.<key>`.
    return option
        ? TestId('answer.yes', child: segment)
        : TestId('answer.no', child: segment);
  }
}
