import 'package:drift/drift.dart';

// Tables of slice 1 (RFC-1 «Данные на устройстве», ADR-0021). Times are stored as UTC.

/// Visit config documents: the current one and those of draft visits (RFC-1).
@DataClassName('ConfigVersionRow')
class ConfigVersions extends Table {
  TextColumn get projectId => text()();
  IntColumn get version => integer()();

  /// The document as the server sent it (`GET /config/{version}`), parsed by `sfa_config`.
  TextColumn get document => text()();

  /// Strong ETag of the response (ADR-0019 p. 10).
  TextColumn get etag => text().nullable()();

  @override
  Set<Column> get primaryKey => {projectId, version};
}

/// Outlets of the worker, stream `outlets` of `POST /sync/pull` (ADR-0019 p. 5). Attribute values
/// are one JSON object: there is no `outlet_attributes` table in slice 1 (ADR-0021 p. 10).
@DataClassName('OutletRow')
class Outlets extends Table {
  TextColumn get id => text()();
  TextColumn get externalCode => text()();
  TextColumn get name => text()();
  TextColumn get address => text().nullable()();
  TextColumn get city => text().nullable()();
  TextColumn get region => text().nullable()();
  TextColumn get chain => text().nullable()();
  TextColumn get channel => text().nullable()();
  RealColumn get latitude => real().nullable()();
  RealColumn get longitude => real().nullable()();
  IntColumn get geofenceRadiusM => integer().nullable()();
  TextColumn get timezone => text()();

  /// JSON object «key → string».
  TextColumn get attributes => text()();
  BoolColumn get active => boolean()();

  /// The full fetch of the stream that last delivered this outlet (see [SyncState.fullFetch]).
  IntColumn get fetchGeneration => integer().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

/// Lifecycle of a visit on the device.
enum VisitStatus {
  /// Being filled in; never sent (RFC-1).
  draft,

  /// Finished, waiting in the outbox.
  completed,

  /// The server accepted it.
  accepted,

  /// The server rejected it for good (RFC-1 «отклонённые»).
  rejected,
}

/// Visits: drafts and finished ones (RFC-1). [userId] and [projectId] are those of the author: only
/// the signed-in author sends them (ADR-0021 p. 8).
@DataClassName('VisitRow')
class Visits extends Table {
  TextColumn get id => text()();
  TextColumn get userId => text()();
  TextColumn get projectId => text()();
  TextColumn get outletId => text()();
  IntColumn get configVersion => integer()();
  TextColumn get templateKey => text()();
  IntColumn get revision => integer().withDefault(const Constant(1))();
  TextColumn get status => textEnum<VisitStatus>()();
  DateTimeColumn get startedAt => dateTime()();
  DateTimeColumn get finishedAt => dateTime().nullable()();
  RealColumn get startLatitude => real().nullable()();
  RealColumn get startLongitude => real().nullable()();
  RealColumn get startAccuracyM => real().nullable()();
  RealColumn get finishLatitude => real().nullable()();
  RealColumn get finishLongitude => real().nullable()();
  RealColumn get finishAccuracyM => real().nullable()();

  /// `code` of the rejection (`VisitRejected`), or the HTTP status when the body has none.
  TextColumn get rejection => text().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

/// Answers of a visit by `question_key` (RFC-0). [value] is JSON.
@DataClassName('AnswerRow')
class Answers extends Table {
  IntColumn get id => integer().autoIncrement()();
  TextColumn get visitId =>
      text().references(Visits, #id, onDelete: KeyAction.cascade)();
  TextColumn get questionKey => text()();

  /// SKU of a per-product answer; always null in slice 1.
  TextColumn get product => text().nullable()();
  TextColumn get value => text()();
}

/// Upload state of a photo.
enum PhotoStatus { pending, uploaded, rejected }

/// Photos: metadata, path to the file and upload state (RFC-1).
@DataClassName('PhotoRow')
class Photos extends Table {
  TextColumn get id => text()();
  TextColumn get visitId =>
      text().references(Visits, #id, onDelete: KeyAction.cascade)();
  TextColumn get questionKey => text()();

  /// Absolute path of the JPEG; the file is deleted once the upload is confirmed.
  TextColumn get filePath => text()();
  DateTimeColumn get takenAt => dateTime()();

  /// `camera` or `gallery` (`PhotoMetadataInput.source`).
  TextColumn get source => text()();
  RealColumn get latitude => real().nullable()();
  RealColumn get longitude => real().nullable()();
  RealColumn get accuracyM => real().nullable()();

  /// Size and SHA-256 (hex) of the file, computed before the first `upload-url` (ADR-0020).
  IntColumn get sizeBytes => integer().nullable()();
  TextColumn get sha256 => text().nullable()();
  TextColumn get status => textEnum<PhotoStatus>()();

  /// Uploads repeated after `409 not_uploaded` / `size_mismatch` in a row (ADR-0018 p. 2).
  IntColumn get reuploads => integer().withDefault(const Constant(0))();
  TextColumn get rejection => text().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

/// What an outbox entry sends.
enum OutboxKind { visit, photo }

/// The send queue (RFC-1): an entry is deleted only after the server confirmed it.
@DataClassName('OutboxRow')
class Outbox extends Table {
  IntColumn get id => integer().autoIncrement()();
  TextColumn get kind => textEnum<OutboxKind>()();
  TextColumn get entityId => text()();

  /// Failed attempts in a row; picks the delay of the next one.
  IntColumn get attempts => integer().withDefault(const Constant(0))();

  /// Automatic sessions skip the entry until then (ADR-0021 p. 3).
  DateTimeColumn get nextAttemptAt => dateTime().nullable()();

  /// Short reason of the last failure (status or error type), without bodies.
  TextColumn get lastError => text().nullable()();
  DateTimeColumn get createdAt => dateTime()();

  @override
  List<Set<Column>> get uniqueKeys => [
    {kind, entityId},
  ];
}

/// Sync bookkeeping, one row per key (RFC-1 `sync_state`).
@DataClassName('SyncStateRow')
class SyncState extends Table {
  TextColumn get key => text()();
  TextColumn get value => text().nullable()();

  @override
  Set<Column> get primaryKey => {key};

  /// Keys.
  static String cursor(String stream) => 'cursor.$stream';

  /// Generation of a full fetch of a stream in progress: set when it starts from the beginning,
  /// cleared after its last page, which deletes the records it did not deliver (ADR-0019 p. 4).
  static String fullFetch(String stream) => 'full_fetch.$stream';
  static const currentConfig = 'config.current';

  /// The published version newer than this app, if any (ADR-0021 p. 9).
  static const configUpdateRequired = 'config.update_required';
  static const lastSuccessAt = 'sync.last_success_at';
  static const noAccess = 'sync.no_access';
}
