import 'dart:async';

import 'package:flutter/material.dart';

import '../../app/field_work.dart';
import '../../auth/session.dart';
import '../../l10n/language.dart';
import '../../sync/sync_status.dart';
import '../../ui/widgets/floating_navigation_bar.dart';
import '../../ui/widgets/sync_badge.dart';
import '../../ui/widgets/test_id.dart';
import '../team/team_tab.dart';
import '../update/update_app_screen.dart';
import '../update/update_available_banner.dart';
import '../upload/upload_screen.dart';
import 'my_day_tab.dart';
import 'outlets_tab.dart';
import '../settings/settings_screen.dart';
import 'sign_out.dart';

/// The main screen of a signed-in worker (RFC-4 «Карта экранов»): «My day» and «Outlets», and
/// «Team» for a supervisor (RFC-4 «Режим супервайзера»); the project name and `SyncBadge` on top. Everything comes from the local database: it opens without
/// network (S0-6). An app older than the minimum version shows «Update the app» instead, once no
/// visit is in progress and the outbox is sent (ADR-0044); an app older than the latest released
/// version only shows «Update available» on «My day» (ADR-0069 p. 6). The gear on top opens
/// «Settings» with «Sign out» (ADR-0060).
class HomeScreen extends StatefulWidget {
  const HomeScreen({
    super.key,
    required this.session,
    required this.work,
    this.sync,
    this.onSignOut,
  });

  final Session session;
  final FieldWork work;

  /// Null without a sync (widget tests of other screens).
  final SyncControls? sync;

  /// Signs out; the session then replaces this screen with sign-in. Null: no settings.
  final VoidCallback? onSignOut;

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  int _tab = 0;
  late final Stream<SyncStatus>? _status = widget.sync?.watchStatus();

  /// The user is a supervisor: the «Team» tab (RFC-4).
  bool _supervisor = false;
  StreamSubscription<bool>? _supervision;

  @override
  void initState() {
    super.initState();
    // Followed here, not by a StreamBuilder: «Update the app» replaces the tabs for a while.
    _supervision = widget.work.team?.watchSupervisor().listen((value) {
      if (value != _supervisor) setState(() => _supervisor = value);
    });
  }

  @override
  void dispose() {
    unawaited(_supervision?.cancel());
    super.dispose();
  }

  Future<void> _refresh() async => widget.sync?.syncNow();

  /// The last sync state: «Sign out» in «Settings» warns with it.
  SyncStatus? _latest;

  /// Sign-out was confirmed: it may wait for a running sync session (ADR-0060).
  bool _signingOut = false;

  Future<void> _signOut(SyncStatus? status) async {
    final sync = widget.sync;
    final choice = await askSignOut(
      context,
      status: status ?? const SyncStatus(),
      canSync: sync != null,
    );
    if (!mounted) return;
    switch (choice) {
      case SignOutChoice.cancel:
        return;
      case SignOutChoice.syncNow:
        await sync?.syncNow();
      case SignOutChoice.signOut:
        // From «Settings»: back to this screen, which sign-in then replaces.
        Navigator.of(context).popUntil((route) => route.isFirst);
        setState(() => _signingOut = true);
        widget.onSignOut?.call();
    }
  }

  /// A visit was finished: send it now.
  bool _finishedOne = false;

  Future<void> _completed() async {
    _finishedOne = true;
    await widget.sync?.visitCompleted();
  }

  /// Back from a visit that was finished: the first time, explain the reminder at the end of the
  /// day and ask for notifications (ADR-0046, Г9).
  Future<void> _visitClosed() async {
    final permission = widget.sync?.reminderPermission;
    if (!_finishedOne || permission == null) return;
    _finishedOne = false;
    if (!await permission.shouldAsk() || !mounted) return;
    final allow = await showReminderExplanation(context);
    await permission.ask(request: allow);
  }

  @override
  Widget build(BuildContext context) {
    final sync = widget.sync;
    if (sync == null) return _home(null, null);
    return StreamBuilder<SyncStatus>(
      stream: _status,
      builder: (context, snapshot) {
        final status = snapshot.data ?? const SyncStatus();
        // Only between visits and after the outbox is sent (RFC-4 «Чего нет», ADR-0044).
        if (status.appBlocked) {
          return UpdateAppScreen(
            projectName: widget.session.project.name,
            status: status,
            onCheck: sync.syncNow,
          );
        }
        _latest = status;
        return _home(sync, status);
      },
    );
  }

  Widget _home(SyncControls? sync, SyncStatus? status) {
    final supervisor = _supervisor;
    // No longer a supervisor (the last pull said so): back to «My day».
    final tab = !supervisor && _tab == 2 ? 0 : _tab;
    final available = status?.availableAppVersion;
    final dismiss = sync?.dismissAppUpdate;
    final l10n = context.l10n;
    return Scaffold(
      appBar: AppBar(
        title: TestId(
          'project.name',
          child: Text(
            widget.session.project.name,
            key: const Key('project.name'),
          ),
        ),
        actions: [
          if (widget.onSignOut != null)
            IconButton(
              key: const Key('account.menu'),
              tooltip: l10n.settingsTitle,
              icon: const Icon(Icons.settings_outlined),
              onPressed: () => Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => SettingsScreen(
                    session: widget.session,
                    work: widget.work,
                    sync: sync,
                    onSignOut: () => unawaited(_signOut(_latest)),
                  ),
                ),
              ),
            ),
        ],
        bottom: sync == null || status == null
            ? null
            : PreferredSize(
                preferredSize: const Size.fromHeight(kMinInteractiveDimension),
                child: SyncBadge(
                  status: status,
                  onTap: () => Navigator.of(context).push(
                    MaterialPageRoute<void>(
                      builder: (_) => UploadScreen(
                        session: widget.session,
                        work: widget.work,
                        sync: sync,
                      ),
                    ),
                  ),
                ),
              ),
      ),
      body: SafeArea(
        child: _signingOut
            ? const Center(
                child: CircularProgressIndicator(key: Key('signOut.progress')),
              )
            : Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (tab == 0 && available != null)
                    UpdateAvailableBanner(
                      version: available,
                      onDismiss: dismiss == null
                          ? null
                          : () => unawaited(dismiss(available)),
                    ),
                  Expanded(child: _tabs(sync, tab, supervisor)),
                ],
              ),
      ),
      bottomNavigationBar: FloatingNavigationBar(
        selectedIndex: tab,
        onDestinationSelected: (i) => setState(() => _tab = i),
        destinations: [
          TestId(
            'tab.day',
            child: NavigationDestination(
              key: const Key('tab.day'),
              icon: const Icon(Icons.today_outlined),
              selectedIcon: const Icon(Icons.today),
              label: l10n.tabDay,
            ),
          ),
          TestId(
            'tab.outlets',
            child: NavigationDestination(
              key: const Key('tab.outlets'),
              icon: const Icon(Icons.store_outlined),
              selectedIcon: const Icon(Icons.store),
              label: l10n.tabOutlets,
            ),
          ),
          if (supervisor)
            NavigationDestination(
              key: const Key('tab.team'),
              icon: const Icon(Icons.groups_outlined),
              selectedIcon: const Icon(Icons.groups),
              label: l10n.tabTeam,
            ),
        ],
      ),
    );
  }

  Widget _tabs(SyncControls? sync, int tab, bool supervisor) => IndexedStack(
    index: tab,
    children: [
      MyDayTab(
        session: widget.session,
        work: widget.work,
        onRefresh: _refresh,
        onCompleted: sync == null ? null : _completed,
        onVisitClosed: _visitClosed,
        onFindOutlet: () => setState(() => _tab = 1),
      ),
      OutletsTab(
        session: widget.session,
        work: widget.work,
        onRefresh: _refresh,
        onCompleted: sync == null ? null : _completed,
        onVisitClosed: _visitClosed,
        supervisor: supervisor,
        onTaskSaved: sync?.visitCompleted,
      ),
      if (supervisor)
        TeamTab(
          session: widget.session,
          work: widget.work,
          onRefresh: _refresh,
          // Up only, as a finished visit: the task goes at once.
          onTaskSaved: sync?.visitCompleted,
        ),
    ],
  );
}

/// Why the app asks for notifications, before the system asks (Г9). True: go on to the system
/// question.
Future<bool> showReminderExplanation(BuildContext context) async =>
    await showAdaptiveDialog<bool>(
      context: context,
      builder: (context) => AlertDialog.adaptive(
        key: const Key('reminder.explain'),
        title: Text(context.l10n.reminderTitle),
        content: Text(context.l10n.reminderBody),
        actions: [
          TestId(
            'reminder.later',
            child: TextButton(
              key: const Key('reminder.later'),
              onPressed: () => Navigator.of(context).pop(false),
              child: Text(context.l10n.reminderLater),
            ),
          ),
          TextButton(
            key: const Key('reminder.allow'),
            onPressed: () => Navigator.of(context).pop(true),
            child: Text(context.l10n.reminderContinue),
          ),
        ],
      ),
    ) ??
    false;
