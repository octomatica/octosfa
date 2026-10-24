import 'dart:async';

import 'package:flutter/material.dart';

import '../../app/field_work.dart';
import '../../l10n/language.dart';
import '../../push/push_settings.dart';
import '../../ui/tokens/tokens.dart';

/// «Notifications» of the settings (push.md В3, RFC-4 «Уведомления», ADR-0119): «Tasks» and, while
/// the project has the messenger on, «Chat messages»; «Announcements» cannot be switched off. When
/// the OS does not allow notifications, a row says so with «Open settings». The OS state is read
/// again when the app comes back from the phone's settings.
class NotificationsSection extends StatefulWidget {
  const NotificationsSection({
    super.key,
    required this.settings,
    required this.userId,
    required this.messenger,
  });

  final NotificationSettings settings;
  final String userId;

  /// Whether the project has the messenger on.
  final Stream<bool> messenger;

  @override
  State<NotificationsSection> createState() => _NotificationsSectionState();
}

class _NotificationsSectionState extends State<NotificationsSection>
    with WidgetsBindingObserver {
  late final Stream<PushPrefs> _prefs = widget.settings.store.watch(
    widget.userId,
  );
  late final Stream<bool> _messenger = widget.messenger;

  /// Null until the OS answered: no warning flashes on opening.
  bool? _osEnabled;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    unawaited(widget.settings.store.refresh(widget.userId));
    unawaited(_checkOs());
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) unawaited(_checkOs());
  }

  Future<void> _checkOs() async {
    final enabled = await _ask(widget.settings.osEnabled);
    if (mounted) setState(() => _osEnabled = enabled);
  }

  /// Asks the OS where it still can; refused for good — the phone's settings.
  Future<void> _turnOn() async {
    final enabled = await _ask(widget.settings.requestOs);
    if (!enabled) await widget.settings.openOsSettings();
    await _checkOs();
  }

  /// A failing plugin counts as «not allowed»: the row still offers the phone's settings.
  static Future<bool> _ask(Future<bool> Function() call) async {
    try {
      return await call();
    } on Object {
      return false;
    }
  }

  void _change({bool? tasks, bool? chatMessages}) => unawaited(
    widget.settings.store.change(
      widget.userId,
      tasks: tasks,
      chatMessages: chatMessages,
    ),
  );

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final theme = Theme.of(context);
    return StreamBuilder<PushPrefs>(
      stream: _prefs,
      builder: (context, prefs) => StreamBuilder<bool>(
        stream: _messenger,
        builder: (context, messenger) {
          final p = prefs.data ?? const PushPrefs();
          final chats = messenger.data ?? false;
          return Column(
            key: const Key('settings.notifications'),
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(
                  SfaSpacing.l,
                  SfaSpacing.m,
                  SfaSpacing.l,
                  SfaSpacing.xs,
                ),
                child: Text(
                  l10n.notificationsTitle,
                  style: theme.textTheme.titleSmall?.copyWith(
                    color: theme.colorScheme.primary,
                  ),
                ),
              ),
              if (_osEnabled == false)
                ListTile(
                  key: const Key('notifications.osOff'),
                  leading: Icon(
                    Icons.notifications_off_outlined,
                    color: theme.colorScheme.error,
                  ),
                  title: Text(l10n.notificationsOsOff),
                  subtitle: Text(l10n.notificationsOsOffHint),
                  trailing: TextButton(
                    key: const Key('notifications.openSettings'),
                    onPressed: () => unawaited(_turnOn()),
                    child: Text(l10n.notificationsOpenSettings),
                  ),
                ),
              SwitchListTile(
                key: const Key('notifications.tasks'),
                secondary: const Icon(Icons.assignment_outlined),
                title: Text(l10n.notificationsTasks),
                subtitle: Text(l10n.notificationsTasksHint),
                value: p.tasks,
                onChanged: (v) => _change(tasks: v),
              ),
              if (chats) ...[
                SwitchListTile(
                  key: const Key('notifications.chatMessages'),
                  secondary: const Icon(Icons.chat_bubble_outline),
                  title: Text(l10n.notificationsChatMessages),
                  subtitle: Text(l10n.notificationsChatMessagesHint),
                  value: p.chatMessages,
                  onChanged: (v) => _change(chatMessages: v),
                ),
                ListTile(
                  key: const Key('notifications.announcements'),
                  leading: const Icon(Icons.campaign_outlined),
                  title: Text(l10n.notificationsAnnouncements),
                  subtitle: Text(l10n.notificationsAnnouncementsHint),
                ),
              ],
            ],
          );
        },
      ),
    );
  }
}
