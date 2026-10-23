import 'dart:io';

import 'package:flutter/material.dart';

import '../../app/field_work.dart';
import '../../auth/session.dart';
import '../../data/team.dart';
import '../../l10n/language.dart';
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
        title: Text(context.l10n.setTaskCancelTitle),
        content: Text(context.l10n.setTaskCancelBody),
        actions: [
          TextButton(
            key: const Key('set_task.cancel.no'),
            onPressed: () => Navigator.of(context).pop(false),
            child: Text(context.l10n.setTaskKeep),
          ),
          TextButton(
            key: const Key('set_task.cancel.yes'),
            onPressed: () => Navigator.of(context).pop(true),
            child: Text(context.l10n.setTaskCancel),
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
        appBar: AppBar(title: Text(context.l10n.setTaskTitle)),
        body: task == null ? const SizedBox.shrink() : _body(context, task),
      );
    },
  );

  Widget _body(BuildContext context, SetTask task) {
    final text = Theme.of(context).textTheme;
    final c = SfaColors.of(context);
    final l10n = context.l10n;
    final (label, icon, color) = taskStateLook(task.state, c, l10n);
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
            rejectionText(task.rejection, l10n),
            key: const Key('set_task.rejection'),
          ),
        if (task.changePending && task.state != SetTaskState.notSent)
          Text(
            l10n.setTaskChangePending,
            key: const Key('set_task.change_pending'),
          ),
        const SizedBox(height: SfaSpacing.l),
        Text(task.description, style: text.bodyLarge),
        const SizedBox(height: SfaSpacing.m),
        Text(task.outletName ?? l10n.taskOutletUnknown, style: text.titleSmall),
        Text(assigneeLabel(task, l10n)),
        Text(l10n.taskDue(dueOf(context, task.dueDate))),
        if (task.photoRequired) Text(l10n.taskPhotoRequired),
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
            child: Text(l10n.setTaskChange),
          ),
          const SizedBox(height: SfaSpacing.s),
          OutlinedButton(
            key: const Key('set_task.cancel'),
            onPressed: () => _cancel(context, task),
            child: Text(l10n.setTaskCancel),
          ),
        ],
      ],
    );
  }
}

/// Why the server did not accept a task, in plain words (`TaskRejected.code`, ADR-0054 p. 7).
String rejectionText(String? code, AppLocalizations l10n) => switch (code) {
  'invalid_assignee' => l10n.taskRejectAssignee,
  'invalid_outlet' => l10n.taskRejectOutlet,
  '403' => l10n.taskRejectNotInTeam,
  'conflict' => l10n.taskRejectConflict,
  _ => l10n.taskReject,
};
