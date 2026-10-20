import 'dart:io';

import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:timezone/timezone.dart' as tz;

import 'end_of_day_reminder.dart';

/// [Notifications] through flutter_local_notifications, the only file that imports it
/// (`test/architecture_test.dart`). Inexact on Android (no exact-alarm permission): the reminder
/// may come some minutes late, which is enough for «the end of the day».
class LocalNotifications implements Notifications {
  const LocalNotifications();

  static final _plugin = FlutterLocalNotificationsPlugin();
  static Future<void>? _initialized;

  static const _details = NotificationDetails(
    android: AndroidNotificationDetails(
      'upload_reminder',
      'Upload reminders',
      channelDescription: 'Visits not uploaded at the end of the day',
    ),
    iOS: DarwinNotificationDetails(),
  );

  /// Once per isolate. Permissions are asked by [requestPermission], not at start.
  static Future<void> _init() => _initialized ??= _plugin
      .initialize(
        settings: const InitializationSettings(
          android: AndroidInitializationSettings('@mipmap/ic_launcher'),
          iOS: DarwinInitializationSettings(
            requestAlertPermission: false,
            requestBadgePermission: false,
            requestSoundPermission: false,
          ),
        ),
      )
      .then((_) {});

  @override
  Future<void> schedule(int id, DateTime at, String title, String body) async {
    await _init();
    await _plugin.zonedSchedule(
      id: id,
      title: title,
      body: body,
      // A moment: the wall time was already chosen in the phone's zone.
      scheduledDate: tz.TZDateTime.from(at.toUtc(), tz.UTC),
      notificationDetails: _details,
      androidScheduleMode: AndroidScheduleMode.inexactAllowWhileIdle,
    );
  }

  @override
  Future<void> cancel(int id) async {
    await _init();
    await _plugin.cancel(id: id);
  }

  @override
  Future<bool> requestPermission() async {
    await _init();
    final bool? granted;
    if (Platform.isIOS) {
      granted = await _plugin
          .resolvePlatformSpecificImplementation<
            IOSFlutterLocalNotificationsPlugin
          >()
          ?.requestPermissions(alert: true, sound: true);
    } else {
      granted = await _plugin
          .resolvePlatformSpecificImplementation<
            AndroidFlutterLocalNotificationsPlugin
          >()
          ?.requestNotificationsPermission();
    }
    return granted ?? false;
  }
}
