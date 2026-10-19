// Progress of a visit by block, for the visit overview (RFC-4 «Обзор визита», principle 7). It is
// derived from validateAnswers, so the screen never disagrees with the finish check or the server.
// Mobile only: the admin has no visit screen, so @sfa/config has no counterpart.
import 'answers.dart';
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
  });

  /// An answer starts the block ([isBlockStarted]).
  final bool started;

  /// The visit cannot finish without this block: it is required, or it is started and its
  /// required questions apply.
  final bool needed;

  /// Required items answered without errors, of [total]: the required questions of a needed
  /// block, or the block itself when it is required and has no required questions.
  final int done;
  final int total;

  /// Errors [validateAnswers] finds in the block and its questions.
  final int errors;

  /// Nothing is left to do in the block for finishing.
  bool get complete => started && errors == 0;
}

/// [BlockProgress] of every block of [template], by block key.
Map<String, BlockProgress> visitProgress(
  Template template,
  List<Answer> answers, [
  AnswerContext context = const AnswerContext(),
]) {
  final errors = validateAnswers(template, answers, context);
  int errorsOf(String key) => errors.where((e) => e.key == key).length;
  final answered = {
    for (final a in answers)
      if (a.product == null) a.key,
  };
  final progress = <String, BlockProgress>{};
  for (final block in template.blocks) {
    final started = isBlockStarted(template, block, answers, context);
    final needed = block.required || started;
    final required = needed
        ? block.questions.where((q) => q.required).toList()
        : const <Question>[];
    final (done, total) = !needed
        ? (0, 0)
        : required.isEmpty
        ? (block.required && started ? 1 : 0, block.required ? 1 : 0)
        : (
            required
                .where((q) => answered.contains(q.key) && errorsOf(q.key) == 0)
                .length,
            required.length,
          );
    progress[block.key] = BlockProgress(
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
