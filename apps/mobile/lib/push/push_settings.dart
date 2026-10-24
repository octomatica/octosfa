import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:drift/drift.dart' show Value;

import '../api/generated/export.dart';
import '../auth/auth_errors.dart';
import '../data/db/database.dart';
import '../sync/sync_status.dart';

/// The switches of «Notifications» in the settings (push.md В3): «Tasks» and «Chat messages»;
/// «Announcements» always come. Both are on by default (ADR-0116 p. 8).
class PushPrefs {
  const PushPrefs({this.tasks = true, this.chatMessages = true});

  final bool tasks;
  final bool chatMessages;

  @override
  bool operator ==(Object other) =>
      other is PushPrefs &&
      other.tasks == tasks &&
      other.chatMessages == chatMessages;

  @override
  int get hashCode => Object.hash(tasks, chatMessages);
}

/// The notification settings of this installation (ADR-0116 p. 8, ADR-0119): kept on the server,
/// shown from the phone. A change is written to `sync_state` first and shows at once; it goes to
/// the server right away or, offline, after the next successful sync session ([flush]). The server
/// answer replaces the local copy only while no newer change waits. Never throws.
class PushSettingsStore {
  PushSettingsStore(this._db, Dio api, {this.onError})
    : _client = FallbackClient(api);

  final AppDatabase _db;
  final FallbackClient _client;

  /// Unexpected errors (Sentry in the app).
  final void Function(Object error, StackTrace stack)? onError;

  /// One request at a time: a slow answer never overwrites a later change.
  Future<void> _queue = Future.value();

  /// The settings of [userId] as the phone knows them: the waiting change, the last server answer
  /// or the defaults.
  Stream<PushPrefs> watch(String userId) =>
      (_db.select(_db.syncState)
            ..where((s) => s.key.equals(SyncState.pushSettings)))
          .watchSingleOrNull()
          .map((row) => _decode(row?.value, userId)?.prefs ?? const PushPrefs())
          .distinct();

  /// Reads the settings from the server unless a change of the phone waits (it is sent instead).
  Future<void> refresh(String userId) => _serial(() async {
    final local = await _read(userId);
    if (local != null && local.pending) return _send(userId, local.prefs);
    final answer = await _request(_client.getApiMobileV1MePushSettings);
    if (answer == null || identical(answer, _rejected)) return;
    await _write(userId, _fromApi(answer), pending: false, unless: true);
  });

  /// The worker changed a switch: kept on the phone at once, sent when the network allows.
  Future<void> change(String userId, {bool? tasks, bool? chatMessages}) async {
    // One transaction: two switches tapped at once both stay.
    await _db.transaction(() async {
      final current = (await _read(userId))?.prefs ?? const PushPrefs();
      await _write(
        userId,
        PushPrefs(
          tasks: tasks ?? current.tasks,
          chatMessages: chatMessages ?? current.chatMessages,
        ),
        pending: true,
      );
    });
    await flush(userId);
  }

  /// Sends a waiting change of [userId], if any: after a change and after every successful sync
  /// session (the network is back).
  Future<void> flush(String userId) => _serial(() async {
    final local = await _read(userId);
    if (local != null && local.pending) await _send(userId, local.prefs);
  });

  /// Flushes after every successful sync session in [status] (the network is back), until
  /// cancelled.
  StreamSubscription<DateTime> flushAfterSync(
    Stream<SyncStatus> status,
    String userId,
  ) => status
      .map((s) => s.lastSuccessAt)
      .where((at) => at != null)
      .cast<DateTime>()
      .distinct()
      .listen((_) => unawaited(flush(userId)));

  Future<void> _send(String userId, PushPrefs prefs) async {
    final answer = await _request(
      () => _client.putApiMobileV1MePushSettings(
        body: PushSettingsUpdateInput(
          tasks: prefs.tasks,
          chatMessages: prefs.chatMessages,
        ),
      ),
    );
    if (identical(answer, _rejected)) {
      // The server will not take it (a bug, not the network): sending again would fail the same
      // way after every session. The next refresh shows what the server keeps.
      await _db.transaction(() async {
        if ((await _read(userId))?.prefs != prefs) return;
        await _write(userId, prefs, pending: false);
      });
      return;
    }
    if (answer == null) return;
    await _db.transaction(() async {
      // A switch changed while the request was out: that change waits for its own flush.
      if ((await _read(userId))?.prefs != prefs) return;
      await _write(userId, _fromApi(answer), pending: false);
    });
  }

  /// What [_request] answers when the server refused the request for good (4xx but 401, 403).
  static const _rejected = PushSettings(tasks: true, chatMessages: true);

  /// The answer; null when there is none now (offline, signed out, the device revoked, 5xx);
  /// [_rejected] when the server refused it (reported).
  Future<PushSettings?> _request(Future<PushSettings> Function() call) async {
    try {
      return await call();
    } on DioException catch (e, stack) {
      final status = e.response?.statusCode;
      final expected =
          isNetworkError(e) ||
          e.error is SessionExpiredException ||
          const {401, 403}.contains(status);
      if (expected) return null;
      onError?.call(e, stack);
      return status != null && status >= 400 && status < 500 ? _rejected : null;
    }
  }

  Future<void> _serial(Future<void> Function() job) {
    final next = _queue.then((_) => job()).catchError((Object e, StackTrace s) {
      onError?.call(e, s);
    });
    _queue = next;
    return next;
  }

  Future<_Stored?> _read(String userId) async {
    final row = await (_db.select(
      _db.syncState,
    )..where((s) => s.key.equals(SyncState.pushSettings))).getSingleOrNull();
    return _decode(row?.value, userId);
  }

  /// [unless]: not over a change that started waiting meanwhile.
  Future<void> _write(
    String userId,
    PushPrefs prefs, {
    required bool pending,
    bool unless = false,
  }) => _db.transaction(() async {
    if (unless && ((await _read(userId))?.pending ?? false)) return;
    await _db
        .into(_db.syncState)
        .insertOnConflictUpdate(
          SyncStateCompanion.insert(
            key: SyncState.pushSettings,
            value: Value(
              jsonEncode({
                'user_id': userId,
                'tasks': prefs.tasks,
                'chat_messages': prefs.chatMessages,
                'pending': pending,
              }),
            ),
          ),
        );
  });

  static PushPrefs _fromApi(PushSettings s) =>
      PushPrefs(tasks: s.tasks, chatMessages: s.chatMessages);

  /// Null for another user's copy (it is never sent for this one) or an unreadable one.
  static _Stored? _decode(String? value, String userId) {
    if (value == null) return null;
    try {
      final json = jsonDecode(value);
      if (json is! Map || json['user_id'] != userId) return null;
      return _Stored(
        PushPrefs(
          tasks: json['tasks'] != false,
          chatMessages: json['chat_messages'] != false,
        ),
        pending: json['pending'] == true,
      );
    } on FormatException {
      return null;
    }
  }
}

class _Stored {
  const _Stored(this.prefs, {required this.pending});

  final PushPrefs prefs;
  final bool pending;
}
