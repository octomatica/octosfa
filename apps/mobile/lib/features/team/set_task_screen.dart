import 'dart:io';

import 'package:flutter/material.dart';

import '../../app/field_work.dart';
import '../../auth/session.dart';
import '../../data/team.dart';
import '../../ui/tokens/tokens.dart';
import 'task_form_screen.dart';
import 'team_tab.dart';

/// A task the supervisor set or sees in the team (RFC-4 «Задачи»): what, where, who, until when,
/// its status, and while it is open — «Change» (text and due date) and «Cancel task» (ADR-0054
/// p. 3). The result with photos is in the admin: the app shows no visits of others (RFC-4).
class SetTaskScreen extends StatelessWidget {
  const SetTaskScreen({
    super.key,
    required this.session,
    required this.work,
    required this.taskId,
    this.onSaved,
  });

  final Session session;
  final FieldWork work;
  final String taskId;
  final Future<void> Function()? onSaved;

  Future<void> _cancel(BuildContext context, SetTask task) async {
    final sure = await showAdaptiveDialog<bool>(
      context: context,
      builder: (context) => AlertDialog.adaptive(
        key: const Key('set_task.cancel.confirm'),
        title: const Text('Cancel the task?'),
        content: const Text(
          'The task disappears from the phone of the person who does it after '
          'their next sync.',
        ),
        actions: [
          TextButton(
            key: const Key('set_task.cancel.no'),
            onPressed: () => Navigator.of(context).pop(false),
            child: const Text('Keep it'),
          ),
          TextButton(
            key: const Key('set_task.cancel.yes'),
            onPressed: () => Navigator.of(context).pop(true),
            child: const Text('Cancel task'),
          ),
        ],
      ),
    );
    if (!(sure ?? false)) return;
    await work.team!.changeTask(
      taskId: task.id,
      userId: session.user.id,
      projectId: session.project.id,
      cancel: true,
    );
    await onSaved?.call();
  }

  @override
  Widget build(BuildContext context) => StreamBuilder<List<SetTask>>(
    stream: work.team!.watchSetTasks(session.user.id),
    builder: (context, snapshot) {
      final task = snapshot.data?.where((t) => t.id == taskId).firstOrNull;
      return Scaffold(
        appBar: AppBar(title: const Text('Task')),
        body: task == null ? const SizedBox.shrink() : _body(context, task),
      );
    },
  );

  Widget _body(BuildContext context, SetTask task) {
    final text = Theme.of(context).textTheme;
    final c = SfaColors.of(context);
    final (label, icon, color) = taskStateLook(task.state, c);
    final example = task.examplePath;
    return ListView(
      key: const Key('set_task.list'),
      padding: const EdgeInsets.all(SfaSpacing.l),
      children: [
        Row(
          children: [
            Icon(icon, color: color),
            const SizedBox(width: SfaSpacing.s),
            Expanded(
              child: Text(
                [
                  label,
                  if (task.state == SetTaskState.done && task.doneAt != null)
                    timeOf(context, task.doneAt!),
                ].join(' '),
                key: const Key('set_task.state'),
                style: text.titleMedium?.copyWith(color: color),
              ),
            ),
          ],
        ),
        if (task.state == SetTaskState.rejected)
          Text(
            rejectionText(task.rejection),
            key: const Key('set_task.rejection'),
          ),
        if (task.changePending && task.state != SetTaskState.notSent)
          const Text(
            'The change is on the phone and goes with the next sync.',
            key: Key('set_task.change_pending'),
          ),
        const SizedBox(height: SfaSpacing.l),
        Text(task.description, style: text.bodyLarge),
        const SizedBox(height: SfaSpacing.m),
        Text(
          task.outletName ?? 'Outlet not on the phone',
          style: text.titleSmall,
        ),
        Text(task.assigneeName ?? 'Not in your team'),
        Text('Due ${dueOf(context, task.dueDate)}'),
        if (task.photoRequired) const Text('Photo required'),
        if (example != null && File(example).existsSync()) ...[
          const SizedBox(height: SfaSpacing.m),
          ClipRRect(
            borderRadius: BorderRadius.circular(SfaRadius.control),
            child: Image.file(
              File(example),
              key: const Key('set_task.example'),
              height: SfaSize.photoSlot * 2,
              fit: BoxFit.cover,
            ),
          ),
        ],
        if (task.canChange) ...[
          const SizedBox(height: SfaSpacing.xl),
          FilledButton.tonal(
            key: const Key('set_task.change'),
            onPressed: () => openTaskEdit(
              context,
              session: session,
              work: work,
              task: task,
              onSaved: onSaved,
            ),
            child: const Text('Change text or due date'),
          ),
          const SizedBox(height: SfaSpacing.s),
          OutlinedButton(
            key: const Key('set_task.cancel'),
            onPressed: () => _cancel(context, task),
            child: const Text('Cancel task'),
          ),
        ],
      ],
    );
  }
}

/// Why the server did not accept a task, in plain words (`TaskRejected.code`, ADR-0054 p. 7).
String rejectionText(String? code) => switch (code) {
  'invalid_assignee' => 'The person is no longer in the project. Set the task again to someone else.',
  'invalid_outlet' =>
    'The outlet is no longer active. Set the task again at another outlet.',
  '403' => 'The person is no longer in your team.',
  'conflict' => 'A task with this id already exists. Set it again.',
  _ => 'The server did not accept the task.',
};
