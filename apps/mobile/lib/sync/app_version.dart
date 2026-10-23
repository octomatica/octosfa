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

/// Header of mobile API responses once a version is released: the highest released app version
/// (ADR-0069 p. 6, ADR-0081 p. 3). No header next to [minAppVersionHeader] — nothing is released.
const latestAppVersionHeader = 'x-latest-app-version';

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

/// Tells the API the app version in every request and keeps the minimum and the latest version
/// every response tells, errors included (ADR-0044 p. 2, 4; ADR-0069 p. 6). [onVersions] stores
/// them on every response that names the minimum: the background task keeps the same rows from its
/// own isolate, so a value remembered here could be stale. Its failure does not fail the request
/// ([onStoreError]).
class AppVersionInterceptor extends Interceptor {
  AppVersionInterceptor(this.installed, this.onVersions, {this.onStoreError});

  /// Keeps the minimum and the latest version in `sync_state` of [database]
  /// ([SyncState.minAppVersion], [SyncState.latestAppVersion]); an unchanged value is not written,
  /// so the status streams do not re-read on every request.
  factory AppVersionInterceptor.storing(
    String installed,
    AppDatabase database, {
    void Function(Object error, StackTrace stack)? onStoreError,
  }) => AppVersionInterceptor(
    installed,
    (minimum, latest) => database.transaction(() async {
      final rows =
          await (database.select(database.syncState)..where(
                (s) => s.key.isIn([
                  SyncState.minAppVersion,
                  SyncState.latestAppVersion,
                ]),
              ))
              .get();
      final stored = {for (final r in rows) r.key: r.value};
      if (stored[SyncState.minAppVersion] != minimum) {
        await database
            .into(database.syncState)
            .insertOnConflictUpdate(
              SyncStateCompanion.insert(
                key: SyncState.minAppVersion,
                value: Value(minimum),
              ),
            );
      }
      if (latest == null) {
        if (stored.containsKey(SyncState.latestAppVersion)) {
          await (database.delete(
            database.syncState,
          )..where((s) => s.key.equals(SyncState.latestAppVersion))).go();
        }
      } else if (stored[SyncState.latestAppVersion] != latest) {
        await database
            .into(database.syncState)
            .insertOnConflictUpdate(
              SyncStateCompanion.insert(
                key: SyncState.latestAppVersion,
                value: Value(latest),
              ),
            );
      }
    }),
    onStoreError: onStoreError,
  );

  /// Version of this app (`1.4.0+12`).
  final String installed;

  /// The minimum and the latest released version of a response; latest null — none is released.
  final Future<void> Function(String minimum, String? latest) onVersions;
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
    final minimum = headers.value(minAppVersionHeader)?.trim();
    // A response without the minimum (a proxy error page) says nothing about either version; with
    // it, a missing latest version means none is released (any more: a release was withdrawn).
    if (minimum == null || minimum.isEmpty) return;
    final latest = headers.value(latestAppVersionHeader)?.trim();
    try {
      await onVersions(
        minimum,
        latest == null || latest.isEmpty ? null : latest,
      );
    } catch (error, stack) {
      onStoreError?.call(error, stack);
    }
  }
}
