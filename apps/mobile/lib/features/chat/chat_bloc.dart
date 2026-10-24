import 'dart:async';
import 'dart:collection';

import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:sfa_config/sfa_config.dart'
    show
        ChatChangedEvent,
        ChatReadEvent,
        MessageCreatedEvent,
        MessageDeletedEvent,
        ServerFrame;

import '../../api/generated/export.dart';
import '../../chat/chat_attachments.dart';
import '../../chat/messenger.dart';

sealed class ChatEvent {
  const ChatEvent();
}

/// The chat screen opened: read the chat and its latest messages, then follow the events.
final class ChatOpened extends ChatEvent {
  const ChatOpened();
}

/// Scrolled to the top: the page before the first message.
final class ChatOlderRequested extends ChatEvent {
  const ChatOlderRequested();
}

final class ChatSendRequested extends ChatEvent {
  const ChatSendRequested(
    this.text, {
    this.replyTo,
    this.attachments = const [],
  });

  final String text;
  final ChatMessage? replyTo;

  /// Photos and files ready on the phone; a message with them may have no text.
  final List<ChatUpload> attachments;
}

/// «Retry» of a message that was not sent.
final class ChatRetryRequested extends ChatEvent {
  const ChatRetryRequested(this.messageId);

  final String messageId;
}

/// «Delete» of the user's own message.
final class ChatDeleteRequested extends ChatEvent {
  const ChatDeleteRequested(this.messageId);

  final String messageId;
}

final class _FrameReceived extends ChatEvent {
  const _FrameReceived(this.frame);

  final ServerFrame frame;
}

/// A new connection: read what was missed.
final class _Reconnected extends ChatEvent {
  const _Reconnected();
}

final class _PendingChanged extends ChatEvent {
  const _PendingChanged();
}

final class _Sent extends ChatEvent {
  const _Sent(this.message);

  final ChatMessage message;
}

final class _OfflineChanged extends ChatEvent {
  const _OfflineChanged(this.offline);

  final bool offline;
}

/// A status of the user's own message (RFC-4 «Мессенджер»).
enum OwnStatus {
  /// The clock: on the way.
  sending,

  /// «Not sent» with «Retry».
  notSent,

  /// One tick: on the server.
  delivered,

  /// Two ticks: read by everyone it was for.
  read,
}

class ChatState extends Equatable {
  const ChatState({
    this.details,
    this.messages = const [],
    this.pending = const [],
    this.readSeqs = const {},
    this.loading = true,
    this.loadingOlder = false,
    this.hasOlder = false,
    this.failure,
    this.offline = false,
    this.notice,
    this.notices = 0,
  });

  final ChatDetails? details;

  /// In `seq` order, one per number.
  final List<ChatMessage> messages;

  /// The user's messages not on the server yet, oldest first.
  final List<PendingMessage> pending;

  /// How far each member read, from the chat and the `chat.read` events since.
  final Map<String, int> readSeqs;

  final bool loading;
  final bool loadingOlder;
  final bool hasOlder;

  /// The chat could not be opened.
  final ChatFailure? failure;

  /// «No connection» under the header.
  final bool offline;

  /// The last action that failed (delete), shown once per [notices].
  final ChatFailure? notice;
  final int notices;

  bool get canWrite => details?.canWrite ?? false;

  int get lastSeq => messages.isEmpty ? 0 : messages.last.seq;

  /// The status of the user's sent message [message] and, in a group, how many of how many read
  /// it («read by N of M»): the other members who take part now (ADR-0102 p. 7).
  ({OwnStatus status, int readBy, int readOf}) statusOf(
    ChatMessage message,
    String userId,
  ) {
    final members = details?.members ?? const <ChatMember>[];
    final others = members.where((m) => m.active && m.id != userId).toList();
    final readBy = others.isEmpty
        ? message.readCount
        : others
              .where((m) => (readSeqs[m.id] ?? m.readSeq) >= message.seq)
              .length;
    final readOf = others.isEmpty ? message.readCount : others.length;
    final read = readOf > 0 && readBy >= readOf;
    return (
      status: read ? OwnStatus.read : OwnStatus.delivered,
      readBy: readBy,
      readOf: readOf,
    );
  }

  ChatState copyWith({
    ChatDetails? details,
    List<ChatMessage>? messages,
    List<PendingMessage>? pending,
    Map<String, int>? readSeqs,
    bool? loading,
    bool? loadingOlder,
    bool? hasOlder,
    ChatFailure? failure,
    bool clearFailure = false,
    bool? offline,
    ChatFailure? notice,
  }) => ChatState(
    details: details ?? this.details,
    messages: messages ?? this.messages,
    pending: pending ?? this.pending,
    readSeqs: readSeqs ?? this.readSeqs,
    loading: loading ?? this.loading,
    loadingOlder: loadingOlder ?? this.loadingOlder,
    hasOlder: hasOlder ?? this.hasOlder,
    failure: clearFailure ? null : failure ?? this.failure,
    offline: offline ?? this.offline,
    notice: notice ?? this.notice,
    notices: notice == null ? notices : notices + 1,
  );

  @override
  List<Object?> get props => [
    details,
    messages,
    pending,
    readSeqs,
    loading,
    loadingOlder,
    hasOlder,
    failure,
    offline,
    notice,
    notices,
  ];
}

/// One chat (RFC-4 «Мессенджер»): its history from the server, merged by `seq` so an event that
/// repeats a read changes nothing (ADR-0103 p. 7); every event and every new connection reads the
/// news over REST (`after`), never from the event itself. Marks the chat read while it is open.
class ChatBloc extends Bloc<ChatEvent, ChatState> {
  ChatBloc(this._messenger, this.chatId) : super(const ChatState()) {
    on<ChatOpened>(_onOpened);
    on<ChatOlderRequested>(_onOlder);
    on<ChatSendRequested>(_onSend);
    on<ChatRetryRequested>((e, emit) => _messenger.retry(chatId, e.messageId));
    on<ChatDeleteRequested>(_onDelete);
    on<_FrameReceived>(_onFrame);
    on<_Reconnected>(_onReconnected);
    on<_PendingChanged>(
      (e, emit) => emit(state.copyWith(pending: _messenger.pending(chatId))),
    );
    on<_Sent>((e, emit) {
      if (e.message.chatId != chatId) return;
      emit(state.copyWith(messages: _merge([e.message])));
      unawaited(_markRead());
    });
    on<_OfflineChanged>((e, emit) => emit(state.copyWith(offline: e.offline)));
  }

  final Messenger _messenger;
  final String chatId;
  final _subscriptions = <StreamSubscription<Object?>>[];

  /// The read mark sent last: not again for the same number.
  int _readSent = 0;

  /// One catch-up at a time; a call meanwhile runs once more after it.
  Future<void>? _catchingUp;
  bool _catchUpAgain = false;

  /// The chat is in [Messenger.presence] until the bloc closes.
  bool _present = false;

  /// An event or a new connection came while the chat was loading: read it again after.
  bool _missed = false;

  @override
  Future<void> close() async {
    if (_present) _messenger.presence.closed(chatId);
    for (final s in _subscriptions) {
      await s.cancel();
    }
    return super.close();
  }

  void _follow() => _subscriptions.addAll([
    _messenger.events.listen((f) => add(_FrameReceived(f))),
    _messenger.readies.listen((_) => add(const _Reconnected())),
    _messenger.pendingChanges
        .where((id) => id == chatId)
        .listen((_) => add(const _PendingChanged())),
    _messenger.sent.listen((m) => add(_Sent(m))),
    _messenger.watchOffline().listen((o) => add(_OfflineChanged(o))),
  ]);

  Future<void> _onOpened(ChatOpened event, Emitter<ChatState> emit) async {
    // Opened again by «Try again» or a reconnect: the streams are followed already.
    if (_subscriptions.isEmpty) _follow();
    // On the screen: no push of this chat while it is open (ADR-0116 p. 9).
    if (!_present) {
      _present = true;
      _messenger.presence.opened(chatId);
    }
    _missed = false;
    emit(
      state.copyWith(
        loading: true,
        clearFailure: true,
        pending: _messenger.pending(chatId),
      ),
    );
    try {
      final results = await Future.wait<Object>([
        _messenger.chat(chatId),
        _messenger.history(chatId),
      ]);
      final details = results[0] as ChatDetails;
      final page = results[1] as ChatHistory;
      emit(
        state.copyWith(
          details: details,
          messages: _merge(page.messages),
          readSeqs: {for (final m in details.members) m.id: m.readSeq},
          hasOlder: page.hasMore,
          loading: false,
        ),
      );
      unawaited(_markRead());
      if (_missed) {
        _missed = false;
        await _reloadDetails(emit);
        await _catchUp(emit);
      }
    } on ChatException catch (e) {
      emit(state.copyWith(loading: false, failure: e.failure));
    }
  }

  Future<void> _onOlder(
    ChatOlderRequested event,
    Emitter<ChatState> emit,
  ) async {
    if (state.loadingOlder || !state.hasOlder || state.messages.isEmpty) return;
    emit(state.copyWith(loadingOlder: true));
    try {
      final page = await _messenger.history(
        chatId,
        before: state.messages.first.seq,
      );
      emit(
        state.copyWith(
          messages: _merge(page.messages),
          hasOlder: page.hasMore,
          loadingOlder: false,
        ),
      );
    } on ChatException {
      emit(state.copyWith(loadingOlder: false));
    }
  }

  void _onSend(ChatSendRequested event, Emitter<ChatState> emit) {
    final text = event.text.trim();
    if (text.isEmpty && event.attachments.isEmpty || !state.canWrite) return;
    final quoted = event.replyTo;
    _messenger.send(
      chatId,
      text,
      replyTo: quoted == null
          ? null
          : ChatReply(
              id: quoted.id,
              seq: quoted.seq,
              author: quoted.author,
              text: quoted.text,
              deleted: quoted.deletedAt != null,
            ),
      attachments: event.attachments,
    );
    emit(state.copyWith(pending: _messenger.pending(chatId)));
  }

  Future<void> _onDelete(
    ChatDeleteRequested event,
    Emitter<ChatState> emit,
  ) async {
    try {
      final message = await _messenger.delete(chatId, event.messageId);
      emit(state.copyWith(messages: _merge([message])));
    } on ChatException catch (e) {
      emit(state.copyWith(notice: e.failure));
    }
  }

  Future<void> _onFrame(_FrameReceived event, Emitter<ChatState> emit) async {
    if (state.loading) {
      _missed = true;
      return;
    }
    switch (event.frame) {
      case MessageCreatedEvent(chatId: final id, :final seq) when id == chatId:
        if (seq > state.lastSeq) await _catchUp(emit);
      case MessageDeletedEvent(chatId: final id, :final seq) when id == chatId:
        // The one message again: the history right after the number before it.
        try {
          final page = await _messenger.history(
            chatId,
            after: seq - 1,
            limit: 1,
          );
          emit(state.copyWith(messages: _merge(page.messages)));
        } on ChatException {
          // The next connection reads the chat again.
        }
      case ChatReadEvent(chatId: final id, :final userId, :final readSeq)
          when id == chatId:
        final seqs = {...state.readSeqs};
        if ((seqs[userId] ?? 0) < readSeq) seqs[userId] = readSeq;
        emit(state.copyWith(readSeqs: seqs));
      case ChatChangedEvent(chatId: final id) when id == chatId:
        await _reloadDetails(emit);
      default:
        break;
    }
  }

  Future<void> _onReconnected(
    _Reconnected event,
    Emitter<ChatState> emit,
  ) async {
    if (state.loading) {
      _missed = true;
      return;
    }
    if (state.details == null) {
      add(const ChatOpened());
      return;
    }
    await _reloadDetails(emit);
    await _catchUp(emit);
  }

  Future<void> _reloadDetails(Emitter<ChatState> emit) async {
    try {
      final details = await _messenger.chat(chatId);
      final seqs = {...state.readSeqs};
      for (final m in details.members) {
        if ((seqs[m.id] ?? 0) < m.readSeq) seqs[m.id] = m.readSeq;
      }
      emit(state.copyWith(details: details, readSeqs: seqs));
    } on ChatException catch (e) {
      // 404: the chat is not the user's any more (ADR-0103 p. 3).
      if (e.failure == ChatFailure.notFound) {
        emit(state.copyWith(failure: e.failure));
      }
    }
  }

  /// Reads the messages after the last one until there are no more.
  Future<void> _catchUp(Emitter<ChatState> emit) async {
    if (_catchingUp != null) {
      _catchUpAgain = true;
      return _catchingUp;
    }
    final run = _catchingUpLoop(emit);
    _catchingUp = run;
    try {
      await run;
    } finally {
      _catchingUp = null;
    }
  }

  Future<void> _catchingUpLoop(Emitter<ChatState> emit) async {
    do {
      _catchUpAgain = false;
      try {
        var more = true;
        while (more && !emit.isDone) {
          final page = await _messenger.history(
            chatId,
            after: state.lastSeq,
            limit: 200,
          );
          if (emit.isDone) return;
          emit(state.copyWith(messages: _merge(page.messages)));
          more = page.hasMore && page.messages.isNotEmpty;
        }
      } on ChatException {
        return;
      }
    } while (_catchUpAgain && !emit.isDone);
    unawaited(_markRead());
  }

  /// The history with [incoming] in: one message per number, the newer copy wins (a deletion).
  List<ChatMessage> _merge(Iterable<ChatMessage> incoming) {
    final bySeq = SplayTreeMap<int, ChatMessage>();
    for (final m in state.messages) {
      bySeq[m.seq] = m;
    }
    for (final m in incoming) {
      if (m.chatId == chatId) bySeq[m.seq] = m;
    }
    return List.unmodifiable(bySeq.values);
  }

  /// The chat is open: everything in it is read.
  Future<void> _markRead() async {
    final last = state.lastSeq;
    final read = state.details?.readSeq ?? 0;
    if (last <= read || last <= _readSent || isClosed) return;
    _readSent = last;
    try {
      await _messenger.markRead(chatId, last);
    } on ChatException {
      _readSent = 0;
    }
  }
}
