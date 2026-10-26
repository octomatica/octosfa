import 'dart:async';

import 'package:flutter/material.dart';

import '../../app/field_work.dart';
import '../../auth/session.dart';
import '../../l10n/language.dart';
import '../../ui/tokens/tokens.dart';
import '../home/sign_out.dart';
import 'location_screen.dart';
import 'notifications_section.dart';
import 'tech_info_screen.dart';

/// «Settings» from the gear of the main screen (RFC-4 «Карта экранов»): who is signed in and in
/// which project, «Language» (ADR-0094 p. 2), «Notifications» (ADR-0119), «Location» while the
/// project has the location log on (ADR-0124 p. 14), the app version,
/// «Technical information» for support and «Sign out» (ADR-0060).
class SettingsScreen extends StatelessWidget {
  const SettingsScreen({
    super.key,
    required this.session,
    required this.work,
    required this.onSignOut,
    this.sync,
  });

  final Session session;
  final FieldWork work;

  /// Asks and signs out as the main screen does (warning about unsent visits included).
  final VoidCallback onSignOut;

  /// The sync state for «Technical information»; null in widget tests of others.
  final SyncControls? sync;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final language = LanguageScope.maybeOf(context);
    final about = work.about;
    final notifications = work.notifications;
    final scheme = Theme.of(context).colorScheme;
    return Scaffold(
      appBar: AppBar(title: Text(l10n.settingsTitle)),
      body: SafeArea(
        child: ListView(
          key: const Key('settings.list'),
          padding: const EdgeInsets.symmetric(vertical: SfaSpacing.s),
          children: [
            ListTile(
              key: const Key('account.user'),
              leading: CircleAvatar(child: Text(_initials(session.user.name))),
              title: Text(session.user.name),
              subtitle: Text('${session.user.email}\n${session.project.name}'),
              isThreeLine: true,
            ),
            const Divider(),
            if (language != null)
              ListTile(
                key: const Key('account.language'),
                leading: const Icon(Icons.language),
                title: Text(l10n.accountLanguage),
                subtitle: Text(languageName(language.value, l10n)),
                onTap: () => unawaited(chooseLanguage(context, language)),
              ),
            if (notifications != null) ...[
              const Divider(),
              NotificationsSection(
                settings: notifications,
                userId: session.user.id,
              ),
              const Divider(),
            ],
            LocationSettingsRow(work: work, userId: session.user.id),
            if (about != null) ...[
              FutureBuilder(
                future: about.device.read(),
                builder: (context, snapshot) => ListTile(
                  key: const Key('settings.version'),
                  leading: const Icon(Icons.info_outline),
                  title: Text(l10n.settingsVersion),
                  subtitle: Text(switch (snapshot.data?.appVersion) {
                    final v? => versionLabel(v, l10n),
                    null => '',
                  }),
                ),
              ),
              ListTile(
                key: const Key('settings.techInfo'),
                leading: const Icon(Icons.phone_android),
                title: Text(l10n.settingsTechInfo),
                subtitle: Text(l10n.settingsTechInfoHint),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) => TechInfoScreen(
                      session: session,
                      work: work,
                      about: about,
                      sync: sync,
                    ),
                  ),
                ),
              ),
            ],
            const Divider(),
            ListTile(
              key: const Key('account.signOut'),
              leading: Icon(Icons.logout, color: scheme.error),
              title: Text(l10n.signOut, style: TextStyle(color: scheme.error)),
              onTap: onSignOut,
            ),
          ],
        ),
      ),
    );
  }
}

/// `1.4.0+12` as «1.4.0, build 12»; a version without a build as is.
String versionLabel(String version, AppLocalizations l10n) {
  final plus = version.indexOf('+');
  if (plus < 0) return version;
  return l10n.settingsVersionValue(
    version.substring(0, plus),
    version.substring(plus + 1),
  );
}

/// Up to two first letters of the name for the avatar.
String _initials(String name) => name
    .trim()
    .split(RegExp(r'\s+'))
    .where((w) => w.isNotEmpty)
    .take(2)
    .map((w) => w.characters.first.toUpperCase())
    .join();
