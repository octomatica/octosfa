import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/package_resources.dart';
import 'package:sfa/push/push_messaging.dart';
import 'package:sfa/reminders/local_notifications.dart';

/// The notifications of push through flutter_local_notifications on Android (ADR-0120 p. 5, 6):
/// the platform channel of the plugin, faked.
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  const channel = MethodChannel('dexterous.com/flutter/local_notifications');
  final calls = <MethodCall>[];
  Map<String, Object?>? launch;
  MethodCall? initialize;

  setUpAll(() {
    debugDefaultTargetPlatformOverride = TargetPlatform.android;
    AndroidFlutterLocalNotificationsPlugin.registerWith();
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(channel, (call) async {
          calls.add(call);
          if (call.method == 'initialize') initialize = call;
          return switch (call.method) {
            'initialize' => true,
            'getNotificationAppLaunchDetails' => launch,
            _ => null,
          };
        });
  });

  tearDownAll(() => debugDefaultTargetPlatformOverride = null);

  setUp(() {
    calls.clear();
    launch = null;
  });

  List<MethodCall> of(String method) =>
      calls.where((c) => c.method == method).toList();

  const notices = PushLocalNotifications();

  test('channels: created by id with their names, high importance', () async {
    await notices.createChannels({
      'tasks': (name: 'Tasks', description: 'New tasks'),
      'messages': (name: 'Messages', description: 'Chats'),
    });
    final created = of('createNotificationChannel');
    expect(created.map((c) => (c.arguments as Map)['id']), [
      'tasks',
      'messages',
    ]);
    final tasks = created.first.arguments as Map;
    expect(tasks['name'], 'Tasks');
    expect(tasks['description'], 'New tasks');
    expect(tasks['importance'], Importance.high.value);
  });

  test('a notice: its id, texts, channel, chat tag and payload', () async {
    await notices.show(
      const PushNotice(
        id: 42,
        title: 'Anna',
        body: 'Hi',
        channel: 'messages',
        group: 'c1',
        payload: '{"type":"chat.message"}',
      ),
    );
    final show = of('show').single.arguments as Map;
    expect(show['title'], 'Anna');
    expect(show['body'], 'Hi');
    expect(show['payload'], '{"type":"chat.message"}');
    final android = show['platformSpecifics'] as Map;
    expect(android['channelId'], 'messages');
    expect(android['tag'], 'c1');
  });

  test('the small icon is the build\'s (ADR-0145 p. 7): in OctoSFA\'s own app '
      'its mipmap, the same as the default icon of push', () async {
    await notices.clearAll();
    expect((initialize!.arguments as Map)['defaultIcon'], sfaNotificationIcon);
    expect(sfaNotificationIcon, standaloneNotificationIcon);
    const name = 'ic_launcher_monochrome';
    expect(standaloneNotificationIcon, '@mipmap/$name');
    for (final density in ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
      final png = 'android/app/src/main/res/mipmap-$density/$name.png';
      expect(File(png).existsSync(), isTrue, reason: png);
    }
    expect(
      File('android/app/src/main/AndroidManifest.xml').readAsStringSync(),
      contains('android:resource="$standaloneNotificationIcon"'),
    );
  });

  test('taps and the notification that started the app give the payload; '
      'sign-out clears all', () async {
    expect(await notices.launchPayload(), isNull);
    launch = {
      'notificationLaunchedApp': true,
      'notificationResponse': {
        'notificationId': 1,
        'notificationResponseType': 0,
        'payload': 'launch',
      },
    };
    expect(await notices.launchPayload(), 'launch');

    final tapped = notices.taps.first;
    await TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .handlePlatformMessage(
          channel.name,
          channel.codec.encodeMethodCall(
            const MethodCall('didReceiveNotificationResponse', {
              'notificationId': 1,
              'notificationResponseType': 0,
              'payload': 'tapped',
            }),
          ),
          (_) {},
        );
    expect(await tapped.timeout(const Duration(seconds: 1)), 'tapped');

    await notices.clearAll();
    expect(of('cancelAll'), hasLength(1));
  });
}
