import 'dart:async';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../app/field_work.dart';
import '../../auth/session.dart';
import '../../data/db/database.dart';
import '../../data/team.dart';
import '../../l10n/language.dart';
import '../../ui/tokens/tokens.dart';
import '../../ui/widgets/date_fields.dart';
import '../../ui/widgets/keyboard_scope.dart';
import '../../ui/widgets/photo_slot.dart' show EmptyPhotoSlot;
import '../visit/camera_screen.dart';
import 'task_form_bloc.dart';
import 'team_tab.dart' show assigneeLabel;

/// Opens the form of a new task (RFC-4 «Задачи»): from the «Team» tab, a member's card ([assigneeId])
/// or an outlet's card ([outletId]; the assignee is then who plans to visit it today, ADR-0054
/// p. 1). The due date is today.
Future<void> openTaskForm(
  BuildContext context, {
  required Session session,
  required FieldWork work,
  String? assigneeId,
  String? outletId,
  Future<void> Function()? onSaved,
}) async {
  final team = work.team!;
  final me = context.l10n.taskMe;
  final today = isoDay(work.clock().toLocal());
  final assignee =
      assigneeId ??
      (outletId == null
          ? null
          : await team.plannedAt(outletId, today, session.user.id));
  final people = await assignees(team, session, me: me);
  if (!context.mounted) return;
  final saved = await Navigator.of(context).push<bool>(
    MaterialPageRoute(
      fullscreenDialog: true,
      builder: (_) => BlocProvider(
        create: (_) => TaskFormBloc.create(
          work,
          session,
          assigneeId: assignee,
          outletId: outletId,
          dueDate: today,
        ),
        child: TaskFormScreen(work: work, people: people, today: today),
      ),
    ),
  );
  if (saved ?? false) await onSaved?.call();
}

/// Opens the form of a task already set: its text and due date (ADR-0054 p. 3).
Future<void> openTaskEdit(
  BuildContext context, {
  required Session session,
  required FieldWork work,
  required SetTask task,
  Future<void> Function()? onSaved,
}) async {
  final today = isoDay(work.clock().toLocal());
  final saved = await Navigator.of(context).push<bool>(
    MaterialPageRoute(
      fullscreenDialog: true,
      builder: (_) => BlocProvider(
        create: (_) => TaskFormBloc.edit(work, session, task),
        child: TaskFormScreen(
          work: work,
          people: [(task.assigneeId, assigneeLabel(task, context.l10n))],
          today: today,
          edited: task,
        ),
      ),
    ),
  );
  if (saved ?? false) await onSaved?.call();
}

/// The form of a task. Pops true once it is saved to the phone.
class TaskFormScreen extends StatefulWidget {
  const TaskFormScreen({
    super.key,
    required this.work,
    required this.people,
    required this.today,
    this.edited,
  });

  final FieldWork work;

  /// Who the task can be set to, by id and name ([assignees]).
  final List<(String, String)> people;

  /// `YYYY-MM-DD` of today on the phone: the earliest due date.
  final String today;

  /// The task being changed; null for a new one.
  final SetTask? edited;

  @override
  State<TaskFormScreen> createState() => _TaskFormScreenState();
}

class _TaskFormScreenState extends State<TaskFormScreen> {
  late final _text = TextEditingController(
    text: context.read<TaskFormBloc>().state.description,
  );

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  Future<void> _chooseOutlet(String? assigneeId) async {
    final bloc = context.read<TaskFormBloc>();
    final outlets = await widget.work.team!.outletsFor(
      assigneeId,
      widget.today,
    );
    if (!mounted) return;
    final chosen = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      builder: (_) => _OutletPicker(outlets: outlets),
    );
    if (chosen != null) bloc.add(TaskOutletChosen(chosen));
  }

  @override
  Widget build(BuildContext context) {
    final edited = widget.edited;
    return BlocConsumer<TaskFormBloc, TaskFormState>(
      listenWhen: (a, b) => a.status != b.status,
      listener: (context, state) {
        if (state.status == TaskFormStatus.saved) {
          Navigator.of(context).pop(true);
        }
      },
      builder: (context, state) {
        final bloc = context.read<TaskFormBloc>();
        final text = Theme.of(context).textTheme;
        final c = SfaColors.of(context);
        final l10n = context.l10n;
        final today = DateTime.parse(widget.today);
        return PopScope(
          // The example photo is written with the task: no leaving halfway.
          canPop: state.status != TaskFormStatus.saving,
          child: KeyboardScope(
            child: Scaffold(
              appBar: AppBar(
                title: Text(
                  edited == null ? l10n.taskFormNew : l10n.taskFormChange,
                ),
              ),
              bottomNavigationBar: SafeArea(
                child: Padding(
                  padding: const EdgeInsets.all(SfaSpacing.l),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      if (state.errors.contains(TaskFormError.save))
                        _Error(l10n.taskFormSaveFailed, c),
                      FilledButton(
                        key: const Key('task_form.save'),
                        onPressed:
                            state.status == TaskFormStatus.editing &&
                                !state.processing
                            ? () => bloc.add(const TaskFormSubmitted())
                            : null,
                        child: Text(
                          edited == null ? l10n.taskFormSet : l10n.save,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              body: ListView(
                keyboardDismissBehavior:
                    ScrollViewKeyboardDismissBehavior.onDrag,
                key: const Key('task_form.list'),
                padding: const EdgeInsets.all(SfaSpacing.l),
                children: [
                  Text(l10n.taskFormWho, style: text.titleSmall),
                  if (edited != null)
                    Text(widget.people.first.$2, style: text.bodyLarge)
                  else
                    DropdownButtonFormField<String>(
                      key: const Key('task_form.assignee'),
                      initialValue: state.assigneeId,
                      isExpanded: true,
                      icon: const Icon(SfaIcons.expand),
                      hint: Text(l10n.taskFormChooseWho),
                      items: [
                        for (final (id, name) in widget.people)
                          DropdownMenuItem(value: id, child: Text(name)),
                      ],
                      onChanged: (id) {
                        if (id != null) bloc.add(TaskAssigneeChosen(id));
                      },
                    ),
                  if (state.errors.contains(TaskFormError.assignee))
                    _Error(l10n.taskFormWhoError, c),
                  const SizedBox(height: SfaSpacing.l),
                  Text(l10n.taskFormOutlet, style: text.titleSmall),
                  FutureBuilder<OutletRow?>(
                    future: state.outletId == null
                        ? Future.value()
                        : widget.work.data.outlet(state.outletId!),
                    builder: (context, outlet) => ListTile(
                      key: const Key('task_form.outlet'),
                      contentPadding: EdgeInsets.zero,
                      minTileHeight: SfaSize.listRow,
                      title: Text(
                        outlet.data?.name ??
                            (state.outletId == null
                                ? l10n.taskFormChooseOutlet
                                : l10n.taskOutletUnknown),
                      ),
                      subtitle: outlet.data?.address == null
                          ? null
                          : Text(outlet.data!.address!),
                      trailing: edited == null
                          ? const Icon(SfaIcons.next)
                          : null,
                      onTap: edited == null
                          ? () => _chooseOutlet(state.assigneeId)
                          : null,
                    ),
                  ),
                  if (state.errors.contains(TaskFormError.outlet))
                    _Error(l10n.taskFormOutletError, c),
                  const SizedBox(height: SfaSpacing.l),
                  Text(l10n.taskFormDue, style: text.titleSmall),
                  DateField(
                    value: state.dueDate,
                    first: today,
                    last: DateTime(today.year, today.month + 3, today.day),
                    initial: today,
                    onChanged: (day) {
                      if (day != null) bloc.add(TaskDueChosen(day));
                    },
                  ),
                  const SizedBox(height: SfaSpacing.l),
                  TextField(
                    key: const Key('task_form.text'),
                    onTapOutside: dismissKeyboardOnTapOutside,
                    controller: _text,
                    minLines: 3,
                    maxLines: 8,
                    maxLength: maxTaskDescription,
                    textCapitalization: TextCapitalization.sentences,
                    decoration: InputDecoration(
                      labelText: l10n.taskFormWhat,
                      alignLabelWithHint: true,
                    ),
                    onChanged: (v) => bloc.add(TaskTextChanged(v)),
                  ),
                  if (state.errors.contains(TaskFormError.text))
                    _Error(l10n.taskFormWhatError, c),
                  SwitchListTile.adaptive(
                    key: const Key('task_form.photo_required'),
                    contentPadding: EdgeInsets.zero,
                    title: Text(l10n.taskPhotoRequired),
                    subtitle: Text(l10n.taskFormPhotoHint),
                    value: state.photoRequired,
                    onChanged: edited == null
                        ? (v) => bloc.add(TaskPhotoRequiredChanged(v))
                        : null,
                  ),
                  if (edited == null) ...[
                    const SizedBox(height: SfaSpacing.s),
                    Text(l10n.taskFormExample, style: text.titleSmall),
                    const SizedBox(height: SfaSpacing.s),
                    _example(context, state),
                  ],
                ],
              ),
            ),
          ),
        );
      },
    );
  }

  Widget _example(BuildContext context, TaskFormState state) {
    final bloc = context.read<TaskFormBloc>();
    if (state.processing) {
      return const Align(
        alignment: Alignment.centerLeft,
        child: SizedBox.square(
          dimension: SfaSize.photoSlot,
          child: Center(child: CircularProgressIndicator.adaptive()),
        ),
      );
    }
    final path = state.examplePath;
    if (path == null) {
      return Align(
        alignment: Alignment.centerLeft,
        // Camera only, as every photo of a task (RFC-4 «Фото»).
        child: EmptyPhotoSlot(
          key: const Key('task_form.example.add'),
          onTap: () => Navigator.of(context).push(
            MaterialPageRoute<void>(
              fullscreenDialog: true,
              builder: (_) => CameraScreen(
                camera: widget.work.camera,
                limit: 1,
                onDone: (shot) => bloc.add(TaskExampleTaken(shot)),
              ),
            ),
          ),
        ),
      );
    }
    return Row(
      children: [
        ClipRRect(
          borderRadius: BorderRadius.circular(SfaRadius.control),
          child: Image.file(
            File(path),
            key: const Key('task_form.example'),
            width: SfaSize.photoSlot,
            height: SfaSize.photoSlot,
            fit: BoxFit.cover,
            cacheWidth: SfaSize.photoSlot.toInt() * 3,
          ),
        ),
        const SizedBox(width: SfaSpacing.m),
        TextButton.icon(
          key: const Key('task_form.example.remove'),
          onPressed: () => bloc.add(const TaskExampleRemoved()),
          icon: const Icon(SfaIcons.delete),
          label: Text(context.l10n.remove),
        ),
      ],
    );
  }
}

class _Error extends StatelessWidget {
  const _Error(this.text, this.c);

  final String text;
  final SfaColors c;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: SfaSpacing.xs),
    child: Row(
      children: [
        Icon(SfaStatus.error.icon, color: c.error, size: SfaSize.iconSmall),
        const SizedBox(width: SfaSpacing.xs),
        Text(text, style: TextStyle(color: c.error)),
      ],
    ),
  );
}

/// The outlets of a task with a search; pops with the id chosen.
class _OutletPicker extends StatefulWidget {
  const _OutletPicker({required this.outlets});

  final List<OutletRow> outlets;

  @override
  State<_OutletPicker> createState() => _OutletPickerState();
}

class _OutletPickerState extends State<_OutletPicker> {
  String _query = '';

  @override
  Widget build(BuildContext context) {
    final q = _query.trim().toLowerCase();
    final shown = [
      for (final o in widget.outlets)
        if (q.isEmpty ||
            [
              o.name,
              o.externalCode,
              o.address,
              o.city,
            ].any((f) => f != null && f.toLowerCase().contains(q)))
          o,
    ];
    return SafeArea(
      child: SizedBox(
        height: MediaQuery.sizeOf(context).height * 0.75,
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: SfaSpacing.l),
              child: TextField(
                key: const Key('task_form.outlet.search'),
                onTapOutside: dismissKeyboardOnTapOutside,
                decoration: InputDecoration(
                  prefixIcon: const Icon(SfaIcons.search),
                  hintText: context.l10n.outletsSearch,
                ),
                onChanged: (v) => setState(() => _query = v),
              ),
            ),
            Expanded(
              child: ListView(
                keyboardDismissBehavior:
                    ScrollViewKeyboardDismissBehavior.onDrag,
                children: [
                  for (final o in shown)
                    ListTile(
                      key: Key('task_form.outlet.${o.id}'),
                      minTileHeight: SfaSize.listRow,
                      title: Text(o.name),
                      subtitle: Text(
                        [o.address, o.city].whereType<String>().join(', '),
                      ),
                      onTap: () => Navigator.of(context).pop(o.id),
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
