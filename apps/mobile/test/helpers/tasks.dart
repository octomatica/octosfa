import 'package:drift/drift.dart' show Value;
import 'package:sfa/data/db/database.dart';

import 'fake_api.dart' show userId;

// Task 4.10: tasks of supervisors as the stream `tasks` gives them and as the phone stores them.

const supervisorId = '55555555-5555-4555-8555-555555555555';

/// A record of the stream `tasks` (ADR-0054 p. 6).
Map<String, Object?> taskJson(
  String id, {
  required String outlet,
  String assignee = userId,
  String author = supervisorId,
  String due = '2026-10-18',
  String expiresAt = '2026-10-18T22:00:00Z',
  String description = 'Photograph the new display',
  bool photoRequired = false,
  String status = 'open',
  String? doneAt,
  String? examplePhotoId,
  bool exampleUploaded = false,
}) => {
  'id': id,
  'assignee_id': assignee,
  'author_id': author,
  'outlet_id': outlet,
  'due_date': due,
  'expires_at': expiresAt,
  'description': description,
  'photo_required': photoRequired,
  'status': status,
  'done_at': doneAt,
  'example_photo_id': examplePhotoId,
  'example_photo_uploaded': exampleUploaded,
};

/// Stores a task as a pull leaves it.
Future<void> insertTask(
  AppDatabase db,
  String id, {
  required String outlet,
  String assignee = userId,
  String due = '2026-10-18',
  DateTime? expiresAt,
  String description = 'Photograph the new display',
  bool photoRequired = false,
  TaskStatus status = TaskStatus.open,
  String? examplePhotoId,
  String? examplePath,
}) => db
    .into(db.visitTasks)
    .insert(
      VisitTasksCompanion.insert(
        id: id,
        assigneeId: assignee,
        authorId: supervisorId,
        outletId: outlet,
        dueDate: due,
        expiresAt: expiresAt ?? DateTime.utc(2026, 10, 18, 22),
        description: description,
        photoRequired: photoRequired,
        status: status,
        examplePhotoId: Value(examplePhotoId),
        examplePhotoUploaded: examplePhotoId != null,
        examplePath: Value(examplePath),
      ),
    );
