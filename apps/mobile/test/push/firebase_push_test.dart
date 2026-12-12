import 'dart:async';
import 'dart:io';

import 'package:firebase_core_platform_interface/test.dart';
import 'package:firebase_messaging_platform_interface/firebase_messaging_platform_interface.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/background/background_tasks.dart';
import 'package:sfa/config/app_config.dart';
import 'package:sfa/push/firebase_push.dart';
import 'package:workmanager/workmanager.dart';

import '../helpers/push.dart';

/// The platform side of FCM: keeps what the app asked for.
class _Messaging extends FirebaseMessagingPlatform {
  _Messaging() : super();

  BackgroundMessageHandler? handler;
  String? token = 'fcm-token';
  RemoteMessage? initial;
  int deleted = 0;
  final refreshes = StreamController<String>.broadcast();

  @override
  FirebaseMessagingPlatform delegateFor({required app}) => this;

  @override
  FirebaseMessagingPlatform setInitialValues({bool? isAutoInitEnabled}) => this;

  @override
  void registerBackgroundMessageHandler(BackgroundMessageHandler handler) =>
      this.handler = handler;

  @override
  Future<String?> getToken({
    String? vapidKey,
    String? serviceWorkerScriptPath,
  }) async => token;

  @override
  Stream<String> get onTokenRefresh => refreshes.stream;

  @override
  Future<RemoteMessage?> getInitialMessage() async => initial;

  @override
  Future<void> deleteToken() async => deleted++;
}

/// WorkManager of the push isolate.
class _Tasks extends WorkmanagerPlatform {
  final oneOff = <String>[];
  int initialized = 0;

  @override
  Future<void> initialize(
    Function callbackDispatcher, {
    bool isInDebugMode = false,
  }) async => initialized++;

  @override
  Future<void> registerOneOffTask(
    String uniqueName,
    String taskName, {
    Map<String, dynamic>? inputData,
    Duration? initialDelay,
    Constraints? constraints,
    ExistingWorkPolicy? existingWorkPolicy,
    BackoffPolicy? backoffPolicy,
    Duration? backoffPolicyDelay,
    String? tag,
    OutOfQuotaPolicy? outOfQuotaPolicy,
    ForegroundServiceConfig? foregroundServiceConfig,
    bool expedited = false,
  }) async => oneOff.add('$uniqueName $taskName');
}

/// The Firebase adapter of push (ADR-0116 p. 9, ADR-0120 p. 1, 2, 4).
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('without Firebase (no config in the build) there is no push, '
      'reported', () async {
    final errors = <Object>[];
    expect(await FirebasePush.start(onError: (e, _) => errors.add(e)), isNull);
    expect(errors, hasLength(1));
  });

  group('with Firebase', () {
    late _Messaging platform;
    late FirebasePush push;

    // FirebaseMessaging keeps its first platform for the app: one for the group.
    setUpAll(() async {
      setupFirebaseCoreMocks();
      platform = _Messaging();
      FirebaseMessagingPlatform.instance = platform;
      push = (await FirebasePush.start())!;
    });

    test('registers the background handler; the token, its renewal and its '
        'deletion', () async {
      expect(platform.handler, firebaseBackgroundPush);
      expect(await push.token(), 'fcm-token');
      final renewed = push.tokenRefreshes.first;
      platform.refreshes.add('fcm-token-2');
      expect(await renewed, 'fcm-token-2');
      await push.deleteToken();
      expect(platform.deleted, 1);
    });

    test(
      'pushes in the foreground and taps carry the data and the text',
      () async {
        final foreground = push.foreground.first;
        FirebaseMessagingPlatform.onMessage.add(
          RemoteMessage(
            data: chatPush('c1'),
            notification: const RemoteNotification(title: 'Anna', body: 'Hi'),
          ),
        );
        final message = await foreground;
        expect(message.data, chatPush('c1'));
        expect(message.title, 'Anna');
        expect(message.body, 'Hi');

        final opened = push.opened.first;
        FirebaseMessagingPlatform.onMessageOpenedApp.add(
          RemoteMessage(data: taskPush('t1')),
        );
        expect((await opened).title, isNull);

        expect(await push.initialOpened(), isNull);
        platform.initial = RemoteMessage(data: syncPush());
        expect((await push.initialOpened())!.data, syncPush());
      },
    );
  });

  group('a push in the background on Android', () {
    late _Tasks tasks;
    late Directory dataRoot;

    setUp(() {
      Workmanager(); // Picks its own platform once; the fake replaces it after.
      tasks = _Tasks();
      WorkmanagerPlatform.instance = tasks;
      dataRoot = Directory.systemTemp.createTempSync('sfa_push_');
      FlutterSecureStorage.setMockInitialValues({'auth.refresh_token': 'r'});
    });

    tearDown(() => dataRoot.deleteSync(recursive: true));

    Future<void> receive(Map<String, Object?> data) => handleBackgroundPush(
      data,
      ios: false,
      dataRoot: () async => dataRoot,
      config: AppConfig.parse('https://api.example.test'),
    );

    test('schedules the sync task under OctoSFA\'s own names', () async {
      await receive(syncPush());
      await receive(chatPush('c1'));
      expect(tasks.initialized, 1);
      expect(tasks.oneOff, ['$pushSyncTask $syncTask']);
    });

    test(
      'ADR-0145 p. 10: under the names the host started OctoSFA with',
      () async {
        const ids = SfaBackgroundTaskIds.withPrefix('ly.automatica.octosfa');
        await ids.save(dataRoot);
        await receive(syncPush());
        expect(tasks.oneOff, [
          'ly.automatica.octosfa.sync.push ly.automatica.octosfa.sync',
        ]);
      },
    );

    test('the plugin\'s entry point: a push of the host app stops before the build\'s '
        'data root and configuration are read', () async {
      await firebaseBackgroundPush(
        const RemoteMessage(data: {'notification_id': '42', 'screen': 'news'}),
      );
      expect(tasks.oneOff, isEmpty);
    });

    test('ADR-0145 p. 11: a push of the host app or one without a session of '
        'OctoSFA does nothing', () async {
      await receive({'notification_id': '42', 'screen': 'news'});
      FlutterSecureStorage.setMockInitialValues({});
      await receive(syncPush());
      expect(tasks.initialized, 0);
      expect(tasks.oneOff, isEmpty);
    });
  });
}
