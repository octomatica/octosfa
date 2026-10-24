/// A push as the app receives it: the data (`contracts/push.schema.json`, all strings) and the text
/// of a visible push (ADR-0116 p. 2), which the system shows by itself when the app is not in the
/// foreground.
class PushMessage {
  const PushMessage(this.data, {this.title, this.body});

  final Map<String, Object?> data;
  final String? title;
  final String? body;
}

/// Push of the OS (Firebase Cloud Messaging, ADR-0116 p. 1), as the app needs it. The Firebase
/// adapter is `firebase_push.dart`, the only file that imports `firebase_messaging`.
abstract interface class PushMessaging {
  /// The registration token of this installation, or null while the OS has none (iOS before
  /// APNs answers).
  Future<String?> token();

  /// A new token: FCM renewed it.
  Stream<String> get tokenRefreshes;

  /// A push received while the app is in the foreground: the system shows nothing then.
  Stream<PushMessage> get foreground;

  /// A tap on a notification the system showed while the app was in the background.
  Stream<PushMessage> get opened;

  /// The tapped notification that started the app, if any; once per start.
  Future<PushMessage?> initialOpened();

  /// Invalidates the token of this installation at FCM (sign-out): the next user gets a new one.
  Future<void> deleteToken();
}

/// One notification the app shows itself, in the foreground (ADR-0116 p. 9).
class PushNotice {
  const PushNotice({
    required this.id,
    required this.title,
    required this.body,
    required this.channel,
    required this.payload,
    this.group,
  });

  /// The same id replaces the notification shown before (one per chat).
  final int id;
  final String title;
  final String body;

  /// The Android channel: a `PushChannel` value.
  final String channel;

  /// The chat the notification is grouped by (Android `tag`, iOS `threadIdentifier`).
  final String? group;

  /// The push data as JSON: a tap gives it back.
  final String payload;
}

/// The Android channels of visible pushes with their names in the app's language.
typedef PushChannelNames = Map<String, ({String name, String description})>;

/// Notifications of visible pushes that the app shows and handles itself; the adapter is
/// `PushLocalNotifications` in `lib/reminders/local_notifications.dart`.
abstract interface class PushNotices {
  /// Creates or renames the Android channels (`PushChannel`): the system shows a push of a channel
  /// the app never created in a generic one. Nothing on iOS.
  Future<void> createChannels(PushChannelNames channels);

  Future<void> show(PushNotice notice);

  /// Payloads of tapped notifications that the app showed.
  Stream<String> get taps;

  /// The payload of the app's own notification that started the app, if any.
  Future<String?> launchPayload();

  /// Removes every notification of the app from the screen: the user signed out (P-5).
  Future<void> clearAll();
}
