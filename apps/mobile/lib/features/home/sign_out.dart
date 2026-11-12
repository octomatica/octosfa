import 'dart:async';

import 'package:flutter/material.dart';

import '../../l10n/language.dart';
import '../../sync/sync_status.dart';
import '../../ui/icons/sfa_icons.dart';

/// How «Language» names each choice: «System» in the current language, the languages in themselves.
String languageName(AppLanguage language, AppLocalizations l10n) =>
    switch (language) {
      AppLanguage.system => l10n.languageSystem,
      AppLanguage.english => l10n.languageEnglish,
      AppLanguage.russian => l10n.languageRussian,
    };

/// «System», «English», «Русский»; the app switches as soon as one is tapped (scenario R-6).
Future<void> chooseLanguage(
  BuildContext context,
  LanguageController language,
) async {
  final l10n = context.l10n;
  final chosen = await showDialog<AppLanguage>(
    context: context,
    builder: (context) => SimpleDialog(
      key: const Key('language.dialog'),
      title: Text(l10n.accountLanguage),
      children: [
        for (final option in AppLanguage.values)
          ListTile(
            key: Key('language.${option.name}'),
            title: Text(languageName(option, l10n)),
            trailing: option == language.value
                ? const Icon(SfaIcons.check)
                : null,
            onTap: () => Navigator.of(context).pop(option),
          ),
      ],
    ),
  );
  if (chosen != null) language.choose(chosen);
}

/// What the user chose in the sign-out dialog.
enum SignOutChoice { cancel, syncNow, signOut }

/// Why sign-out needs a warning, or null when everything is sent (ADR-0060): unsent visits, photos
/// and queued orders stay on the phone until this user signs in again; an unfinished visit and
/// order drafts are deleted if another person signs in (ADR-0021 p. 8, RFC-7 «Выход пользователя»,
/// ADR-0139 p. 7).
String? signOutWarning(SyncStatus status, AppLocalizations l10n) {
  final visits = status.pendingVisits;
  final photos = status.pendingPhotos;
  final orders = status.pendingOrders;
  final parts = [
    if (visits > 0) l10n.countVisits(visits),
    if (orders > 0) l10n.countOrders(orders),
    if (photos > 0) l10n.countPhotos(photos),
  ];
  final items = switch (parts) {
    [] => null,
    [final one] => one,
    [...final head, final last] => l10n.listAnd(head.join(', '), last),
  };
  final lines = [
    if (items != null) l10n.signOutUnsent(items, visits + photos + orders),
    if (status.visitInProgress) l10n.signOutUnfinished,
    if (status.orderDrafts > 0) l10n.signOutDrafts(status.orderDrafts),
  ];
  return lines.isEmpty ? null : lines.join('\n\n');
}

/// Asks before signing out; with something unsent, warns and offers «Sync now» (ADR-0060).
Future<SignOutChoice> askSignOut(
  BuildContext context, {
  required SyncStatus status,
  required bool canSync,
}) async {
  final l10n = context.l10n;
  final warning = signOutWarning(status, l10n);
  final unsent =
      status.pendingVisits + status.pendingPhotos + status.pendingOrders > 0;
  return await showAdaptiveDialog<SignOutChoice>(
        context: context,
        builder: (context) {
          void pop(SignOutChoice choice) => Navigator.of(context).pop(choice);
          return AlertDialog.adaptive(
            key: const Key('signOut.dialog'),
            title: Text(
              warning == null ? l10n.signOutTitle : l10n.signOutUnsentTitle,
            ),
            content: Text(warning ?? l10n.signOutNeedsInternet),
            actions: [
              TextButton(
                key: const Key('signOut.cancel'),
                onPressed: () => pop(SignOutChoice.cancel),
                child: Text(l10n.cancel),
              ),
              if (unsent && canSync)
                TextButton(
                  key: const Key('signOut.sync'),
                  onPressed: () => pop(SignOutChoice.syncNow),
                  child: Text(l10n.syncNow),
                ),
              TextButton(
                key: const Key('signOut.confirm'),
                onPressed: () => pop(SignOutChoice.signOut),
                child: Text(
                  warning == null ? l10n.signOut : l10n.signOutAnyway,
                ),
              ),
            ],
          );
        },
      ) ??
      SignOutChoice.cancel;
}
