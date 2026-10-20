import 'dart:async';

import 'package:dio/dio.dart';
import 'package:drift/drift.dart' show Value;
import 'package:sfa_config/sfa_config.dart' show maxSchemaVersion;

import '../data/db/database.dart';

/// Request header: the version of this app, as `app_version` of the device registration (ADR-0044).
const appVersionHeader = 'x-app-version';

/// Request header: the highest visit-config `schema_version` this app understands (ADR-0044).
const schemaVersionHeader = 'x-config-schema-version';

/// Header of every mobile API response: the oldest app version the server still serves pull and
/// config to (RFC-1 «Минимальная версия приложения», ADR-0044).
const minAppVersionHeader = 'x-min-app-version';

/// `major.minor.patch`, an ignored suffix after `-` and a build number after `+` (missing — 0):
/// the same rule as the API (`apps/api/src/modules/sync/app-version.ts`).
final _version = RegExp(
  r'^(\d{1,9})\.(\d{1,9})\.(\d{1,9})(?:-[0-9A-Za-z.-]+)?(?:\+(\d{1,9}))?$',
);

/// The parts of [value] to compare, or null when it is not a version.
List<int>? parseAppVersion(String value) {
  final m = _version.firstMatch(value.trim());
  if (m == null) return null;
  return [
    for (final g in [1, 2, 3]) int.parse(m.group(g)!),
    int.parse(m.group(4) ?? '0'),
  ];
}

/// Whether the app of version [installed] is older than [minimum]. An unknown or unreadable side
/// never asks for an update: the server refuses pull anyway when it has to.
bool isOutdated(String? installed, String? minimum) {
  final v = installed == null ? null : parseAppVersion(installed);
  final min = minimum == null ? null : parseAppVersion(minimum);
  if (v == null || min == null) return false;
  for (var i = 0; i < 4; i++) {
    if (v[i] != min[i]) return v[i] < min[i];
  }
  return false;
}

/// Tells the API the app version in every request and keeps the minimum version every response
/// tells, errors included (ADR-0044 p. 2, 4). [onMinimum] stores it on every response that names
/// it: the background task keeps the same row from its own isolate, so a value remembered here
/// could be stale. Its failure does not fail the request ([onStoreError]).
class AppVersionInterceptor extends Interceptor {
  AppVersionInterceptor(this.installed, this.onMinimum, {this.onStoreError});

  /// Keeps the minimum in `sync_state` of [database] ([SyncState.minAppVersion]); an unchanged
  /// value is not written, so the status streams do not re-read on every request.
  factory AppVersionInterceptor.storing(
    String installed,
    AppDatabase database, {
    void Function(Object error, StackTrace stack)? onStoreError,
  }) => AppVersionInterceptor(
    installed,
    (minimum) => database.transaction(() async {
      final row = await (database.select(
        database.syncState,
      )..where((s) => s.key.equals(SyncState.minAppVersion))).getSingleOrNull();
      if (row?.value == minimum) return;
      await database
          .into(database.syncState)
          .insertOnConflictUpdate(
            SyncStateCompanion.insert(
              key: SyncState.minAppVersion,
              value: Value(minimum),
            ),
          );
    }),
    onStoreError: onStoreError,
  );

  /// Version of this app (`1.4.0+12`).
  final String installed;
  final Future<void> Function(String minimum) onMinimum;
  final void Function(Object error, StackTrace stack)? onStoreError;

  @override
  void onRequest(RequestOptions options, RequestInterceptorHandler handler) {
    options.headers[appVersionHeader] = installed;
    options.headers[schemaVersionHeader] = '$maxSchemaVersion';
    handler.next(options);
  }

  @override
  Future<void> onResponse(
    Response<dynamic> response,
    ResponseInterceptorHandler handler,
  ) async {
    await _note(response.headers);
    handler.next(response);
  }

  @override
  Future<void> onError(
    DioException err,
    ErrorInterceptorHandler handler,
  ) async {
    final headers = err.response?.headers;
    if (headers != null) await _note(headers);
    handler.next(err);
  }

  Future<void> _note(Headers headers) async {
    final value = headers.value(minAppVersionHeader)?.trim();
    // A response without the header (a proxy error page) says nothing about the minimum.
    if (value == null || value.isEmpty) return;
    try {
      await onMinimum(value);
    } catch (error, stack) {
      onStoreError?.call(error, stack);
    }
  }
}
