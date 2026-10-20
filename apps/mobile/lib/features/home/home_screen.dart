import 'dart:async';

import 'package:flutter/material.dart';

import '../../app/field_work.dart';
import '../../auth/session.dart';
import '../../sync/sync_status.dart';
import '../../ui/widgets/sync_badge.dart';
import '../update/update_app_screen.dart';
import '../upload/upload_screen.dart';
import 'my_day_tab.dart';
import 'outlets_tab.dart';

/// The main screen of a signed-in worker (RFC-4 «Карта экранов»): «My day» and «Outlets», the
/// project name and `SyncBadge` on top. Everything comes from the local database: it opens without
/// network (S0-6). An app older than the minimum version shows «Update the app» instead, once no
/// visit is in progress and the outbox is sent (ADR-0041).
class HomeScreen extends StatefulWidget {
  const HomeScreen({
    super.key,
    required this.session,
    required this.work,
    this.sync,
  });

  final Session session;
  final FieldWork work;

  /// Null without a sync (widget tests of other screens).
  final SyncControls? sync;

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  int _tab = 0;
  late final Stream<SyncStatus>? _status = widget.sync?.watchStatus();

  Future<void> _refresh() async => widget.sync?.syncNow();

  @override
  Widget build(BuildContext context) {
    final sync = widget.sync;
    if (sync == null) return _home(null, null);
    return StreamBuilder<SyncStatus>(
      stream: _status,
      builder: (context, snapshot) {
        final status = snapshot.data ?? const SyncStatus();
        // Only between visits and after the outbox is sent (RFC-4 «Чего нет», ADR-0041).
        if (status.appBlocked) {
          return UpdateAppScreen(
            projectName: widget.session.project.name,
            status: status,
            onCheck: sync.syncNow,
          );
        }
        return _home(sync, status);
      },
    );
  }

  Widget _home(SyncControls? sync, SyncStatus? status) {
    return Scaffold(
      appBar: AppBar(
        title: Text(
          widget.session.project.name,
          key: const Key('project.name'),
        ),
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
        child: IndexedStack(
          index: _tab,
          children: [
            MyDayTab(
              session: widget.session,
              work: widget.work,
              onRefresh: _refresh,
              onCompleted: sync?.visitCompleted,
              onFindOutlet: () => setState(() => _tab = 1),
            ),
            OutletsTab(
              session: widget.session,
              work: widget.work,
              onRefresh: _refresh,
              onCompleted: sync?.visitCompleted,
            ),
          ],
        ),
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tab,
        onDestinationSelected: (i) => setState(() => _tab = i),
        destinations: const [
          NavigationDestination(
            key: Key('tab.day'),
            icon: Icon(Icons.today_outlined),
            selectedIcon: Icon(Icons.today),
            label: 'My day',
          ),
          NavigationDestination(
            key: Key('tab.outlets'),
            icon: Icon(Icons.store_outlined),
            selectedIcon: Icon(Icons.store),
            label: 'Outlets',
          ),
        ],
      ),
    );
  }
}
