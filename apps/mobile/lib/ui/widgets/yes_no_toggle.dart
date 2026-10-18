import 'package:flutter/material.dart';

import '../tokens/tokens.dart';

/// Answer to a `boolean` question: two large segments «Yes» / «No», nothing selected until the
/// worker picks one (RFC-4 «Поля по типам вопросов»).
class YesNoToggle extends StatelessWidget {
  const YesNoToggle({super.key, required this.value, required this.onChanged});

  final bool? value;
  final ValueChanged<bool> onChanged;

  @override
  Widget build(BuildContext context) => Row(
    children: [
      Expanded(child: _segment(context, true, 'Yes')),
      const SizedBox(width: SfaSpacing.s),
      Expanded(child: _segment(context, false, 'No')),
    ],
  );

  Widget _segment(BuildContext context, bool option, String label) {
    final selected = value == option;
    final key = Key('answer.${option ? 'yes' : 'no'}');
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
    return Semantics(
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
  }
}
