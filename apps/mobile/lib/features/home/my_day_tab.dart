import 'dart:async';

import 'package:flutter/material.dart';

import '../../app/field_work.dart';
import '../../auth/session.dart';
import '../../data/db/database.dart';
import '../../data/field_data.dart';
import '../../l10n/language.dart';
import '../../ui/tokens/tokens.dart';
import '../../ui/widgets/task_badge.dart';
import '../../ui/widgets/date_fields.dart' show isoDay;
import '../../ui/widgets/test_id.dart';
import '../visit/visit_screen.dart';
import 'day_map.dart';
import 'day_plan.dart';
import 'outlets_tab.dart' show openOutlet;

/// «My day» (RFC-4 «Карта экранов», ADR-0045): the visit in progress first, then today's plan in
/// order with the status of each planned visit, then today's visits outside the plan with their
/// upload state. A planned visit opens its outlet's card; visits outside the plan start from
/// «Outlets». «List / Map» switches to the day map of the plan (RFC-4 «Карта дня»).
class MyDayTab extends StatefulWidget {
  const MyDayTab({
    super.key,
    required this.session,
    required this.work,
    required this.onRefresh,
    required this.onFindOutlet,
    this.onCompleted,
    this.onVisitClosed,
  });

  final Session session;
  final FieldWork work;
  final Future<void> Function() onRefresh;
  final VoidCallback onFindOutlet;
  final Future<void> Function()? onCompleted;

  /// The visit screen closed (after [onCompleted], if it finished).
  final Future<void> Function()? onVisitClosed;

  @override
  State<MyDayTab> createState() => _MyDayTabState();
}

/// How «My day» shows the day.
enum DayView { list, map }

class _MyDayTabState extends State<MyDayTab> {
  late Stream<MyDay> _day;

  /// Open tasks of the worker by outlet, for the mark on planned visits (ADR-0058 p. 4).
  late final Stream<Map<String, List<DateTime>>> _tasks = widget.work.data
      .watchOpenTasks(widget.session.user.id);
  DayView _view = DayView.list;

  /// The map is built the first time it is shown and then kept: its position is asked once, not on
  /// every switch.
  bool _mapShown = false;
  Timer? _midnight;

  /// Rebuilds «My day» when the earliest edit window of [MyDay.correctable] closes.
  Timer? _windowClose;

  @override
  void initState() {
    super.initState();
    _watchToday();
  }

  /// Follows today's plan and visits and starts over at midnight: the app stays open all day.
  void _watchToday() {
    final work = widget.work;
    final now = work.clock();
    final local = now.toLocal();
    final today = DateTime(local.year, local.month, local.day);
    // The plan is dated in each outlet's zone: a day either side of the phone's date covers them.
    // Visits are read a day further back: yesterday's in the outlet's zone may still be correctable
    // (Г5, ADR-0047 p. 2), and that zone can be a day behind the phone's.
    final since = DateTime(today.year, today.month, today.day - 1);
    final until = DateTime(today.year, today.month, today.day + 1);
    final visitsSince = DateTime(today.year, today.month, today.day - 2);
    _day = work.data
        .watchDayRows(
          widget.session.user.id,
          widget.session.project.id,
          visitsSince,
          fromDate: isoDay(since),
          toDate: isoDay(until),
        )
        .map((rows) {
          final day = myDay(rows, work.clock(), today);
          _closeWindowAt(day.correctableUntil);
          return day;
        });
    _midnight?.cancel();
    _midnight = Timer(
      DateTime(today.year, today.month, today.day + 1).difference(local),
      () => setState(_watchToday),
    );
  }

  void _closeWindowAt(DateTime? end) {
    _windowClose?.cancel();
    _windowClose = end == null
        ? null
        : Timer(end.difference(widget.work.clock()), () {
            if (mounted) setState(_watchToday);
          });
  }

  @override
  void dispose() {
    _midnight?.cancel();
    _windowClose?.cancel();
    super.dispose();
  }

  Future<void> _openVisit(String id) async {
    await openVisit(context, widget.work, id, onCompleted: widget.onCompleted);
    await widget.onVisitClosed?.call();
  }

  void _openPlanned(PlannedVisit p, {bool navigate = false}) => openOutlet(
    context,
    session: widget.session,
    work: widget.work,
    outlet: p.outlet,
    onCompleted: widget.onCompleted,
    onVisitClosed: widget.onVisitClosed,
    navigate: navigate,
  );

  @override
  Widget build(BuildContext context) => StreamBuilder<MyDay>(
    stream: _day,
    builder: (context, snapshot) {
      final day = snapshot.data;
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(
              SfaSpacing.l,
              SfaSpacing.s,
              SfaSpacing.l,
              0,
            ),
            child: SegmentedButton<DayView>(
              key: const Key('day.view'),
              showSelectedIcon: false,
              segments: [
                ButtonSegment(
                  value: DayView.list,
                  icon: const Icon(Icons.list),
                  label: Text(
                    context.l10n.dayList,
                    key: const Key('day.view.list'),
                  ),
                ),
                ButtonSegment(
                  value: DayView.map,
                  icon: const Icon(Icons.map_outlined),
                  label: Text(
                    context.l10n.dayMap,
                    key: const Key('day.view.map'),
                  ),
                ),
              ],
              selected: {_view},
              onSelectionChanged: (v) => setState(() {
                _view = v.single;
                if (_view == DayView.map) _mapShown = true;
              }),
            ),
          ),
          Expanded(
            child: IndexedStack(
              index: _view.index,
              children: [
                StreamBuilder<Map<String, List<DateTime>>>(
                  stream: _tasks,
                  builder: (context, tasks) =>
                      _list(context, day, tasks.data ?? const {}),
                ),
                if (_mapShown)
                  DayMap(
                    plan: day?.plan ?? const [],
                    work: widget.work,
                    // As in the list: a finished planned visit opens to read or correct, the
                    // others open the outlet card, here with «Navigate» (ADR-0048 p. 6).
                    onOpen: (p) {
                      if (p.status == PlanStatus.completed && p.visit != null) {
                        _openVisit(p.visit!.id);
                      } else {
                        _openPlanned(p, navigate: true);
                      }
                    },
                  )
                else
                  const SizedBox.shrink(),
              ],
            ),
          ),
        ],
      );
    },
  );

  Widget _list(
    BuildContext context,
    MyDay? day,
    Map<String, List<DateTime>> tasks,
  ) {
    final text = Theme.of(context).textTheme;
    final l10n = context.l10n;
    final now = widget.work.clock();
    return RefreshIndicator.adaptive(
      onRefresh: widget.onRefresh,
      child: ListView(
        key: const Key('day.list'),
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.all(SfaSpacing.l),
        children: [
          if (day != null && day.isEmpty) ...[
            Text(l10n.dayEmpty, style: text.titleMedium),
            const SizedBox(height: SfaSpacing.s),
            Text(l10n.dayEmptyHint),
            const SizedBox(height: SfaSpacing.l),
            OutlinedButton(
              key: const Key('day.find_outlet'),
              onPressed: widget.onFindOutlet,
              child: Text(l10n.dayFindOutlet),
            ),
          ],
          for (final v in day?.inProgress ?? const <VisitSummary>[])
            Padding(
              padding: const EdgeInsets.only(bottom: SfaSpacing.s),
              child: _InProgress(
                visit: v,
                onOpen: () => _openVisit(v.visit.id),
              ),
            ),
          if (day != null && day.correctable.isNotEmpty) ...[
            Padding(
              padding: const EdgeInsets.symmetric(vertical: SfaSpacing.s),
              child: Text(
                l10n.dayCorrectable,
                key: const Key('day.correctable'),
                style: text.titleMedium,
              ),
            ),
            for (final v in day.correctable)
              Padding(
                padding: const EdgeInsets.only(bottom: SfaSpacing.s),
                child: _Finished(
                  visit: v,
                  reasons: day.reasons,
                  onOpen: () => _openVisit(v.visit.id),
                  withDate: true,
                ),
              ),
          ],
          if (day != null && day.plan.isNotEmpty) ...[
            Padding(
              padding: const EdgeInsets.symmetric(vertical: SfaSpacing.s),
              child: Text(
                l10n.dayPlan(day.closed, day.plan.length),
                key: const Key('day.plan'),
                style: text.titleMedium,
              ),
            ),
            for (final (i, p) in day.plan.indexed)
              Padding(
                padding: const EdgeInsets.only(bottom: SfaSpacing.s),
                child: _Planned(
                  number: i + 1,
                  planned: p,
                  reasons: day.reasons,
                  tasks: openTaskCount(tasks[p.outlet.id], now),
                  // A finished planned visit opens to read or correct; otherwise the outlet's
                  // card starts or continues one (ADR-0047 p. 6).
                  onTap: p.status == PlanStatus.completed && p.visit != null
                      ? () => _openVisit(p.visit!.id)
                      : () => _openPlanned(p),
                ),
              ),
          ],
          if (day != null && day.other.isNotEmpty) ...[
            if (day.plan.isNotEmpty)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: SfaSpacing.s),
                child: Text(
                  l10n.dayOther,
                  key: const Key('day.other'),
                  style: text.titleMedium,
                ),
              ),
            for (final v in day.other)
              Padding(
                padding: const EdgeInsets.only(bottom: SfaSpacing.s),
                child: _Finished(
                  visit: v,
                  reasons: day.reasons,
                  onOpen: v.visit.cancelledAt == null
                      ? () => _openVisit(v.visit.id)
                      : null,
                ),
              ),
          ],
        ],
      ),
    );
  }
}

/// A planned visit of today: its number in the plan, the outlet and the status in words and an
/// icon (RFC-4 principle 5).
class _Planned extends StatelessWidget {
  const _Planned({
    required this.number,
    required this.planned,
    required this.onTap,
    this.reasons = const {},
    this.tasks = 0,
  });

  final int number;
  final PlannedVisit planned;
  final VoidCallback onTap;

  /// Names of the cancel reasons by key.
  final Map<String, String> reasons;

  /// Open tasks of the worker at the outlet.
  final int tasks;

  @override
  Widget build(BuildContext context) {
    final c = SfaColors.of(context);
    final text = Theme.of(context).textTheme;
    final l10n = context.l10n;
    final outlet = planned.outlet;
    final label = planStatusText(planned.status, l10n);
    final (icon, color) = switch (planned.status) {
      PlanStatus.notStarted => (Icons.radio_button_unchecked, c.textSecondary),
      PlanStatus.inProgress => (Icons.timelapse, c.accent),
      PlanStatus.completed => (SfaStatus.success.icon, c.success),
      PlanStatus.cancelled => (Icons.cancel_outlined, c.textSecondary),
    };
    final visit = planned.visit;
    final finished = visit?.finishedAt;
    final details = [
      [outlet.address, outlet.city].whereType<String>().join(', '),
      if (visit != null && finished != null)
        '${_time(context, visit.startedAt)}–${_time(context, finished)}'
            ' · ${visit.cancelledAt == null ? _upload(visit.status, l10n) : _reason(reasons, visit)}',
      if (planned.noForm && planned.status == PlanStatus.notStarted)
        l10n.dayNoForm,
    ].where((l) => l.isNotEmpty);
    return Card(
      key: Key('day.plan.${planned.plan.id}'),
      child: ListTile(
        minTileHeight: SfaSize.listRow,
        onTap: onTap,
        leading: CircleAvatar(
          radius: SfaSize.icon / 2 + SfaSpacing.xs,
          backgroundColor: c.surface,
          foregroundColor: c.textPrimary,
          child: Text('$number', style: text.labelLarge),
        ),
        title: Text(outlet.name),
        subtitle: details.isEmpty && tasks == 0
            ? null
            : Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (details.isNotEmpty) Text(details.join('\n')),
                  if (tasks > 0)
                    TaskBadge(
                      key: Key('day.plan.${planned.plan.id}.tasks'),
                      count: tasks,
                    ),
                ],
              ),
        trailing: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, color: color, size: SfaSize.iconSmall),
            const SizedBox(width: SfaSpacing.xs),
            Text(
              label,
              key: Key('day.plan.${planned.plan.id}.status'),
              style: TextStyle(color: color),
            ),
          ],
        ),
      ),
    );
  }
}

/// The name of the cancel reason of [visit]; its key when the phone does not know it.
String _reason(Map<String, String> reasons, VisitRow visit) =>
    reasons[visit.cancelReason] ?? visit.cancelReason ?? '';

String _upload(VisitStatus status, AppLocalizations l10n) => switch (status) {
  VisitStatus.accepted => l10n.visitSent,
  VisitStatus.rejected => l10n.visitNotAccepted,
  _ => l10n.visitWaiting,
};

class _InProgress extends StatelessWidget {
  const _InProgress({required this.visit, required this.onOpen});

  final VisitSummary visit;
  final VoidCallback onOpen;

  @override
  Widget build(BuildContext context) {
    final c = SfaColors.of(context);
    final l10n = context.l10n;
    return Card(
      key: Key('day.draft.${visit.visit.id}'),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(SfaRadius.card),
        side: BorderSide(color: c.accent, width: SfaSize.border),
      ),
      child: Padding(
        padding: const EdgeInsets.all(SfaSpacing.l),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              l10n.visitInProgress,
              style: Theme.of(context).textTheme.bodyMedium,
            ),
            Text(
              visit.outlet?.name ?? l10n.outletFallback,
              style: Theme.of(context).textTheme.titleLarge,
            ),
            Text(l10n.visitStarted(_time(context, visit.visit.startedAt))),
            const SizedBox(height: SfaSpacing.m),
            TestId(
              'day.continue',
              child: FilledButton(
                key: const Key('day.continue'),
                onPressed: onOpen,
                child: Text(l10n.continueVisit),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// A visit of today outside the plan: finished with its upload state, or cancelled with its reason
/// (S3-4). A finished one opens to read or correct.
class _Finished extends StatelessWidget {
  const _Finished({
    required this.visit,
    this.reasons = const {},
    this.onOpen,
    this.withDate = false,
  });

  final VisitSummary visit;

  /// The visit is of an earlier day: its date goes before the times.
  final bool withDate;
  final Map<String, String> reasons;
  final VoidCallback? onOpen;

  @override
  Widget build(BuildContext context) {
    final c = SfaColors.of(context);
    final l10n = context.l10n;
    final cancelled = visit.visit.cancelledAt != null;
    final (icon, label, color) = switch (visit.visit.status) {
      _ when cancelled => (
        Icons.cancel_outlined,
        l10n.planCancelled,
        c.textSecondary,
      ),
      VisitStatus.accepted => (
        SfaStatus.success.icon,
        l10n.visitSent,
        c.success,
      ),
      VisitStatus.rejected => (
        SfaStatus.warning.icon,
        l10n.visitNotAccepted,
        c.warning,
      ),
      _ => (Icons.schedule, l10n.visitWaiting, c.pending),
    };
    final finished = visit.visit.finishedAt;
    return Card(
      key: Key('day.visit.${visit.visit.id}'),
      child: ListTile(
        minTileHeight: SfaSize.listRow,
        onTap: onOpen,
        title: Text(visit.outlet?.name ?? l10n.outletFallback),
        subtitle: Text(
          [
            if (withDate)
              MaterialLocalizations.of(context)
                  .formatShortMonthDay(visit.visit.startedAt.toLocal()),
            [
              _time(context, visit.visit.startedAt),
              if (finished != null) _time(context, finished),
            ].join('–'),
            if (cancelled) _reason(reasons, visit.visit),
          ].join(' · '),
        ),
        trailing: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, color: color, size: SfaSize.iconSmall),
            const SizedBox(width: SfaSpacing.xs),
            Text(label, style: TextStyle(color: color)),
          ],
        ),
      ),
    );
  }
}

String _time(BuildContext context, DateTime at) =>
    MaterialLocalizations.of(context).formatTimeOfDay(
      TimeOfDay.fromDateTime(at.toLocal()),
      alwaysUse24HourFormat: true,
    );
