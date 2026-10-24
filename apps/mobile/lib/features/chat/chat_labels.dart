import 'package:flutter/material.dart';

import '../../api/generated/export.dart';
import '../../l10n/language.dart';

/// The name of a chat in the list and on top of the chat: the server names only groups
/// (ADR-0102), the app names the rest.
String chatTitle(
  AppLocalizations l10n, {
  required ChatKind kind,
  required String? title,
  required ChatPerson? peer,
  required ChatPerson? supervisor,
}) => switch (kind) {
  ChatKind.announcements => l10n.chatAnnouncements,
  ChatKind.team => switch (supervisor) {
    final s? => l10n.chatTeamOf(personName(l10n, s)),
    null => l10n.chatTeam,
  },
  ChatKind.direct =>
    peer == null ? l10n.chatFormerMember : personName(l10n, peer),
  _ => title ?? l10n.chatGroup,
};

String titleOf(AppLocalizations l10n, Chat chat) => chatTitle(
  l10n,
  kind: chat.kind,
  title: chat.title,
  peer: chat.peer,
  supervisor: chat.supervisor,
);

String detailsTitle(AppLocalizations l10n, ChatDetails chat) => chatTitle(
  l10n,
  kind: chat.kind,
  title: chat.title,
  peer: chat.peer,
  supervisor: chat.supervisor,
);

/// A person's name; null — no longer in the project.
String personName(AppLocalizations l10n, ChatPerson person) =>
    person.name ?? l10n.chatFormerMember;

String roleName(AppLocalizations l10n, ChatRole role) => switch (role) {
  ChatRole.projectAdmin => l10n.chatRoleProjectAdmin,
  ChatRole.supervisor => l10n.chatRoleSupervisor,
  _ => l10n.chatRoleFieldWorker,
};

String entityName(AppLocalizations l10n, ChatEntityKind kind) => switch (kind) {
  ChatEntityKind.outlet => l10n.chatEntityOutlet,
  ChatEntityKind.visit => l10n.chatEntityVisit,
  _ => l10n.chatEntityTask,
};

/// A message without text in the list: «Photo», «3 photos» or the name of the file.
String attachmentsLabel(AppLocalizations l10n, List<ChatAttachment> all) {
  final photos = all.where((a) => a.kind == ChatAttachmentKind.photo).length;
  final file = all.where((a) => a.kind != ChatAttachmentKind.photo).firstOrNull;
  if (file != null && photos == 0) return file.fileName;
  if (photos == 1 && file == null) return l10n.chatPhoto;
  if (file == null) return l10n.chatPhotos(photos);
  return l10n.chatAttachment;
}

/// The start of the last message of a chat in the list: «You: …» for the user's own, «Name: …»
/// in a group, a card or «Message deleted» without text.
String previewOf(AppLocalizations l10n, Chat chat, String userId) {
  final last = chat.lastMessage;
  if (last == null) return l10n.chatNoMessages;
  final String text;
  if (last.deletedAt != null) {
    text = l10n.chatMessageDeleted;
  } else if (last.text.trim().isNotEmpty) {
    text = last.text.replaceAll(RegExp(r'\s+'), ' ').trim();
  } else if (last.attachments.isNotEmpty) {
    text = attachmentsLabel(l10n, last.attachments);
  } else if (last.entity case final entity?) {
    text = entityName(l10n, entity.kind);
  } else {
    text = l10n.chatNoMessages;
  }
  if (last.author.id == userId) return l10n.chatPreview(l10n.chatYou, text);
  if (chat.kind == ChatKind.direct) return text;
  return l10n.chatPreview(personName(l10n, last.author), text);
}

/// The time of a message: today — the hour, yesterday — «Yesterday», earlier — the date.
String shortTime(BuildContext context, DateTime at, DateTime now) {
  final local = at.toLocal();
  final today = DateUtils.dateOnly(now);
  final day = DateUtils.dateOnly(local);
  final m = MaterialLocalizations.of(context);
  if (day == today) {
    return m.formatTimeOfDay(
      TimeOfDay.fromDateTime(local),
      alwaysUse24HourFormat: MediaQuery.alwaysUse24HourFormatOf(context),
    );
  }
  if (day == today.subtract(const Duration(days: 1))) {
    return context.l10n.chatYesterday;
  }
  return m.formatShortMonthDay(local);
}

/// The hour of a message in the chat.
String clockTime(BuildContext context, DateTime at) =>
    MaterialLocalizations.of(context).formatTimeOfDay(
      TimeOfDay.fromDateTime(at.toLocal()),
      alwaysUse24HourFormat: MediaQuery.alwaysUse24HourFormatOf(context),
    );

/// The day separator in the chat: «Today», «Yesterday» or the date.
String dayLabel(BuildContext context, DateTime day, DateTime now) {
  final today = DateUtils.dateOnly(now);
  if (day == today) return context.l10n.chatToday;
  if (day == today.subtract(const Duration(days: 1))) {
    return context.l10n.chatYesterday;
  }
  return MaterialLocalizations.of(context).formatMediumDate(day);
}

/// Initials for the avatar of a person.
String initials(String name) {
  final words = name
      .split(RegExp(r'\s+'))
      .where((w) => w.isNotEmpty)
      .take(2)
      .toList();
  return words.map((w) => w.characters.first.toUpperCase()).join();
}
