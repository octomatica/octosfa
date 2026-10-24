import 'dart:async';

import 'package:dio/dio.dart';
import 'package:sfa/push/push_data.dart';
import 'package:sfa/push/push_messaging.dart';
import 'package:sfa/push/push_service.dart';

/// FCM in memory: the test sends pushes and taps.
class FakeMessaging implements PushMessaging {
  String? currentToken = 'token-1';
  PushMessage? initial;
  int deleted = 0;
  final _refreshes = StreamController<String>.broadcast();
  final _foreground = StreamController<PushMessage>.broadcast();
  final _opened = StreamController<PushMessage>.broadcast();

  void renew(String token) {
    currentToken = token;
    _refreshes.add(token);
  }

  void receive(Map<String, Object?> data, {String? title, String? body}) =>
      _foreground.add(PushMessage(data, title: title, body: body));

  void tap(Map<String, Object?> data) => _opened.add(PushMessage(data));

  @override
  Future<String?> token() async => currentToken;

  @override
  Stream<String> get tokenRefreshes => _refreshes.stream;

  @override
  Stream<PushMessage> get foreground => _foreground.stream;

  @override
  Stream<PushMessage> get opened => _opened.stream;

  @override
  Future<PushMessage?> initialOpened() async => initial;

  @override
  Future<void> deleteToken() async => deleted++;
}

/// The server's push token in memory; [offline] fails every request as a lost network.
class FakePushTokens implements PushTokens {
  final saved = <String>[];
  int removed = 0;
  bool offline = false;

  @override
  Future<void> save(String token, String platform, String locale) async {
    if (offline) throw DioException(requestOptions: RequestOptions());
    saved.add('$token $platform $locale');
  }

  @override
  Future<void> remove() async {
    if (offline) throw DioException(requestOptions: RequestOptions());
    removed++;
  }
}

/// Notifications of the app in memory.
class FakeNotices implements PushNotices {
  final shown = <PushNotice>[];
  PushChannelNames? channels;
  String? launch;
  int cleared = 0;
  final _taps = StreamController<String>.broadcast();

  void tap(String payload) => _taps.add(payload);

  @override
  Future<void> createChannels(PushChannelNames channels) async =>
      this.channels = channels;

  @override
  Future<void> show(PushNotice notice) async => shown.add(notice);

  @override
  Stream<String> get taps => _taps.stream;

  @override
  Future<String?> launchPayload() async => launch;

  @override
  Future<void> clearAll() async {
    cleared++;
    shown.clear();
  }
}

/// [PushTaps] for the main screen.
class FakeTaps implements PushTaps {
  final _targets = StreamController<PushTarget>.broadcast();
  PushTarget? pending;

  void tap(PushTarget target) {
    pending = target;
    _targets.add(target);
  }

  @override
  Stream<PushTarget> get targets => _targets.stream;

  @override
  PushTarget? takePending() {
    final target = pending;
    pending = null;
    return target;
  }
}

const pushProject = '0a000000-0000-4000-8000-000000000001';

Map<String, Object?> taskPush(String taskId, {String project = pushProject}) =>
    {
      'type': 'task.assigned',
      'project_id': project,
      'task_id': taskId,
      'sync': '1',
    };

Map<String, Object?> chatPush(
  String chatId, {
  String type = 'chat.message',
  String project = pushProject,
}) => {
  'type': type,
  'project_id': project,
  'chat_id': chatId,
  'message_id': '9a000000-0000-4000-8000-000000000001',
};

Map<String, Object?> syncPush({String project = pushProject}) => {
  'type': 'sync',
  'project_id': project,
};
