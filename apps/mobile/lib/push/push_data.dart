import 'package:sfa_config/sfa_config.dart';

export 'package:sfa_config/sfa_config.dart'
    show
        ChatAnnouncementPush,
        ChatMessagePush,
        PushChannel,
        PushData,
        SyncPush,
        TaskAssignedPush;

/// The data of a push (`contracts/push.schema.json`, ADR-0118 p. 6), or null when the app cannot
/// read it: an unknown `type` (the server may add kinds) or a field missing. Such a push is
/// skipped; the data still comes with the next sync.
PushData? parsePush(Map<String, Object?> data) {
  try {
    return PushData.fromJson(data);
  } on FormatException {
    return null;
  }
}

/// The push asks for a sync (ADR-0116 p. 7): the silent `sync` and a new task (`sync: "1"`), so
/// the task is on the phone by the time its notification is tapped.
bool asksSync(PushData push) => switch (push) {
  SyncPush() => true,
  TaskAssignedPush(:final sync) => sync == '1',
  ChatMessagePush() || ChatAnnouncementPush() => false,
};

/// What a tap on a notification opens: a task or a chat in the project of the push.
sealed class PushTarget {
  const PushTarget(this.projectId);

  final String projectId;

  /// The screen of the tapped push, or null for a push that opens nothing (the silent `sync`).
  static PushTarget? of(PushData push) => switch (push) {
    TaskAssignedPush(:final projectId, :final taskId) => OpenTask(
      projectId,
      taskId,
    ),
    ChatMessagePush(:final projectId, :final chatId) ||
    ChatAnnouncementPush(
      :final projectId,
      :final chatId,
    ) => OpenChat(projectId, chatId),
    SyncPush() => null,
  };
}

/// Taps on notifications for the main screen (`PushService`).
abstract interface class PushTaps {
  /// A tap came: take it with [takePending].
  Stream<PushTarget> get targets;

  /// The tapped target not opened yet, once.
  PushTarget? takePending();
}

final class OpenTask extends PushTarget {
  const OpenTask(super.projectId, this.taskId);

  final String taskId;
}

final class OpenChat extends PushTarget {
  const OpenChat(super.projectId, this.chatId);

  final String chatId;
}

/// The id of the notification the app shows for [push] in the foreground: one per chat, so a newer
/// message replaces the older one as the system does with `tag` and `apns-collapse-id`
/// (ADR-0118 p. 7); one per task. FNV-1a, not `hashCode`: the same id in every start of the app.
int noticeId(PushData push) {
  final key = switch (push) {
    ChatMessagePush(:final chatId) ||
    ChatAnnouncementPush(:final chatId) => 'chat:$chatId',
    TaskAssignedPush(:final taskId) => 'task:$taskId',
    SyncPush(:final projectId) => 'sync:$projectId',
  };
  var hash = 0x811c9dc5;
  for (final unit in key.codeUnits) {
    hash = ((hash ^ unit) * 0x01000193) & 0xffffffff;
  }
  // Positive 31 bits, as Android wants; never the reminder's 1900 in practice.
  return hash & 0x7fffffff;
}

/// The Android channel of a visible push (`PushChannel`), or null for the silent `sync`.
PushChannel? channelOf(PushData push) => switch (push) {
  TaskAssignedPush() => PushChannel.tasks,
  ChatMessagePush() => PushChannel.messages,
  ChatAnnouncementPush() => PushChannel.announcements,
  SyncPush() => null,
};

/// The chat a notification of [push] is grouped by, or null.
String? chatOf(PushData push) => switch (push) {
  ChatMessagePush(:final chatId) ||
  ChatAnnouncementPush(:final chatId) => chatId,
  TaskAssignedPush() || SyncPush() => null,
};
