import '../../data/db/database.dart';
import '../../data/field_data.dart';
import '../../l10n/language.dart';
import '../visit/start_visit.dart';
import '../visit/visit_context.dart';

/// Where a planned visit of today stands (RFC-4 «Карта дня», S3-2).
enum PlanStatus { notStarted, inProgress, completed, cancelled }

/// The status a planned visit takes from the worker's visits at its outlet on its day (Г1: the
/// device matches by outlet and local date, as the server does): one in progress wins, then a
/// finished one, whatever its upload state, then a cancelled one — it does not fulfil the plan
/// (В4, ADR-0045 p. 2).
PlanStatus planStatus(Iterable<VisitRow> visits) {
  if (visits.any((v) => v.status == VisitStatus.draft)) {
    return PlanStatus.inProgress;
  }
  if (visits.any((v) => v.cancelledAt == null)) return PlanStatus.completed;
  if (visits.isNotEmpty) return PlanStatus.cancelled;
  return PlanStatus.notStarted;
}

/// The visit that gives a planned visit its [status], newest first.
VisitRow? _visitOf(PlanStatus status, List<VisitRow> visits) =>
    switch (status) {
      PlanStatus.inProgress => visits.firstWhere(
        (v) => v.status == VisitStatus.draft,
      ),
      PlanStatus.completed => visits.firstWhere((v) => v.cancelledAt == null),
      PlanStatus.cancelled => visits.first,
      PlanStatus.notStarted => null,
    };

/// A planned visit of today on «My day».
class PlannedVisit {
  const PlannedVisit({
    required this.plan,
    required this.outlet,
    required this.status,
    this.visit,
    this.noForm = false,
  });

  final PlannedVisitRow plan;
  final OutletRow outlet;
  final PlanStatus status;

  /// The visit that gives [status], newest first; null when not started.
  final VisitRow? visit;

  /// No template of the current config can start here (ADR-0039 p. 3, Г2): the plan names a
  /// template the config no longer has, or none applies to the outlet.
  final bool noForm;
}

/// «My day» (RFC-4 «Карта экранов», ADR-0045).
class MyDay {
  const MyDay({
    this.inProgress = const [],
    this.plan = const [],
    this.other = const [],
    this.correctable = const [],
    this.correctableUntil,
    this.reasons = const {},
  });

  /// The visit in progress, on top.
  final List<VisitSummary> inProgress;

  /// Today's planned visits in plan order: `position`, then those without one by outlet name.
  final List<PlannedVisit> plan;

  /// Today's finished and cancelled visits that match no planned visit, newest first.
  final List<VisitSummary> other;

  /// Finished visits of earlier days whose edit window is still open, newest first (Г5,
  /// ADR-0047 p. 2): after midnight the edit window of yesterday's visits stays open
  /// `edit_window_hours` more, and «My day» is the way to them.
  final List<VisitSummary> correctable;

  /// The earliest end of the edit windows of [correctable]: «My day» is rebuilt then.
  final DateTime? correctableUntil;

  /// Names of the cancel reasons by key.
  final Map<String, String> reasons;

  bool get isEmpty =>
      inProgress.isEmpty &&
      plan.isEmpty &&
      other.isEmpty &&
      correctable.isEmpty;

  /// Planned visits finished or cancelled.
  int get closed => plan
      .where(
        (p) =>
            p.status == PlanStatus.completed ||
            p.status == PlanStatus.cancelled,
      )
      .length;
}

/// Builds «My day» at [now] from [rows]. «Today» of a planned visit is the date in its outlet's
/// zone, as the plan is dated (ADR-0041 p. 1); [dayStart] is the phone's midnight that bounds the
/// other visits.
MyDay myDay(DayRows rows, DateTime now, DateTime dayStart) {
  final plan = <PlannedVisit>[];
  final matched = <String>{};
  for (final (row, outlet) in rows.plans) {
    final date = localDate(now, outlet.timezone);
    if (row.date != date) continue;
    final visits = [
      for (final v in rows.visits)
        if (v.visit.outletId == outlet.id &&
            localDate(v.visit.startedAt, outlet.timezone) == date)
          v.visit,
    ];
    matched.addAll(visits.map((v) => v.id));
    final status = planStatus(visits);
    final config = rows.config;
    plan.add(
      PlannedVisit(
        plan: row,
        outlet: outlet,
        status: status,
        visit: _visitOf(status, visits),
        noForm:
            config != null &&
            availableTemplates(config, outlet, plan: row).isEmpty,
      ),
    );
  }
  plan.sort((a, b) {
    final (pa, pb) = (a.plan.position, b.plan.position);
    if (pa != pb) {
      if (pa == null) return 1;
      if (pb == null) return -1;
      return pa.compareTo(pb);
    }
    return a.outlet.name.toLowerCase().compareTo(b.outlet.name.toLowerCase());
  });
  final dayStartUtc = dayStart.toUtc();
  final until = <String, DateTime>{};
  for (final v in rows.visits) {
    final visit = v.visit;
    if (!visit.startedAt.isBefore(dayStartUtc) || matched.contains(visit.id)) {
      continue;
    }
    if (!correctableStatus(visit)) continue;
    final end = editWindowEnd(
      visit.startedAt,
      v.outlet?.timezone,
      rows.editWindowHours,
    );
    if (end.isAfter(now)) until[visit.id] = end;
  }
  return MyDay(
    inProgress: [
      for (final v in rows.visits)
        if (v.visit.status == VisitStatus.draft) v,
    ],
    plan: plan,
    reasons: rows.reasons,
    other: [
      for (final v in rows.visits)
        if (v.visit.status != VisitStatus.draft &&
            !matched.contains(v.visit.id) &&
            !v.visit.startedAt.isBefore(dayStartUtc))
          v,
    ],
    correctable: [
      for (final v in rows.visits)
        if (until.containsKey(v.visit.id)) v,
    ],
    correctableUntil: until.values.fold<DateTime?>(
      null,
      (min, end) => min == null || end.isBefore(min) ? end : min,
    ),
  );
}

/// A visit «Edit» can reopen (ADR-0047 p. 2): finished, not cancelled, and not waiting on a
/// rejected upload.
bool correctableStatus(VisitRow visit) =>
    visit.finishedAt != null &&
    visit.cancelledAt == null &&
    (visit.status == VisitStatus.completed ||
        visit.status == VisitStatus.accepted);

/// A planned visit's status in words, in the list and on the map (RFC-4 principle 5).
String planStatusText(PlanStatus status, AppLocalizations l10n) =>
    switch (status) {
      PlanStatus.notStarted => l10n.planNotStarted,
      PlanStatus.inProgress => l10n.planInProgress,
      PlanStatus.completed => l10n.planDone,
      PlanStatus.cancelled => l10n.planCancelled,
    };
