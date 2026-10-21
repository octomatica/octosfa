// Tasks of supervisors on the worker's phone (В2, Г10, ADR-0058): what the phone shows of a task
// and what a visit may send of it. The server checks the same (ADR-0055 p. 2).

import 'db/database.dart';

/// Photos of one task in a visit, at most (В2; `invalid_task_results` above it, ADR-0055 p. 2).
const maxTaskPhotos = 3;

/// The longest comment of a task result the API takes (ADR-0055 p. 1).
const maxTaskComment = 1000;

/// What the phone shows of a task.
enum TaskState {
  /// To do: open on the server and not done by a finished visit on this phone.
  open,

  /// Done on the server, or by a visit finished on this phone and not yet answered (Г10).
  done,

  /// Cancelled by its author.
  cancelled,

  /// Open after the end of its due day (ADR-0054 p. 4): the phone hides it.
  expired,
}

/// The state of [task] at [now]; [doneHere]: a visit finished on this phone marked it done.
TaskState taskState(TaskRow task, DateTime now, {bool doneHere = false}) =>
    switch (task.status) {
      TaskStatus.cancelled => TaskState.cancelled,
      TaskStatus.done => TaskState.done,
      TaskStatus.open when doneHere => TaskState.done,
      TaskStatus.open when !now.isBefore(task.expiresAt) => TaskState.expired,
      TaskStatus.open => TaskState.open,
    };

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
