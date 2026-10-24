import 'package:flutter/material.dart';

import '../../api/generated/export.dart';
import '../../l10n/language.dart';
import '../../ui/tokens/tokens.dart';
import 'chat_labels.dart';

/// The round picture of a chat: an icon for «Announcements», a team and a group, initials for a
/// person.
class ChatAvatar extends StatelessWidget {
  const ChatAvatar({
    super.key,
    required this.kind,
    required this.name,
    this.size = SfaSize.minTouchTarget,
  });

  final ChatKind kind;
  final String name;
  final double size;

  @override
  Widget build(BuildContext context) {
    final c = SfaColors.of(context);
    final announcements = kind == ChatKind.announcements;
    final icon = switch (kind) {
      ChatKind.announcements => Icons.campaign_outlined,
      ChatKind.team || ChatKind.group => Icons.groups_outlined,
      _ => null,
    };
    return ExcludeSemantics(
      child: Container(
        width: size,
        height: size,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          color: announcements ? c.accent : c.background,
          border: announcements ? null : Border.all(color: c.border),
        ),
        child: icon != null
            ? Icon(
                icon,
                size: SfaSize.icon,
                color: announcements ? c.onAccent : c.accent,
              )
            : Text(
                initials(name),
                style: Theme.of(context).textTheme.titleMedium
                    ?.copyWith(color: c.accent),
              ),
      ),
    );
  }
}

/// «No connection» under the header of the chats (RFC-4 «Мессенджер»): a warning, never red.
class ChatOfflineBanner extends StatelessWidget {
  const ChatOfflineBanner({super.key, this.details = true});

  /// With the explanation that messages go by themselves (in a chat).
  final bool details;

  @override
  Widget build(BuildContext context) {
    final c = SfaColors.of(context);
    final l10n = context.l10n;
    final text = Theme.of(context).textTheme;
    return Semantics(
      liveRegion: true,
      child: Container(
        key: const Key('chat.offline'),
        color: c.surface,
        padding: const EdgeInsets.symmetric(
          horizontal: SfaSpacing.l,
          vertical: SfaSpacing.m,
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(Icons.wifi_off, color: c.warning, size: SfaSize.icon),
            const SizedBox(width: SfaSpacing.s),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    l10n.chatOffline,
                    style: text.titleMedium?.copyWith(color: c.warning),
                  ),
                  if (details)
                    Text(
                      l10n.chatOfflineBody,
                      style: text.bodyMedium?.copyWith(color: c.warning),
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
