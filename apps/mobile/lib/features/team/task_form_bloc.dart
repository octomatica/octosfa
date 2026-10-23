import 'dart:async';
import 'dart:io';

import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../app/field_work.dart';
import '../../auth/session.dart';
import '../../data/db/database.dart';
import '../../data/team.dart';

sealed class TaskFormEvent {
  const TaskFormEvent();
}

final class TaskAssigneeChosen extends TaskFormEvent {
  const TaskAssigneeChosen(this.assigneeId);

  final String assigneeId;
}

final class TaskOutletChosen extends TaskFormEvent {
  const TaskOutletChosen(this.outletId);

  final String outletId;
}

/// `YYYY-MM-DD`.
final class TaskDueChosen extends TaskFormEvent {
  const TaskDueChosen(this.dueDate);

  final String dueDate;
}

final class TaskTextChanged extends TaskFormEvent {
  const TaskTextChanged(this.text);

  final String text;
}

final class TaskPhotoRequiredChanged extends TaskFormEvent {
  const TaskPhotoRequiredChanged(this.required);

  final bool required;
}

/// A camera shot kept as the example photo: processed like a visit photo, replaces the previous.
final class TaskExampleTaken extends TaskFormEvent {
  const TaskExampleTaken(this.shotPath);

  final String shotPath;
}

final class TaskExampleRemoved extends TaskFormEvent {
  const TaskExampleRemoved();
}

/// «Save»: the task (or its change) goes to the outbox.
final class TaskFormSubmitted extends TaskFormEvent {
  const TaskFormSubmitted();
}

/// What is missing before «Save».
/// What keeps a task from saving: a field to fill, or the phone failed to write it ([save]).
enum TaskFormError { assignee, outlet, text, save }

enum TaskFormStatus { editing, saving, saved }

class TaskFormState extends Equatable {
  const TaskFormState({
    this.assigneeId,
    this.outletId,
    required this.dueDate,
    this.description = '',
    this.photoRequired = false,
    this.examplePath,
    this.processing = false,
    this.status = TaskFormStatus.editing,
    this.errors = const {},
  });

  final String? assigneeId;
  final String? outletId;

  /// `YYYY-MM-DD`.
  final String dueDate;
  final String description;
  final bool photoRequired;

  /// The processed example photo, if taken.
  final String? examplePath;

  /// The example photo is being processed.
  final bool processing;
  final TaskFormStatus status;

  /// Shown after a «Save» that could not go.
  final Set<TaskFormError> errors;

  TaskFormState copyWith({
    String? assigneeId,
    String? outletId,
    String? dueDate,
    String? description,
    bool? photoRequired,
    String? Function()? examplePath,
    bool? processing,
    TaskFormStatus? status,
    Set<TaskFormError>? errors,
  }) => TaskFormState(
    assigneeId: assigneeId ?? this.assigneeId,
    outletId: outletId ?? this.outletId,
    dueDate: dueDate ?? this.dueDate,
    description: description ?? this.description,
    photoRequired: photoRequired ?? this.photoRequired,
    examplePath: examplePath == null ? this.examplePath : examplePath(),
    processing: processing ?? this.processing,
    status: status ?? this.status,
    errors: errors ?? this.errors,
  );

  @override
  List<Object?> get props => [
    assigneeId,
    outletId,
    dueDate,
    description,
    photoRequired,
    examplePath,
    processing,
    status,
    errors,
  ];
}

/// The form of a task (RFC-4 «Задачи», В2): a new one — outlet, assignee, due date, text, «Photo
/// required», an optional example photo from the camera; a task already set ([TaskFormBloc.edit])
/// — its text and due date only (ADR-0054 p. 3). Saving works offline: the task goes to the outbox
/// (ADR-0059 p. 4–5).
class TaskFormBloc extends Bloc<TaskFormEvent, TaskFormState> {
  TaskFormBloc.create(
    this._work,
    this._session, {
    String? assigneeId,
    String? outletId,
    required String dueDate,
  }) : _team = _work.team!,
       _taskId = _work.newId(),
       _edited = null,
       super(
         TaskFormState(
           assigneeId: assigneeId,
           outletId: outletId,
           dueDate: dueDate,
         ),
       ) {
    _register();
  }

  TaskFormBloc.edit(this._work, this._session, SetTask task)
    : _team = _work.team!,
      _taskId = task.id,
      _edited = task,
      super(
        TaskFormState(
          assigneeId: task.assigneeId,
          outletId: task.outletId,
          dueDate: task.dueDate,
          description: task.description,
          photoRequired: task.photoRequired,
        ),
      ) {
    _register();
  }

  final FieldWork _work;
  final Session _session;
  final TeamData _team;
  final String _taskId;

  /// The task being changed; null for a new one.
  final SetTask? _edited;
  String? _examplePhotoId;

  bool get editing => _edited != null;

  void _register() {
    // A field fixed loses its error at once; the rest wait for the next «Save».
    on<TaskAssigneeChosen>(
      (e, emit) => emit(
        state.copyWith(
          assigneeId: e.assigneeId,
          errors: _without(TaskFormError.assignee),
        ),
      ),
    );
    on<TaskOutletChosen>(
      (e, emit) => emit(
        state.copyWith(
          outletId: e.outletId,
          errors: _without(TaskFormError.outlet),
        ),
      ),
    );
    on<TaskDueChosen>((e, emit) => emit(state.copyWith(dueDate: e.dueDate)));
    on<TaskTextChanged>(
      (e, emit) => emit(
        state.copyWith(
          description: e.text,
          errors: e.text.trim().isEmpty ? null : _without(TaskFormError.text),
        ),
      ),
    );
    on<TaskPhotoRequiredChanged>(
      (e, emit) => emit(state.copyWith(photoRequired: e.required)),
    );
    on<TaskExampleTaken>(_onExample);
    on<TaskExampleRemoved>((_, emit) {
      _deleteExample();
      emit(state.copyWith(examplePath: () => null));
    });
    on<TaskFormSubmitted>(_onSubmitted);
  }

  Future<void> _onExample(
    TaskExampleTaken event,
    Emitter<TaskFormState> emit,
  ) async {
    emit(state.copyWith(processing: true));
    final photoId = _work.newId();
    final path = _work.examplePath(_taskId, photoId);
    try {
      await File(path).parent.create(recursive: true);
      await _work.processPhoto(event.shotPath, path);
    } catch (error, stack) {
      _work.onError?.call(error, stack);
      emit(state.copyWith(processing: false));
      return;
    }
    _deleteExample();
    _examplePhotoId = photoId;
    emit(state.copyWith(processing: false, examplePath: () => path));
  }

  Set<TaskFormError> _without(TaskFormError error) =>
      state.errors.difference({error});

  void _deleteExample() {
    final path = state.examplePath;
    if (path != null) deleteFiles([path]);
    _examplePhotoId = null;
  }

  Future<void> _onSubmitted(
    TaskFormSubmitted event,
    Emitter<TaskFormState> emit,
  ) async {
    if (state.status != TaskFormStatus.editing || state.processing) return;
    final text = state.description.trim();
    final errors = {
      if (state.assigneeId == null) TaskFormError.assignee,
      if (state.outletId == null) TaskFormError.outlet,
      if (text.isEmpty || text.length > maxTaskDescription) TaskFormError.text,
    };
    if (errors.isNotEmpty) {
      emit(state.copyWith(errors: errors));
      return;
    }
    emit(state.copyWith(status: TaskFormStatus.saving, errors: const {}));
    final user = _session.user.id;
    final project = _session.project.id;
    final edited = _edited;
    try {
      await _save(edited, user, project, text);
    } catch (error, stack) {
      _work.onError?.call(error, stack);
      emit(
        state.copyWith(
          status: TaskFormStatus.editing,
          errors: const {TaskFormError.save},
        ),
      );
      return;
    }
    emit(state.copyWith(status: TaskFormStatus.saved));
  }

  Future<void> _save(
    SetTask? edited,
    String user,
    String project,
    String text,
  ) async {
    if (edited == null) {
      await _team.setTask(
        id: _taskId,
        userId: user,
        projectId: project,
        assigneeId: state.assigneeId!,
        outletId: state.outletId!,
        dueDate: state.dueDate,
        description: text,
        photoRequired: state.photoRequired,
        examplePhotoId: _examplePhotoId,
        examplePath: state.examplePath,
      );
    } else {
      final description = text == edited.description ? null : text;
      final due = state.dueDate == edited.dueDate ? null : state.dueDate;
      if (description != null || due != null) {
        await _team.changeTask(
          taskId: edited.id,
          userId: user,
          projectId: project,
          description: description,
          dueDate: due,
        );
      }
    }
  }

  /// A form left without saving takes its example photo along. While saving the screen cannot be
  /// left; the file belongs to the task being written.
  @override
  Future<void> close() {
    if (state.status == TaskFormStatus.editing) _deleteExample();
    return super.close();
  }
}

/// The members a task can be set to: the user ([me], «Me», ADR-0054 p. 1) and the team by name.
Future<List<(String, String)>> assignees(
  TeamData team,
  Session session, {
  required String me,
}) async => [
  (session.user.id, me),
  for (final TeamMemberRow m in await team.members()) (m.id, m.name),
];
