import 'dart:async';

import 'package:flutter/material.dart';

import '../../api/generated/export.dart';
import '../../chat/messenger.dart';
import '../../l10n/language.dart';
import '../../ui/tokens/tokens.dart';
import '../../ui/widgets/keyboard_scope.dart';
import '../../ui/widgets/test_id.dart';
import 'chat_labels.dart';
import 'chat_screen.dart';
import 'chat_tools.dart';
import 'chat_widgets.dart';
import 'new_chat_screen.dart';

/// The «Chats» tab (RFC-4 «Мессенджер»): «Announcements» pinned first, then the chats by the last
/// message, with the counter of unread; search by name; «New chat» with the people the user may
/// write to. Read from the server: without network the last list read stays, or a calm message.
class ChatsTab extends StatefulWidget {
  const ChatsTab({
    super.key,
    required this.messenger,
    this.tools,
    DateTime Function()? clock,
  }) : clock = clock ?? DateTime.now;

  final Messenger messenger;

  /// Attachments and cards in the chats (ADR-0114).
  final ChatTools? tools;
  final DateTime Function() clock;

  @override
  State<ChatsTab> createState() => _ChatsTabState();
}

class _ChatsTabState extends State<ChatsTab> {
  late final Stream<ChatList> _chats = widget.messenger.watchChats();
  late final Stream<bool> _offline = widget.messenger.watchOffline();
  final _search = TextEditingController();
  String _query = '';

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  Future<void> _open(String chatId) async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => ChatScreen(
          messenger: widget.messenger,
          chatId: chatId,
          tools: widget.tools,
        ),
      ),
    );
    unawaited(widget.messenger.refreshChats());
  }

  Future<void> _newChat() async {
    final chatId = await Navigator.of(context).push(
      MaterialPageRoute<String>(
        builder: (_) => NewChatScreen(messenger: widget.messenger),
      ),
    );
    if (chatId != null && mounted) await _open(chatId);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        StreamBuilder<bool>(
          stream: _offline,
          initialData: widget.messenger.offline,
          builder: (context, snapshot) => snapshot.data == true
              ? const ChatOfflineBanner(details: false)
              : const SizedBox.shrink(),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(
            SfaSpacing.l,
            SfaSpacing.m,
            SfaSpacing.s,
            SfaSpacing.s,
          ),
          child: Row(
            children: [
              Expanded(
                child: TextField(
                  key: const Key('chats.search'),
                  onTapOutside: dismissKeyboardOnTapOutside,
                  controller: _search,
                  textInputAction: TextInputAction.search,
                  decoration: InputDecoration(
                    hintText: l10n.chatsSearch,
                    prefixIcon: const Icon(SfaIcons.search),
                  ),
                  onChanged: (v) => setState(() => _query = v.trim()),
                ),
              ),
              TestId(
                'chats.new',
                child: IconButton(
                  key: const Key('chats.new'),
                  tooltip: l10n.chatsNew,
                  icon: const Icon(SfaIcons.newChat),
                  onPressed: _newChat,
                ),
              ),
            ],
          ),
        ),
        Expanded(
          child: StreamBuilder<ChatList>(
            stream: _chats,
            initialData: widget.messenger.chats,
            builder: (context, snapshot) => RefreshIndicator(
              onRefresh: widget.messenger.refreshChats,
              child: _list(context, snapshot),
            ),
          ),
        ),
      ],
    );
  }

  Widget _list(BuildContext context, AsyncSnapshot<ChatList> snapshot) {
    final l10n = context.l10n;
    // An error after a list keeps it on screen (a snapshot with an error has no data).
    final list = snapshot.data ?? widget.messenger.chats;
    if (list == null) {
      final failure = snapshot.error == null
          ? null
          : chatFailureOf(snapshot.error!);
      if (failure == null && !widget.messenger.offline) {
        return const Center(child: CircularProgressIndicator.adaptive());
      }
      return _message(switch (failure) {
        ChatFailure.disabled => l10n.chatsDisabled,
        ChatFailure.other ||
        ChatFailure.conflict ||
        ChatFailure.unavailable ||
        ChatFailure.notFound => l10n.chatsError,
        _ => l10n.chatsOffline,
      });
    }
    final userId = widget.messenger.userId;
    final query = _query.toLowerCase();
    final chats = sortedChats(list.chats)
        .where((c) => titleOf(l10n, c).toLowerCase().contains(query))
        .toList();
    if (chats.isEmpty) {
      return _message(query.isEmpty ? l10n.chatsEmpty : l10n.chatsNothingFound);
    }
    final now = widget.clock();
    return ListView.separated(
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      key: const Key('chats.list'),
      physics: const AlwaysScrollableScrollPhysics(),
      itemCount: chats.length,
      separatorBuilder: (_, _) => const Divider(height: 1),
      itemBuilder: (context, i) {
        final chat = chats[i];
        return _ChatRow(
          chat: chat,
          title: titleOf(l10n, chat),
          preview: previewOf(l10n, chat, userId),
          time: switch (chat.lastMessage) {
            final m? => shortTime(context, m.createdAt, now),
            null => '',
          },
          onTap: () => unawaited(_open(chat.id)),
        );
      },
    );
  }

  /// A message in place of the list, scrollable for pull to refresh.
  Widget _message(String text) => ListView(
    physics: const AlwaysScrollableScrollPhysics(),
    padding: const EdgeInsets.all(SfaSpacing.xl),
    children: [
      Text(
        text,
        key: const Key('chats.message'),
        textAlign: TextAlign.center,
        style: Theme.of(context).textTheme.bodyLarge,
      ),
    ],
  );
}

/// «Announcements» first, then by the last message, the newest first (a chat without messages by
/// when it was made).
List<Chat> sortedChats(List<Chat> chats) {
  DateTime at(Chat c) => c.lastMessage?.createdAt ?? c.createdAt;
  return [...chats]..sort((a, b) {
    final pinned =
        (b.kind == ChatKind.announcements ? 1 : 0) -
        (a.kind == ChatKind.announcements ? 1 : 0);
    if (pinned != 0) return pinned;
    return at(b).compareTo(at(a));
  });
}

class _ChatRow extends StatelessWidget {
  const _ChatRow({
    required this.chat,
    required this.title,
    required this.preview,
    required this.time,
    required this.onTap,
  });

  final Chat chat;
  final String title;
  final String preview;
  final String time;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = SfaColors.of(context);
    final text = Theme.of(context).textTheme;
    final unread = chat.unreadCount;
    return TestId(
      'chat.${chat.kind.json}',
      child: InkWell(
        key: Key('chat.${chat.id}'),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: SfaSpacing.l,
            vertical: SfaSpacing.m,
          ),
          child: Row(
            children: [
              ChatAvatar(kind: chat.kind, name: title),
              const SizedBox(width: SfaSpacing.m),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            title,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: text.titleMedium,
                          ),
                        ),
                        const SizedBox(width: SfaSpacing.s),
                        Text(time, style: text.bodyMedium),
                      ],
                    ),
                    const SizedBox(height: SfaSpacing.xs),
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            preview,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: text.bodyMedium,
                          ),
                        ),
                        if (unread > 0) ...[
                          const SizedBox(width: SfaSpacing.s),
                          Badge(
                            key: Key('chat.${chat.id}.unread'),
                            backgroundColor: c.accent,
                            textColor: c.onAccent,
                            label: Text('$unread'),
                          ),
                        ],
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
