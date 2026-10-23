import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../app/field_work.dart';
import '../../auth/session.dart';
import '../../data/db/database.dart' show TeamRole;
import '../../data/team.dart';
import '../../l10n/language.dart';
import '../../ui/tokens/tokens.dart';
import '../../ui/widgets/date_fields.dart' show isoDay;
import 'member_screen.dart';
import 'set_task_screen.dart';
import 'task_form_screen.dart';
import 'team_bloc.dart';

/// `HH:MM` of [at] on the phone's clock.
String timeOf(BuildContext context, DateTime at) =>
    MaterialLocalizations.of(context).formatTimeOfDay(
      TimeOfDay.fromDateTime(at.toLocal()),
      alwaysUse24HourFormat: true,
    );

/// A due date (`YYYY-MM-DD`) for people.
String dueOf(BuildContext context, String dueDate) =>
    MaterialLocalizations.of(context).formatMediumDate(DateTime.parse(dueDate));

/// The «Team» tab of a supervisor (RFC-4 «Режим супервайзера»): «People» — the team's today as of
/// the last sync, with «Data as of HH:MM»; «Tasks» — the tasks set, with their status. «New task»
/// works offline.
class TeamTab extends StatefulWidget {
  const TeamTab({
    super.key,
    required this.session,
    required this.work,
    required this.onRefresh,
    this.onTaskSaved,
  });

  final Session session;
  final FieldWork work;
  final Future<void> Function() onRefresh;

  /// A task was set or changed: send it now.
  final Future<void> Function()? onTaskSaved;

  @override
  State<TeamTab> createState() => _TeamTabState();
}

enum _Section { people, tasks }

class _TeamTabState extends State<TeamTab> {
  late final TeamBloc _bloc = TeamBloc(
    widget.work.team!,
    widget.session.user.id,
  )..add(const TeamOpened());
  var _section = _Section.people;

  @override
  void dispose() {
    unawaited(_bloc.close());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => BlocProvider.value(
    value: _bloc,
    child: Scaffold(
      floatingActionButton: FloatingActionButton.extended(
        key: const Key('team.new_task'),
        onPressed: () => openTaskForm(
          context,
          session: widget.session,
          work: widget.work,
          onSaved: widget.onTaskSaved,
        ),
        icon: const Icon(Icons.add_task),
        label: Text(context.l10n.outletNewTask),
      ),
      body: BlocBuilder<TeamBloc, TeamState>(
        builder: (context, state) => RefreshIndicator.adaptive(
          onRefresh: widget.onRefresh,
          child: ListView(
            key: const Key('team.list'),
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.fromLTRB(
              SfaSpacing.l,
              SfaSpacing.l,
              SfaSpacing.l,
              SfaSize.bottomBar + SfaSpacing.l,
            ),
            children: [
              SegmentedButton<_Section>(
                key: const Key('team.section'),
                segments: [
                  ButtonSegment(
                    value: _Section.people,
                    label: Text(context.l10n.teamPeople),
                    icon: const Icon(Icons.groups_outlined),
                  ),
                  ButtonSegment(
                    value: _Section.tasks,
                    label: Text(context.l10n.teamTasks(_open(state.tasks))),
                    icon: const Icon(Icons.assignment_outlined),
                  ),
                ],
                selected: {_section},
                onSelectionChanged: (s) => setState(() => _section = s.first),
              ),
              const SizedBox(height: SfaSpacing.m),
              if (!state.loaded)
                const SizedBox.shrink()
              else if (_section == _Section.people)
                ..._people(context, state.team)
              else
                ..._tasks(context, state.tasks),
            ],
          ),
        ),
      ),
    ),
  );

  static int _open(List<SetTask> tasks) => tasks
      .where(
        (t) => t.state == SetTaskState.open || t.state == SetTaskState.notSent,
      )
      .length;

  List<Widget> _people(BuildContext context, TeamView? team) {
    if (team == null) return const [];
    final text = Theme.of(context).textTheme;
    final now = widget.work.clock();
    return [
      Text(
        context.l10n.teamAsOf(timeOf(context, team.computedAt)),
        key: const Key('team.as_of'),
        style: text.bodyMedium,
      ),
      const SizedBox(height: SfaSpacing.s),
      if (team.members.isEmpty)
        Text(context.l10n.teamEmpty, key: const Key('team.empty')),
      for (final m in team.members)
        Padding(
          padding: const EdgeInsets.only(bottom: SfaSpacing.s),
          child: MemberCard(
            member: m,
            now: now,
            onTap: () => Navigator.of(context).push(
              MaterialPageRoute<void>(
                builder: (_) => MemberScreen(
                  session: widget.session,
                  work: widget.work,
                  member: m,
                  asOf: team.computedAt,
                  onTaskSaved: widget.onTaskSaved,
                ),
              ),
            ),
          ),
        ),
    ];
  }

  List<Widget> _tasks(BuildContext context, List<SetTask> tasks) => [
    if (tasks.isEmpty)
      Text(context.l10n.teamTasksEmpty, key: const Key('team.tasks.empty')),
    for (final t in tasks)
      SetTaskTile(
        task: t,
        onTap: () => Navigator.of(context).push(
          MaterialPageRoute<void>(
            builder: (_) => SetTaskScreen(
              session: widget.session,
              work: widget.work,
              taskId: t.id,
              onSaved: widget.onTaskSaved,
            ),
          ),
        ),
      ),
  ];
}

/// A team member in «People»: done of planned today, visits outside the plan and the geofence, the
/// last visit and the last sync, with the mark «long ago» (RFC-4, S4-4).
class MemberCard extends StatelessWidget {
  const MemberCard({
    super.key,
    required this.member,
    required this.now,
    this.onTap,
  });

  final TeamMember member;
  final DateTime now;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final c = SfaColors.of(context);
    final m = member;
    final last = m.lastVisit;
    final stale = staleSync(m.lastSyncAt, now);
    final l10n = context.l10n;
    return Card(
      child: InkWell(
        key: Key('member.${m.id}'),
        onTap: onTap,
        borderRadius: BorderRadius.circular(SfaRadius.card),
        child: Padding(
          padding: const EdgeInsets.all(SfaSpacing.l),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(child: Text(m.name, style: text.titleMedium)),
                  if (m.role == TeamRole.supervisor)
                    Text(l10n.teamSupervisor, style: text.bodyMedium),
                  if (onTap != null)
                    Icon(Icons.chevron_right, color: c.textSecondary),
                ],
              ),
              Text(
                [
                  l10n.teamPlannedDone(m.plannedDone, m.planned),
                  if (m.unplanned > 0) l10n.teamUnplanned(m.unplanned),
                ].join(' · '),
                key: Key('member.${m.id}.done'),
                style: text.bodyLarge,
              ),
              if (m.outsideGeofence > 0)
                _Line(
                  key: Key('member.${m.id}.geofence'),
                  status: SfaStatus.warning,
                  text: l10n.teamOutsideGeofence(m.outsideGeofence),
                ),
              Text(
                last == null
                    ? l10n.teamNoVisits
                    : l10n.teamLastVisit(
                        last.outletName ?? l10n.teamOutletUnknownLower,
                        timeOf(context, last.startedAt),
                      ),
                key: Key('member.${m.id}.last_visit'),
                style: text.bodyMedium,
              ),
              if (stale)
                _Line(
                  key: Key('member.${m.id}.stale'),
                  status: SfaStatus.warning,
                  text: m.lastSyncAt == null
                      ? l10n.teamNeverSynced
                      : l10n.teamNoSyncSince(_when(context, m.lastSyncAt!)),
                )
              else
                Text(
                  l10n.syncedAt(timeOf(context, m.lastSyncAt!)),
                  key: Key('member.${m.id}.sync'),
                  style: text.bodyMedium,
                ),
            ],
          ),
        ),
      ),
    );
  }

  String _when(BuildContext context, DateTime at) {
    final local = at.toLocal();
    final today = now.toLocal();
    final time = timeOf(context, at);
    return isoDay(local) == isoDay(today)
        ? time
        : '${MaterialLocalizations.of(context).formatShortMonthDay(local)} $time';
  }
}

/// A line with a status icon: never by colour alone (RFC-4 principle 5).
class _Line extends StatelessWidget {
  const _Line({super.key, required this.status, required this.text});

  final SfaStatus status;
  final String text;

  @override
  Widget build(BuildContext context) {
    final c = SfaColors.of(context);
    return Row(
      children: [
        Icon(status.icon, color: status.color(c), size: SfaSize.iconSmall),
        const SizedBox(width: SfaSpacing.xs),
        Expanded(
          child: Text(text, style: TextStyle(color: status.color(c))),
        ),
      ],
    );
  }
}

/// What a task's status says and shows (RFC-4 principle 5: an icon and words).
(String, IconData, Color) taskStateLook(
  SetTaskState state,
  SfaColors c,
  AppLocalizations l10n,
) => switch (state) {
  SetTaskState.notSent => (l10n.taskStateWaiting, Icons.cloud_queue, c.pending),
  SetTaskState.open => (
    l10n.taskStateOpen,
    Icons.assignment_outlined,
    c.accent,
  ),
  SetTaskState.done => (l10n.taskDone, SfaStatus.success.icon, c.success),
  SetTaskState.expired => (
    l10n.taskStateExpired,
    SfaStatus.warning.icon,
    c.warning,
  ),
  SetTaskState.cancelled => (l10n.taskCancelled, Icons.block, c.textSecondary),
  SetTaskState.rejected => (
    l10n.taskStateRejected,
    SfaStatus.error.icon,
    c.error,
  ),
};

/// Who does [task], in words: «Me», a name, or «Not in your team».
String assigneeLabel(SetTask task, AppLocalizations l10n) =>
    task.assignedToMe ? l10n.taskMe : task.assigneeName ?? l10n.taskNotInTeam;

/// A task in a list: its text, where and who, the due date and the status.
class SetTaskTile extends StatelessWidget {
  const SetTaskTile({super.key, required this.task, this.onTap});

  final SetTask task;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final l10n = context.l10n;
    final (label, icon, color) = taskStateLook(
      task.state,
      SfaColors.of(context),
      l10n,
    );
    return Card(
      margin: const EdgeInsets.only(bottom: SfaSpacing.s),
      child: ListTile(
        key: Key('set_task.${task.id}'),
        minTileHeight: SfaSize.listRow,
        onTap: onTap,
        leading: Icon(icon, color: color),
        title: Text(
          task.description,
          maxLines: 2,
          overflow: TextOverflow.ellipsis,
        ),
        subtitle: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              [
                task.outletName ?? l10n.taskOutletUnknown,
                assigneeLabel(task, l10n),
              ].join(' · '),
            ),
            Text(
              [
                l10n.taskDue(dueOf(context, task.dueDate)),
                label,
                if (task.changePending && task.state != SetTaskState.notSent)
                  l10n.taskChangePending,
              ].join(' · '),
              key: Key('set_task.${task.id}.state'),
              style: text.bodyMedium?.copyWith(color: color),
            ),
          ],
        ),
        trailing: onTap == null ? null : const Icon(Icons.chevron_right),
      ),
    );
  }
}
