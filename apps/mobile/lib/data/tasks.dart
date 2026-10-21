// Tasks of supervisors on the worker's phone (В2, Г10, ADR-0058): what a visit may send of a
// task. The server checks the same (ADR-0055 p. 2).

import 'db/database.dart';

/// Photos of one task in a visit, at most (В2; `invalid_task_results` above it, ADR-0055 p. 2).
const maxTaskPhotos = 3;

/// The longest comment of a task result the API takes (ADR-0055 p. 1).
const maxTaskComment = 1000;

/// [comment] cut to [maxTaskComment] UTF-16 units, as the API counts them, without splitting a
/// surrogate pair.
String clipTaskComment(String comment) {
  if (comment.length <= maxTaskComment) return comment;
  final end = maxTaskComment;
  final split = (comment.codeUnitAt(end - 1) & 0xFC00) == 0xD800;
  return comment.substring(0, split ? end - 1 : end);
}

/// A task can be marked done with [photos] taken of it: one that needs a photo, only with one
/// (В2; the server rejects the visit otherwise, ADR-0055 p. 2).
bool canMarkDone({required bool photoRequired, required int photos}) =>
    !photoRequired || photos > 0;

/// A task in a visit: the task, its result in the visit, if any, and the photos of it.
class VisitTask {
  const VisitTask(this.task, this.result, this.photos);

  final TaskRow task;
  final TaskResultRow? result;

  /// In the order they were taken.
  final List<PhotoRow> photos;

  bool get done => result?.done ?? false;
  String? get comment => result?.comment;
}
