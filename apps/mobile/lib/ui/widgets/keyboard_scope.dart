import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/scheduler.dart';

import '../../l10n/language.dart';
import '../tokens/tokens.dart';

/// `onTapOutside` of every text field of the app: a tap beside the field closes the keyboard
/// (on phones Flutter leaves it open by default).
void dismissKeyboardOnTapOutside(PointerDownEvent event) =>
    FocusManager.instance.primaryFocus?.unfocus();

/// A screen with number fields or multiline text: over the keyboard, while such a field has the
/// focus, a thin bar with ↑/↓ (the previous and the next text field of the screen) on the left and
/// «Готово» on the right (RFC-4 principle 6). The same on iOS and Android: the iOS digit keyboard
/// has no «Done» of its own, and Return of a multiline text starts a new line.
///
/// Wraps the `Scaffold`. The fields are found by their place on the screen, so a list that builds
/// its rows lazily works too: ↓ on the last built field scrolls the list on until a field appears
/// or the list ends. The arrows are inactive when there is nothing before or after the field.
class KeyboardScope extends StatefulWidget {
  const KeyboardScope({super.key, required this.child});

  final Widget child;

  /// Whether a field follows the focused one, for the `textInputAction` of a single-line field:
  /// `next` if so, `done` if not. Without a scope, false.
  static bool hasNext(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<_ScopeData>()?.hasNext ??
      false;

  /// The action of a single-line field («Next» on the keyboard): the next text field of the
  /// screen, or, on the last one, closes the keyboard.
  static void next(BuildContext context) {
    final scope = context.findAncestorStateOfType<_KeyboardScopeState>();
    if (scope == null) {
      FocusManager.instance.primaryFocus?.unfocus();
      return;
    }
    unawaited(scope._move(1, closeAtEnd: true));
  }

  @override
  State<KeyboardScope> createState() => _KeyboardScopeState();
}

class _ScopeData extends InheritedWidget {
  const _ScopeData({required this.hasNext, required super.child});

  final bool hasNext;

  @override
  bool updateShouldNotify(_ScopeData old) => hasNext != old.hasNext;
}

class _KeyboardScopeState extends State<KeyboardScope> {
  /// The focused field wants the bar: a number keyboard or several lines.
  bool _wanted = false;
  bool _hasPrevious = false;
  bool _hasNext = false;
  bool _moving = false;

  /// Fields on one line differ in `top` by less than this (price and facings side by side).
  static const _sameLine = 8.0;

  @override
  void initState() {
    super.initState();
    FocusManager.instance.addListener(_changed);
  }

  @override
  void dispose() {
    FocusManager.instance.removeListener(_changed);
    super.dispose();
  }

  /// Focus changes during a build (a field removed with the focus): the state is set after it.
  void _changed() {
    if (!mounted) return;
    final phase = SchedulerBinding.instance.schedulerPhase;
    if (phase == SchedulerPhase.idle ||
        phase == SchedulerPhase.postFrameCallbacks) {
      _refresh();
    } else {
      SchedulerBinding.instance.addPostFrameCallback((_) {
        if (mounted) _refresh();
      });
    }
  }

  EditableText? _editableOf(FocusNode node) {
    final c = node.context;
    if (c == null) return null;
    final widget = c.widget;
    return widget is EditableText
        ? widget
        : c.findAncestorWidgetOfExactType<EditableText>();
  }

  bool _isOurs(BuildContext c) =>
      identical(c.findAncestorStateOfType<_KeyboardScopeState>(), this);

  FocusNode? _focused() {
    final node = FocusManager.instance.primaryFocus;
    final c = node?.context;
    return node != null && c != null && c.mounted && _isOurs(c) ? node : null;
  }

  bool _wantsBar(EditableText e) =>
      e.keyboardType.index == TextInputType.number.index || e.maxLines != 1;

  /// Text fields to jump between: not the search ones, they are filters of a list.
  bool _isTarget(FocusNode node) {
    final c = node.context;
    if (c == null || !c.mounted || !_isOurs(c)) return false;
    final e = _editableOf(node);
    return e != null &&
        !e.readOnly &&
        e.textInputAction != TextInputAction.search;
  }

  Offset _placeOf(FocusNode node) => node.rect.topLeft;

  /// [a] is further down the screen than [b], on one line - further right.
  bool _after(Offset a, Offset b) =>
      a.dy - b.dy > _sameLine ||
      ((a.dy - b.dy).abs() <= _sameLine && a.dx > b.dx + 1);

  /// The field after ([step] 1) or before (−1) the point [from] among the built ones.
  FocusNode? _neighbour(FocusNode scopeOf, Offset from, int step) {
    final fields = [
      for (final n
          in scopeOf.nearestScope?.traversalDescendants ?? <FocusNode>[])
        if (_isTarget(n)) n,
    ];
    FocusNode? best;
    Offset? bestAt;
    for (final n in fields) {
      final at = _placeOf(n);
      final fits = step > 0 ? _after(at, from) : _after(from, at);
      if (!fits) continue;
      if (best == null ||
          (step > 0 ? _after(bestAt!, at) : _after(at, bestAt!))) {
        best = n;
        bestAt = at;
      }
    }
    return best;
  }

  /// The outermost vertical scrollable between the field and the scope, not the one inside a
  /// multiline field.
  ScrollPosition? _scrollOf(FocusNode node) {
    final start = node.context;
    if (start == null) return null;
    var outside = start.widget is EditableText;
    ScrollPosition? found;
    start.visitAncestorElements((e) {
      if (identical(e, context)) return false;
      if (e.widget is EditableText) {
        outside = true;
      } else if (outside &&
          e is StatefulElement &&
          e.state is ScrollableState) {
        final s = e.state as ScrollableState;
        if (axisDirectionToAxis(s.axisDirection) == Axis.vertical) {
          found = s.position;
        }
      }
      return true;
    });
    return found;
  }

  bool _canScroll(ScrollPosition? p, int step) =>
      p != null && (step > 0 ? p.extentAfter > 0 : p.extentBefore > 0);

  /// The arrow stays active if rows beyond the built ones may hold a field: more list is left
  /// than a list builds off screen. A short rest of the page (a photo, some space) has no fields.
  bool _mayHaveMore(ScrollPosition? p, int step) =>
      p != null &&
      (step > 0 ? p.extentAfter : p.extentBefore) >
          RenderAbstractViewport.defaultCacheExtent;

  /// The field where a move to [_deadEnds] found nothing: the arrow is inactive from then on.
  FocusNode? _deadEndAt;
  final _deadEnds = <int>{};

  bool _canMove(FocusNode node, int step) =>
      !(identical(node, _deadEndAt) && _deadEnds.contains(step)) &&
      (_neighbour(node, _placeOf(node), step) != null ||
          _mayHaveMore(_scrollOf(node), step));

  void _refresh() {
    final node = _focused();
    if (!identical(node, _deadEndAt)) {
      _deadEndAt = null;
      _deadEnds.clear();
    }
    final e = node == null ? null : _editableOf(node);
    final wanted = e != null && _wantsBar(e);
    final previous = node != null && e != null && _canMove(node, -1);
    final next = node != null && e != null && _canMove(node, 1);
    if (wanted == _wanted && previous == _hasPrevious && next == _hasNext) {
      return;
    }
    setState(() {
      _wanted = wanted;
      _hasPrevious = previous;
      _hasNext = next;
    });
  }

  /// Focus goes [step] fields on. No built field there: the list scrolls by half a screen until
  /// one is built or the list ends (then the keyboard closes with [closeAtEnd]).
  Future<void> _move(int step, {bool closeAtEnd = false}) async {
    final from = _focused();
    if (from == null || _moving) return;
    _moving = true;
    try {
      // The focused field may leave the screen with the scrolling: the point is what stays.
      var anchor = _placeOf(from);
      final position = _scrollOf(from);
      var to = _neighbour(from, anchor, step);
      for (
        var i = 0;
        to == null && _canScroll(position, step) && i < 200;
        i++
      ) {
        final before = position!.pixels;
        position.jumpTo(
          (before + step * position.viewportDimension / 2).clamp(
            position.minScrollExtent,
            position.maxScrollExtent,
          ),
        );
        anchor -= Offset(0, position.pixels - before);
        await WidgetsBinding.instance.endOfFrame;
        if (!mounted) return;
        to = _neighbour(from, anchor, step);
      }
      if (to == null) {
        _deadEndAt = from;
        _deadEnds.add(step);
        if (closeAtEnd) FocusManager.instance.primaryFocus?.unfocus();
        return;
      }
      to.requestFocus();
      final c = to.context;
      if (c != null && c.mounted) {
        unawaited(
          Scrollable.ensureVisible(
            c,
            alignment: 0.3,
            duration: const Duration(milliseconds: 150),
          ),
        );
      }
    } finally {
      _moving = false;
      if (mounted) _refresh();
    }
  }

  @override
  Widget build(BuildContext context) {
    final media = MediaQuery.of(context);
    final show = _wanted && media.viewInsets.bottom > 0;
    const height = SfaSize.minTouchTarget;
    return Stack(
      fit: StackFit.expand,
      children: [
        // The screen ends over the bar, so the field in focus is not under it. The tree stays
        // the same with and without the bar: the fields keep their state.
        MediaQuery(
          data: media.copyWith(
            viewInsets: media.viewInsets.copyWith(
              bottom: media.viewInsets.bottom + (show ? height : 0),
            ),
          ),
          child: _ScopeData(
            hasNext: _hasNext,
            child: NotificationListener<ScrollNotification>(
              onNotification: (n) {
                if (n is ScrollEndNotification &&
                    n.metrics.axis == Axis.vertical) {
                  _changed();
                }
                return false;
              },
              child: widget.child,
            ),
          ),
        ),
        if (show)
          Positioned(
            left: 0,
            right: 0,
            bottom: media.viewInsets.bottom,
            height: height,
            child: _Bar(
              onPrevious: _hasPrevious ? () => unawaited(_move(-1)) : null,
              onNext: _hasNext ? () => unawaited(_move(1)) : null,
            ),
          ),
      ],
    );
  }
}

class _Bar extends StatelessWidget {
  const _Bar({required this.onPrevious, required this.onNext});

  final VoidCallback? onPrevious;
  final VoidCallback? onNext;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return Material(
      color: SfaColors.of(context).surface,
      shape: Border(top: BorderSide(color: Theme.of(context).dividerColor)),
      // A tap on the bar is not «outside»: the field keeps the focus, the buttons do not take it.
      child: TextFieldTapRegion(
        child: ExcludeFocus(
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: SfaSpacing.s),
            child: Row(
              children: [
                IconButton(
                  key: const Key('keyboard.previous'),
                  tooltip: l10n.fieldPrevious,
                  icon: const Icon(Icons.keyboard_arrow_up),
                  onPressed: onPrevious,
                ),
                IconButton(
                  key: const Key('keyboard.next'),
                  tooltip: l10n.fieldNext,
                  icon: const Icon(Icons.keyboard_arrow_down),
                  onPressed: onNext,
                ),
                const Spacer(),
                TextButton(
                  key: const Key('keyboard.done'),
                  onPressed: () =>
                      FocusManager.instance.primaryFocus?.unfocus(),
                  child: Text(l10n.done),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
