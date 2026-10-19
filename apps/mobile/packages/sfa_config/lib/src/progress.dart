// Progress of a visit by block, for the visit overview (RFC-4 «Обзор визита», principle 7). It is
// derived from validateAnswers, so the screen never disagrees with the finish check or the server.
// Mobile only: the admin has no visit screen, so @sfa/config has no counterpart.
import 'answers.dart';
import 'conditions.dart';
import 'generated/visit_answers.g.dart';
import 'generated/visit_config.g.dart';

/// Where one block of a visit stands.
class BlockProgress {
  const BlockProgress({
    required this.started,
    required this.needed,
    required this.done,
    required this.total,
    required this.errors,
    this.visible = true,
  });

  /// Conditions show the block (`visible_if`); a hidden block needs nothing.
  final bool visible;

  /// An answer starts the block, as in [isBlockStarted].
  final bool started;

  /// The visit cannot finish without this block: it is visible, and it is required or started.
  final bool needed;

  /// Required items answered without errors, of [total]. A single block counts its visible
  /// required questions, or the block itself when it is required and has none. A per_product
  /// block counts SKU of its snapshot: all of them when it is required, else the started ones; a
  /// SKU is done when it is started and has no errors.
  final int done;
  final int total;

  /// Errors [validateAnswers] finds in the block and its questions.
  final int errors;

  /// Nothing is left to do in the block for finishing.
  bool get complete => started && errors == 0;
}

/// [BlockProgress] of every block of [template], by block key. Questions and blocks hidden by
/// conditions are not counted (RFC-2 «Семантика», 3–4).
Map<String, BlockProgress> visitProgress(
  Template template,
  List<Answer> answers, [
  AnswerContext context = const AnswerContext(),
]) {
  final errors = validateAnswers(template, answers, context);
  int errorsOf(String key) => errors.where((e) => e.key == key).length;
  final visible = computeVisibility(
    template,
    outlet: context.outlet,
    snapshots: context.snapshots,
    answers: answers,
  );
  final scopes = startedScopes(template, answers, context);
  final answered = {
    for (final a in answers)
      if (a.product == null) a.key,
  };
  final progress = <String, BlockProgress>{};
  for (final block in template.blocks) {
    final shown = visible[block.key] == true;
    final started =
        scopes.contains(block.key) ||
        scopes.any((key) => key.startsWith('${block.key}@'));
    final needed = shown && (block.required || started);
    final (done, total) = !needed
        ? (0, 0)
        : switch (block.repeat) {
            RepeatSingle() => _singleCount(
              block,
              visible,
              started,
              (q) => answered.contains(q.key) && errorsOf(q.key) == 0,
            ),
            RepeatPerProduct() => _productCount(
              block,
              context.snapshots[block.key] ?? const [],
              scopes,
              errors,
            ),
          };
    progress[block.key] = BlockProgress(
      visible: shown,
      started: started,
      needed: needed,
      done: done,
      total: total,
      errors:
          errorsOf(block.key) +
          block.questions.fold(0, (n, q) => n + errorsOf(q.key)),
    );
  }
  return progress;
}

(int, int) _singleCount(
  Block block,
  Map<String, bool> visible,
  bool started,
  bool Function(Question) done,
) {
  final required = block.questions
      .where((q) => q.required && visible[q.key] == true)
      .toList();
  if (required.isEmpty) {
    return (block.required && started ? 1 : 0, block.required ? 1 : 0);
  }
  return (required.where(done).length, required.length);
}

(int, int) _productCount(
  Block block,
  List<Product> snapshot,
  Set<String> scopes,
  List<AnswerError> errors,
) {
  final keys = {for (final q in block.questions) q.key};
  final started = {
    for (final p in snapshot)
      if (scopes.contains(visibilityKey(block.key, p.id))) p.id,
  };
  final failed = <String>{
    for (final e in errors)
      if (e.product != null && (e.key == block.key || keys.contains(e.key)))
        e.product!,
  };
  final counted = [
    for (final p in snapshot)
      if (block.required || started.contains(p.id)) p.id,
  ];
  return (
    counted.where((p) => started.contains(p) && !failed.contains(p)).length,
    counted.length,
  );
}
