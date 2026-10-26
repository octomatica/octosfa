import 'dart:async';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../api/generated/export.dart';
import '../../chat/chat_attachments.dart';
import '../../chat/messenger.dart';
import '../../l10n/language.dart';
import '../../ui/tokens/tokens.dart';
import '../../ui/widgets/keyboard_scope.dart';
import '../../ui/widgets/test_id.dart';
import '../visit/camera_screen.dart';
import 'chat_bloc.dart';
import 'chat_cards.dart';
import 'chat_labels.dart';
import 'chat_media.dart';
import 'chat_tools.dart';
import 'chat_widgets.dart';
import 'new_chat_screen.dart';

/// Longest message text (ADR-0102 p. 5).
const chatMessageMaxLength = 4000;

/// One chat (RFC-4 «Мессенджер»): the user's messages on the right in the accent colour, others'
/// on the left with the author's name; reply by a swipe of a message, «Reply», «Copy» and
/// «Delete» by a long press; the status of the user's messages; «No connection» under the header.
/// «Announcements» has no input for a field worker, only «Message the office». Photos, files and
/// cards of outlets, visits and tasks with [tools] (ADR-0114).
class ChatScreen extends StatelessWidget {
  const ChatScreen({
    super.key,
    required this.messenger,
    required this.chatId,
    this.tools,
    DateTime Function()? clock,
  }) : clock = clock ?? DateTime.now;

  final Messenger messenger;
  final String chatId;
  final ChatTools? tools;
  final DateTime Function() clock;

  @override
  Widget build(BuildContext context) => BlocProvider(
    create: (_) => ChatBloc(messenger, chatId)..add(const ChatOpened()),
    child: _ChatView(messenger: messenger, tools: tools, clock: clock),
  );
}

class _ChatView extends StatefulWidget {
  const _ChatView({
    required this.messenger,
    required this.tools,
    required this.clock,
  });

  final Messenger messenger;
  final ChatTools? tools;
  final DateTime Function() clock;

  @override
  State<_ChatView> createState() => _ChatViewState();
}

class _ChatViewState extends State<_ChatView> {
  final _input = TextEditingController();
  final _focus = FocusNode();
  ChatMessage? _replyTo;

  /// Photos and files for the next message.
  final _attachments = <ChatUpload>[];

  /// Pictures being compressed: «Send» waits for them.
  int _preparing = 0;

  @override
  void dispose() {
    _input.dispose();
    _focus.dispose();
    for (final u in _attachments) {
      unawaited(widget.messenger.discard(u));
    }
    super.dispose();
  }

  void _send() {
    final text = _input.text;
    if (_preparing > 0) return;
    if (text.trim().isEmpty && _attachments.isEmpty) return;
    context.read<ChatBloc>().add(
      ChatSendRequested(
        text,
        replyTo: _replyTo,
        attachments: List.of(_attachments),
      ),
    );
    _input.clear();
    setState(() {
      _replyTo = null;
      _attachments.clear();
    });
  }

  int get _room => maxChatAttachments - _attachments.length - _preparing;

  /// «Attach»: the camera, the gallery or a file (ADR-0114 p. 1).
  Future<void> _attach() async {
    final tools = widget.tools!;
    final l10n = context.l10n;
    if (_room <= 0) {
      _tell(l10n.chatAttachLimit(maxChatAttachments));
      return;
    }
    final source = await showModalBottomSheet<String>(
      context: context,
      builder: (context) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            for (final (key, icon, label) in [
              ('camera', Icons.photo_camera_outlined, l10n.chatAttachCamera),
              ('gallery', Icons.photo_library_outlined, l10n.chatAttachGallery),
              ('file', Icons.attach_file, l10n.chatAttachFile),
            ])
              TestId(
                'chat.attach.$key',
                child: ListTile(
                  key: Key('chat.attach.$key'),
                  leading: Icon(icon),
                  title: Text(label),
                  onTap: () => Navigator.of(context).pop(key),
                ),
              ),
          ],
        ),
      ),
    );
    if (!mounted || source == null) return;
    switch (source) {
      case 'camera':
        await Navigator.of(context).push(
          MaterialPageRoute<void>(
            fullscreenDialog: true,
            builder: (_) => CameraScreen(
              camera: tools.camera,
              limit: _room,
              onDone: (path) => unawaited(_addPhoto(path)),
            ),
          ),
        );
      case 'gallery':
        final paths = await tools.gallery.pickMany(_room);
        for (final path in paths.take(_room)) {
          unawaited(_addPhoto(path));
        }
      case 'file':
        final files = await tools.files.pick();
        if (files.length > _room) {
          _tell(l10n.chatAttachLimit(maxChatAttachments));
        }
        for (final file in files.take(_room)) {
          await _add(() => widget.messenger.prepareFile(file));
        }
    }
  }

  Future<void> _addPhoto(String path) =>
      _add(() => widget.messenger.preparePhoto(path));

  Future<void> _add(Future<ChatUpload> Function() prepare) async {
    setState(() => _preparing++);
    try {
      final upload = await prepare();
      if (!mounted) {
        unawaited(widget.messenger.discard(upload));
        return;
      }
      setState(() => _attachments.add(upload));
    } on ChatUploadException catch (e) {
      if (!mounted) return;
      final l10n = context.l10n;
      _tell(switch (e.problem) {
        ChatUploadProblem.tooLarge when e.kind == ChatAttachmentKind.photo =>
          l10n.chatPhotoTooLarge,
        ChatUploadProblem.tooLarge => l10n.chatFileTooLarge(e.fileName),
        ChatUploadProblem.wrongType => l10n.chatFileWrongType(e.fileName),
        ChatUploadProblem.unreadable => l10n.chatPhotoUnreadable,
      });
    } on FileSystemException {
      if (mounted) _tell(context.l10n.chatPhotoUnreadable);
    } finally {
      if (mounted) setState(() => _preparing--);
    }
  }

  void _remove(ChatUpload upload) {
    setState(() => _attachments.remove(upload));
    unawaited(widget.messenger.discard(upload));
  }

  void _tell(String text) =>
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));

  void _reply(ChatMessage message) {
    setState(() => _replyTo = message);
    _focus.requestFocus();
  }

  Future<void> _menu(ChatMessage message, {required bool mine}) async {
    final l10n = context.l10n;
    final deleted = message.deletedAt != null;
    final canWrite = context.read<ChatBloc>().state.canWrite;
    final action = await showModalBottomSheet<String>(
      context: context,
      builder: (context) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (canWrite && !deleted)
              ListTile(
                key: const Key('message.menu.reply'),
                leading: const Icon(Icons.reply),
                title: Text(l10n.chatReply),
                onTap: () => Navigator.of(context).pop('reply'),
              ),
            if (!deleted && message.text.isNotEmpty)
              ListTile(
                key: const Key('message.menu.copy'),
                leading: const Icon(Icons.copy),
                title: Text(l10n.chatCopy),
                onTap: () => Navigator.of(context).pop('copy'),
              ),
            if (mine && !deleted)
              ListTile(
                key: const Key('message.menu.delete'),
                leading: const Icon(Icons.delete_outline),
                title: Text(l10n.chatDelete),
                onTap: () => Navigator.of(context).pop('delete'),
              ),
          ],
        ),
      ),
    );
    if (!mounted) return;
    switch (action) {
      case 'reply':
        _reply(message);
      case 'copy':
        await Clipboard.setData(ClipboardData(text: message.text));
        if (mounted) {
          ScaffoldMessenger.of(context)
              .showSnackBar(SnackBar(content: Text(l10n.chatCopied)));
        }
      case 'delete':
        context.read<ChatBloc>().add(ChatDeleteRequested(message.id));
    }
  }

  /// «Message the office»: the direct chat with the Project admin, or a choice of them.
  Future<void> _writeOffice() async {
    final l10n = context.l10n;
    final messenger = widget.messenger;
    final navigator = Navigator.of(context);
    final snack = ScaffoldMessenger.of(context);
    try {
      final office = (await messenger.contacts())
          .where((c) => c.role == ChatRole.projectAdmin)
          .toList();
      if (!mounted) return;
      if (office.isEmpty) {
        snack.showSnackBar(SnackBar(content: Text(l10n.chatNoOffice)));
        return;
      }
      final contact = office.length == 1
          ? office.single
          : await showModalBottomSheet<ChatContact>(
              context: context,
              builder: (context) => SafeArea(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Padding(
                      padding: const EdgeInsets.all(SfaSpacing.l),
                      child: Text(
                        l10n.chatPickOffice,
                        style: Theme.of(context).textTheme.titleMedium,
                      ),
                    ),
                    Flexible(
                      child: ContactList(
                        contacts: office,
                        onTap: (c) => Navigator.of(context).pop(c),
                      ),
                    ),
                  ],
                ),
              ),
            );
      if (contact == null) return;
      final chat = await messenger.openDirect(contact.id);
      await navigator.pushReplacement(
        MaterialPageRoute<void>(
          builder: (_) => ChatScreen(
            messenger: messenger,
            chatId: chat.id,
            tools: widget.tools,
          ),
        ),
      );
    } on ChatException catch (e) {
      snack.showSnackBar(
        SnackBar(
          content: Text(
            e.failure == ChatFailure.offline
                ? l10n.chatLoadOffline
                : l10n.chatLoadError,
          ),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    return BlocConsumer<ChatBloc, ChatState>(
      listenWhen: (a, b) => a.notices != b.notices,
      listener: (context, state) => ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(context.l10n.chatDeleteFailed))),
      builder: (context, state) => Scaffold(
        appBar: AppBar(titleSpacing: 0, title: _Header(state: state)),
        body: SafeArea(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (state.offline) const ChatOfflineBanner(),
              Expanded(child: _body(context, state)),
              if (state.details != null && state.failure == null)
                _footer(context, state),
            ],
          ),
        ),
      ),
    );
  }

  Widget _body(BuildContext context, ChatState state) {
    final l10n = context.l10n;
    final failure = state.failure;
    if (failure != null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(SfaSpacing.xl),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                switch (failure) {
                  ChatFailure.offline => l10n.chatLoadOffline,
                  ChatFailure.notFound => l10n.chatNotFound,
                  ChatFailure.disabled => l10n.chatsDisabled,
                  ChatFailure.unavailable ||
                  ChatFailure.conflict ||
                  ChatFailure.other => l10n.chatLoadError,
                },
                key: const Key('chat.failure'),
                textAlign: TextAlign.center,
                style: Theme.of(context).textTheme.bodyLarge,
              ),
              if (failure == ChatFailure.offline ||
                  failure == ChatFailure.unavailable ||
                  failure == ChatFailure.other)
                TextButton(
                  onPressed: () =>
                      context.read<ChatBloc>().add(const ChatOpened()),
                  child: Text(l10n.tryAgain),
                ),
            ],
          ),
        ),
      );
    }
    if (state.loading && state.details == null) {
      return const Center(child: CircularProgressIndicator.adaptive());
    }
    return _Timeline(
      state: state,
      messenger: widget.messenger,
      tools: widget.tools,
      userId: widget.messenger.userId,
      now: widget.clock(),
      onReply: state.canWrite ? _reply : null,
      onMenu: _menu,
    );
  }

  Widget _footer(BuildContext context, ChatState state) {
    final details = state.details!;
    final l10n = context.l10n;
    final c = SfaColors.of(context);
    final text = Theme.of(context).textTheme;
    if (!details.canWrite) {
      final announcements = details.kind == ChatKind.announcements;
      return Container(
        color: c.surface,
        padding: const EdgeInsets.all(SfaSpacing.l),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              switch (details.kind) {
                ChatKind.announcements => l10n.chatOnlyOffice,
                ChatKind.direct => l10n.chatClosed,
                _ => l10n.chatReadOnly,
              },
              key: const Key('chat.readOnly'),
              textAlign: TextAlign.center,
              style: text.bodyMedium,
            ),
            if (announcements) ...[
              const SizedBox(height: SfaSpacing.s),
              TestId(
                'chat.writeOffice',
                child: OutlinedButton(
                  key: const Key('chat.writeOffice'),
                  onPressed: _writeOffice,
                  child: Text(l10n.chatWriteOffice),
                ),
              ),
            ],
          ],
        ),
      );
    }
    final reply = _replyTo;
    return Container(
      color: c.surface,
      padding: const EdgeInsets.fromLTRB(
        SfaSpacing.s,
        SfaSpacing.s,
        SfaSpacing.s,
        SfaSpacing.s,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (reply != null)
            Row(
              key: const Key('chat.replyPreview'),
              children: [
                const SizedBox(width: SfaSpacing.s),
                Icon(Icons.reply, color: c.accent, size: SfaSize.iconSmall),
                const SizedBox(width: SfaSpacing.s),
                Expanded(
                  child: _Quote(
                    author: l10n.chatReplyTo(personName(l10n, reply.author)),
                    text: _quoted(l10n, reply.text, reply.deletedAt != null),
                    color: c.accent,
                  ),
                ),
                IconButton(
                  key: const Key('chat.cancelReply'),
                  tooltip: l10n.chatCancelReply,
                  icon: const Icon(Icons.close),
                  onPressed: () => setState(() => _replyTo = null),
                ),
              ],
            ),
          if (_attachments.isNotEmpty || _preparing > 0)
            ComposerAttachments(
              uploads: _attachments,
              preparing: _preparing,
              onRemove: _remove,
            ),
          // Send and attach keep the keyboard: a tap on them is not «outside».
          TextFieldTapRegion(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                if (widget.tools != null)
                  TestId(
                    'chat.attach',
                    child: IconButton(
                      key: const Key('chat.attach'),
                      tooltip: l10n.chatAttach,
                      icon: const Icon(Icons.attach_file),
                      onPressed: _attach,
                    ),
                  ),
                Expanded(
                  child: TestId(
                    'chat.input',
                    child: TextField(
                      key: const Key('chat.input'),
                      onTapOutside: dismissKeyboardOnTapOutside,
                      controller: _input,
                      focusNode: _focus,
                      minLines: 1,
                      maxLines: 5,
                      textCapitalization: TextCapitalization.sentences,
                      keyboardType: TextInputType.multiline,
                      inputFormatters: [
                        LengthLimitingTextInputFormatter(chatMessageMaxLength),
                      ],
                      decoration: InputDecoration(
                        hintText: l10n.chatMessageHint,
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: SfaSpacing.xs),
                TestId(
                  'chat.send',
                  child: IconButton.filled(
                    key: const Key('chat.send'),
                    tooltip: l10n.chatSend,
                    icon: const Icon(Icons.send),
                    onPressed: _preparing > 0 ? null : _send,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// The text of a quoted message; one without text had a photo, a file or a card.
String _quoted(AppLocalizations l10n, String text, bool deleted) => deleted
    ? l10n.chatMessageDeleted
    : text.isEmpty
    ? l10n.chatAttachment
    : text;

class _Header extends StatelessWidget {
  const _Header({required this.state});

  final ChatState state;

  @override
  Widget build(BuildContext context) {
    final details = state.details;
    if (details == null) return const SizedBox.shrink();
    final l10n = context.l10n;
    final title = detailsTitle(l10n, details);
    final peerRole = details.members
        .where((m) => m.id == details.peer?.id)
        .map((m) => m.role)
        .firstOrNull;
    final subtitle = switch (details.kind) {
      ChatKind.announcements => l10n.chatAnnouncementsSubtitle,
      ChatKind.direct => peerRole == null ? null : roleName(l10n, peerRole),
      _ => l10n.chatMembers(details.members.where((m) => m.active).length),
    };
    return Row(
      children: [
        ChatAvatar(kind: details.kind, name: title, size: 40),
        const SizedBox(width: SfaSpacing.m),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                title,
                key: const Key('chat.title'),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
              if (subtitle != null)
                Text(
                  subtitle,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(context).textTheme.bodyMedium,
                ),
            ],
          ),
        ),
      ],
    );
  }
}

/// A row of the chat: a day separator, a message from the server or one not sent yet.
sealed class _Item {
  const _Item();
}

final class _Day extends _Item {
  const _Day(this.day);

  final DateTime day;
}

final class _Sent extends _Item {
  const _Sent(this.message);

  final ChatMessage message;
}

final class _Waiting extends _Item {
  const _Waiting(this.message);

  final PendingMessage message;
}

class _Timeline extends StatelessWidget {
  const _Timeline({
    required this.state,
    required this.messenger,
    required this.tools,
    required this.userId,
    required this.now,
    required this.onReply,
    required this.onMenu,
  });

  final ChatState state;
  final Messenger messenger;
  final ChatTools? tools;
  final String userId;
  final DateTime now;
  final void Function(ChatMessage message)? onReply;
  final Future<void> Function(ChatMessage message, {required bool mine}) onMenu;

  List<_Item> _items() {
    final items = <_Item>[];
    DateTime? day;
    void dayOf(DateTime at) {
      final d = DateUtils.dateOnly(at.toLocal());
      if (d != day) items.add(_Day(day = d));
    }

    for (final m in state.messages) {
      dayOf(m.createdAt);
      items.add(_Sent(m));
    }
    final sent = {for (final m in state.messages) m.id};
    for (final p in state.pending) {
      if (sent.contains(p.id)) continue;
      dayOf(p.createdAt);
      items.add(_Waiting(p));
    }
    return items;
  }

  @override
  Widget build(BuildContext context) {
    final items = _items();
    if (items.isEmpty) {
      return Center(
        child: Text(
          context.l10n.chatNoMessages,
          style: Theme.of(context).textTheme.bodyMedium,
        ),
      );
    }
    final details = state.details;
    final showAuthors = details?.kind != ChatKind.direct;
    return NotificationListener<ScrollNotification>(
      onNotification: (n) {
        // The list is reversed: the top of the history is the end of the scroll.
        if (n.metrics.extentAfter < 400 && state.hasOlder) {
          context.read<ChatBloc>().add(const ChatOlderRequested());
        }
        return false;
      },
      child: ListView.builder(
        keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
        key: const Key('chat.messages'),
        reverse: true,
        padding: const EdgeInsets.symmetric(
          horizontal: SfaSpacing.m,
          vertical: SfaSpacing.s,
        ),
        itemCount: items.length + (state.loadingOlder ? 1 : 0),
        itemBuilder: (context, i) {
          if (i == items.length) {
            return const Padding(
              padding: EdgeInsets.all(SfaSpacing.m),
              child: Center(child: CircularProgressIndicator.adaptive()),
            );
          }
          final item = items[items.length - 1 - i];
          return switch (item) {
            _Day(:final day) => _DaySeparator(
              label: dayLabel(context, day, now),
            ),
            _Sent(:final message) => _sentBubble(context, message, showAuthors),
            _Waiting(:final message) => _MessageBubble(
              key: Key('message.${message.id}'),
              mine: true,
              author: null,
              text: message.text,
              replyTo: message.replyTo,
              media: message.attachments.isEmpty
                  ? null
                  : (color) => PendingAttachments(
                      uploads: message.attachments,
                      color: color,
                    ),
              time: clockTime(context, message.createdAt),
              status: message.failed ? OwnStatus.notSent : OwnStatus.sending,
              onRetry: message.failed
                  ? () => context.read<ChatBloc>().add(
                      ChatRetryRequested(message.id),
                    )
                  : null,
            ),
          };
        },
      ),
    );
  }

  Widget _sentBubble(
    BuildContext context,
    ChatMessage message,
    bool showAuthors,
  ) {
    final l10n = context.l10n;
    final mine = message.author.id == userId;
    final deleted = message.deletedAt != null;
    final own = mine ? state.statusOf(message, userId) : null;
    final group = state.details?.kind != ChatKind.direct;
    final bubble = _MessageBubble(
      key: Key('message.${message.id}'),
      mine: mine,
      author: mine || !showAuthors ? null : personName(l10n, message.author),
      text: deleted ? l10n.chatMessageDeleted : message.text,
      deleted: deleted,
      entity: deleted ? null : message.entity,
      cards: tools?.cards,
      media: deleted || message.attachments.isEmpty
          ? null
          : (color) => MessageAttachments(
              messenger: messenger,
              chatId: message.chatId,
              attachments: message.attachments,
              tools: tools,
              color: color,
            ),
      replyTo: deleted ? null : message.replyTo,
      time: clockTime(context, message.createdAt),
      status: own?.status,
      readBy: group && own != null && own.readOf > 1
          ? l10n.chatReadBy(own.readBy, own.readOf)
          : null,
      onLongPress: () => unawaited(onMenu(message, mine: mine)),
    );
    final reply = onReply;
    if (reply == null || deleted) return bubble;
    return SwipeToReply(
      key: Key('swipe.${message.id}'),
      onReply: () => reply(message),
      child: bubble,
    );
  }
}

class _DaySeparator extends StatelessWidget {
  const _DaySeparator({required this.label});

  final String label;

  @override
  Widget build(BuildContext context) {
    final c = SfaColors.of(context);
    return Center(
      child: Container(
        margin: const EdgeInsets.symmetric(vertical: SfaSpacing.s),
        padding: const EdgeInsets.symmetric(
          horizontal: SfaSpacing.m,
          vertical: SfaSpacing.xs,
        ),
        decoration: BoxDecoration(
          color: c.surfaceMuted,
          borderRadius: BorderRadius.circular(SfaRadius.pill),
        ),
        child: Text(label, style: Theme.of(context).textTheme.bodySmall),
      ),
    );
  }
}

/// A swipe of a message to the right quotes it in the input (RFC-4 «Мессенджер»).
class SwipeToReply extends StatefulWidget {
  const SwipeToReply({super.key, required this.onReply, required this.child});

  final VoidCallback onReply;
  final Widget child;

  /// How far the message goes before the reply happens.
  static const threshold = 64.0;

  @override
  State<SwipeToReply> createState() => _SwipeToReplyState();
}

class _SwipeToReplyState extends State<SwipeToReply> {
  double _dx = 0;
  bool _fired = false;

  @override
  Widget build(BuildContext context) {
    final c = SfaColors.of(context);
    final progress = (_dx / SwipeToReply.threshold).clamp(0.0, 1.0);
    return GestureDetector(
      behavior: HitTestBehavior.translucent,
      onHorizontalDragStart: (_) => _fired = false,
      onHorizontalDragUpdate: (d) {
        setState(
          () => _dx = (_dx + d.delta.dx).clamp(0, SwipeToReply.threshold * 1.4),
        );
        if (!_fired && _dx >= SwipeToReply.threshold) {
          _fired = true;
          unawaited(HapticFeedback.selectionClick());
        }
      },
      onHorizontalDragEnd: (_) {
        if (_fired) widget.onReply();
        setState(() => _dx = 0);
      },
      onHorizontalDragCancel: () => setState(() => _dx = 0),
      child: Stack(
        alignment: Alignment.centerLeft,
        children: [
          if (_dx > 0)
            Opacity(
              opacity: progress,
              child: Icon(Icons.reply, color: c.accent),
            ),
          Transform.translate(offset: Offset(_dx, 0), child: widget.child),
        ],
      ),
    );
  }
}

class _MessageBubble extends StatelessWidget {
  const _MessageBubble({
    super.key,
    required this.mine,
    required this.author,
    required this.text,
    required this.time,
    this.deleted = false,
    this.entity,
    this.cards,
    this.media,
    this.replyTo,
    this.status,
    this.readBy,
    this.onRetry,
    this.onLongPress,
  });

  final bool mine;
  final String? author;
  final String text;
  final bool deleted;
  final ChatEntity? entity;
  final ChatCards? cards;

  /// Photos and files, drawn in the bubble's text colour.
  final Widget Function(Color color)? media;
  final ChatReply? replyTo;
  final String time;

  /// Only for the user's own messages.
  final OwnStatus? status;

  /// «Read by N of M» of a group.
  final String? readBy;
  final VoidCallback? onRetry;
  final VoidCallback? onLongPress;

  @override
  Widget build(BuildContext context) {
    final c = SfaColors.of(context);
    final l10n = context.l10n;
    final theme = Theme.of(context).textTheme;
    final notSent = status == OwnStatus.notSent;
    final foreground = mine && !notSent ? c.onAccent : c.textPrimary;
    final secondary = mine && !notSent ? c.onAccent : c.textSecondary;
    const tail = Radius.circular(SfaSpacing.xs);
    const round = Radius.circular(SfaRadius.sheet);
    final bubble = Container(
      constraints: BoxConstraints(
        maxWidth: MediaQuery.sizeOf(context).width * 0.78,
      ),
      padding: const EdgeInsets.symmetric(
        horizontal: SfaSpacing.m,
        vertical: SfaSpacing.s,
      ),
      decoration: BoxDecoration(
        color: mine && !notSent ? c.accent : c.surface,
        // White cards without borders (ADR-0112); «Not sent» keeps its red edge.
        border: notSent
            ? Border.all(color: c.error, width: SfaSize.border)
            : null,
        borderRadius: BorderRadius.only(
          topLeft: round,
          topRight: round,
          bottomLeft: mine ? round : tail,
          bottomRight: mine ? tail : round,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          if (author != null)
            Text(
              author!,
              style: theme.titleMedium?.copyWith(
                color: c.pending,
                fontSize: SfaTypeScale.small,
              ),
            ),
          if (replyTo case final quote?)
            Padding(
              padding: const EdgeInsets.only(
                top: SfaSpacing.xs,
                bottom: SfaSpacing.xs,
              ),
              child: _Quote(
                author: personName(l10n, quote.author),
                text: _quoted(l10n, quote.text, quote.deleted),
                color: secondary,
              ),
            ),
          if (entity case final e?)
            Padding(
              padding: const EdgeInsets.only(bottom: SfaSpacing.xs),
              child: EntityCard(entity: e, cards: cards, color: secondary),
            ),
          if (media case final m?) m(foreground),
          if (text.isNotEmpty)
            Text(
              text,
              style: theme.bodyLarge?.copyWith(
                color: deleted ? secondary : foreground,
                fontStyle: deleted ? FontStyle.italic : null,
              ),
            ),
          const SizedBox(height: SfaSpacing.xs),
          Align(
            alignment: Alignment.centerRight,
            child: _Meta(
              time: time,
              status: status,
              readBy: readBy,
              color: secondary,
            ),
          ),
        ],
      ),
    );
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: SfaSpacing.xs),
      child: Column(
        crossAxisAlignment: mine
            ? CrossAxisAlignment.end
            : CrossAxisAlignment.start,
        children: [
          GestureDetector(onLongPress: onLongPress, child: bubble),
          if (notSent)
            Padding(
              padding: const EdgeInsets.only(top: SfaSpacing.xs),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(
                    Icons.error_outline,
                    color: c.error,
                    size: SfaSize.iconSmall,
                  ),
                  const SizedBox(width: SfaSpacing.xs),
                  Text(
                    l10n.chatNotSent,
                    style: theme.bodyMedium?.copyWith(color: c.error),
                  ),
                  if (onRetry != null) ...[
                    const SizedBox(width: SfaSpacing.s),
                    OutlinedButton(
                      key: const Key('message.retry'),
                      onPressed: onRetry,
                      child: Text(l10n.chatRetry),
                    ),
                  ],
                ],
              ),
            ),
        ],
      ),
    );
  }
}

/// The time and, for the user's messages, the status: the clock «Sending», one tick «Delivered»,
/// two ticks «Read» (RFC-4); a label goes with each icon for screen readers.
class _Meta extends StatelessWidget {
  const _Meta({
    required this.time,
    required this.status,
    required this.readBy,
    required this.color,
  });

  final String time;
  final OwnStatus? status;
  final String? readBy;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final style = Theme.of(context).textTheme.bodySmall?.copyWith(color: color);
    final (IconData? icon, String? label) = switch (status) {
      // «Sending» is written next to it.
      OwnStatus.sending => (Icons.schedule, null),
      OwnStatus.notSent => (null, null),
      OwnStatus.delivered => (Icons.done, l10n.chatDelivered),
      OwnStatus.read => (Icons.done_all, l10n.chatRead),
      null => (null, null),
    };
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        if (readBy != null) ...[
          Text(readBy!, key: const Key('message.readBy'), style: style),
          const SizedBox(width: SfaSpacing.s),
        ],
        if (status == OwnStatus.sending) ...[
          Text(l10n.chatSending, style: style),
          const SizedBox(width: SfaSpacing.xs),
        ],
        Text(time, style: style),
        if (icon != null) ...[
          const SizedBox(width: SfaSpacing.xs),
          Icon(
            icon,
            key: Key('message.status.${status!.name}'),
            size: SfaSize.iconSmall,
            color: color,
            semanticLabel: label,
          ),
        ],
      ],
    );
  }
}

class _Quote extends StatelessWidget {
  const _Quote({required this.author, required this.text, required this.color});

  final String author;
  final String text;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context).textTheme;
    return Container(
      padding: const EdgeInsets.only(left: SfaSpacing.s),
      decoration: BoxDecoration(
        border: Border(
          left: BorderSide(color: color, width: SfaSize.border + 1),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            author,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: theme.bodyMedium?.copyWith(
              color: color,
              fontWeight: FontWeight.w600,
            ),
          ),
          Text(
            text,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: theme.bodyMedium?.copyWith(color: color),
          ),
        ],
      ),
    );
  }
}
