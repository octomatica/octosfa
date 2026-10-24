import 'dart:async';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:sfa_config/sfa_config.dart'
    show
        ChatChangedEvent,
        ChatReadEvent,
        MessageCreatedEvent,
        MessageDeletedEvent,
        ServerFrame;
import 'package:uuid/uuid.dart';

import '../api/generated/export.dart';
import 'chat_realtime.dart';

/// A message of the user not on the server yet (ADR-0100 p. 5): kept in memory while the app runs,
/// sent with its own id, so a repeat after a drop is the same message (no duplicates).
class PendingMessage {
  const PendingMessage({
    required this.id,
    required this.chatId,
    required this.text,
    required this.createdAt,
    this.replyTo,
    this.failed = false,
    this.rejected = false,
  });

  final String id;
  final String chatId;
  final String text;
  final DateTime createdAt;

  /// The quoted message, as the chat shows it.
  final ChatReply? replyTo;

  /// «Not sent»: an attempt failed. It still goes by itself when the network is back, unless
  /// [rejected].
  final bool failed;

  /// The server refused it (read-only chat, a removed member): only «Retry» sends it again.
  final bool rejected;

  PendingMessage _as({required bool failed, bool rejected = false}) =>
      PendingMessage(
        id: id,
        chatId: chatId,
        text: text,
        createdAt: createdAt,
        replyTo: replyTo,
        failed: failed,
        rejected: rejected,
      );
}

/// Why a read of the messenger failed, for the screens.
enum ChatFailure {
  /// No network: not an error (RFC-4 principle: «no network» is never red).
  offline,

  /// The project turned the messenger off (403 `messenger_disabled`): the tab goes after a sync.
  disabled,

  /// Not the user's chat (404, 403 `not_allowed`).
  notFound,

  /// The server could not answer for a while (5xx, 408, 429, an answer broken off): a message
  /// waits and goes again by itself, like without the network, but «No connection» stays off.
  unavailable,

  /// Anything else.
  other,
}

class ChatException implements Exception {
  const ChatException(this.failure);

  final ChatFailure failure;

  @override
  String toString() => 'ChatException($failure)';
}

/// The failure of a request that threw [error].
ChatFailure chatFailureOf(Object error) {
  if (error is ChatException) return error.failure;
  if (error is! DioException) return ChatFailure.other;
  final response = error.response;
  if (response == null) {
    return switch (error.type) {
      DioExceptionType.connectionError ||
      DioExceptionType.connectionTimeout ||
      DioExceptionType.sendTimeout ||
      DioExceptionType.receiveTimeout => ChatFailure.offline,
      _ when error.error is SocketException => ChatFailure.offline,
      _ when error.error is IOException => ChatFailure.unavailable,
      _ => ChatFailure.other,
    };
  }
  final body = response.data;
  final code = body is Map ? body['code'] : null;
  return switch (response.statusCode) {
    403 when code == 'messenger_disabled' => ChatFailure.disabled,
    403 || 404 => ChatFailure.notFound,
    408 || 429 => ChatFailure.unavailable,
    final int status when status >= 500 => ChatFailure.unavailable,
    _ => ChatFailure.other,
  };
}

/// The messenger of one signed-in user in their project (ADR-0100): REST is the source of truth,
/// the WebSocket only says what to read again (ADR-0103 p. 3). Nothing is stored on the phone; the
/// chat list and the queue of unsent messages live in memory while the app runs.
///
/// The app [resume]s it in the foreground and [pause]s it in the background: without push the
/// counter is read at start and on return to the app (ADR-0100 p. 5).
class Messenger {
  Messenger({
    required this._api,
    required this.projectId,
    required this.userId,
    required this.realtime,
    this.onError,
    this.retryEvery = const Duration(seconds: 10),
    DateTime Function()? clock,
    String Function()? newId,
  }) : _clock = clock ?? DateTime.now,
       _newId = newId ?? const Uuid().v4 {
    _subscriptions.addAll([
      realtime.events.listen(_event),
      realtime.readies.listen((_) {
        _setOffline(false);
        unawaited(refreshChats());
        _flushAll();
      }),
      // A dropped WebSocket is checked over REST: «No connection» follows the answers of REST, so
      // a proxy without WebSocket does not show it while REST works.
      realtime.states.listen((state) {
        if (state == RealtimeState.offline) unawaited(refreshChats());
      }),
    ]);
  }

  final FallbackClient _api;
  final String projectId;
  final String userId;
  final ChatRealtime realtime;

  /// Unexpected errors (Sentry in the app).
  final void Function(Object error, StackTrace stack)? onError;

  /// How often unsent messages are tried again while some are waiting.
  final Duration retryEvery;
  final DateTime Function() _clock;
  final String Function() _newId;

  final _subscriptions = <StreamSubscription<Object?>>[];
  final _chats = StreamController<ChatList>.broadcast();
  final _offline = StreamController<bool>.broadcast();
  final _pending = StreamController<String>.broadcast();
  final _sent = StreamController<ChatMessage>.broadcast();

  ChatList? _lastChats;
  bool _isOffline = false;
  Timer? _refreshSoon;
  Timer? _retry;
  Future<void>? _refreshing;
  bool _refreshAgain = false;
  bool _disposed = false;

  /// Unsent messages by chat, in the order they were written.
  final _queues = <String, List<PendingMessage>>{};
  final _flushing = <String>{};

  /// The last chat list read, or null before the first read.
  ChatList? get chats => _lastChats;

  /// Every chat list read; starts with the last one, if any.
  Stream<ChatList> watchChats() async* {
    final last = _lastChats;
    if (last != null) yield last;
    yield* _chats.stream;
  }

  /// The counter of the tab.
  Stream<int> watchUnread() =>
      watchChats().map((c) => c.unreadTotal).handleError((Object _) {});

  /// The last request or the WebSocket found no network: the screens show «No connection».
  bool get offline => _isOffline;

  Stream<bool> watchOffline() async* {
    yield _isOffline;
    yield* _offline.stream;
  }

  /// Events of the WebSocket (`message.*`, `chat.*`).
  Stream<ServerFrame> get events => realtime.events;

  /// Each new connection: an open chat reads what it missed.
  Stream<void> get readies => realtime.readies;

  /// The id of a chat whose unsent messages changed.
  Stream<String> get pendingChanges => _pending.stream;

  /// A message of the user the server accepted (it replaces the pending one).
  Stream<ChatMessage> get sent => _sent.stream;

  /// The app is in the foreground: connect and read the counter.
  void resume() {
    realtime.start();
    unawaited(refreshChats());
  }

  /// The app went to the background: no events until it comes back.
  Future<void> pause() => realtime.stop();

  Future<void> dispose() async {
    _disposed = true;
    _refreshSoon?.cancel();
    _retry?.cancel();
    for (final s in _subscriptions) {
      await s.cancel();
    }
    await realtime.dispose();
    await _chats.close();
    await _offline.close();
    await _pending.close();
    await _sent.close();
  }

  void _setOffline(bool value) {
    if (_isOffline == value || _disposed) return;
    _isOffline = value;
    _offline.add(value);
  }

  /// Runs a request; a network failure turns «No connection» on, any answer turns it off.
  Future<T> _call<T>(Future<T> Function() request) async {
    try {
      final result = await request();
      _setOffline(false);
      return result;
    } on DioException catch (e) {
      final failure = chatFailureOf(e);
      if (failure == ChatFailure.offline) {
        _setOffline(true);
      } else {
        _setOffline(false);
      }
      throw ChatException(failure);
    }
  }

  /// Reads the chat list again; calls made meanwhile share one more read after it.
  Future<void> refreshChats() {
    if (_refreshing != null) {
      _refreshAgain = true;
      return _refreshing!;
    }
    return _refreshing = _refresh().whenComplete(() {
      _refreshing = null;
      if (_refreshAgain) {
        _refreshAgain = false;
        unawaited(refreshChats());
      }
    });
  }

  Future<void> _refresh() async {
    try {
      final list = await _call(
        () => _api.getApiMobileV1ProjectsProjectIdChats(projectId: projectId),
      );
      if (_disposed) return;
      _lastChats = list;
      _chats.add(list);
    } on ChatException catch (e) {
      if (_disposed) return;
      // Offline keeps the last list; `disabled` hides the tab after the next sync (ADR-0100
      // p. 8), until then the tab says why it is empty.
      if (e.failure != ChatFailure.offline) _chats.addError(e);
    } on Object catch (e, stack) {
      onError?.call(e, stack);
    }
  }

  /// The list after a burst of events, once.
  void _refreshLater() {
    _refreshSoon?.cancel();
    _refreshSoon = Timer(
      const Duration(milliseconds: 300),
      () => unawaited(refreshChats()),
    );
  }

  void _event(ServerFrame frame) {
    switch (frame) {
      case MessageCreatedEvent() ||
          MessageDeletedEvent() ||
          ChatReadEvent() ||
          ChatChangedEvent():
        _refreshLater();
      default:
        break;
    }
  }

  Future<ChatDetails> chat(String chatId) => _call(
    () => _api.getApiMobileV1ProjectsProjectIdChatsChatId(
      projectId: projectId,
      chatId: chatId,
    ),
  );

  /// A page of the history: the latest, older than [before] or newer than [after].
  Future<ChatHistory> history(
    String chatId, {
    int? before,
    int? after,
    int limit = 50,
  }) => _call(
    () => _api.getApiMobileV1ProjectsProjectIdChatsChatIdMessages(
      projectId: projectId,
      chatId: chatId,
      before: before,
      after: after,
      limit: limit,
    ),
  );

  /// Read up to [seq]; the list and the counter follow.
  Future<void> markRead(String chatId, int seq) async {
    final result = await _call(
      () => _api.postApiMobileV1ProjectsProjectIdChatsChatIdRead(
        projectId: projectId,
        chatId: chatId,
        body: ChatReadRequestInput(seq: seq),
      ),
    );
    _readLocally(chatId, result);
  }

  /// The counter drops at once, without waiting for the list.
  void _readLocally(String chatId, ChatReadResult result) {
    final list = _lastChats;
    if (list == null || _disposed) return;
    var total = 0;
    final chats = [
      for (final c in list.chats)
        if (c.id == chatId)
          Chat(
            id: c.id,
            kind: c.kind,
            title: c.title,
            peer: c.peer,
            supervisor: c.supervisor,
            lastSeq: c.lastSeq,
            readSeq: result.readSeq,
            unreadCount: result.unreadCount,
            lastMessage: c.lastMessage,
            canWrite: c.canWrite,
            createdAt: c.createdAt,
          )
        else
          c,
    ];
    for (final c in chats) {
      total += c.unreadCount;
    }
    _lastChats = ChatList(chats: chats, unreadTotal: total);
    _chats.add(_lastChats!);
  }

  /// Deletes the user's own message: the text goes, «Message deleted» stays.
  Future<ChatMessage> delete(String chatId, String messageId) => _call(
    () => _api.deleteApiMobileV1ProjectsProjectIdChatsChatIdMessagesMessageId(
      projectId: projectId,
      chatId: chatId,
      messageId: messageId,
    ),
  );

  /// People the user may start a direct chat with.
  Future<List<ChatContact>> contacts() => _call(
    () =>
        _api.getApiMobileV1ProjectsProjectIdChatContacts(projectId: projectId),
  );

  /// The direct chat with [personId], made now or as it is.
  Future<ChatDetails> openDirect(String personId) async {
    final chat = await _call(
      () => _api.postApiMobileV1ProjectsProjectIdDirectChats(
        projectId: projectId,
        body: DirectChatRequestInput(userId: personId),
      ),
    );
    unawaited(refreshChats());
    return chat;
  }

  /// Unsent messages of [chatId], oldest first.
  List<PendingMessage> pending(String chatId) =>
      List.unmodifiable(_queues[chatId] ?? const <PendingMessage>[]);

  /// Queues [text] for [chatId] and sends it at once («Sending»).
  PendingMessage send(String chatId, String text, {ChatReply? replyTo}) {
    final message = PendingMessage(
      id: _newId(),
      chatId: chatId,
      text: text,
      createdAt: _clock(),
      replyTo: replyTo,
    );
    // The messenger was turned off while a chat screen stayed open.
    if (_disposed) return message;
    (_queues[chatId] ??= []).add(message);
    _pending.add(chatId);
    unawaited(_flush(chatId));
    return message;
  }

  /// «Retry» of a message that was not sent.
  void retry(String chatId, String messageId) {
    final queue = _queues[chatId];
    if (queue == null || _disposed) return;
    final i = queue.indexWhere((m) => m.id == messageId);
    if (i < 0) return;
    queue[i] = queue[i]._as(failed: false);
    _pending.add(chatId);
    unawaited(_flush(chatId));
  }

  void _flushAll() {
    for (final chatId in [..._queues.keys]) {
      unawaited(_flush(chatId));
    }
  }

  /// Sends the queue of [chatId] in order; a failure of the network or of the server for a while
  /// stops it (the order stays, the whole rest is «Not sent») and a timer tries again.
  Future<void> _flush(String chatId) async {
    if (!_flushing.add(chatId)) return;
    try {
      while (!_disposed) {
        final queue = _queues[chatId];
        final next = queue?.where((m) => !m.rejected).firstOrNull;
        if (queue == null || next == null) break;
        try {
          final message = await _call(
            () => _api
                .putApiMobileV1ProjectsProjectIdChatsChatIdMessagesMessageId(
                  projectId: projectId,
                  chatId: chatId,
                  messageId: next.id,
                  body: ChatMessageUploadInput(
                    text: next.text,
                    replyToId: next.replyTo?.id,
                  ),
                ),
          );
          if (_disposed) return;
          queue.removeWhere((m) => m.id == next.id);
          if (queue.isEmpty) _queues.remove(chatId);
          _sent.add(message);
          _pending.add(chatId);
          _refreshLater();
        } on ChatException catch (e) {
          if (_disposed) return;
          final i = queue.indexWhere((m) => m.id == next.id);
          if (i < 0) continue;
          if (e.failure == ChatFailure.offline ||
              e.failure == ChatFailure.unavailable) {
            for (var j = 0; j < queue.length; j++) {
              if (!queue[j].rejected) queue[j] = queue[j]._as(failed: true);
            }
            _pending.add(chatId);
            _scheduleRetry();
            break;
          }
          queue[i] = next._as(failed: true, rejected: true);
          _pending.add(chatId);
        } on Object catch (e, stack) {
          onError?.call(e, stack);
          final i = queue.indexWhere((m) => m.id == next.id);
          if (i >= 0) queue[i] = next._as(failed: true, rejected: true);
          _pending.add(chatId);
        }
      }
    } finally {
      _flushing.remove(chatId);
    }
  }

  void _scheduleRetry() {
    if (_retry?.isActive ?? false) return;
    _retry = Timer(retryEvery, () {
      if (_disposed) return;
      _flushAll();
      final waiting = _queues.values.any((q) => q.any((m) => !m.rejected));
      if (waiting) _scheduleRetry();
    });
  }
}
