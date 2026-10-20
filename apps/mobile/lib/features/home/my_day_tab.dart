import 'dart:async';

import 'package:flutter/material.dart';

import '../../app/field_work.dart';
import '../../auth/session.dart';
import '../../data/db/database.dart';
import '../../data/field_data.dart';
import '../../ui/tokens/tokens.dart';
import '../visit/visit_screen.dart';

/// «My day» (RFC-4): the visit in progress first, then today's visits with their upload state.
/// Slice 1 has no visit plan (slice 3): visits start from «Outlets».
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

class _MyDayTabState extends State<MyDayTab> {
  late Stream<List<VisitSummary>> _visits;
  Timer? _midnight;

  @override
  void initState() {
    super.initState();
    _watchToday();
  }

  /// Follows today's visits and starts over at midnight: the app stays open all day.
  void _watchToday() {
    final now = widget.work.clock();
    final today = DateTime(now.year, now.month, now.day);
    _visits = widget.work.data.watchDay(widget.session.user.id, today);
    _midnight?.cancel();
    _midnight = Timer(
      DateTime(today.year, today.month, today.day + 1).difference(now),
      () => setState(_watchToday),
    );
  }

  @override
  void dispose() {
    _midnight?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => StreamBuilder<List<VisitSummary>>(
    stream: _visits,
    builder: (context, snapshot) {
      final visits = snapshot.data;
      return RefreshIndicator.adaptive(
        onRefresh: widget.onRefresh,
        child: ListView(
          key: const Key('day.list'),
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.all(SfaSpacing.l),
          children: [
            if (visits != null && visits.isEmpty) ...[
              Text(
                'No visits today yet.',
                style: Theme.of(context).textTheme.titleMedium,
              ),
              const SizedBox(height: SfaSpacing.s),
              const Text('Pick an outlet to start a visit.'),
              const SizedBox(height: SfaSpacing.l),
              OutlinedButton(
                key: const Key('day.find_outlet'),
                onPressed: widget.onFindOutlet,
                child: const Text('Find an outlet'),
              ),
            ],
            for (final v in visits ?? const <VisitSummary>[])
              Padding(
                padding: const EdgeInsets.only(bottom: SfaSpacing.s),
                child: v.visit.status == VisitStatus.draft
                    ? _InProgress(
                        visit: v,
                        onOpen: () async {
                          await openVisit(
                            context,
                            widget.work,
                            v.visit.id,
                            onCompleted: widget.onCompleted,
                          );
                          await widget.onVisitClosed?.call();
                        },
                      )
                    : _Finished(visit: v),
              ),
          ],
        ),
      );
    },
  );
}

class _InProgress extends StatelessWidget {
  const _InProgress({required this.visit, required this.onOpen});

  final VisitSummary visit;
  final VoidCallback onOpen;

  @override
  Widget build(BuildContext context) {
    final c = SfaColors.of(context);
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
            Text('In progress', style: Theme.of(context).textTheme.bodyMedium),
            Text(
              visit.outlet?.name ?? 'Outlet',
              style: Theme.of(context).textTheme.titleLarge,
            ),
            Text('Started ${_time(context, visit.visit.startedAt)}'),
            const SizedBox(height: SfaSpacing.m),
            FilledButton(
              key: const Key('day.continue'),
              onPressed: onOpen,
              child: const Text('Continue visit'),
            ),
          ],
        ),
      ),
    );
  }
}

class _Finished extends StatelessWidget {
  const _Finished({required this.visit});

  final VisitSummary visit;

  @override
  Widget build(BuildContext context) {
    final c = SfaColors.of(context);
    final (icon, label, color) = switch (visit.visit.status) {
      VisitStatus.accepted => (SfaStatus.success.icon, 'Sent', c.success),
      VisitStatus.rejected => (
        SfaStatus.warning.icon,
        'Not accepted',
        c.warning,
      ),
      _ => (Icons.schedule, 'Waiting for upload', c.pending),
    };
    final finished = visit.visit.finishedAt;
    return Card(
      key: Key('day.visit.${visit.visit.id}'),
      child: ListTile(
        minTileHeight: SfaSize.listRow,
        title: Text(visit.outlet?.name ?? 'Outlet'),
        subtitle: Text(
          [
            _time(context, visit.visit.startedAt),
            if (finished != null) _time(context, finished),
          ].join('–'),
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
