import 'package:flutter/material.dart';

import '../../l10n/language.dart';
import '../tokens/tokens.dart';
import 'keyboard_scope.dart';

/// One option of a choice: its stable key and its label.
typedef ChoiceOption = ({String key, String label});

/// Up to this many options are chips in a row; more go to a bottom sheet with search (RFC-4).
const maxChips = 5;

/// Answer to a `select` or `multiselect` question (RFC-4 «Поля по типам вопросов»): chips for up
/// to [maxChips] options, else a field that opens a list with search in a bottom sheet.
/// [multiple] picks any number and shows how many are picked. Picking the only chosen option of a
/// `select` again clears it.
class ChoiceChips extends StatelessWidget {
  const ChoiceChips({
    super.key,
    required this.options,
    required this.selected,
    required this.onChanged,
    this.multiple = false,
  });

  final List<ChoiceOption> options;

  /// Keys of the picked options, in the order of [options].
  final List<String> selected;
  final ValueChanged<List<String>> onChanged;
  final bool multiple;

  List<String> _toggle(List<String> current, String key) {
    final picked = current.contains(key);
    if (!multiple) return picked ? const [] : [key];
    return [
      for (final o in options)
        if (o.key == key ? !picked : current.contains(o.key)) o.key,
    ];
  }

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final count = multiple
        ? Padding(
            padding: const EdgeInsets.only(top: SfaSpacing.s),
            child: Text(
              context.l10n.choiceSelected(selected.length),
              key: const Key('choice.count'),
              style: text.bodyMedium,
            ),
          )
        : null;
    if (options.length <= maxChips) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            spacing: SfaSpacing.s,
            runSpacing: SfaSpacing.s,
            children: [
              for (final o in options)
                FilterChip(
                  key: Key('choice.${o.key}'),
                  label: Text(o.label),
                  selected: selected.contains(o.key),
                  showCheckmark: true,
                  materialTapTargetSize: MaterialTapTargetSize.padded,
                  onSelected: (_) => onChanged(_toggle(selected, o.key)),
                ),
            ],
          ),
          ?count,
        ],
      );
    }
    final labels = [
      for (final o in options)
        if (selected.contains(o.key)) o.label,
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        OutlinedButton(
          key: const Key('choice.open'),
          style: OutlinedButton.styleFrom(
            minimumSize: const Size.fromHeight(SfaSize.listRow),
            alignment: Alignment.centerLeft,
          ),
          onPressed: () => _openSheet(context),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  labels.isEmpty
                      ? context.l10n.choiceChoose
                      : labels.join(', '),
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              const Icon(SfaIcons.expand),
            ],
          ),
        ),
        ?count,
      ],
    );
  }

  Future<void> _openSheet(BuildContext context) async {
    final picked = await showModalBottomSheet<List<String>>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _ChoiceSheet(
        options: options,
        selected: selected,
        multiple: multiple,
        toggle: _toggle,
      ),
    );
    if (picked != null) onChanged(picked);
  }
}

/// The list of a choice with more than [maxChips] options: search by label, a tap picks; a
/// multiple choice is confirmed with «Done».
class _ChoiceSheet extends StatefulWidget {
  const _ChoiceSheet({
    required this.options,
    required this.selected,
    required this.multiple,
    required this.toggle,
  });

  final List<ChoiceOption> options;
  final List<String> selected;
  final bool multiple;
  final List<String> Function(List<String> current, String key) toggle;

  @override
  State<_ChoiceSheet> createState() => _ChoiceSheetState();
}

class _ChoiceSheetState extends State<_ChoiceSheet> {
  late List<String> _selected = widget.selected;
  var _query = '';

  @override
  Widget build(BuildContext context) {
    final query = _query.trim().toLowerCase();
    final shown = [
      for (final o in widget.options)
        if (query.isEmpty || o.label.toLowerCase().contains(query)) o,
    ];
    return SafeArea(
      child: Padding(
        padding: EdgeInsets.only(
          bottom: MediaQuery.viewInsetsOf(context).bottom,
        ),
        child: ConstrainedBox(
          constraints: BoxConstraints(
            maxHeight: MediaQuery.sizeOf(context).height * 0.8,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: SfaSpacing.l),
                child: TextField(
                  key: const Key('choice.search'),
                  onTapOutside: dismissKeyboardOnTapOutside,
                  decoration: InputDecoration(
                    prefixIcon: const Icon(SfaIcons.search),
                    hintText: context.l10n.search,
                    border: const OutlineInputBorder(),
                  ),
                  onChanged: (q) => setState(() => _query = q),
                ),
              ),
              const SizedBox(height: SfaSpacing.s),
              Flexible(
                child: ListView(
                  keyboardDismissBehavior:
                      ScrollViewKeyboardDismissBehavior.onDrag,
                  shrinkWrap: true,
                  children: [
                    for (final o in shown)
                      ListTile(
                        key: Key('choice.${o.key}'),
                        minTileHeight: SfaSize.listRow,
                        title: Text(o.label),
                        selected: _selected.contains(o.key),
                        trailing: _selected.contains(o.key)
                            ? const Icon(SfaIcons.check)
                            : null,
                        onTap: () {
                          final next = widget.toggle(_selected, o.key);
                          if (widget.multiple) {
                            setState(() => _selected = next);
                          } else {
                            Navigator.of(context).pop(next);
                          }
                        },
                      ),
                    if (shown.isEmpty)
                      ListTile(title: Text(context.l10n.nothingFound)),
                  ],
                ),
              ),
              if (widget.multiple)
                Padding(
                  padding: const EdgeInsets.all(SfaSpacing.l),
                  child: FilledButton(
                    key: const Key('choice.done'),
                    onPressed: () => Navigator.of(context).pop(_selected),
                    child: Text(context.l10n.choiceDone(_selected.length)),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
