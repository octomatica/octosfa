import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../app/field_work.dart';
import '../../data/db/database.dart';
import '../../data/tasks.dart';
import '../../l10n/language.dart';
import '../../ui/tokens/tokens.dart';
import '../../ui/widgets/photo_slot.dart';
import '../../ui/widgets/text_answer_field.dart';
import 'block_screen.dart' show PhotoViewScreen;
import 'camera_screen.dart';
import 'visit_bloc.dart';

/// Tasks of supervisors for the outlet, on top of the visit overview (RFC-4 «Обзор визита», В2):
/// each with its text, due date and example photo, «Done», a comment and up to [maxTaskPhotos]
/// camera photos. [editable]: a draft; a finished visit shows what it sent.
class TasksBlock extends StatelessWidget {
  const TasksBlock({
    super.key,
    required this.work,
    required this.tasks,
    required this.editable,
    this.processing = const {},
  });

  final FieldWork work;
  final List<VisitTask> tasks;
  final bool editable;

  /// Shots being processed, by [taskSlot].
  final Map<String, int> processing;

  @override
  Widget build(BuildContext context) => Column(
    key: const Key('visit.tasks'),
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      Text(
        context.l10n.tasksTitle,
        style: Theme.of(context).textTheme.titleMedium,
      ),
      const SizedBox(height: SfaSpacing.s),
      for (final t in tasks)
        Padding(
          padding: const EdgeInsets.only(bottom: SfaSpacing.s),
          child: TaskCard(
            key: Key('task.${t.task.id}'),
            work: work,
            task: t,
            editable: editable,
            processing: processing[taskSlot(t.task.id)] ?? 0,
          ),
        ),
    ],
  );
}

class TaskCard extends StatelessWidget {
  const TaskCard({
    super.key,
    required this.work,
    required this.task,
    required this.editable,
    this.processing = 0,
  });

  final FieldWork work;
  final VisitTask task;
  final bool editable;
  final int processing;

  @override
  Widget build(BuildContext context) {
    final c = SfaColors.of(context);
    final text = Theme.of(context).textTheme;
    final row = task.task;
    final id = row.id;
    final example = row.examplePath;
    final due = MaterialLocalizations.of(context)
        .formatMediumDate(DateTime.parse(row.dueDate));
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(SfaSpacing.l),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(
                  task.done
                      ? SfaStatus.success.icon
                      : Icons.assignment_outlined,
                  color: task.done ? c.success : c.accent,
                ),
                const SizedBox(width: SfaSpacing.s),
                Expanded(child: Text(row.description, style: text.bodyLarge)),
              ],
            ),
            const SizedBox(height: SfaSpacing.xs),
            Text(
              [
                context.l10n.taskDue(due),
                if (row.photoRequired) context.l10n.taskPhotoRequired,
                // Cancelled after this visit wrote a result of it (ADR-0058 p. 4).
                if (row.status == TaskStatus.cancelled)
                  context.l10n.taskCancelled,
              ].join(' · '),
              key: Key('task.$id.due'),
              style: text.bodyMedium,
            ),
            if (example != null && File(example).existsSync()) ...[
              const SizedBox(height: SfaSpacing.s),
              Text(context.l10n.taskExample, style: text.bodyMedium),
              const SizedBox(height: SfaSpacing.xs),
              Align(
                alignment: Alignment.centerLeft,
                child: _Example(key: Key('task.$id.example'), path: example),
              ),
            ] else if (editable && row.examplePhotoId != null) ...[
              const SizedBox(height: SfaSpacing.s),
              Text(
                context.l10n.taskExampleMissing,
                key: Key('task.$id.example_missing'),
                style: text.bodyMedium,
              ),
            ],
            const SizedBox(height: SfaSpacing.s),
            if (editable) ..._inputs(context) else ..._sent(context),
          ],
        ),
      ),
    );
  }

  List<Widget> _inputs(BuildContext context) {
    final bloc = context.read<VisitBloc>();
    final id = task.task.id;
    return [
      CheckboxListTile.adaptive(
        key: Key('task.$id.done'),
        contentPadding: EdgeInsets.zero,
        controlAffinity: ListTileControlAffinity.leading,
        title: Text(context.l10n.taskDone),
        value: task.done,
        onChanged: (v) => bloc.add(TaskDoneChanged(id, done: v ?? false)),
      ),
      Text(
        context.l10n.taskComment,
        style: Theme.of(context).textTheme.bodyMedium,
      ),
      const SizedBox(height: SfaSpacing.xs),
      TextAnswerField(
        key: Key('task.$id.comment'),
        value: task.comment,
        multiline: true,
        maxLength: maxTaskComment,
        enforceMaxLength: true,
        onChanged: (v) => bloc.add(TaskCommentChanged(id, v)),
      ),
      const SizedBox(height: SfaSpacing.s),
      _photos(context),
    ];
  }

  List<Widget> _sent(BuildContext context) {
    final c = SfaColors.of(context);
    final comment = task.comment;
    return [
      Text(
        task.done ? context.l10n.taskDone : context.l10n.taskNotDone,
        key: Key('task.${task.task.id}.state'),
        style: TextStyle(color: task.done ? c.success : c.textSecondary),
      ),
      if (comment != null) Text(comment),
      if (task.photos.isNotEmpty) ...[
        const SizedBox(height: SfaSpacing.s),
        _photos(context),
      ],
    ];
  }

  Widget _photos(BuildContext context) {
    final left = maxTaskPhotos - task.photos.length - processing;
    final id = task.task.id;
    return Wrap(
      spacing: SfaSpacing.s,
      runSpacing: SfaSpacing.s,
      children: [
        for (final p in task.photos)
          PhotoSlot(
            key: Key('photo.${p.id}'),
            photo: p,
            onTap: () => _view(context, p),
          ),
        for (var i = 0; i < processing; i++)
          const SizedBox.square(
            dimension: SfaSize.photoSlot,
            child: Center(child: CircularProgressIndicator.adaptive()),
          ),
        // Task photos come from the camera only (RFC-4 «Фото», ADR-0055 p. 2).
        if (editable && left > 0)
          EmptyPhotoSlot(
            key: Key('task.$id.photo.add'),
            onTap: () => _camera(context, left),
          ),
      ],
    );
  }

  void _camera(BuildContext context, int limit) {
    final bloc = context.read<VisitBloc>();
    final id = task.task.id;
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        fullscreenDialog: true,
        builder: (_) => CameraScreen(
          camera: work.camera,
          limit: limit,
          onDone: (shot) => bloc.add(TaskPhotoTaken(id, shot)),
        ),
      ),
    );
  }

  void _view(BuildContext context, PhotoRow photo) {
    final bloc = context.read<VisitBloc>();
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => PhotoViewScreen(
          photo: photo,
          onDelete: editable ? () => bloc.add(PhotoRemoved(photo.id)) : null,
        ),
      ),
    );
  }
}

/// The example photo of a task: a thumbnail that opens full screen.
class _Example extends StatelessWidget {
  const _Example({super.key, required this.path});

  final String path;

  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    label: context.l10n.taskExamplePhoto,
    child: InkWell(
      borderRadius: BorderRadius.circular(SfaRadius.control),
      onTap: () => Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => Scaffold(
            appBar: AppBar(title: Text(context.l10n.taskExample)),
            body: Center(
              child: InteractiveViewer(child: Image.file(File(path))),
            ),
          ),
        ),
      ),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(SfaRadius.control),
        child: Image.file(
          File(path),
          width: SfaSize.photoSlot,
          height: SfaSize.photoSlot,
          fit: BoxFit.cover,
          cacheWidth: SfaSize.photoSlot.toInt() * 3,
        ),
      ),
    ),
  );
}
