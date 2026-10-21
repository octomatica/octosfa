import 'dart:io';

import 'package:dio/dio.dart' show HttpClientAdapter;

import '../app/dependencies.dart';
import '../config/app_config.dart';
import '../security/secure_store.dart';
import '../sync/process_ports.dart';
import 'background_tasks.dart';

/// A background task of the OS (ADR-0022, ADR-0046): a full sync session (pull, visits, photos),
/// then tells the OS whether to run it again (false: retry with its backoff).
///
/// - The app's isolate is alive: it syncs, so its screens follow (ADR-0022 p. 3).
/// - Otherwise the task runs its own session under the process lock (p. 3). It never deletes nor
///   creates the database (p. 4): no database or no key ends the task, an unreadable key store
///   retries it. Only the server may have the data deleted (403 `AccessRevoked`, ADR-0038 p. 4).
/// - Done (true) when nothing is left to send: empty outbox, signed out, no access (p. 2).
/// - [afterSession] runs after the task's own session, with its database still open: the reminder
///   of the end of the day follows what is left (ADR-0046).
///
/// [appVersion] goes with every request (ADR-0044). [http] and [storageHttp] replace the network
/// in tests.
Future<bool> backgroundSync(
  AppConfig config, {
  PortRegistry ports = const IsolatePortRegistry(),
  SecureStore? store,
  Directory? dataDirectory,
  void Function(String reason)? onSkipped,
  void Function(Object error, StackTrace stack)? onError,
  HttpClientAdapter? http,
  HttpClientAdapter? storageHttp,
  String? appVersion,
  Future<void> Function(BackgroundDependencies deps)? afterSession,
}) async {
  // A busy main thread of a budget phone must not pass for a dead app (as for the lock).
  final delegated = await callPort(
    ports,
    appSyncPort,
    'sync',
    ackTimeout: const Duration(seconds: 15),
  );
  // The app answered: its result, or retry when it failed or took too long. Never a second
  // database connection next to a live app.
  if (delegated is! PortUnavailable) return delegated == true;

  final BackgroundDependencies? deps;
  try {
    deps = await BackgroundDependencies.open(
      config,
      store: store,
      dataDirectory: dataDirectory,
      onSkipped: onSkipped,
      onSyncError: onError,
      lock: SessionLock(ports),
      http: http,
      storageHttp: storageHttp,
      appVersion: appVersion,
    );
  } on KeyStoreException catch (error, stack) {
    onError?.call(error, stack);
    return false;
  }
  if (deps == null) return true;
  try {
    if (await deps.store.readRefreshToken() == null) return true;
    await deps.sync.sync();
    if (afterSession != null) await afterSession(deps);
    return await deps.store.readRefreshToken() == null ||
        await deps.sync.uploadSettled();
  } catch (error, stack) {
    onError?.call(error, stack);
    return false;
  } finally {
    await deps.dispose();
  }
}
