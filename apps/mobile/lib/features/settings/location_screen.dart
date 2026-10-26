import 'dart:async';

import 'package:flutter/material.dart';

import '../../app/field_work.dart';
import '../../auth/session.dart';
import '../../l10n/language.dart';
import '../../location/geolocation.dart';
import '../../ui/tokens/tokens.dart';

/// The notice shown once when the project turns the location log on (ADR-0124 p. 14, В4): what the
/// company saves and when, with «Got it». The worker cannot refuse it: it is the employer's
/// decision, and without location access the log stays empty anyway.
class LocationNoticeScreen extends StatelessWidget {
  const LocationNoticeScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    return PopScope(
      // Closed only by «Got it»: back would leave the notice unread and show it again.
      canPop: false,
      child: Scaffold(
        key: const Key('location.notice'),
        body: SafeArea(
          child: ListView(
            padding: const EdgeInsets.all(SfaSpacing.xl),
            children: [
              Align(
                alignment: Alignment.centerLeft,
                child: CircleAvatar(
                  radius: SfaSpacing.xxl,
                  backgroundColor: scheme.primaryContainer,
                  child: Icon(
                    Icons.location_on_outlined,
                    size: SfaSpacing.xxl,
                    color: scheme.onPrimaryContainer,
                  ),
                ),
              ),
              const SizedBox(height: SfaSpacing.xl),
              Text(
                l10n.locationNoticeTitle,
                style: theme.textTheme.headlineSmall,
              ),
              const SizedBox(height: SfaSpacing.m),
              Text(l10n.locationNoticeIntro),
              const SizedBox(height: SfaSpacing.l),
              Card(
                child: Column(
                  children: [
                    ListTile(
                      leading: const Icon(Icons.storefront_outlined),
                      title: Text(l10n.locationMomentVisit),
                    ),
                    ListTile(
                      leading: const Icon(Icons.photo_camera_outlined),
                      title: Text(l10n.locationMomentPhoto),
                    ),
                    ListTile(
                      leading: const Icon(Icons.map_outlined),
                      title: Text(l10n.locationMomentMap),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: SfaSpacing.l),
              Text(l10n.locationNoticeBackground),
              const SizedBox(height: SfaSpacing.xl),
              FilledButton(
                key: const Key('location.notice.ok'),
                onPressed: () => Navigator.of(context).pop(),
                child: Text(l10n.locationNoticeOk),
              ),
              const SizedBox(height: SfaSpacing.m),
              Text(
                l10n.locationNoticeSettingsHint,
                textAlign: TextAlign.center,
                style: theme.textTheme.bodySmall,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// «Location» of the settings while the project has the log on (ADR-0124 p. 14): the same
/// explanation as the notice, the app's location access, the points waiting to be sent and the
/// phone's settings. Access is read again when the app comes back from the phone's settings.
class LocationSettingsScreen extends StatefulWidget {
  const LocationSettingsScreen({
    super.key,
    required this.work,
    required this.session,
  });

  final FieldWork work;
  final Session session;

  @override
  State<LocationSettingsScreen> createState() => _LocationSettingsScreenState();
}

class _LocationSettingsScreenState extends State<LocationSettingsScreen>
    with WidgetsBindingObserver {
  late final Stream<int> _unsent = widget.work.data.watchUnsentLocationPoints(
    widget.session.user.id,
    widget.session.project.id,
  );

  /// Null until the plugin answered.
  LocationAccess? _access;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    unawaited(_readAccess());
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) unawaited(_readAccess());
  }

  Future<void> _readAccess() async {
    final access = await widget.work.location.access();
    if (mounted) setState(() => _access = access);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(l10n.locationTitle)),
      body: SafeArea(
        child: ListView(
          key: const Key('location.settings'),
          padding: const EdgeInsets.symmetric(vertical: SfaSpacing.s),
          children: [
            ListTile(
              leading: Icon(
                Icons.location_on_outlined,
                color: theme.colorScheme.primary,
              ),
              title: Text(l10n.locationLogOn),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: SfaSpacing.l),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(l10n.locationExplanation),
                  const SizedBox(height: SfaSpacing.s),
                  Text(l10n.locationWhoSees),
                ],
              ),
            ),
            const SizedBox(height: SfaSpacing.s),
            const Divider(),
            ListTile(
              key: const Key('location.access'),
              title: Text(l10n.locationAccess),
              trailing: Text(switch (_access) {
                LocationAccess.granted => l10n.locationAccessGranted,
                LocationAccess.notGranted => l10n.locationAccessNotGranted,
                LocationAccess.refused => l10n.locationAccessRefused,
                null => '',
              }),
            ),
            StreamBuilder<int>(
              stream: _unsent,
              builder: (context, count) => ListTile(
                key: const Key('location.unsent'),
                title: Text(l10n.locationUnsent),
                trailing: Text(l10n.locationPoints(count.data ?? 0)),
              ),
            ),
            ListTile(
              key: const Key('location.openSettings'),
              title: Text(
                l10n.locationOpenSettings,
                style: TextStyle(color: theme.colorScheme.primary),
              ),
              onTap: () => unawaited(widget.work.location.openSettings()),
            ),
            const Divider(),
            Padding(
              padding: const EdgeInsets.all(SfaSpacing.l),
              child: Text(
                l10n.locationFootnote,
                style: theme.textTheme.bodySmall,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// The «Location» row of the settings: shown while the project has the location log on.
class LocationSettingsRow extends StatefulWidget {
  const LocationSettingsRow({
    super.key,
    required this.work,
    required this.session,
  });

  final FieldWork work;
  final Session session;

  @override
  State<LocationSettingsRow> createState() => _LocationSettingsRowState();
}

class _LocationSettingsRowState extends State<LocationSettingsRow> {
  late final Stream<bool> _enabled = widget.work.data.watchLocationLogEnabled();

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return StreamBuilder<bool>(
      stream: _enabled,
      builder: (context, enabled) => enabled.data != true
          ? const SizedBox.shrink()
          : ListTile(
              key: const Key('settings.location'),
              leading: const Icon(Icons.location_on_outlined),
              title: Text(l10n.locationTitle),
              subtitle: Text(l10n.locationRowHint),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => LocationSettingsScreen(
                    work: widget.work,
                    session: widget.session,
                  ),
                ),
              ),
            ),
    );
  }
}
