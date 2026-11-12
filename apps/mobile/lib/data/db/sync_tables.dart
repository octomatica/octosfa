import 'package:drift/drift.dart';

// Tables of sync (RFC-1 «Данные на устройстве», ADR-0021, ADR-0033). Times are stored as UTC.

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

  /// The name the outlet goes by for its customers (spec §2), for orders (schema 11, ADR-0131).
  TextColumn get publicName => text().nullable()();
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

  /// The outlet is in the user's own scope (their assignment or plan): only here a visit starts.
  /// A supervisor also has the outlets of the team, not own (ADR-0056 p. 3). Rows of a build before
  /// schema 8 are own: it pulled without the team (ADR-0059 p. 2).
  BoolColumn get own => boolean().withDefault(const Constant(true))();

  /// The full fetch of the stream that last delivered this outlet (see [SyncState.fullFetch]).
  IntColumn get fetchGeneration => integer().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

/// SKU of the project, active and not (stream `products`, ADR-0031 p. 2).
@DataClassName('ProductRow')
class Products extends Table {
  TextColumn get id => text()();
  TextColumn get externalCode => text()();
  TextColumn get name => text()();
  TextColumn get brand => text().nullable()();
  TextColumn get category => text().nullable()();

  /// JSON object «key → string».
  TextColumn get attributes => text()();

  /// Weight of one unit, kg, decimal string; `0` — unknown (schema 11, ADR-0131 p. 1).
  TextColumn get weightKg => text().withDefault(const Constant('0'))();

  /// VAT rate of the SKU, %; null — the rate of the project (ADR-0127 p. 5).
  TextColumn get vatRate => text().nullable()();
  BoolColumn get active => boolean()();

  /// The full fetch of the stream that last delivered this row (see [SyncState.fullFetch]).
  IntColumn get fetchGeneration => integer().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

/// SKU lists of the current config (stream `product_lists`, ADR-0031 p. 3).
@DataClassName('ProductListRow')
class ProductLists extends Table {
  TextColumn get id => text()();

  /// The key `repeat.product_list` refers to.
  TextColumn get key => text()();
  TextColumn get name => text()();

  /// `static` or `matrix`.
  TextColumn get kind => text()();
  BoolColumn get active => boolean()();

  /// SKU of a static list, JSON array of ids; empty for a matrix (its rows are [OutletAssortment]).
  TextColumn get productIds => text()();

  /// The full fetch of the stream that last delivered this row (see [SyncState.fullFetch]).
  IntColumn get fetchGeneration => integer().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

/// Assortment of matrix lists by outlet (stream `outlet_assortment`, ADR-0031 p. 4). Only active
/// rows are kept.
@DataClassName('AssortmentRow')
@TableIndex(
  name: 'outlet_assortment_list_outlet',
  columns: {#listId, #outletId},
)
class OutletAssortment extends Table {
  TextColumn get id => text()();
  TextColumn get listId => text()();
  TextColumn get outletId => text()();
  TextColumn get productId => text()();

  /// The full fetch of the stream that last delivered this row (see [SyncState.fullFetch]).
  IntColumn get fetchGeneration => integer().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

/// Rejected visits and photos stay on the device this long after the rejection, then go with
/// their files (ADR-0046, Г8): the server keeps every rejection in its journal.
const rejectedRetention = Duration(days: 30);

/// Planned visits of the worker (stream `plans`, ADR-0041; RFC-1 `visit_plans`): from yesterday on,
/// active only — a deactivated one is deleted. Older days go in the cleanup: the server no longer
/// changes them.
@DataClassName('PlannedVisitRow')
@TableIndex(name: 'visit_plans_date', columns: {#date})
class VisitPlans extends Table {
  TextColumn get id => text()();

  /// Whose plan it is: the user's own or, for a supervisor, a team member's (ADR-0056 p. 4). Schema
  /// 8 fills rows of an older build with the signed-in user (ADR-0059 p. 2).
  TextColumn get userId => text().nullable()();
  TextColumn get outletId => text()();

  /// `YYYY-MM-DD` in the outlet's time zone.
  TextColumn get date => text()();

  /// The template the plan names, if any (ADR-0039 p. 3).
  TextColumn get templateKey => text().nullable()();

  /// Order in the day; null after the ordered ones.
  IntColumn get position => integer().nullable()();

  /// The full fetch of the stream that last delivered this row (see [SyncState.fullFetch]).
  IntColumn get fetchGeneration => integer().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

/// The days of a last price: the server sends only prices of visits in them (`LAST_PRICE_DAYS` of
/// `@sfa/db`, ADR-0068 p. 1), and the phone hints no older one.
const lastPriceDays = 90;

/// The last price of a SKU in an outlet by `money` question (stream `last_prices`, ADR-0068 p. 3):
/// a hint under the field, never an answer (RFC-4 «Блок по SKU»). Only active rows are kept;
/// rows older than [lastPriceDays] go in the cleanup.
@DataClassName('LastPriceRow')
class LastPrices extends Table {
  TextColumn get outletId => text()();
  TextColumn get productId => text()();
  TextColumn get questionKey => text()();

  /// Decimal string as in an answer (`"4.99"`).
  TextColumn get value => text()();

  /// `YYYY-MM-DD`: the day of the visit in the outlet's time zone.
  TextColumn get date => text()();

  /// The full fetch of the stream that last delivered this row (see [SyncState.fullFetch]).
  IntColumn get fetchGeneration => integer().nullable()();

  @override
  Set<Column> get primaryKey => {outletId, productId, questionKey};
}

/// Stored status of a task as the server tells it (ADR-0054 p. 6); `expired` is not stored, the
/// phone hides an open task from its `expires_at` on.
enum TaskStatus { open, done, cancelled }

/// Tasks of supervisors (stream `tasks`, ADR-0054 p. 6; RFC-1 `visit_tasks` «вниз + локальный
/// статус»): those the user does and those they set, due from yesterday of the project on, in any
/// status. The local status is not stored: a finished visit with the task done makes it done on
/// the phone before the server answers (Г10, ADR-0058 p. 3).
@DataClassName('TaskRow')
class VisitTasks extends Table {
  TextColumn get id => text()();
  TextColumn get assigneeId => text()();
  TextColumn get authorId => text()();
  TextColumn get outletId => text()();

  /// `YYYY-MM-DD` in the project's time zone.
  TextColumn get dueDate => text()();

  /// End of the due day in the project's zone: from then on an open task is expired (ADR-0054
  /// p. 4).
  DateTimeColumn get expiresAt => dateTime()();
  TextColumn get description => text()();
  BoolColumn get photoRequired => boolean()();
  TextColumn get status => textEnum<TaskStatus>()();
  DateTimeColumn get doneAt => dateTime().nullable()();
  TextColumn get examplePhotoId => text().nullable()();
  BoolColumn get examplePhotoUploaded => boolean()();

  /// The downloaded example photo; null until it is on the phone (ADR-0058 p. 5). Not in the
  /// stream: a pull keeps it.
  TextColumn get examplePath => text().nullable()();

  /// The full fetch of the stream that last delivered this row (see [SyncState.fullFetch]).
  IntColumn get fetchGeneration => integer().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

/// Role of a team member (stream `team`, ADR-0056 p. 2).
enum TeamRole { fieldWorker, supervisor }

/// The supervisor's team: the active members of their subtree at any depth, without them (stream
/// `team`, ADR-0056 p. 2). Empty for a field worker.
@DataClassName('TeamMemberRow')
class TeamMembers extends Table {
  TextColumn get id => text()();
  TextColumn get name => text()();
  TextColumn get role => textEnum<TeamRole>()();
  TextColumn get supervisorId => text().nullable()();

  /// The full fetch of the stream that last delivered this row (see [SyncState.fullFetch]).
  IntColumn get fetchGeneration => integer().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

/// State of a task set on this phone (ADR-0059 p. 4).
enum TaskUploadStatus {
  /// Waits for `PUT /tasks/{uuid}`.
  pending,

  /// The server has the task; its example photo still waits for upload.
  sent,

  /// The server refused the task for good; shown to the supervisor with the reason.
  rejected,
}

/// Tasks the supervisor set on this phone until the server has them with their example photo
/// (RFC-1 «Синхронизация вверх», ADR-0059 p. 4): the body of `PUT /tasks/{uuid}` as it was set, so
/// that a repeat sends the same (ADR-0054 p. 2). The task itself comes to `visit_tasks` from the
/// server's answer and the stream.
@DataClassName('TaskUploadRow')
class TaskUploads extends Table {
  TextColumn get id => text()();

  /// The author: only they send it (as visits, ADR-0021 p. 8).
  TextColumn get userId => text()();
  TextColumn get projectId => text()();
  TextColumn get assigneeId => text()();
  TextColumn get outletId => text()();

  /// `YYYY-MM-DD`.
  TextColumn get dueDate => text()();
  TextColumn get description => text()();
  BoolColumn get photoRequired => boolean()();
  TextColumn get examplePhotoId => text().nullable()();

  /// The example photo taken on this phone, until it is uploaded.
  TextColumn get examplePath => text().nullable()();

  /// Size and SHA-256 (hex) of the example, computed before the first `upload-url` (ADR-0020).
  IntColumn get exampleSizeBytes => integer().nullable()();
  TextColumn get exampleSha256 => text().nullable()();
  TextColumn get status => textEnum<TaskUploadStatus>()();

  /// `code` of the refusal (`TaskRejected`) or the HTTP status.
  TextColumn get rejection => text().nullable()();
  DateTimeColumn get rejectedAt => dateTime().nullable()();
  DateTimeColumn get createdAt => dateTime()();

  @override
  Set<Column> get primaryKey => {id};
}

/// Changes of tasks made on this phone and not yet sent (`PATCH /tasks/{uuid}`, ADR-0059 p. 5):
/// the latest text, due date and cancellation, merged. The supervisor sees the task with them;
/// `visit_tasks` keeps what the server said.
@DataClassName('TaskChangeRow')
class TaskChanges extends Table {
  TextColumn get taskId => text()();
  TextColumn get userId => text()();
  TextColumn get projectId => text()();
  TextColumn get description => text().nullable()();

  /// `YYYY-MM-DD`.
  TextColumn get dueDate => text().nullable()();
  BoolColumn get cancel => boolean().withDefault(const Constant(false))();
  DateTimeColumn get changedAt => dateTime()();

  @override
  Set<Column> get primaryKey => {taskId};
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

  /// When the server rejected it: a rejected visit stays [rejectedRetention] from then (ADR-0046).
  DateTimeColumn get rejectedAt => dateTime().nullable()();

  /// Attributes of the outlet at the visit start, JSON «name → string» (ADR-0033 p. 3): conditions
  /// of the visit read them, not the outlet as it is now. Null for a visit started by a build
  /// without them.
  TextColumn get outletAttrs => text().nullable()();

  /// Set: the worker cancelled the visit (В4, ADR-0047 p. 1). It is sent as a header with the
  /// reason; [finishedAt] is the cancellation time on the device and does not go to the server.
  DateTimeColumn get cancelledAt => dateTime().nullable()();

  /// Key of the cancel reason of the project (`settings.cancel_reasons` of the pull).
  TextColumn get cancelReason => text().nullable()();
  TextColumn get cancelComment => text().nullable()();

  /// When the last correction was finished (revision above 1, ADR-0040 p. 3, ADR-0047 p. 2).
  DateTimeColumn get correctedAt => dateTime().nullable()();

  /// Time in the visit by the monotonic clock up to [clockAnchorMs], milliseconds (Г4, ADR-0047
  /// p. 3); null for a visit started by a build without it.
  IntColumn get durationMs => integer().nullable()();

  /// The monotonic clock (time since boot) when [durationMs] was last brought up to date; null
  /// once the visit is finished or cancelled: [durationMs] is then its duration.
  IntColumn get clockAnchorMs => integer().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

/// The SKU snapshot of a visit: the SKU of each per_product block, fixed at the visit start
/// (RFC-2, ADR-0027, ADR-0033 p. 2–3). A block with no SKU has no rows.
@DataClassName('VisitProductRow')
class VisitProducts extends Table {
  TextColumn get visitId =>
      text().references(Visits, #id, onDelete: KeyAction.cascade)();
  TextColumn get blockKey => text()();

  /// Order of the SKU in the block.
  IntColumn get position => integer()();
  TextColumn get productId => text()();
  TextColumn get externalCode => text()();
  TextColumn get name => text()();

  /// Attributes of the SKU at the visit start, JSON «name → string»: `brand`, `category` and those
  /// of the import (ADR-0026 p. 2).
  TextColumn get attrs => text()();

  @override
  Set<Column> get primaryKey => {visitId, blockKey, productId};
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

/// Results of tasks in a visit (RFC-1: «ответы, включая результаты задач с `task_id`»; ADR-0055
/// p. 1): «Done» and a comment. A row exists while the worker marked the task done, wrote a comment
/// or took a photo of it (ADR-0058 p. 2). No reference to the task: the result is sent even if the
/// task is gone from the phone.
@DataClassName('TaskResultRow')
class TaskResults extends Table {
  TextColumn get visitId =>
      text().references(Visits, #id, onDelete: KeyAction.cascade)();
  TextColumn get taskId => text()();
  BoolColumn get done => boolean()();
  TextColumn get comment => text().nullable()();

  @override
  Set<Column> get primaryKey => {visitId, taskId};
}

/// Upload state of a photo.
enum PhotoStatus { pending, uploaded, rejected }

/// Photos: metadata, path to the file and upload state (RFC-1). A photo is of a question or of a
/// task: exactly one of [questionKey] and [taskId] (ADR-0055 p. 1, ADR-0058 p. 2).
@DataClassName('PhotoRow')
class Photos extends Table {
  TextColumn get id => text()();
  TextColumn get visitId =>
      text().references(Visits, #id, onDelete: KeyAction.cascade)();
  TextColumn get questionKey => text().nullable()();

  /// The task of a task photo (schema 7).
  TextColumn get taskId => text().nullable()();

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

  /// When the photo was rejected: its file stays [rejectedRetention] from then (ADR-0046).
  DateTimeColumn get rejectedAt => dateTime().nullable()();

  /// The server awaits the file: the photo was in `missing_photo_ids` of an accepted revision. It
  /// uploads while a correction of the visit is open or rejected (ADR-0047 p. 4).
  BoolColumn get awaited => boolean().withDefault(const Constant(false))();

  @override
  Set<Column> get primaryKey => {id};
}

/// What an outbox entry sends: a visit, a photo of a visit, a task set on the phone, a change of a
/// task, the example photo of a task (ADR-0059 p. 4–5), an order draft «Queued» (ADR-0139 p. 1).
/// Stored by name: a new kind needs no migration.
enum OutboxKind { visit, photo, task, taskChange, taskPhoto, order }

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

/// The location log (ADR-0124 p. 5): positions the location wrapper got while the project has the
/// log on, until the server confirmed them. The table is its own queue: no outbox entries. [userId]
/// and [projectId] are those of the signed-in user at the fix: only they send it (as visits,
/// ADR-0021 p. 8).
@DataClassName('LocationPointRow')
class LocationPoints extends Table {
  TextColumn get id => text()();
  TextColumn get userId => text()();
  TextColumn get projectId => text()();

  /// `visit_start`, `visit_finish`, `photo`, `task_photo` or `day_map` (ADR-0124 p. 2).
  TextColumn get source => text()();
  RealColumn get latitude => real()();
  RealColumn get longitude => real()();
  RealColumn get accuracyM => real()();

  /// The device clock when the wrapper got the fix, not the time of the fix itself (p. 7).
  DateTimeColumn get measuredAt => dateTime()();

  /// The visit of a start, finish or photo point; it may never reach the server (a start given up).
  TextColumn get visitId => text().nullable()();

  @override
  Set<Column> get primaryKey => {id};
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

  /// Project settings for the device from the last pull, JSON (ADR-0031 p. 8).
  static const settings = 'sync.settings';

  /// The config version the SKU streams were last pulled to the end for, `none` when nothing is
  /// published; absent while a pull of them is unfinished (ADR-0033 p. 5–6).
  static const skuComplete = 'sku.complete';
  static const noAccess = 'sync.no_access';

  /// End of the upload window of a deactivated account, from the last refresh (ADR-0038 p. 3); the
  /// API then accepts only the outbox, so the pull is skipped (ADR-0046).
  static const uploadUntil = 'auth.upload_until';

  /// The `AccessRevoked` code of the last wipe (ADR-0038 p. 4), until the next sign-in: the sign-in
  /// screen says why the data is gone, also after a wipe in a background task (ADR-0046).
  static const revoked = 'auth.revoked';

  /// The worker was asked for notifications once, after the first finished visit (ADR-0046, Г9).
  static const reminderAsked = 'reminder.permission_asked';

  /// The notification switches of this installation, JSON: the user, `tasks`, `chat_messages` and
  /// `pending` while a change waits for the server (ADR-0119).
  static const pushSettings = 'push.settings';

  /// `team_status` of the last pull, JSON; absent — not a supervisor (ADR-0056 p. 5, ADR-0059
  /// p. 1).
  static const teamStatus = 'sync.team_status';

  /// The last point the location log recorded, JSON `{lat, lon, at}`: the next one near it in
  /// time and place is skipped (ADR-0124 p. 4). Kept after the point is sent.
  static const locationLast = 'location.last';

  /// Failed sends of location points in a row and when automatic sessions try again: one retry
  /// time for the whole phase (ADR-0124 p. 6).
  static const locationAttempts = 'location.attempts';
  static const locationNextAttempt = 'location.next_attempt_at';

  /// The worker closed the notice about the location log with «Got it» (ADR-0124 p. 14); cleared
  /// when the log is seen off, so that turning it on again shows the notice again.
  static const locationNoticeSeen = 'location.notice_seen';

  /// The minimum app version the API told last (`X-Min-App-Version`, ADR-0044).
  static const minAppVersion = 'app.min_version';

  /// The latest released app version the API told last (`X-Latest-App-Version`, ADR-0069 p. 6);
  /// absent — none is released.
  static const latestAppVersion = 'app.latest_version';

  /// The UUID of the order whose `PUT` is in flight (ADR-0139 p. 3): «Back to draft» waits for the
  /// outcome. Cleared after the attempt and at the start of the order phase, should a session
  /// have died meanwhile.
  static const orderSending = 'orders.sending';

  /// The version whose «Update available» strip the worker closed: it is not shown again for it
  /// (ADR-0069 p. 6).
  static const dismissedAppVersion = 'app.update_dismissed';
}
