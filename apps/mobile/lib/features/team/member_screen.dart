import 'package:flutter/material.dart';

import '../../app/field_work.dart';
import '../../auth/session.dart';
import '../../data/team.dart';
import '../../l10n/language.dart';
import '../../ui/tokens/tokens.dart';
import '../../ui/widgets/date_fields.dart' show isoDay;
import '../visit/visit_context.dart' show localDate;
import 'set_task_screen.dart';
import 'task_form_screen.dart';
import 'team_tab.dart';

/// The card of a team member (RFC-4 «Режим супервайзера»): today as of the last sync, the plan for
/// today in order and the tasks set to them, with «New task». The plan has no status per visit:
/// the phone has only the counts of `team_status` (ADR-0056 p. 5; Aleh 2026-10-21).
class MemberScreen extends StatefulWidget {
  const MemberScreen({
    super.key,
    required this.session,
    required this.work,
    required this.member,
    required this.asOf,
    this.onTaskSaved,
  });

  final Session session;
  final FieldWork work;
  final TeamMember member;

  /// When the server counted [member]'s today.
  final DateTime asOf;
  final Future<void> Function()? onTaskSaved;

  @override
  State<MemberScreen> createState() => _MemberScreenState();
}

class _MemberScreenState extends State<MemberScreen> {
  late final DateTime _now = widget.work.clock();
  late final Stream<List<PlanStop>> _plan = widget.work.team!.watchPlanOf(
    widget.member.id,
    // The plan is dated in each outlet's zone: a day either side covers them.
    fromDate: isoDay(_shift(-1)),
    toDate: isoDay(_shift(1)),
  );
  late final Stream<List<SetTask>> _tasks = widget.work.team!
      .watchSetTasks(widget.session.user.id)
      .map(
        (all) => [
          for (final t in all)
            if (t.assigneeId == widget.member.id) t,
        ],
      );

  DateTime _shift(int days) {
    final local = _now.toLocal();
    return DateTime(local.year, local.month, local.day + days);
  }

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final m = widget.member;
    final l10n = context.l10n;
    return Scaffold(
      appBar: AppBar(title: Text(m.name)),
      floatingActionButton: FloatingActionButton.extended(
        key: const Key('member.new_task'),
        onPressed: () => openTaskForm(
          context,
          session: widget.session,
          work: widget.work,
          assigneeId: m.id,
          onSaved: widget.onTaskSaved,
        ),
        icon: const Icon(SfaIcons.newTask),
        label: Text(l10n.outletNewTask),
      ),
      body: StreamBuilder<List<PlanStop>>(
        stream: _plan,
        builder: (context, plan) => StreamBuilder<List<SetTask>>(
          stream: _tasks,
          builder: (context, tasks) {
            final today = [
              for (final s in plan.data ?? const <PlanStop>[])
                if (s.plan.date == localDate(_now, s.outlet.timezone)) s,
            ];
            final open = tasks.data ?? const <SetTask>[];
            return ListView(
              key: const Key('member.list'),
              padding: const EdgeInsets.fromLTRB(
                SfaSpacing.l,
                SfaSpacing.l,
                SfaSpacing.l,
                SfaSize.bottomBar + SfaSpacing.l,
              ),
              children: [
                Text(
                  l10n.teamAsOf(timeOf(context, widget.asOf)),
                  style: text.bodyMedium,
                ),
                MemberCard(member: m, now: _now),
                const SizedBox(height: SfaSpacing.l),
                Text(l10n.memberPlanToday, style: text.titleMedium),
                const SizedBox(height: SfaSpacing.s),
                if (plan.hasData && today.isEmpty)
                  Text(l10n.mapNoPlan, key: const Key('member.plan.empty')),
                for (final (i, s) in today.indexed)
                  Card(
                    margin: const EdgeInsets.only(bottom: SfaSpacing.s),
                    child: ListTile(
                      key: Key('member.plan.${s.plan.id}'),
                      minTileHeight: SfaSize.listRow,
                      leading: CircleAvatar(child: Text('${i + 1}')),
                      title: Text(s.outlet.name),
                      subtitle: Text(
                        _tasksAt(open, s.outlet.id, l10n).ifEmpty(
                          [
                            s.outlet.address,
                            s.outlet.city,
                          ].whereType<String>().join(', '),
                        ),
                      ),
                      trailing: IconButton(
                        key: Key('member.plan.${s.plan.id}.task'),
                        tooltip: l10n.memberNewTaskHere,
                        icon: const Icon(SfaIcons.newTask),
                        onPressed: () => openTaskForm(
                          context,
                          session: widget.session,
                          work: widget.work,
                          assigneeId: m.id,
                          outletId: s.outlet.id,
                          onSaved: widget.onTaskSaved,
                        ),
                      ),
                    ),
                  ),
                const SizedBox(height: SfaSpacing.l),
                Text(l10n.tasksTitle, style: text.titleMedium),
                const SizedBox(height: SfaSpacing.s),
                if (tasks.hasData && open.isEmpty)
                  Text(
                    l10n.memberNoTasks,
                    key: const Key('member.tasks.empty'),
                  ),
                for (final t in open)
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
              ],
            );
          },
        ),
      ),
    );
  }

  /// The tasks at [outletId] still to do, in words.
  static String _tasksAt(
    List<SetTask> tasks,
    String outletId,
    AppLocalizations l10n,
  ) {
    final n = tasks
        .where(
          (t) =>
              t.outletId == outletId &&
              (t.state == SetTaskState.open || t.state == SetTaskState.notSent),
        )
        .length;
    return n == 0 ? '' : l10n.memberOpenTasks(n);
  }
}

extension on String {
  String ifEmpty(String other) => isEmpty ? other : this;
}
