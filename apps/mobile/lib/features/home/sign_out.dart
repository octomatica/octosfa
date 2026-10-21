import 'package:flutter/material.dart';

import '../../data/db/database.dart';
import '../../sync/sync_status.dart';

/// The account menu of the main screen (ADR-0060): who is signed in and «Sign out».
class AccountMenu extends StatelessWidget {
  const AccountMenu({super.key, required this.user, required this.onSignOut});

  final UserRow user;
  final VoidCallback onSignOut;

  static const _signOut = 'sign-out';

  @override
  Widget build(BuildContext context) {
    return PopupMenuButton<String>(
      key: const Key('account.menu'),
      tooltip: 'Account',
      onSelected: (value) {
        if (value == _signOut) onSignOut();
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
        const PopupMenuItem<String>(
          key: Key('account.signOut'),
          value: _signOut,
          child: ListTile(
            contentPadding: EdgeInsets.zero,
            leading: Icon(Icons.logout),
            title: Text('Sign out'),
          ),
        ),
      ],
    );
  }
}

/// What the user chose in the sign-out dialog.
enum SignOutChoice { cancel, syncNow, signOut }

/// Why sign-out needs a warning, or null when everything is sent (ADR-0060): unsent visits and
/// photos stay on the phone until this user signs in again; an unfinished visit is deleted if
/// another person signs in (ADR-0021 p. 8).
String? signOutWarning(SyncStatus status) {
  final visits = status.pendingVisits;
  final photos = status.pendingPhotos;
  final parts = [
    if (visits > 0) '$visits visit${visits == 1 ? '' : 's'}',
    if (photos > 0) '$photos photo${photos == 1 ? '' : 's'}',
  ];
  final lines = [
    if (parts.isNotEmpty)
      '${parts.join(' and ')} ${visits + photos == 1 ? 'is' : 'are'} not '
          'sent yet. They stay on this phone and will be sent after you sign '
          'in again with this account.',
    if (status.visitInProgress)
      'You have an unfinished visit. If another person signs in on this '
          'phone, it will be deleted.',
  ];
  return lines.isEmpty ? null : lines.join('\n\n');
}

/// Asks before signing out; with something unsent, warns and offers «Sync now» (ADR-0060).
Future<SignOutChoice> askSignOut(
  BuildContext context, {
  required SyncStatus status,
  required bool canSync,
}) async {
  final warning = signOutWarning(status);
  final unsent = status.pendingVisits + status.pendingPhotos > 0;
  return await showAdaptiveDialog<SignOutChoice>(
        context: context,
        builder: (context) {
          void pop(SignOutChoice choice) => Navigator.of(context).pop(choice);
          return AlertDialog.adaptive(
            key: const Key('signOut.dialog'),
            title: Text(
              warning == null ? 'Sign out?' : 'Not everything is sent',
            ),
            content: Text(
              warning ?? 'You will need the internet to sign in again.',
            ),
            actions: [
              TextButton(
                key: const Key('signOut.cancel'),
                onPressed: () => pop(SignOutChoice.cancel),
                child: const Text('Cancel'),
              ),
              if (unsent && canSync)
                TextButton(
                  key: const Key('signOut.sync'),
                  onPressed: () => pop(SignOutChoice.syncNow),
                  child: const Text('Sync now'),
                ),
              TextButton(
                key: const Key('signOut.confirm'),
                onPressed: () => pop(SignOutChoice.signOut),
                child: Text(warning == null ? 'Sign out' : 'Sign out anyway'),
              ),
            ],
          );
        },
      ) ??
      SignOutChoice.cancel;
}
