// GENERATED CODE - DO NOT MODIFY BY HAND
// Source: contracts/chat-realtime.schema.json.
// Regenerate: fvm dart run tool/generate.dart (in packages/sfa_config).

// ignore_for_file: unused_element

/// A frame of the app.
sealed class ClientFrame {
  const ClientFrame();

  factory ClientFrame.fromJson(Map<String, Object?> json) {
    return switch (json['type']) {
      'auth' => AuthFrame.fromJson(json),
      'ping' => PingFrame.fromJson(json),
      final other => throw FormatException('type: unknown value $other'),
    };
  }

  String get type;

  Map<String, Object?> toJson();
}

/// The first frame, within 10 seconds of opening: the access token of this app and the project. Sent again with a new token before the old one expires, it keeps the connection (same user and project only).
final class AuthFrame extends ClientFrame {
  const AuthFrame({required this.token, required this.projectId});

  factory AuthFrame.fromJson(Map<String, Object?> json) => AuthFrame(
    token: _as<String>(json['token'], 'token'),
    projectId: _as<String>(json['project_id'], 'project_id'),
  );

  final String token;

  final String projectId;

  @override
  String get type => 'auth';

  @override
  Map<String, Object?> toJson() => {
    'type': type,
    'token': token,
    'project_id': projectId,
  };
}

/// Asks for a `pong`: a browser cannot see protocol pings, so the app checks the connection with this one.
final class PingFrame extends ClientFrame {
  const PingFrame();

  factory PingFrame.fromJson(Map<String, Object?> json) => const PingFrame();

  @override
  String get type => 'ping';

  @override
  Map<String, Object?> toJson() => {'type': type};
}

/// A frame of the server.
sealed class ServerFrame {
  const ServerFrame();

  factory ServerFrame.fromJson(Map<String, Object?> json) {
    return switch (json['type']) {
      'ready' => ReadyFrame.fromJson(json),
      'pong' => PongFrame.fromJson(json),
      'message.created' => MessageCreatedEvent.fromJson(json),
      'message.deleted' => MessageDeletedEvent.fromJson(json),
      'chat.read' => ChatReadEvent.fromJson(json),
      'chat.changed' => ChatChangedEvent.fromJson(json),
      final other => throw FormatException('type: unknown value $other'),
    };
  }

  String get type;

  Map<String, Object?> toJson();
}

/// The token is accepted: events of the project come from now on. The app then reads over REST what it missed (the chat list, `messages?after=` of an open chat); an event may repeat what it read.
final class ReadyFrame extends ServerFrame {
  const ReadyFrame({required this.userId, required this.expiresAt});

  factory ReadyFrame.fromJson(Map<String, Object?> json) => ReadyFrame(
    userId: _as<String>(json['user_id'], 'user_id'),
    expiresAt: _as<String>(json['expires_at'], 'expires_at'),
  );

  final String userId;

  /// The token expires then: the server closes the connection (4401 `token_expired`) unless a new `auth` comes first.
  final String expiresAt;

  @override
  String get type => 'ready';

  @override
  Map<String, Object?> toJson() => {
    'type': type,
    'user_id': userId,
    'expires_at': expiresAt,
  };
}

/// The answer to `ping`.
final class PongFrame extends ServerFrame {
  const PongFrame();

  factory PongFrame.fromJson(Map<String, Object?> json) => const PongFrame();

  @override
  String get type => 'pong';

  @override
  Map<String, Object?> toJson() => {'type': type};
}

/// A new message in a chat of the user.
final class MessageCreatedEvent extends ServerFrame {
  const MessageCreatedEvent({
    required this.chatId,
    required this.messageId,
    required this.seq,
    required this.authorId,
  });

  factory MessageCreatedEvent.fromJson(Map<String, Object?> json) =>
      MessageCreatedEvent(
        chatId: _as<String>(json['chat_id'], 'chat_id'),
        messageId: _as<String>(json['message_id'], 'message_id'),
        seq: _int(json['seq'], 'seq'),
        authorId: _as<String>(json['author_id'], 'author_id'),
      );

  final String chatId;

  final String messageId;

  final int seq;

  final String authorId;

  @override
  String get type => 'message.created';

  @override
  Map<String, Object?> toJson() => {
    'type': type,
    'chat_id': chatId,
    'message_id': messageId,
    'seq': seq,
    'author_id': authorId,
  };
}

/// Its author deleted a message: the text and the card are gone.
final class MessageDeletedEvent extends ServerFrame {
  const MessageDeletedEvent({
    required this.chatId,
    required this.messageId,
    required this.seq,
  });

  factory MessageDeletedEvent.fromJson(Map<String, Object?> json) =>
      MessageDeletedEvent(
        chatId: _as<String>(json['chat_id'], 'chat_id'),
        messageId: _as<String>(json['message_id'], 'message_id'),
        seq: _int(json['seq'], 'seq'),
      );

  final String chatId;

  final String messageId;

  final int seq;

  @override
  String get type => 'message.deleted';

  @override
  Map<String, Object?> toJson() => {
    'type': type,
    'chat_id': chatId,
    'message_id': messageId,
    'seq': seq,
  };
}

/// A member read the chat up to `read_seq`: the user themselves on another device (the unread counter), or someone else («read by N of M»). In «Announcements» only the reader and the Project admin get it.
final class ChatReadEvent extends ServerFrame {
  const ChatReadEvent({
    required this.chatId,
    required this.userId,
    required this.readSeq,
  });

  factory ChatReadEvent.fromJson(Map<String, Object?> json) => ChatReadEvent(
    chatId: _as<String>(json['chat_id'], 'chat_id'),
    userId: _as<String>(json['user_id'], 'user_id'),
    readSeq: _int(json['read_seq'], 'read_seq'),
  );

  final String chatId;

  final String userId;

  final int readSeq;

  @override
  String get type => 'chat.read';

  @override
  Map<String, Object?> toJson() => {
    'type': type,
    'chat_id': chatId,
    'user_id': userId,
    'read_seq': readSeq,
  };
}

/// The chat itself changed: made, members, archived, the user joined or left it. The app reads `GET …/chats/{chatId}` again; 404 — the chat is not the user's any more.
final class ChatChangedEvent extends ServerFrame {
  const ChatChangedEvent({required this.chatId});

  factory ChatChangedEvent.fromJson(Map<String, Object?> json) =>
      ChatChangedEvent(chatId: _as<String>(json['chat_id'], 'chat_id'));

  final String chatId;

  @override
  String get type => 'chat.changed';

  @override
  Map<String, Object?> toJson() => {'type': type, 'chat_id': chatId};
}

/// Reason of a close frame of the server, by code: 4400 `bad_message` (not a ClientFrame, or not `auth` first); 4401 `unauthorized` (no valid access token of this app) and `token_expired` — refresh the token and connect again; 4403 `not_allowed` and `messenger_disabled` — do not reconnect until the next sync; 4404 `not_found` (no such project for the user); 4408 `auth_timeout`; 1012 `restart` — the server lost its feed of events, connect again. A frame over 16 KB is closed by the WebSocket itself with 1009: do not send it again. Codes are only ever added.
enum CloseReason {
  badMessage('bad_message'),
  unauthorized('unauthorized'),
  tokenExpired('token_expired'),
  notAllowed('not_allowed'),
  messengerDisabled('messenger_disabled'),
  notFound('not_found'),
  authTimeout('auth_timeout'),
  restart('restart');

  const CloseReason(this.json);

  factory CloseReason.fromJson(String value) => values.firstWhere(
    (e) => e.json == value,
    orElse: () => throw FormatException('CloseReason: unknown value $value'),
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
