// The supervisor's mode on the phone (RFC-4 «Режим супервайзера», ADR-0056, ADR-0059): the team
// with its today from `team_status`, the team's plan, and tasks set and changed offline.

import 'dart:convert';

import 'package:drift/drift.dart';

import '../api/generated/models/sync_team_status.dart';
import 'db/database.dart';

/// A team member's last sync is «long ago» past this many working hours (RFC-4, Г9).
const staleSyncHours = 4;

/// Working hours of the MVP for «long ago» (Г9): 08:00–20:00 on the phone's clock (in the pilot the
/// phone's zone is the project's, ADR-0059 p. 7).
const workdayStartHour = 8;
const workdayEndHour = 20;

/// Working time between [from] and [to] on the phone's clock: the parts of each day within
/// [workdayStartHour]…[workdayEndHour].
Duration workingTimeBetween(DateTime from, DateTime to) {
  final start = from.toLocal();
  final end = to.toLocal();
  if (!end.isAfter(start)) return Duration.zero;
  var total = Duration.zero;
  var day = DateTime(start.year, start.month, start.day);
  while (day.isBefore(end)) {
    final open = DateTime(day.year, day.month, day.day, workdayStartHour);
    final close = DateTime(day.year, day.month, day.day, workdayEndHour);
    final a = start.isAfter(open) ? start : open;
    final b = end.isBefore(close) ? end : close;
    if (b.isAfter(a)) total += b.difference(a);
    day = DateTime(day.year, day.month, day.day + 1);
  }
  return total;
}

/// «Has not synced for a long time» (RFC-4): the last sync is more than [staleSyncHours] working
/// hours before [now], or there was none. Not an alarm: a reason to call.
bool staleSync(DateTime? lastSync, DateTime now) =>
    lastSync == null ||
    workingTimeBetween(lastSync, now) > const Duration(hours: staleSyncHours);

/// The last visit of a team member today.
class LastVisit {
  const LastVisit({
    required this.outletId,
    required this.outletName,
    required this.startedAt,
    this.finishedAt,
  });

  final String outletId;
  final String? outletName;
  final DateTime startedAt;
  final DateTime? finishedAt;
}

/// One team member and their today as of the supervisor's last sync (ADR-0056 p. 5).
class TeamMember {
  const TeamMember({
    required this.id,
    required this.name,
    this.role = TeamRole.fieldWorker,
    this.supervisorId,
    this.planned = 0,
    this.plannedDone = 0,
    this.completed = 0,
    this.outsideGeofence = 0,
    this.lastVisit,
    this.lastSyncAt,
  });

  final String id;
  final String name;
  final TeamRole role;
  final String? supervisorId;

  /// Planned visits today.
  final int planned;

  /// Of [planned], those done.
  final int plannedDone;

  /// Visits finished today, planned or not.
  final int completed;
  final int outsideGeofence;
  final LastVisit? lastVisit;
  final DateTime? lastSyncAt;

  /// Finished visits outside the plan.
  int get unplanned => completed - plannedDone;
}

/// The «Team» tab: the members by name and when the server counted their today.
class TeamView {
  const TeamView({required this.computedAt, required this.members});

  /// «Data as of HH:MM» (RFC-4).
  final DateTime computedAt;
  final List<TeamMember> members;
}

/// A stop of a member's plan: the planned visit and its outlet.
class PlanStop {
  const PlanStop(this.plan, this.outlet);

  final PlannedVisitRow plan;
  final OutletRow outlet;
}

/// Where a task the supervisor set or sees stands, as the phone knows it.
enum SetTaskState {
  /// Set on this phone, not on the server yet.
  notSent,
  open,
  done,

  /// Open past the end of its due day (ADR-0054 p. 4).
  expired,
  cancelled,

  /// The server refused it (ADR-0059 p. 4).
  rejected,
}

/// A task in the supervisor's list: as the server has it with the changes not sent yet on top
/// (ADR-0059 p. 5), or as it was set on this phone.
class SetTask {
  const SetTask({
    required this.id,
    required this.assigneeId,
    required this.authorId,
    required this.outletId,
    required this.dueDate,
    required this.description,
    required this.photoRequired,
    required this.state,
    this.assigneeName,
    this.outletName,
    this.doneAt,
    this.examplePath,
    this.changePending = false,
    this.rejection,
    this.canChange = false,
    this.assignedToMe = false,
  });

  final String id;
  final String assigneeId;
  final String authorId;
  final String outletId;

  /// `YYYY-MM-DD`.
  final String dueDate;
  final String description;
  final bool photoRequired;
  final SetTaskState state;

  /// A team member's name; null for the user ([assignedToMe]) and for one the phone does not know
  /// (no longer in the team).
  final String? assigneeName;

  /// The user set it to themselves: the screens say «Me» in their language.
  final bool assignedToMe;

  /// Null when the outlet is not on the phone.
  final String? outletName;
  final DateTime? doneAt;

  /// The example photo on this phone, if any.
  final String? examplePath;

  /// A change waits to be sent.
  final bool changePending;

  /// Why the server refused it.
  final String? rejection;

  /// The user may change or cancel it: they set it or supervise its assignee, and it is not done
  /// or cancelled (ADR-0054 p. 1, 3).
  final bool canChange;
}

/// The longest text of a task the API takes (ADR-0054 p. 2).
const maxTaskDescription = 2000;

/// What the supervisor's screens read and write (RFC-4 «Режим супервайзера»). Everything is local:
/// it works offline and goes through the outbox (RFC-1).
class TeamData {
  TeamData(this._db, {DateTime Function()? clock})
    : _clock = clock ?? DateTime.now;

  final AppDatabase _db;
  final DateTime Function() _clock;

  /// The user is a supervisor: the last pull brought `team_status` (ADR-0056 p. 5, ADR-0059
  /// p. 1).
  Stream<bool> watchSupervisor() =>
      _statusRow().watchSingleOrNull().map((row) => row?.value != null);

  SimpleSelectStatement<$SyncStateTable, SyncStateRow> _statusRow() =>
      _db.select(_db.syncState)
        ..where((s) => s.key.equals(SyncState.teamStatus));

  /// The team as of the last pull, by name; null for a user who is not a supervisor.
  Stream<TeamView?> watchTeam() => _db
      .customSelect(
        'SELECT 1 AS team',
        readsFrom: {_db.syncState, _db.teamMembers},
      )
      .watch()
      .asyncMap((_) => _team());

  Future<TeamView?> _team() async {
    final json = (await _statusRow().getSingleOrNull())?.value;
    if (json == null) return null;
    final SyncTeamStatus status;
    try {
      status = SyncTeamStatus.fromJson(
        jsonDecode(json) as Map<String, Object?>,
      );
    } on Object {
      return null;
    }
    final members = {
      for (final m in await _db.select(_db.teamMembers).get()) m.id: m,
    };
    final shown = [
      for (final s in status.members)
        if (members[s.userId.toLowerCase()] case final m?)
          TeamMember(
            id: m.id,
            name: m.name,
            role: m.role,
            supervisorId: m.supervisorId,
            planned: s.planned,
            plannedDone: s.plannedDone,
            completed: s.completed,
            outsideGeofence: s.outsideGeofence,
            lastVisit: switch (s.lastVisit) {
              final v? => LastVisit(
                outletId: v.outletId.toLowerCase(),
                outletName: v.outletName,
                startedAt: v.startedAt,
                finishedAt: v.finishedAt,
              ),
              null => null,
            },
            lastSyncAt: s.lastSyncAt,
          ),
    ]..sort((a, b) => a.name.toLowerCase().compareTo(b.name.toLowerCase()));
    return TeamView(computedAt: status.computedAt, members: shown);
  }

  /// The user is a supervisor, as of the last pull.
  Future<bool> isSupervisor() async =>
      (await _statusRow().getSingleOrNull())?.value != null;

  /// Members of the team by name, for the assignee of a task.
  Future<List<TeamMemberRow>> members() => (_db.select(
    _db.teamMembers,
  )..orderBy([(m) => OrderingTerm.asc(m.name)])).get();

  /// The plan of [userId] dated [fromDate]…[toDate] (`YYYY-MM-DD`) at active outlets, by date and
  /// order.
  Stream<List<PlanStop>> watchPlanOf(
    String userId, {
    required String fromDate,
    required String toDate,
  }) {
    final query =
        _db.select(_db.visitPlans).join([
            innerJoin(
              _db.outlets,
              _db.outlets.id.equalsExp(_db.visitPlans.outletId),
            ),
          ])
          ..where(
            _db.visitPlans.userId.equals(userId) &
                _db.visitPlans.date.isBetweenValues(fromDate, toDate) &
                _db.outlets.active.equals(true),
          )
          ..orderBy([
            OrderingTerm.asc(_db.visitPlans.date),
            OrderingTerm(
              expression: _db.visitPlans.position,
              nulls: NullsOrder.last,
            ),
            OrderingTerm.asc(_db.outlets.name),
          ]);
    return query.watch().map(
      (rows) => [
        for (final r in rows)
          PlanStop(r.readTable(_db.visitPlans), r.readTable(_db.outlets)),
      ],
    );
  }

  /// Who plans to visit [outletId] on [date], the user first: the default assignee of a task set
  /// from an outlet's card (ADR-0054 p. 1).
  Future<String?> plannedAt(String outletId, String date, String me) async {
    final users =
        await (_db.selectOnly(_db.visitPlans)
              ..addColumns([_db.visitPlans.userId])
              ..where(
                _db.visitPlans.outletId.equals(outletId) &
                    _db.visitPlans.date.equals(date),
              ))
            .map((r) => r.read(_db.visitPlans.userId))
            .get();
    final known = users.whereType<String>().toList();
    if (known.contains(me)) return me;
    return known.firstOrNull;
  }

  /// Active outlets for a task: the planned ones of [assigneeId] from [fromDate] on first, then the
  /// rest by name. The server does not ask that the outlet is the assignee's (ADR-0054 p. 1).
  Future<List<OutletRow>> outletsFor(
    String? assigneeId,
    String fromDate,
  ) async {
    final all =
        await (_db.select(_db.outlets)
              ..where((o) => o.active.equals(true))
              ..orderBy([(o) => OrderingTerm.asc(o.name)]))
            .get();
    if (assigneeId == null) return all;
    final planned =
        (await (_db.selectOnly(_db.visitPlans)
                  ..addColumns([_db.visitPlans.outletId])
                  ..where(
                    _db.visitPlans.userId.equals(assigneeId) &
                        _db.visitPlans.date.isBiggerOrEqualValue(fromDate),
                  ))
                .map((r) => r.read(_db.visitPlans.outletId)!)
                .get())
            .toSet();
    return [
      ...all.where((o) => planned.contains(o.id)),
      ...all.where((o) => !planned.contains(o.id)),
    ];
  }

  /// Tasks [me] set or whose assignee is in the team (ADR-0054 p. 1), with the tasks set on this
  /// phone not on the server yet: open ones first by due date, then the rest, latest due first.
  Stream<List<SetTask>> watchSetTasks(String me) => _db
      .customSelect(
        'SELECT 1 AS set_tasks',
        readsFrom: {
          _db.visitTasks,
          _db.taskUploads,
          _db.taskChanges,
          _db.teamMembers,
        },
      )
      .watch()
      .asyncMap((_) => _setTasks(me));

  Future<List<SetTask>> _setTasks(String me) async {
    final now = _clock();
    final today = _isoDay(now.toLocal());
    final names = {
      for (final m in await _db.select(_db.teamMembers).get()) m.id: m.name,
    };
    final team = names.keys.where((id) => id != me).toSet();
    final outlets = {
      for (final o in await _db.select(_db.outlets).get()) o.id: o.name,
    };
    final changes = {
      for (final c in await (_db.select(
        _db.taskChanges,
      )..where((c) => c.userId.equals(me))).get())
        c.taskId: c,
    };
    final uploads = await (_db.select(
      _db.taskUploads,
    )..where((t) => t.userId.equals(me))).get();
    final tasks = await (_db.select(
      _db.visitTasks,
    )..where((t) => t.authorId.equals(me) | t.assigneeId.isIn(team))).get();
    final onServer = {for (final t in tasks) t.id};
    final result = <SetTask>[];
    for (final u in uploads) {
      // Sent: the server has it; a task no longer on the phone is out of the window.
      if (onServer.contains(u.id) || u.status == TaskUploadStatus.sent) {
        continue;
      }
      final change = changes[u.id];
      final rejected = u.status == TaskUploadStatus.rejected;
      final cancelled = change?.cancel ?? false;
      result.add(
        SetTask(
          id: u.id,
          assigneeId: u.assigneeId,
          authorId: me,
          outletId: u.outletId,
          dueDate: change?.dueDate ?? u.dueDate,
          description: change?.description ?? u.description,
          photoRequired: u.photoRequired,
          assigneeName: names[u.assigneeId],
          assignedToMe: u.assigneeId == me,
          outletName: outlets[u.outletId],
          state: rejected
              ? SetTaskState.rejected
              : cancelled
              ? SetTaskState.cancelled
              : SetTaskState.notSent,
          examplePath: u.examplePath,
          changePending: change != null,
          rejection: u.rejection,
          canChange: !rejected && !cancelled,
        ),
      );
    }
    for (final t in tasks) {
      final change = changes[t.id];
      final upload = uploads.where((u) => u.id == t.id).firstOrNull;
      final dueDate = change?.dueDate ?? t.dueDate;
      final SetTaskState state;
      if (t.status == TaskStatus.cancelled || (change?.cancel ?? false)) {
        state = SetTaskState.cancelled;
      } else if (t.status == TaskStatus.done) {
        state = SetTaskState.done;
      } else if (change?.dueDate != null
          ? dueDate.compareTo(today) < 0
          : !t.expiresAt.isAfter(now.toUtc())) {
        state = SetTaskState.expired;
      } else {
        state = SetTaskState.open;
      }
      result.add(
        SetTask(
          id: t.id,
          assigneeId: t.assigneeId,
          authorId: t.authorId,
          outletId: t.outletId,
          dueDate: dueDate,
          description: change?.description ?? t.description,
          photoRequired: t.photoRequired,
          state: state,
          assigneeName: names[t.assigneeId],
          assignedToMe: t.assigneeId == me,
          outletName: outlets[t.outletId],
          doneAt: t.doneAt,
          examplePath: t.examplePath ?? upload?.examplePath,
          changePending: change != null,
          canChange:
              (t.authorId == me || team.contains(t.assigneeId)) &&
              (state == SetTaskState.open || state == SetTaskState.expired),
        ),
      );
    }
    bool active(SetTask t) =>
        t.state == SetTaskState.open || t.state == SetTaskState.notSent;
    result.sort((a, b) {
      if (active(a) != active(b)) return active(a) ? -1 : 1;
      final byDue = active(a)
          ? a.dueDate.compareTo(b.dueDate)
          : b.dueDate.compareTo(a.dueDate);
      return byDue != 0 ? byDue : a.id.compareTo(b.id);
    });
    return result;
  }

  /// Sets a task offline (RFC-1 «Синхронизация вверх»): the body of `PUT /tasks/{uuid}` and its
  /// outbox entry in one transaction (ADR-0059 p. 4). [examplePath]: the example photo taken for
  /// it, named [examplePhotoId].
  Future<void> setTask({
    required String id,
    required String userId,
    required String projectId,
    required String assigneeId,
    required String outletId,
    required String dueDate,
    required String description,
    required bool photoRequired,
    String? examplePhotoId,
    String? examplePath,
  }) async {
    final text = description.trim();
    if (text.isEmpty || text.length > maxTaskDescription) {
      throw ArgumentError.value(description, 'description');
    }
    final now = _clock().toUtc();
    return _db.transaction(() async {
      await _db
          .into(_db.taskUploads)
          .insert(
            TaskUploadsCompanion.insert(
              id: id,
              userId: userId,
              projectId: projectId,
              assigneeId: assigneeId,
              outletId: outletId,
              dueDate: dueDate,
              description: text,
              photoRequired: photoRequired,
              examplePhotoId: Value(
                examplePath == null ? null : examplePhotoId,
              ),
              examplePath: Value(examplePath),
              status: TaskUploadStatus.pending,
              createdAt: now,
            ),
          );
      await _queue(OutboxKind.task, id, now);
    });
  }

  /// Changes the text or due date of a task or cancels it, offline (`PATCH`, ADR-0054 p. 3): merged
  /// with the change not sent yet, one outbox entry per task (ADR-0059 p. 5).
  Future<void> changeTask({
    required String taskId,
    required String userId,
    required String projectId,
    String? description,
    String? dueDate,
    bool cancel = false,
  }) async {
    final text = description?.trim();
    if (text != null && (text.isEmpty || text.length > maxTaskDescription)) {
      throw ArgumentError.value(description, 'description');
    }
    final now = _clock().toUtc();
    return _db.transaction(() async {
      final previous = await (_db.select(
        _db.taskChanges,
      )..where((c) => c.taskId.equals(taskId))).getSingleOrNull();
      await _db
          .into(_db.taskChanges)
          .insertOnConflictUpdate(
            TaskChangesCompanion.insert(
              taskId: taskId,
              userId: userId,
              projectId: projectId,
              description: Value(text ?? previous?.description),
              dueDate: Value(dueDate ?? previous?.dueDate),
              cancel: Value(cancel || (previous?.cancel ?? false)),
              changedAt: now,
            ),
          );
      await _queue(OutboxKind.taskChange, taskId, now);
    });
  }

  Future<void> _queue(OutboxKind kind, String id, DateTime now) => _db
      .into(_db.outbox)
      .insert(
        OutboxCompanion.insert(kind: kind, entityId: id, createdAt: now),
        mode: InsertMode.insertOrIgnore,
      );
}

String _isoDay(DateTime day) =>
    '${day.year.toString().padLeft(4, '0')}-'
    '${day.month.toString().padLeft(2, '0')}-'
    '${day.day.toString().padLeft(2, '0')}';
