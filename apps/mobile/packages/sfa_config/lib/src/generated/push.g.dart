// GENERATED CODE - DO NOT MODIFY BY HAND
// Source: contracts/push.schema.json.
// Regenerate: fvm dart run tool/generate.dart (in packages/sfa_config).

// ignore_for_file: unused_element

/// The data of one push.
sealed class PushData {
  const PushData();

  factory PushData.fromJson(Map<String, Object?> json) {
    return switch (json['type']) {
      'task.assigned' => TaskAssignedPush.fromJson(json),
      'chat.message' => ChatMessagePush.fromJson(json),
      'chat.announcement' => ChatAnnouncementPush.fromJson(json),
      'sync' => SyncPush.fromJson(json),
      final other => throw FormatException('type: unknown value $other'),
    };
  }

  String get type;

  String get projectId;

  Map<String, Object?> toJson();
}

/// Visible: a new task to the user. It also asks for a sync (`sync`), so the task is on the phone by the time the push is tapped; a tap opens the task.
final class TaskAssignedPush extends PushData {
  const TaskAssignedPush({
    required this.projectId,
    required this.taskId,
    required this.sync,
  });

  factory TaskAssignedPush.fromJson(Map<String, Object?> json) =>
      TaskAssignedPush(
        projectId: _as<String>(json['project_id'], 'project_id'),
        taskId: _as<String>(json['task_id'], 'task_id'),
        sync: _as<String>(json['sync'], 'sync'),
      );

  @override
  final String projectId;

  final String taskId;

  final String sync;

  @override
  String get type => 'task.assigned';

  @override
  Map<String, Object?> toJson() => {
    'type': type,
    'project_id': projectId,
    'task_id': taskId,
    'sync': sync,
  };
}

/// Visible: a new message in a direct chat, a group or a team chat of the user. A newer push of the same chat replaces the older one (Android `tag`, iOS `apns-collapse-id` and `thread-id` are `chat_id`); a tap opens the chat. The app does not show it while that chat is open.
final class ChatMessagePush extends PushData {
  const ChatMessagePush({
    required this.projectId,
    required this.chatId,
    required this.messageId,
  });

  factory ChatMessagePush.fromJson(Map<String, Object?> json) =>
      ChatMessagePush(
        projectId: _as<String>(json['project_id'], 'project_id'),
        chatId: _as<String>(json['chat_id'], 'chat_id'),
        messageId: _as<String>(json['message_id'], 'message_id'),
      );

  @override
  final String projectId;

  final String chatId;

  final String messageId;

  @override
  String get type => 'chat.message';

  @override
  Map<String, Object?> toJson() => {
    'type': type,
    'project_id': projectId,
    'chat_id': chatId,
    'message_id': messageId,
  };
}

/// Visible: a new message in «Announcements»; grouped and opened as `chat.message`.
final class ChatAnnouncementPush extends PushData {
  const ChatAnnouncementPush({
    required this.projectId,
    required this.chatId,
    required this.messageId,
  });

  factory ChatAnnouncementPush.fromJson(Map<String, Object?> json) =>
      ChatAnnouncementPush(
        projectId: _as<String>(json['project_id'], 'project_id'),
        chatId: _as<String>(json['chat_id'], 'chat_id'),
        messageId: _as<String>(json['message_id'], 'message_id'),
      );

  @override
  final String projectId;

  final String chatId;

  final String messageId;

  @override
  String get type => 'chat.announcement';

  @override
  Map<String, Object?> toJson() => {
    'type': type,
    'project_id': projectId,
    'chat_id': chatId,
    'message_id': messageId,
  };
}

/// Silent (data only): something the user gets over `sync/pull` changed — the plan of today or tomorrow, a task changed or cancelled, or a new task whose push the user turned off. The app schedules a sync (ADR-0116 п. 7); at most one in 2 minutes per user and project.
final class SyncPush extends PushData {
  const SyncPush({required this.projectId});

  factory SyncPush.fromJson(Map<String, Object?> json) =>
      SyncPush(projectId: _as<String>(json['project_id'], 'project_id'));

  @override
  final String projectId;

  @override
  String get type => 'sync';

  @override
  Map<String, Object?> toJson() => {'type': type, 'project_id': projectId};
}

/// Android notification channels of visible pushes (`android.notification.channel_id`): the app creates them, the user may mute each in the settings of the system. `tasks` — `task.assigned`, `messages` — `chat.message`, `announcements` — `chat.announcement`. Channels are only ever added.
enum PushChannel {
  tasks('tasks'),
  messages('messages'),
  announcements('announcements');

  const PushChannel(this.json);

  factory PushChannel.fromJson(String value) => values.firstWhere(
    (e) => e.json == value,
    orElse: () => throw FormatException('PushChannel: unknown value $value'),
  );

  final String json;

  String toJson() => json;
}

T _as<T>(Object? value, String path) {
  if (value is T) return value;
  throw FormatException('$path: expected $T, got ${value.runtimeType}');
}

// JSON does not tell 150 from 150.0, and the server accepts both, so a whole double is an int.
int _int(Object? value, String path) {
  if (value is double && value.isFinite && value == value.truncateToDouble()) {
    return value.toInt();
  }
  return _as<int>(value, path);
}

Map<String, Object?> _map(Object? value, String path) =>
    _as<Map<String, Object?>>(value, path);

List<Object?> _list(Object? value, String path) =>
    _as<List<Object?>>(value, path);

Object _literal(Object? value, String path) {
  if (value is String || value is num || value is bool) return value!;
  if (value is List &&
      value.every((e) => e is String || e is num || e is bool)) {
    return List<Object>.unmodifiable(value.cast<Object>());
  }
  throw FormatException(
    '$path: expected a string, number, boolean or a list of them',
  );
}
