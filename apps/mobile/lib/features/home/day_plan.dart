import '../../data/db/database.dart';
import '../../data/field_data.dart';
import '../visit/start_visit.dart';
import '../visit/visit_context.dart';

/// Where a planned visit of today stands (RFC-4 «Карта дня», S3-2).
enum PlanStatus { notStarted, inProgress, completed, cancelled }

/// The status a planned visit takes from the worker's visits at its outlet on its day (Г1: the
/// device matches by outlet and local date, as the server does): one in progress wins, then a
/// finished one, whatever its upload state. A cancelled visit comes with task 3.11.
PlanStatus planStatus(Iterable<VisitStatus> visits) {
  if (visits.contains(VisitStatus.draft)) return PlanStatus.inProgress;
  if (visits.isNotEmpty) return PlanStatus.completed;
  return PlanStatus.notStarted;
}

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
  });

  /// The visit in progress, on top.
  final List<VisitSummary> inProgress;

  /// Today's planned visits in plan order: `position`, then those without one by outlet name.
  final List<PlannedVisit> plan;

  /// Today's finished visits that match no planned visit, newest first.
  final List<VisitSummary> other;

  bool get isEmpty => inProgress.isEmpty && plan.isEmpty && other.isEmpty;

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
    final status = planStatus(visits.map((v) => v.status));
    final config = rows.config;
    plan.add(
      PlannedVisit(
        plan: row,
        outlet: outlet,
        status: status,
        visit: status == PlanStatus.inProgress
            ? visits.firstWhere((v) => v.status == VisitStatus.draft)
            : visits.firstOrNull,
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
  return MyDay(
    inProgress: [
      for (final v in rows.visits)
        if (v.visit.status == VisitStatus.draft) v,
    ],
    plan: plan,
    other: [
      for (final v in rows.visits)
        if (v.visit.status != VisitStatus.draft &&
            !matched.contains(v.visit.id) &&
            !v.visit.startedAt.isBefore(dayStartUtc))
          v,
    ],
  );
}
