import 'dart:io';

import 'package:dio/dio.dart' show HttpClientAdapter;

import '../app/dependencies.dart';
import '../config/app_config.dart';
import '../security/secure_store.dart';
import '../sync/process_ports.dart';
import 'background_tasks.dart';

/// The upload task of the OS (ADR-0022): sends the outbox, then tells the OS whether to run it
/// again (false: retry with its backoff).
///
/// - The app's isolate is alive: it sends the outbox, so its screens follow (p. 3).
/// - Otherwise the task runs its own upload session under the process lock (p. 1, 3). It never
///   deletes nor creates the database (p. 4): no database or no key ends the task, an unreadable
///   key store retries it.
/// - Done (true) when nothing is left to send: empty outbox, signed out, no access (p. 2).
///
/// [appVersion] goes with every request (ADR-0041). [http] and [storageHttp] replace the network
/// in tests.
Future<bool> backgroundUpload(
  AppConfig config, {
  PortRegistry ports = const IsolatePortRegistry(),
  SecureStore? store,
  Directory? dataDirectory,
  void Function(String reason)? onSkipped,
  void Function(Object error, StackTrace stack)? onError,
  HttpClientAdapter? http,
  HttpClientAdapter? storageHttp,
  String? appVersion,
}) async {
  // A busy main thread of a budget phone must not pass for a dead app (as for the lock).
  final delegated = await callPort(
    ports,
    appSyncPort,
    'upload',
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
    await deps.sync.sync(upOnly: true);
    return await deps.store.readRefreshToken() == null ||
        await deps.sync.uploadSettled();
  } catch (error, stack) {
    onError?.call(error, stack);
    return false;
  } finally {
    await deps.dispose();
  }
}
