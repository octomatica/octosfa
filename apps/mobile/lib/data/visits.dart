import 'dart:convert';

import 'package:drift/drift.dart';

import '../photos/gallery.dart' show PhotoSource;
import 'db/database.dart';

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

/// What a visit keeps from the start (ADR-0033 p. 3): the outlet attributes and the SKU snapshot
/// by per_product block key.
class FrozenContext {
  const FrozenContext(this.outletAttrs, [this.snapshots = const {}]);

  final Map<String, Object?> outletAttrs;
  final Map<String, List<SnapshotItem>> snapshots;
}

/// Writes visits on the device (RFC-1 «Синхронизация вверх»). The visit screen (1.9) builds on it:
/// a draft is saved after every answer, a finished visit goes to the outbox in the same
/// transaction.
class VisitStore {
  VisitStore(this._db, {DateTime Function()? clock})
    : _clock = clock ?? DateTime.now;

  final AppDatabase _db;
  final DateTime Function() _clock;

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

  /// Replaces the answer to [questionKey] of a draft; [value] is the JSON value of the answer, null
  /// removes it (a cleared field).
  Future<void> saveAnswer(String visitId, String questionKey, Object? value) =>
      _db.transaction(() async {
        await _requireDraft(visitId);
        await _deleteAnswer(visitId, questionKey);
        if (value == null) return;
        await _db
            .into(_db.answers)
            .insert(
              AnswersCompanion.insert(
                visitId: visitId,
                questionKey: questionKey,
                value: jsonEncode(value),
              ),
            );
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
            questionKey: questionKey,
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

  /// Adds a photo to the answer of its question in one transaction: the photo row and its id at
  /// the end of the answer's list (RFC-2: a `photo` answer is the list of photo ids). A killed app
  /// never leaves a photo without its answer or an answer without its photo.
  Future<void> attachPhoto({
    required String id,
    required String visitId,
    required String questionKey,
    required String filePath,
    required DateTime takenAt,
    PhotoSource source = PhotoSource.camera,
    GeoPoint? location,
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
    final ids = await _photoIds(visitId, questionKey);
    await saveAnswer(visitId, questionKey, [...ids, id]);
  });

  /// Removes a photo of a draft and its id from the answer; returns the file to delete.
  Future<String?> detachPhoto(String visitId, String photoId) =>
      _db.transaction(() async {
        await _requireDraft(visitId);
        final photo =
            await (_db.select(_db.photos)..where(
                  (p) => p.id.equals(photoId) & p.visitId.equals(visitId),
                ))
                .getSingleOrNull();
        if (photo == null) return null;
        await (_db.delete(_db.photos)..where((p) => p.id.equals(photoId))).go();
        final ids = await _photoIds(visitId, photo.questionKey);
        final rest = ids.where((i) => i != photoId).toList();
        if (rest.isEmpty) {
          await _deleteAnswer(visitId, photo.questionKey);
        } else {
          await saveAnswer(visitId, photo.questionKey, rest);
        }
        return photo.filePath;
      });

  Future<List<String>> _photoIds(String visitId, String questionKey) async {
    final row =
        await (_db.select(_db.answers)..where(
              (a) =>
                  a.visitId.equals(visitId) & a.questionKey.equals(questionKey),
            ))
            .getSingleOrNull();
    if (row == null) return const [];
    final value = jsonDecode(row.value);
    return value is List ? value.whereType<String>().toList() : const [];
  }

  Future<void> _deleteAnswer(String visitId, String questionKey) =>
      (_db.delete(_db.answers)..where(
            (a) =>
                a.visitId.equals(visitId) & a.questionKey.equals(questionKey),
          ))
          .go();

  /// Finishes a draft: in one transaction the visit becomes completed and the outbox gets an entry
  /// for the visit and one per photo (RFC-1). Unfinished visits never reach the server.
  ///
  /// The answers to [hidden] questions and their photos are deleted first: a question hidden by
  /// conditions does not reach the server (RFC-2 «Семантика», 3). Returns the files of those
  /// photos to delete.
  Future<List<String>> complete(
    String visitId, {
    required DateTime finishedAt,
    GeoPoint? finish,
    Set<String> hidden = const {},
  }) => _db.transaction(() async {
    await _requireDraft(visitId);
    final dropped = hidden.isEmpty
        ? const <PhotoRow>[]
        : await (_db.select(_db.photos)..where(
                (p) => p.visitId.equals(visitId) & p.questionKey.isIn(hidden),
              ))
              .get();
    if (hidden.isNotEmpty) {
      await (_db.delete(_db.answers)..where(
            (a) => a.visitId.equals(visitId) & a.questionKey.isIn(hidden),
          ))
          .go();
      await (_db.delete(_db.photos)..where(
            (p) => p.visitId.equals(visitId) & p.questionKey.isIn(hidden),
          ))
          .go();
    }
    await (_db.update(_db.visits)..where((v) => v.id.equals(visitId))).write(
      VisitsCompanion(
        status: const Value(VisitStatus.completed),
        finishedAt: Value(finishedAt.toUtc()),
        finishLatitude: Value(finish?.latitude),
        finishLongitude: Value(finish?.longitude),
        finishAccuracyM: Value(finish?.accuracyM),
      ),
    );
    final now = _clock().toUtc();
    final photoIds =
        await (_db.selectOnly(_db.photos)
              ..addColumns([_db.photos.id])
              ..where(_db.photos.visitId.equals(visitId)))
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
        b.insert(
          _db.outbox,
          OutboxCompanion.insert(
            kind: OutboxKind.photo,
            entityId: id,
            createdAt: now,
          ),
        );
      }
    });
    return [for (final p in dropped) p.filePath];
  });

  Future<void> _requireDraft(String visitId) async {
    final visit = await (_db.select(
      _db.visits,
    )..where((v) => v.id.equals(visitId))).getSingleOrNull();
    if (visit == null || visit.status != VisitStatus.draft) {
      throw StateError('visit $visitId is not a draft');
    }
  }
}
