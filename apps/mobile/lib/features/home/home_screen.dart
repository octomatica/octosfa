import 'dart:async';

import 'package:flutter/material.dart';

import '../../app/field_work.dart';
import '../../auth/session.dart';
import '../../chat/messenger.dart';
import '../../api/generated/export.dart' show ChatEntity, ChatEntityKind;
import '../../l10n/language.dart';
import '../../push/push_data.dart';
import '../../sync/sync_status.dart';
import '../../ui/widgets/floating_navigation_bar.dart';
import '../../ui/widgets/sync_badge.dart';
import '../../ui/widgets/test_id.dart';
import '../chat/chat_cards.dart';
import '../chat/chat_screen.dart';
import '../chat/chat_tools.dart';
import '../chat/chats_tab.dart';
import '../orders/orders_tab.dart';
import '../team/team_tab.dart';
import '../update/update_app_screen.dart';
import '../update/update_available_banner.dart';
import '../upload/upload_screen.dart';
import 'my_day_tab.dart';
import 'outlets_tab.dart';
import '../settings/location_screen.dart';
import '../settings/settings_screen.dart';
import 'sign_out.dart';

/// The main screen of a signed-in worker (RFC-4 «Карта экранов»): «My day» and «Outlets», and
/// «Team» for a supervisor (RFC-4 «Режим супервайзера»), «Orders» while the user may order (RFC-4
/// «Заказы»), «Chats» last while the project has the
/// messenger on (RFC-4 «Мессенджер», ADR-0100 p. 8); the project name and `SyncBadge` on top. Everything comes from the local database: it opens without
/// network (S0-6). An app older than the minimum version shows «Update the app» instead, once no
/// visit is in progress and the outbox is sent (ADR-0044); an app older than the latest released
/// version only shows «Update available» on «My day» (ADR-0069 p. 6). The gear on top opens
/// «Settings» with «Sign out» (ADR-0060). A tapped push opens its task or chat here (ADR-0116
/// p. 9); the first «Chats» asks for notifications, as the first finished visit does (В4).
class HomeScreen extends StatefulWidget {
  const HomeScreen({
    super.key,
    required this.session,
    required this.work,
    this.sync,
    this.push,
    this.onSignOut,
  });

  final Session session;
  final FieldWork work;

  /// Taps on push notifications; null without push.
  final PushTaps? push;

  /// Null without a sync (widget tests of other screens).
  final SyncControls? sync;

  /// Signs out; the session then replaces this screen with sign-in. Null: no settings.
  final VoidCallback? onSignOut;

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

/// The tabs of the main screen, in their order.
enum HomeTab { day, outlets, team, orders, chats }

class _HomeScreenState extends State<HomeScreen> {
  HomeTab _tab = HomeTab.day;
  late final Stream<SyncStatus>? _status = widget.sync?.watchStatus();

  /// The user is a supervisor: the «Team» tab (RFC-4).
  bool _supervisor = false;
  StreamSubscription<bool>? _supervision;

  /// The user may create orders (RFC-7 «Мобилка: где заказы»): the «Orders» tab.
  bool _orders = false;
  StreamSubscription<bool>? _ordersSwitch;
  StreamSubscription<void>? _ordersQueued;

  /// The messenger while the project has it on; its tab is «Chats».
  Messenger? _messenger;
  Stream<int>? _unread;
  StreamSubscription<bool>? _messengerSwitch;
  late final AppLifecycleListener _lifecycle;

  /// The project switch of the location log: its notice once after it is turned on (ADR-0124
  /// p. 14).
  StreamSubscription<bool>? _locationSwitch;
  bool _noticeShown = false;

  /// The first answer of the messenger switch came: a tapped chat waits for it.
  final _messengerKnown = Completer<void>();
  StreamSubscription<PushTarget>? _taps;

  @override
  void initState() {
    super.initState();
    // Followed here, not by a StreamBuilder: «Update the app» replaces the tabs for a while.
    _supervision = widget.work.team?.watchSupervisor().listen((value) {
      if (value != _supervisor) setState(() => _supervisor = value);
    });
    // «Send» of an order: up at once, as a finished visit (ADR-0139 p. 2).
    _ordersQueued = widget.work.orders?.queuedEvents.listen(
      (_) => unawaited(widget.sync?.visitCompleted()),
    );
    _ordersSwitch = widget.work.orders
        ?.watchSettings()
        .map((s) => s.enabled)
        .distinct()
        .listen((value) {
          if (value != _orders) setState(() => _orders = value);
        });
    if (widget.work.messenger != null) {
      _messengerSwitch = widget.work.data.watchMessengerEnabled().listen(
        _messengerChanged,
      );
    } else {
      _messengerKnown.complete();
    }
    _locationSwitch = widget.work.data.watchLocationLogEnabled().listen(
      (enabled) => unawaited(_locationLogChanged(enabled)),
    );
    final push = widget.push;
    if (push != null) {
      _taps = push.targets.listen((_) => _takeTap());
      // The tap that started the app came before this screen.
      WidgetsBinding.instance.addPostFrameCallback((_) => _takeTap());
    }
    // Connected only in the foreground, the counter read on return (ADR-0100 p. 5).
    _lifecycle = AppLifecycleListener(
      onResume: () => _messenger?.resume(),
      onPause: () => unawaited(_messenger?.pause()),
    );
  }

  void _messengerChanged(bool enabled) {
    if (!_messengerKnown.isCompleted) _messengerKnown.complete();
    final make = widget.work.messenger;
    if (enabled && _messenger == null && make != null) {
      final messenger = make(widget.session)..resume();
      setState(() {
        _messenger = messenger;
        _unread = messenger.watchUnread();
      });
    } else if (!enabled && _messenger != null) {
      final old = _messenger!;
      setState(() {
        _messenger = null;
        _unread = null;
      });
      unawaited(old.dispose());
    }
  }

  /// The log on and its notice not closed since: show it once over whatever is open. The log off:
  /// the next turning on shows it again.
  Future<void> _locationLogChanged(bool enabled) async {
    final data = widget.work.data;
    if (!enabled) {
      await data.setLocationNoticeSeen(false);
      return;
    }
    if (_noticeShown || await data.locationNoticeSeen() || !mounted) return;
    _noticeShown = true;
    try {
      await Navigator.of(context, rootNavigator: true).push(
        MaterialPageRoute<void>(
          fullscreenDialog: true,
          builder: (_) => const LocationNoticeScreen(),
        ),
      );
      // Turned off while the notice was open: the next turning on shows it again.
      if (await data.watchLocationLogEnabled().first) {
        await data.setLocationNoticeSeen(true);
      }
    } finally {
      _noticeShown = false;
    }
  }

  @override
  void dispose() {
    _lifecycle.dispose();
    unawaited(_taps?.cancel());
    unawaited(_supervision?.cancel());
    unawaited(_ordersSwitch?.cancel());
    unawaited(_ordersQueued?.cancel());
    unawaited(_messengerSwitch?.cancel());
    unawaited(_locationSwitch?.cancel());
    unawaited(_messenger?.dispose());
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

  /// A supervisor's first «Chats»: explain and ask for notifications, unless asked already (В4,
  /// ADR-0116 p. 9). A field worker is asked after the first finished visit.
  bool _askingOnChats = false;

  Future<void> _chatsOpened() async {
    final permission = widget.sync?.reminderPermission;
    if (permission == null || !_supervisor || _askingOnChats) return;
    _askingOnChats = true;
    try {
      if (!await permission.shouldAsk() || !mounted) return;
      final allow = await showReminderExplanation(context);
      await permission.ask(request: allow);
    } finally {
      _askingOnChats = false;
    }
  }

  void _takeTap() {
    final target = widget.push?.takePending();
    if (target != null && mounted) unawaited(_openTarget(target));
  }

  /// Opens the task or the chat of a tapped push over this screen. A push of another project or of
  /// someone else (signed in before on this phone) opens nothing: «My day». The screens over this
  /// one close, but not one that refuses to (a form being filled or saved): the target opens over it.
  Future<void> _openTarget(PushTarget target) async {
    Navigator.of(context).popUntil(
      (route) =>
          route.isFirst || route.popDisposition == RoutePopDisposition.doNotPop,
    );
    final opened =
        target.projectId == widget.session.project.id &&
        await switch (target) {
          OpenTask(:final taskId) => _openTask(taskId),
          OpenChat(:final chatId) => _openChat(chatId),
        };
    if (!opened && mounted) setState(() => _tab = HomeTab.day);
  }

  /// The task's screen, as its card in a chat opens it; not on the phone yet — after a sync (the
  /// one the push started may still run).
  Future<bool> _openTask(String taskId) async {
    final cards = _chatTools(widget.sync).cards;
    if (cards == null) return false;
    final task = ChatEntity(kind: ChatEntityKind.task, id: taskId);
    if (await cards.open(context, task)) return true;
    await widget.sync?.syncNow();
    if (!mounted) return false;
    return cards.open(context, task);
  }

  /// The chat if it is one of the user's (the last list, read again if it is not there); without
  /// the list (offline) the «Chats» tab.
  Future<bool> _openChat(String chatId) async {
    await _messengerKnown.future.timeout(
      const Duration(seconds: 5),
      onTimeout: () {},
    );
    final messenger = _messenger;
    if (messenger == null || !mounted) return false;
    bool mine() => messenger.chats?.chats.any((c) => c.id == chatId) ?? false;
    if (!mine()) await messenger.refreshChats();
    if (!mounted) return false;
    if (messenger.chats == null) {
      setState(() => _tab = HomeTab.chats);
      return true;
    }
    if (!mine()) return false;
    setState(() => _tab = HomeTab.chats);
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => ChatScreen(
          messenger: messenger,
          chatId: chatId,
          tools: _chatTools(widget.sync),
        ),
      ),
    );
    unawaited(messenger.refreshChats());
    return true;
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
    final messenger = _messenger;
    final tabs = [
      HomeTab.day,
      HomeTab.outlets,
      if (supervisor) HomeTab.team,
      if (_orders) HomeTab.orders,
      if (messenger != null) HomeTab.chats,
    ];
    // No longer a supervisor, orders or the messenger turned off (the last pull said so): «My day».
    final tab = tabs.contains(_tab) ? _tab : HomeTab.day;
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
                  if (tab == HomeTab.day && available != null)
                    UpdateAvailableBanner(
                      version: available,
                      onDismiss: dismiss == null
                          ? null
                          : () => unawaited(dismiss(available)),
                    ),
                  Expanded(child: _tabs(sync, tabs, tab, messenger)),
                ],
              ),
      ),
      bottomNavigationBar: FloatingNavigationBar(
        selectedIndex: tabs.indexOf(tab),
        onDestinationSelected: (i) {
          setState(() => _tab = tabs[i]);
          if (tabs[i] == HomeTab.chats) unawaited(_chatsOpened());
        },
        destinations: [
          for (final t in tabs)
            switch (t) {
              HomeTab.day => TestId(
                'tab.day',
                child: NavigationDestination(
                  key: const Key('tab.day'),
                  icon: const Icon(Icons.today_outlined),
                  selectedIcon: const Icon(Icons.today),
                  label: l10n.tabDay,
                ),
              ),
              HomeTab.outlets => TestId(
                'tab.outlets',
                child: NavigationDestination(
                  key: const Key('tab.outlets'),
                  icon: const Icon(Icons.store_outlined),
                  selectedIcon: const Icon(Icons.store),
                  label: l10n.tabOutlets,
                ),
              ),
              HomeTab.team => NavigationDestination(
                key: const Key('tab.team'),
                icon: const Icon(Icons.groups_outlined),
                selectedIcon: const Icon(Icons.groups),
                label: l10n.tabTeam,
              ),
              HomeTab.orders => TestId(
                'tab.orders',
                child: NavigationDestination(
                  key: const Key('tab.orders'),
                  icon: const Icon(Icons.receipt_long_outlined),
                  selectedIcon: const Icon(Icons.receipt_long),
                  label: l10n.tabOrders,
                ),
              ),
              HomeTab.chats => TestId(
                'tab.chats',
                child: StreamBuilder<int>(
                  stream: _unread,
                  initialData: messenger!.chats?.unreadTotal ?? 0,
                  builder: (context, snapshot) {
                    final unread = snapshot.data ?? 0;
                    return NavigationDestination(
                      key: const Key('tab.chats'),
                      icon: Badge(
                        key: const Key('tab.chats.unread'),
                        isLabelVisible: unread > 0,
                        label: Text('$unread'),
                        child: const Icon(Icons.chat_bubble_outline),
                      ),
                      selectedIcon: Badge(
                        isLabelVisible: unread > 0,
                        label: Text('$unread'),
                        child: const Icon(Icons.chat_bubble),
                      ),
                      label: l10n.tabChats,
                    );
                  },
                ),
              ),
            },
        ],
      ),
    );
  }

  ChatTools? _tools;

  /// Attachments and cards of the chats: one set while the screen lives, so the cards keep the
  /// names they read (ADR-0114).
  ChatTools _chatTools(SyncControls? sync) => _tools ??= ChatTools(
    camera: widget.work.camera,
    gallery: widget.work.chatGallery,
    files: widget.work.chatFiles,
    links: widget.work.links,
    opener: widget.work.fileOpener,
    cards: FieldChatCards(
      session: widget.session,
      work: widget.work,
      onCompleted: sync == null ? null : _completed,
      onVisitClosed: _visitClosed,
      onTaskSaved: sync?.visitCompleted,
    ),
  );

  Widget _tabs(
    SyncControls? sync,
    List<HomeTab> tabs,
    HomeTab tab,
    Messenger? messenger,
  ) => IndexedStack(
    index: tabs.indexOf(tab),
    children: [
      for (final t in tabs)
        switch (t) {
          HomeTab.day => MyDayTab(
            session: widget.session,
            work: widget.work,
            onRefresh: _refresh,
            onCompleted: sync == null ? null : _completed,
            onVisitClosed: _visitClosed,
            onFindOutlet: () => setState(() => _tab = HomeTab.outlets),
          ),
          HomeTab.outlets => OutletsTab(
            session: widget.session,
            work: widget.work,
            onRefresh: _refresh,
            onCompleted: sync == null ? null : _completed,
            onVisitClosed: _visitClosed,
            supervisor: _supervisor,
            onTaskSaved: sync?.visitCompleted,
          ),
          HomeTab.team => TeamTab(
            session: widget.session,
            work: widget.work,
            onRefresh: _refresh,
            // Up only, as a finished visit: the task goes at once.
            onTaskSaved: sync?.visitCompleted,
          ),
          HomeTab.orders => OrdersTab(
            session: widget.session,
            work: widget.work,
          ),
          HomeTab.chats => ChatsTab(
            key: ObjectKey(messenger),
            messenger: messenger!,
            tools: _chatTools(sync),
          ),
        },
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
