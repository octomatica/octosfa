import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'keyboard_scope.dart';

/// Answer to a `text` question (RFC-4 «Поля по типам вопросов»): one line, or a field that grows
/// up to 5 lines when [multiline]. With [maxLength] it counts the characters but does not cut the
/// text: the validator says what is too long; [enforceMaxLength] stops typing at it instead, for
/// text no validator checks. A cleared field gives null.
class TextAnswerField extends StatefulWidget {
  const TextAnswerField({
    super.key,
    required this.value,
    required this.onChanged,
    this.multiline = false,
    this.maxLength,
    this.enforceMaxLength = false,
  });

  final String? value;
  final ValueChanged<String?> onChanged;
  final bool multiline;
  final int? maxLength;
  final bool enforceMaxLength;

  @override
  State<TextAnswerField> createState() => _TextAnswerFieldState();
}

class _TextAnswerFieldState extends State<TextAnswerField> {
  late final _controller = TextEditingController(text: widget.value);
  final _focus = FocusNode();

  @override
  void initState() {
    super.initState();
    _focus.addListener(_show);
  }

  @override
  void didUpdateWidget(TextAnswerField old) {
    super.didUpdateWidget(old);
    _show();
  }

  /// The saved answer, unless the worker is typing: each key is saved at once, and an older save
  /// coming back must not overwrite newer text.
  void _show() {
    if (_focus.hasFocus) return;
    final value = widget.value ?? '';
    if (_controller.text != value) {
      _controller.value = TextEditingValue(
        text: value,
        selection: TextSelection.collapsed(offset: value.length),
      );
    }
  }

  @override
  void dispose() {
    _focus.dispose();
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => TextField(
    controller: _controller,
    focusNode: _focus,
    minLines: 1,
    maxLines: widget.multiline ? 5 : 1,
    keyboardType: widget.multiline
        ? TextInputType.multiline
        : TextInputType.text,
    textCapitalization: TextCapitalization.sentences,
    // Return of a multiline text starts a new line: it is closed with «Готово» of the keyboard bar.
    textInputAction: widget.multiline
        ? TextInputAction.newline
        : (KeyboardScope.hasNext(context)
              ? TextInputAction.next
              : TextInputAction.done),
    onEditingComplete: widget.multiline
        ? null
        : () => KeyboardScope.next(context),
    onTapOutside: dismissKeyboardOnTapOutside,
    maxLength: widget.maxLength,
    maxLengthEnforcement: widget.enforceMaxLength
        ? MaxLengthEnforcement.enforced
        : MaxLengthEnforcement.none,
    style: Theme.of(context).textTheme.bodyLarge,
    decoration: const InputDecoration(border: OutlineInputBorder()),
    onChanged: (text) => widget.onChanged(text.isEmpty ? null : text),
  );
}
