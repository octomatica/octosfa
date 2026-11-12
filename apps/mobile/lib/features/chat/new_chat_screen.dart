import 'package:flutter/material.dart';

import '../../api/generated/export.dart';
import '../../chat/messenger.dart';
import '../../l10n/language.dart';
import '../../ui/tokens/tokens.dart';
import '../../ui/widgets/keyboard_scope.dart';
import 'chat_labels.dart';
import 'chat_widgets.dart';

/// «New chat»: the people the user may write to (ADR-0100 p. 4), by name with search. Choosing
/// one opens the direct chat with them; the screen pops with its id.
class NewChatScreen extends StatefulWidget {
  const NewChatScreen({super.key, required this.messenger});

  final Messenger messenger;

  @override
  State<NewChatScreen> createState() => _NewChatScreenState();
}

class _NewChatScreenState extends State<NewChatScreen> {
  late Future<List<ChatContact>> _contacts = widget.messenger.contacts();
  String _query = '';
  bool _opening = false;

  Future<void> _open(ChatContact contact) async {
    setState(() => _opening = true);
    try {
      final chat = await widget.messenger.openDirect(contact.id);
      if (mounted) Navigator.of(context).pop(chat.id);
    } on ChatException catch (e) {
      if (!mounted) return;
      setState(() => _opening = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            e.failure == ChatFailure.offline
                ? context.l10n.chatLoadOffline
                : context.l10n.chatLoadError,
          ),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return Scaffold(
      appBar: AppBar(title: Text(l10n.chatsNew)),
      body: SafeArea(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.all(SfaSpacing.l),
              child: TextField(
                key: const Key('contacts.search'),
                onTapOutside: dismissKeyboardOnTapOutside,
                decoration: InputDecoration(
                  hintText: l10n.chatsSearch,
                  prefixIcon: const Icon(SfaIcons.search),
                ),
                onChanged: (v) => setState(() => _query = v.trim()),
              ),
            ),
            if (_opening) const LinearProgressIndicator(),
            Expanded(
              child: FutureBuilder<List<ChatContact>>(
                future: _contacts,
                builder: (context, snapshot) {
                  if (snapshot.hasError) {
                    final offline =
                        chatFailureOf(snapshot.error!) == ChatFailure.offline;
                    return _message(
                      offline ? l10n.chatLoadOffline : l10n.chatLoadError,
                      retry: true,
                    );
                  }
                  final contacts = snapshot.data;
                  if (contacts == null) {
                    return const Center(
                      child: CircularProgressIndicator.adaptive(),
                    );
                  }
                  final query = _query.toLowerCase();
                  final shown = contacts
                      .where((c) => c.name.toLowerCase().contains(query))
                      .toList();
                  if (shown.isEmpty) return _message(l10n.chatContactsEmpty);
                  return ContactList(
                    contacts: shown,
                    onTap: _opening ? null : _open,
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _message(String text, {bool retry = false}) => Padding(
    padding: const EdgeInsets.all(SfaSpacing.xl),
    child: Column(
      children: [
        Text(
          text,
          key: const Key('contacts.message'),
          textAlign: TextAlign.center,
          style: Theme.of(context).textTheme.bodyLarge,
        ),
        if (retry)
          TextButton(
            onPressed: () =>
                setState(() => _contacts = widget.messenger.contacts()),
            child: Text(context.l10n.tryAgain),
          ),
      ],
    ),
  );
}

/// People with their role; [onTap] null — not tappable now.
class ContactList extends StatelessWidget {
  const ContactList({super.key, required this.contacts, required this.onTap});

  final List<ChatContact> contacts;
  final void Function(ChatContact contact)? onTap;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return ListView.builder(
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      shrinkWrap: true,
      itemCount: contacts.length,
      itemBuilder: (context, i) {
        final contact = contacts[i];
        return ListTile(
          key: Key('contact.${contact.id}'),
          leading: ChatAvatar(kind: ChatKind.direct, name: contact.name),
          title: Text(contact.name),
          subtitle: Text(roleName(l10n, contact.role)),
          enabled: onTap != null,
          onTap: onTap == null ? null : () => onTap!(contact),
        );
      },
    );
  }
}
