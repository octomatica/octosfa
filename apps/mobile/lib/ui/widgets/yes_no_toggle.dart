import 'package:flutter/material.dart';

import '../../l10n/language.dart';
import '../tokens/tokens.dart';
import 'test_id.dart';

/// Answer to a `boolean` question: two large segments «Yes» / «No», nothing selected until the
/// worker picks one (RFC-4 «Поля по типам вопросов»). The picked one is dark with a check mark, the
/// other a muted segment (ADR-0112).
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
    final c = SfaColors.of(context);
    final selected = value == option;
    final key = Key(option ? 'answer.yes' : 'answer.no');
    final child = Row(
      mainAxisAlignment: MainAxisAlignment.center,
      mainAxisSize: MainAxisSize.min,
      children: [
        if (selected) ...[
          const Icon(SfaIcons.check, size: SfaSize.icon),
          const SizedBox(width: SfaSpacing.xs),
        ],
        Text(label),
      ],
    );
    final segment = Semantics(
      selected: selected,
      inMutuallyExclusiveGroup: true,
      child: FilledButton(
        key: key,
        style: FilledButton.styleFrom(
          backgroundColor: selected ? c.inverse : c.surfaceMuted,
          foregroundColor: selected ? c.onInverse : c.textPrimary,
        ),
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
