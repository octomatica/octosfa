import 'dart:async';

import 'package:flutter/material.dart';

import '../../data/db/database.dart';
import '../../l10n/language.dart';
import '../../sync/sync_status.dart';

/// The account menu of the main screen (ADR-0060): who is signed in, «Language» (ADR-0094 p. 2) and
/// «Sign out».
class AccountMenu extends StatelessWidget {
  const AccountMenu({super.key, required this.user, required this.onSignOut});

  final UserRow user;
  final VoidCallback onSignOut;

  static const _signOut = 'sign-out';
  static const _language = 'language';

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final language = LanguageScope.maybeOf(context);
    return PopupMenuButton<String>(
      key: const Key('account.menu'),
      tooltip: l10n.accountMenu,
      onSelected: (value) {
        if (value == _signOut) onSignOut();
        if (value == _language && language != null) {
          unawaited(chooseLanguage(context, language));
        }
      },
      itemBuilder: (context) => [
        PopupMenuItem<String>(
          enabled: false,
          child: ListTile(
            key: const Key('account.user'),
            contentPadding: EdgeInsets.zero,
            title: Text(user.name),
            subtitle: Text(user.email),
          ),
        ),
        const PopupMenuDivider(),
        if (language != null)
          PopupMenuItem<String>(
            key: const Key('account.language'),
            value: _language,
            child: ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.language),
              title: Text(l10n.accountLanguage),
              subtitle: Text(languageName(language.value, l10n)),
            ),
          ),
        PopupMenuItem<String>(
          key: const Key('account.signOut'),
          value: _signOut,
          child: ListTile(
            contentPadding: EdgeInsets.zero,
            leading: const Icon(Icons.logout),
            title: Text(l10n.signOut),
          ),
        ),
      ],
    );
  }
}

/// How the menu names each choice: «System» in the current language, the languages in themselves.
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
            trailing: option == language.value ? const Icon(Icons.check) : null,
            onTap: () => Navigator.of(context).pop(option),
          ),
      ],
    ),
  );
  if (chosen != null) language.choose(chosen);
}

/// What the user chose in the sign-out dialog.
enum SignOutChoice { cancel, syncNow, signOut }

/// Why sign-out needs a warning, or null when everything is sent (ADR-0060): unsent visits and
/// photos stay on the phone until this user signs in again; an unfinished visit is deleted if
/// another person signs in (ADR-0021 p. 8).
String? signOutWarning(SyncStatus status, AppLocalizations l10n) {
  final visits = status.pendingVisits;
  final photos = status.pendingPhotos;
  final items = switch ((visits > 0, photos > 0)) {
    (true, true) => l10n.listAnd(
      l10n.countVisits(visits),
      l10n.countPhotos(photos),
    ),
    (true, false) => l10n.countVisits(visits),
    (false, true) => l10n.countPhotos(photos),
    (false, false) => null,
  };
  final lines = [
    if (items != null) l10n.signOutUnsent(items, visits + photos),
    if (status.visitInProgress) l10n.signOutUnfinished,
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
  final unsent = status.pendingVisits + status.pendingPhotos > 0;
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
