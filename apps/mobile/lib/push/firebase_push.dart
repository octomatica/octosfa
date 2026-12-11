import 'dart:io';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart' show visibleForTesting;

import '../app/mode.dart';
import '../background/background_tasks.dart';
import '../background/os_background_tasks.dart';
import '../config/app_config.dart';
import '../errors/error_reporting.dart';
import '../security/secure_store.dart';
import '../sync/process_ports.dart';
import 'push_background.dart';
import 'push_messaging.dart';

/// [PushMessaging] through `firebase_messaging`, the only file that imports it and
/// `firebase_core` (`test/architecture_test.dart`, ADR-0116 p. 9).
class FirebasePush implements PushMessaging {
  FirebasePush._(this._messaging);

  final FirebaseMessaging _messaging;

  /// Starts Firebase from the native config of the build (`google-services.json`,
  /// `GoogleService-Info.plist`; not in git, ADR-0013) and the handler of background pushes. Null
  /// when it cannot start (a build without the config): the app works without push.
  static Future<FirebasePush?> start({
    void Function(Object error, StackTrace stack)? onError,
  }) async {
    try {
      if (Firebase.apps.isEmpty) await Firebase.initializeApp();
      FirebaseMessaging.onBackgroundMessage(firebaseBackgroundPush);
      return FirebasePush._(FirebaseMessaging.instance);
    } catch (error, stack) {
      onError?.call(error, stack);
      return null;
    }
  }

  @override
  Future<String?> token() async {
    // iOS: no FCM token before APNs gives its own; asked again on the next refresh.
    if (Platform.isIOS && await _messaging.getAPNSToken() == null) return null;
    // The registration token, not the installation id of register(): the worker sends to tokens
    // (`message.token` of HTTP v1, ADR-0117, ADR-0120).
    // ignore: deprecated_member_use
    return _messaging.getToken();
  }

  @override
  // ignore: deprecated_member_use
  Stream<String> get tokenRefreshes => _messaging.onTokenRefresh;

  @override
  Stream<PushMessage> get foreground => FirebaseMessaging.onMessage.map(_of);

  @override
  Stream<PushMessage> get opened =>
      FirebaseMessaging.onMessageOpenedApp.map(_of);

  @override
  Future<PushMessage?> initialOpened() async {
    final message = await _messaging.getInitialMessage();
    return message == null ? null : _of(message);
  }

  @override
  // ignore: deprecated_member_use
  Future<void> deleteToken() => _messaging.deleteToken();

  static PushMessage _of(RemoteMessage message) => PushMessage(
    message.data,
    title: message.notification?.title,
    body: message.notification?.body,
  );
}

/// Entry point of a push received in the background: on Android FlutterFire runs it on its own
/// engine, on iOS while the push keeps the app awake (ADR-0120). Inside a host app it is the one
/// background handler of the process and gets the host's pushes too (ADR-0145 p. 11).
@pragma('vm:entry-point')
Future<void> firebaseBackgroundPush(RemoteMessage message) =>
    handleBackgroundPush(message.data);

/// [firebaseBackgroundPush] without the plugin's message. The isolate starts without the host's
/// code: the build tells the data root ([dataRoot]), the configuration and so the names of the
/// tasks the app started with (ADR-0145 p. 10). [ios] and [config] stand for the platform and the
/// dart-defines in tests.
@visibleForTesting
Future<void> handleBackgroundPush(
  Map<String, Object?> data, {
  bool? ios,
  Future<Directory> Function() dataRoot = buildDataRoot,
  AppConfig? config,
}) => backgroundPush(
  data,
  ios: ios ?? Platform.isIOS,
  // A session of OctoSFA: a user of the host, or one signed out, gets nothing done.
  signedIn: () async => await SecureStore().readRefreshToken() != null,
  schedule: () async {
    // The dispatcher of the tasks, as at the start of the app: this engine may be the first.
    await OsBackgroundTasks.initialize();
    final ids = SfaBackgroundTaskIds.load(await dataRoot());
    await OsBackgroundTasks(ids: ids).schedulePushSync();
  },
  runNow: () async {
    // The app alive in the background syncs itself, under its own Sentry (ADR-0022 p. 3); only
    // without it the task's session runs here.
    final delegated = await callPort(
      const IsolatePortRegistry(),
      appSyncPort,
      'sync',
      ackTimeout: const Duration(seconds: 15),
    );
    if (delegated is! PortUnavailable) return;
    await runSyncTask();
  },
  // Android: this engine has no Sentry yet (ADR-0145 p. 5).
  guard: (work) => ErrorReporting.runBackground(
    config ??
        AppConfig.fromEnvironment(embedded: buildMode == SfaMode.embedded),
    work,
  ),
  onError: ErrorReporting.report,
);
