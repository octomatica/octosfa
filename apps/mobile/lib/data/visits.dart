import 'dart:convert';

import 'package:drift/drift.dart';

import '../device/monotonic_clock.dart';
import '../photos/gallery.dart' show PhotoSource;
import 'db/database.dart';
import 'tasks.dart';

/// A point of the device with its accuracy, as the visit stores it.
class GeoPoint {
  const GeoPoint(this.latitude, this.longitude, [this.accuracyM]);

  final double latitude;
  final double longitude;
  final double? accuracyM;
}

/// A SKU of a visit snapshot: its attributes for conditions and what its row shows.
class SnapshotItem {
  const SnapshotItem({
    required this.id,
    required this.externalCode,
    required this.name,
    this.attrs = const {},
  });

  final String id;
  final String externalCode;
  final String name;

  /// `brand`, `category` and the attributes of the import (ADR-0026 p. 2).
  final Map<String, Object?> attrs;
}

/// An answer hidden by conditions at the finish: a question of a single block ([product] null)
/// or of a per_product block for one SKU.
typedef HiddenAnswer = ({String key, String? product});

/// What a visit keeps from the start (ADR-0033 p. 3): the outlet attributes and the SKU snapshot
/// by per_product block key.
class FrozenContext {
  const FrozenContext(this.outletAttrs, [this.snapshots = const {}]);

  final Map<String, Object?> outletAttrs;
  final Map<String, List<SnapshotItem>> snapshots;
}

/// Writes visits on the device (RFC-1 «Синхронизация вверх»). The visit screen (1.9) builds on it:
/// a draft is saved after every answer, a finished visit goes to the outbox in the same
/// transaction. A cancelled visit and a correction go the same way (ADR-0047).
///
/// The duration of a visit is counted by [MonotonicClock] (Г4, ADR-0047 p. 3): every write to a
/// draft and [checkpoint] bring [VisitRow.durationMs] up to date, so a reboot loses only the time
/// since the last of them.
class VisitStore {
  VisitStore(this._db, {DateTime Function()? clock, MonotonicClock? monotonic})
    : _clock = clock ?? DateTime.now,
      _monotonic = monotonic ?? SystemMonotonicClock.instance;

  final AppDatabase _db;
  final DateTime Function() _clock;
  final MonotonicClock _monotonic;

  int? _sinceBootMs() => _monotonic.sinceBoot()?.inMilliseconds;

  /// Time in [visit] now by the monotonic clock; null for a visit started without it.
  Duration? elapsed(VisitRow visit) {
    final ms = elapsedMs(visit, _sinceBootMs());
    return ms == null ? null : Duration(milliseconds: ms);
  }

  /// Starts a draft visit with a UUID made on the device. [freeze] runs inside the same
  /// transaction and gives the outlet attributes and the SKU snapshot by per_product block key the
  /// visit keeps, so a pull cannot change them in between (ADR-0033 p. 2–3); an exception from it
  /// rolls the start back. Without [freeze] the visit reads the outlet as it is (a build before
  /// 2.11).
  Future<void> createDraft({
    required String id,
    required String userId,
    required String projectId,
    required String outletId,
    required int configVersion,
    required String templateKey,
    required DateTime startedAt,
    GeoPoint? start,
    Future<FrozenContext> Function()? freeze,
  }) => _db.transaction(() async {
    final frozen = await freeze?.call();
    final anchor = _sinceBootMs();
    final outletAttrs = frozen?.outletAttrs;
    final blocks = frozen?.snapshots ?? const <String, List<SnapshotItem>>{};
    await _db
        .into(_db.visits)
        .insert(
          VisitsCompanion.insert(
            id: id,
            userId: userId,
            projectId: projectId,
            outletId: outletId,
            configVersion: configVersion,
            templateKey: templateKey,
            status: VisitStatus.draft,
            startedAt: startedAt.toUtc(),
            startLatitude: Value(start?.latitude),
            startLongitude: Value(start?.longitude),
            startAccuracyM: Value(start?.accuracyM),
            outletAttrs: Value(
              outletAttrs == null ? null : jsonEncode(outletAttrs),
            ),
            durationMs: Value(anchor == null ? null : 0),
            clockAnchorMs: Value(anchor),
          ),
        );
    await _db.batch((b) {
      for (final MapEntry(key: block, value: items) in blocks.entries) {
        for (final (position, item) in items.indexed) {
          b.insert(
            _db.visitProducts,
            VisitProductsCompanion.insert(
              visitId: id,
              blockKey: block,
              position: position,
              productId: item.id,
              externalCode: item.externalCode,
              name: item.name,
              attrs: jsonEncode(item.attrs),
            ),
          );
        }
      }
    });
  });

  /// Replaces the answer to [questionKey] of a draft, for SKU [product] in a per_product block;
  /// [value] is the JSON value of the answer, null removes it (a cleared field).
  Future<void> saveAnswer(
    String visitId,
    String questionKey,
    Object? value, {
    String? product,
  }) => _db.transaction(() async {
    await _requireDraft(visitId);
    await _deleteAnswer(visitId, questionKey, product);
    if (value == null) return;
    await _db
        .into(_db.answers)
        .insert(
          AnswersCompanion.insert(
            visitId: visitId,
            questionKey: questionKey,
            product: Value(product),
            value: jsonEncode(value),
          ),
        );
  });

  /// Answers [questionKey] with [value] for each of [products] that has no answer to it yet, in
  /// one transaction: «Mark the rest» of a per_product block (RFC-4 «Быстрые действия»). Returns
  /// the SKU it answered.
  Future<List<String>> answerUnanswered(
    String visitId,
    String questionKey,
    Iterable<String> products,
    Object value,
  ) => _db.transaction(() async {
    await _requireDraft(visitId);
    final answered = {
      for (final a
          in await (_db.select(_db.answers)..where(
                (a) =>
                    a.visitId.equals(visitId) &
                    a.questionKey.equals(questionKey),
              ))
              .get())
        a.product,
    };
    final json = jsonEncode(value);
    final added = [
      for (final p in products.toSet())
        if (!answered.contains(p)) p,
    ];
    await _db.batch((b) {
      for (final p in added) {
        b.insert(
          _db.answers,
          AnswersCompanion.insert(
            visitId: visitId,
            questionKey: questionKey,
            product: Value(p),
            value: json,
          ),
        );
      }
    });
    return added;
  });

  /// Undoes [answerUnanswered]: removes the answers to [questionKey] of [products] that still
  /// hold [value]; one the worker changed since stays.
  Future<void> removeUnchanged(
    String visitId,
    String questionKey,
    Iterable<String> products,
    Object value,
  ) => _db.transaction(() async {
    await _requireDraft(visitId);
    await (_db.delete(_db.answers)..where(
          (a) =>
              a.visitId.equals(visitId) &
              a.questionKey.equals(questionKey) &
              a.product.isIn(products) &
              a.value.equals(jsonEncode(value)),
        ))
        .go();
  });

  /// Adds a photo file of a draft.
  Future<void> addPhoto({
    required String id,
    required String visitId,
    required String questionKey,
    required String filePath,
    required DateTime takenAt,
    required String source,
    GeoPoint? location,
  }) => _db.transaction(() async {
    await _requireDraft(visitId);
    await _db
        .into(_db.photos)
        .insert(
          PhotosCompanion.insert(
            id: id,
            visitId: visitId,
            questionKey: Value(questionKey),
            filePath: filePath,
            takenAt: takenAt.toUtc(),
            source: source,
            latitude: Value(location?.latitude),
            longitude: Value(location?.longitude),
            accuracyM: Value(location?.accuracyM),
            status: PhotoStatus.pending,
          ),
        );
  });

  /// Adds a photo to the answer of its question (for SKU [product] in a per_product block) in one
  /// transaction: the photo row and its id at the end of the answer's list (RFC-2: a `photo`
  /// answer is the list of photo ids). A killed app never leaves a photo without its answer or an
  /// answer without its photo. The photo row carries no SKU: it belongs to the answer whose value
  /// holds its id (ADR-0027 p. 5).
  Future<void> attachPhoto({
    required String id,
    required String visitId,
    required String questionKey,
    required String filePath,
    required DateTime takenAt,
    PhotoSource source = PhotoSource.camera,
    GeoPoint? location,
    String? product,
  }) => _db.transaction(() async {
    await addPhoto(
      id: id,
      visitId: visitId,
      questionKey: questionKey,
      filePath: filePath,
      takenAt: takenAt,
      source: source.json!,
      location: location,
    );
    final ids = await _photoIds(visitId, questionKey, product);
    await saveAnswer(visitId, questionKey, [...ids, id], product: product);
  });

  /// Removes a photo of a draft and its id from the answer; returns the file to delete.
  Future<String?> detachPhoto(
    String visitId,
    String photoId,
  ) => _db.transaction(() async {
    await _requireDraft(visitId);
    final photo =
        await (_db.select(_db.photos)
              ..where((p) => p.id.equals(photoId) & p.visitId.equals(visitId)))
            .getSingleOrNull();
    if (photo == null) return null;
    await (_db.delete(_db.photos)..where((p) => p.id.equals(photoId))).go();
    // A photo of an accepted revision removed in a correction is not uploaded (ADR-0047 p. 4).
    await _deletePhotoEntries([photoId]);
    final taskId = photo.taskId;
    if (taskId != null) {
      await _afterTaskPhotoRemoved(visitId, taskId);
      return photo.filePath;
    }
    final questionKey = photo.questionKey!;
    // The answer that holds the photo: per_product questions have one per SKU.
    final answers =
        await (_db.select(_db.answers)..where(
              (a) =>
                  a.visitId.equals(visitId) & a.questionKey.equals(questionKey),
            ))
            .get();
    for (final a in answers) {
      final ids = _ids(a.value);
      if (!ids.contains(photoId)) continue;
      final rest = ids.where((i) => i != photoId).toList();
      if (rest.isEmpty) {
        await _deleteAnswer(visitId, questionKey, a.product);
      } else {
        await saveAnswer(visitId, questionKey, rest, product: a.product);
      }
    }
    return photo.filePath;
  });

  // --- Task results (В2, ADR-0055, ADR-0058 p. 2) ------------------------------------------------

  /// Marks task [taskId] done or not in a draft. Returns false and changes nothing when the task
  /// needs a photo and the visit has none of it yet ([canMarkDone]).
  Future<bool> setTaskDone(
    String visitId,
    String taskId, {
    required bool done,
  }) => _db.transaction(() async {
    await _requireDraft(visitId);
    if (done) {
      final task = await (_db.select(
        _db.visitTasks,
      )..where((t) => t.id.equals(taskId))).getSingleOrNull();
      final photos = await _taskPhotoCount(visitId, taskId);
      if (!canMarkDone(
        photoRequired: task?.photoRequired ?? false,
        photos: photos,
      )) {
        return false;
      }
    }
    final result = await _taskResult(visitId, taskId);
    await _writeTaskResult(visitId, taskId, done, result?.comment);
    return true;
  });

  /// Replaces the comment of task [taskId] in a draft; an empty one removes it.
  Future<void> saveTaskComment(
    String visitId,
    String taskId,
    String? comment,
  ) => _db.transaction(() async {
    await _requireDraft(visitId);
    final result = await _taskResult(visitId, taskId);
    await _writeTaskResult(visitId, taskId, result?.done ?? false, comment);
  });

  /// Adds a camera photo of task [taskId] to a draft in one transaction with its result: a task
  /// photo needs a result in the same visit (ADR-0055 p. 2). At most [maxTaskPhotos]; task photos
  /// come from the camera only (RFC-4 «Фото»).
  Future<void> attachTaskPhoto({
    required String id,
    required String visitId,
    required String taskId,
    required String filePath,
    required DateTime takenAt,
    GeoPoint? location,
  }) => _db.transaction(() async {
    await _requireDraft(visitId);
    if (await _taskPhotoCount(visitId, taskId) >= maxTaskPhotos) {
      throw StateError('task $taskId has $maxTaskPhotos photos already');
    }
    await _db
        .into(_db.photos)
        .insert(
          PhotosCompanion.insert(
            id: id,
            visitId: visitId,
            taskId: Value(taskId),
            filePath: filePath,
            takenAt: takenAt.toUtc(),
            source: PhotoSource.camera.json!,
            latitude: Value(location?.latitude),
            longitude: Value(location?.longitude),
            accuracyM: Value(location?.accuracyM),
            status: PhotoStatus.pending,
          ),
        );
    final result = await _taskResult(visitId, taskId);
    if (result == null) await _writeTaskResult(visitId, taskId, false, null);
  });

  /// The last photo of a done task that needs one is gone: the task is not done any more.
  Future<void> _afterTaskPhotoRemoved(String visitId, String taskId) async {
    final result = await _taskResult(visitId, taskId);
    if (result == null) return;
    final task = await (_db.select(
      _db.visitTasks,
    )..where((t) => t.id.equals(taskId))).getSingleOrNull();
    final done =
        result.done &&
        canMarkDone(
          photoRequired: task?.photoRequired ?? false,
          photos: await _taskPhotoCount(visitId, taskId),
        );
    await _writeTaskResult(visitId, taskId, done, result.comment);
  }

  /// Writes the result, or removes it when it says nothing: not done, no comment, no photo. The
  /// comment is cut to [maxTaskComment]: the API rejects a longer one, and with it the visit.
  Future<void> _writeTaskResult(
    String visitId,
    String taskId,
    bool done,
    String? comment,
  ) async {
    final text = comment == null || comment.trim().isEmpty
        ? null
        : clipTaskComment(comment);
    if (!done && text == null && await _taskPhotoCount(visitId, taskId) == 0) {
      await (_db.delete(_db.taskResults)
            ..where((r) => r.visitId.equals(visitId) & r.taskId.equals(taskId)))
          .go();
      return;
    }
    await _db
        .into(_db.taskResults)
        .insertOnConflictUpdate(
          TaskResultsCompanion.insert(
            visitId: visitId,
            taskId: taskId,
            done: done,
            comment: Value(text),
          ),
        );
  }

  Future<TaskResultRow?> _taskResult(String visitId, String taskId) =>
      (_db.select(_db.taskResults)
            ..where((r) => r.visitId.equals(visitId) & r.taskId.equals(taskId)))
          .getSingleOrNull();

  Future<int> _taskPhotoCount(String visitId, String taskId) async {
    final count = _db.photos.id.count();
    final row =
        await (_db.selectOnly(_db.photos)
              ..addColumns([count])
              ..where(
                _db.photos.visitId.equals(visitId) &
                    _db.photos.taskId.equals(taskId),
              ))
            .getSingle();
    return row.read(count) ?? 0;
  }

  Future<List<String>> _photoIds(
    String visitId,
    String questionKey,
    String? product,
  ) async {
    final row =
        await (_db.select(_db.answers)
              ..where((a) => _answerOf(a, visitId, questionKey, product)))
            .getSingleOrNull();
    return row == null ? const [] : _ids(row.value);
  }

  static List<String> _ids(String json) {
    final value = jsonDecode(json);
    return value is List ? value.whereType<String>().toList() : const [];
  }

  Expression<bool> _answerOf(
    Answers a,
    String visitId,
    String questionKey,
    String? product,
  ) =>
      a.visitId.equals(visitId) &
      a.questionKey.equals(questionKey) &
      (product == null ? a.product.isNull() : a.product.equals(product));

  Future<void> _deleteAnswer(
    String visitId,
    String questionKey, [
    String? product,
  ]) => (_db.delete(
    _db.answers,
  )..where((a) => _answerOf(a, visitId, questionKey, product))).go();

  /// Finishes a draft: in one transaction the visit becomes completed and the outbox gets an entry
  /// for the visit and one per photo (RFC-1). Unfinished visits never reach the server.
  ///
  /// The answers to [hidden] questions and their photos are deleted first: a question hidden by
  /// conditions does not reach the server (RFC-2 «Семантика», 3). A question of a single block is
  /// hidden with its key alone and loses every photo of its key; one of a per_product block is
  /// hidden for one SKU and loses the photos of that answer. Returns the files of those photos to
  /// delete.
  ///
  /// A correction (revision above 1, [reopen]) keeps the finish time and place of the visit and its
  /// duration: the visit at the outlet ended then (ADR-0047 p. 2); [finishedAt] becomes the time of
  /// the correction.
  Future<List<String>> complete(
    String visitId, {
    required DateTime finishedAt,
    GeoPoint? finish,
    Set<HiddenAnswer> hidden = const {},
  }) => _db.transaction(() async {
    final visit = await _requireDraft(visitId);
    final dropped = <String>[];
    for (final (:key, :product) in hidden) {
      final photos = _db.select(_db.photos)
        ..where((p) => p.visitId.equals(visitId) & p.questionKey.equals(key));
      if (product != null) {
        final answer = await (_db.select(
          _db.answers,
        )..where((a) => _answerOf(a, visitId, key, product))).getSingleOrNull();
        photos.where(
          (p) => p.id.isIn(answer == null ? const [] : _ids(answer.value)),
        );
      }
      final rows = await photos.get();
      dropped.addAll([for (final p in rows) p.filePath]);
      final ids = [for (final p in rows) p.id];
      await (_db.delete(_db.photos)..where((p) => p.id.isIn(ids))).go();
      await _deletePhotoEntries(ids);
      await _deleteAnswer(visitId, key, product);
    }
    final correction = visit.revision > 1 && visit.finishedAt != null;
    await (_db.update(_db.visits)..where((v) => v.id.equals(visitId))).write(
      correction
          ? VisitsCompanion(
              status: const Value(VisitStatus.completed),
              correctedAt: Value(finishedAt.toUtc()),
            )
          : VisitsCompanion(
              status: const Value(VisitStatus.completed),
              finishedAt: Value(finishedAt.toUtc()),
              finishLatitude: Value(finish?.latitude),
              finishLongitude: Value(finish?.longitude),
              finishAccuracyM: Value(finish?.accuracyM),
              durationMs: Value(elapsedMs(visit, _sinceBootMs())),
              clockAnchorMs: const Value(null),
            ),
    );
    final now = _clock().toUtc();
    // Uploaded photos of a correction are on the server already (ADR-0040 p. 3).
    final photoIds =
        await (_db.selectOnly(_db.photos)
              ..addColumns([_db.photos.id])
              ..where(
                _db.photos.visitId.equals(visitId) &
                    _db.photos.status.equalsValue(PhotoStatus.pending),
              ))
            .map((r) => r.read(_db.photos.id)!)
            .get();
    await _db.batch((b) {
      b.insert(
        _db.outbox,
        OutboxCompanion.insert(
          kind: OutboxKind.visit,
          entityId: visitId,
          createdAt: now,
        ),
      );
      for (final id in photoIds) {
        // A photo the server awaits from an accepted revision keeps its entry (ADR-0047 p. 4).
        b.insert(
          _db.outbox,
          OutboxCompanion.insert(
            kind: OutboxKind.photo,
            entityId: id,
            createdAt: now,
          ),
          mode: InsertMode.insertOrIgnore,
        );
      }
    });
    return dropped;
  });

  /// Cancels a draft (В4, RFC-4 «Прерывание»): in one transaction its answers, photos and SKU
  /// snapshot go, the visit keeps the reason and the time in it, and the outbox gets an entry for
  /// it. A correction is not cancelled (ADR-0040 p. 2). Returns the photo files to delete: the
  /// photos of a cancelled visit are not sent (ADR-0047 p. 1).
  Future<List<String>> cancel(
    String visitId, {
    required String reason,
    String? comment,
    required DateTime cancelledAt,
  }) => _db.transaction(() async {
    final visit = await _requireDraft(visitId);
    if (visit.revision > 1) {
      throw StateError(
        'visit $visitId is a correction: it cannot be cancelled',
      );
    }
    final files =
        await (_db.selectOnly(_db.photos)
              ..addColumns([_db.photos.filePath])
              ..where(_db.photos.visitId.equals(visitId)))
            .map((r) => r.read(_db.photos.filePath)!)
            .get();
    await (_db.delete(
      _db.photos,
    )..where((p) => p.visitId.equals(visitId))).go();
    await (_db.delete(
      _db.answers,
    )..where((a) => a.visitId.equals(visitId))).go();
    // A cancelled visit sends no task results (ADR-0055 p. 2).
    await (_db.delete(
      _db.taskResults,
    )..where((r) => r.visitId.equals(visitId))).go();
    await (_db.delete(
      _db.visitProducts,
    )..where((p) => p.visitId.equals(visitId))).go();
    final at = cancelledAt.toUtc();
    final text = comment?.trim();
    await (_db.update(_db.visits)..where((v) => v.id.equals(visitId))).write(
      VisitsCompanion(
        status: const Value(VisitStatus.completed),
        finishedAt: Value(at),
        cancelledAt: Value(at),
        cancelReason: Value(reason),
        cancelComment: Value(text == null || text.isEmpty ? null : text),
        durationMs: Value(elapsedMs(visit, _sinceBootMs())),
        clockAnchorMs: const Value(null),
      ),
    );
    await _db
        .into(_db.outbox)
        .insert(
          OutboxCompanion.insert(
            kind: OutboxKind.visit,
            entityId: visitId,
            createdAt: _clock().toUtc(),
          ),
        );
    return files;
  });

  /// «Edit» of a finished visit (RFC-4 «Завершение», Г5): it becomes a draft again with
  /// `revision` + 1, and its outbox entries go until it is finished again (ADR-0047 p. 2). Whether
  /// the edit window is still open is for the caller to check ([editWindowEnd]); the server
  /// checks it too.
  Future<void> reopen(String visitId) => _db.transaction(() async {
    final visit = await (_db.select(
      _db.visits,
    )..where((v) => v.id.equals(visitId))).getSingleOrNull();
    final finished =
        visit != null &&
        visit.cancelledAt == null &&
        (visit.status == VisitStatus.completed ||
            visit.status == VisitStatus.accepted);
    if (!finished) {
      throw StateError('visit $visitId is not a finished visit');
    }
    // Photos the server awaits from the accepted revision keep uploading (ADR-0047 p. 4); the
    // others are queued again when the correction is finished.
    final photoIds = _db.selectOnly(_db.photos)
      ..addColumns([_db.photos.id])
      ..where(
        _db.photos.visitId.equals(visitId) & _db.photos.awaited.equals(false),
      );
    await (_db.delete(_db.outbox)..where(
          (o) =>
              (o.kind.equalsValue(OutboxKind.visit) &
                  o.entityId.equals(visitId)) |
              (o.kind.equalsValue(OutboxKind.photo) &
                  o.entityId.isInQuery(photoIds)),
        ))
        .go();
    await (_db.update(_db.visits)..where((v) => v.id.equals(visitId))).write(
      VisitsCompanion(
        status: const Value(VisitStatus.draft),
        revision: Value(visit.revision + 1),
      ),
    );
  });

  Future<void> _deletePhotoEntries(List<String> photoIds) async {
    if (photoIds.isEmpty) return;
    await (_db.delete(_db.outbox)..where(
          (o) =>
              o.kind.equalsValue(OutboxKind.photo) & o.entityId.isIn(photoIds),
        ))
        .go();
  }

  /// Brings the time in a draft up to date by the monotonic clock (ADR-0047 p. 3): the visit
  /// screen calls it when it opens and when the app goes to the background.
  Future<void> checkpoint(String visitId) => _db.transaction(() async {
    final visit = await (_db.select(
      _db.visits,
    )..where((v) => v.id.equals(visitId))).getSingleOrNull();
    if (visit != null && visit.status == VisitStatus.draft) {
      await _checkpoint(visit);
    }
  });

  Future<void> _checkpoint(VisitRow visit) async {
    final now = _sinceBootMs();
    if (visit.clockAnchorMs == null || now == null) return;
    await (_db.update(_db.visits)..where((v) => v.id.equals(visit.id))).write(
      VisitsCompanion(
        durationMs: Value(elapsedMs(visit, now)),
        clockAnchorMs: Value(now),
      ),
    );
  }

  /// The draft [visitId], its time brought up to date: every write to a draft is a checkpoint.
  Future<VisitRow> _requireDraft(String visitId) async {
    final visit = await (_db.select(
      _db.visits,
    )..where((v) => v.id.equals(visitId))).getSingleOrNull();
    if (visit == null || visit.status != VisitStatus.draft) {
      throw StateError('visit $visitId is not a draft');
    }
    await _checkpoint(visit);
    return visit;
  }
}

/// Time in [visit], milliseconds, at [sinceBootMs] of the monotonic clock (Г4, ADR-0047 p. 3):
/// what was counted up to the anchor plus what passed since. A clock behind the anchor means the
/// phone rebooted: the time since boot counts, the time between the last checkpoint and the
/// shutdown is lost. Null for a visit started without the clock; a stopped clock (finished or
/// cancelled visit) or an unknown [sinceBootMs] gives what was counted.
int? elapsedMs(VisitRow visit, int? sinceBootMs) {
  final counted = visit.durationMs;
  final anchor = visit.clockAnchorMs;
  if (counted == null || anchor == null || sinceBootMs == null) return counted;
  return counted + (sinceBootMs >= anchor ? sinceBootMs - anchor : sinceBootMs);
}
