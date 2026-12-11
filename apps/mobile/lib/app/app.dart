import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../auth/auth_repository.dart';
import '../auth/initial_login.dart';
import '../auth/sign_out_reason.dart';
import '../background/background_tasks.dart';
import '../errors/error_reporting.dart';
import '../l10n/language.dart';
import '../push/push_service.dart';
import '../reminders/end_of_day_reminder.dart';
import '../features/login/login_bloc.dart';
import '../features/login/login_screen.dart';
import '../features/home/home_screen.dart';
import '../session/session_bloc.dart';
import '../sync/sync_scheduler.dart';
import '../sync/sync_service.dart';
import '../ui/tokens/tokens.dart';
import 'field_work.dart';

/// Root widget: theme from the tokens and the screen for the current session.
class SfaApp extends StatefulWidget {
  const SfaApp({
    super.key,
    required this.auth,
    required this.work,
    this.sync,
    this.background,
    this.reminder,
    this.push,
    this.language,
    this.initialLogin,
    this.onSignedOut,
    this.onSignedIn,
  });

  final AuthRepository auth;

  /// Local data, location and camera of the field screens.
  final FieldWork work;

  /// Synchronisation; its triggers run while a user is signed in (null in widget tests).
  final SyncService? sync;

  /// Background tasks of the OS: the upload after going to the background (ADR-0022).
  final BackgroundTasks? background;

  /// The reminder at the end of the day: follows the outbox while a user is signed in (ADR-0046).
  final EndOfDayReminder? reminder;

  /// Push (ADR-0116): the token follows the session and the language, taps open their screen;
  /// null without Firebase.
  final PushService? push;

  /// The language of the interface (ADR-0094); null — the phone's, not kept (widget tests).
  final LanguageController? language;

  /// The sign-in of a host app handed over (ADR-0145 p. 2): the first sign-in screen of this start
  /// takes it; a user already signed in ignores it.
  final SfaLogin? initialLogin;

  /// The session of a signed-in user ended, with the reason (ADR-0145 p. 2): a host app shows its
  /// shared sign-in screen then. Also an access revoked while the app was closed, seen at start;
  /// a start without a session is not an end. Called after the sign-out's own work on the
  /// database, so the host may take OctoSFA off the screen at once. Null in OctoSFA's own app,
  /// which shows its sign-in screen with the reason instead.
  final void Function(SfaSignOutReason reason)? onSignedOut;

  /// A user is signed in: by a sign-in or a session kept from an earlier start (ADR-0145 p. 2). A
  /// host app remembers OctoSFA as the app of the phone only then: a first sign-in that failed
  /// must not open OctoSFA's sign-in screen at the next start. Null in OctoSFA's own app.
  final void Function()? onSignedIn;

  @override
  State<SfaApp> createState() => _SfaAppState();
}

class _SfaAppState extends State<SfaApp> {
  late final LanguageController _language =
      widget.language ?? LanguageController();

  late final SyncScheduler? _scheduler = widget.sync == null
      ? null
      : SyncScheduler(
          widget.sync!.sync,
          background: widget.background == null
              ? null
              : BackgroundHooks(
                  tasks: widget.background!,
                  settled: widget.sync!.uploadSettled,
                  onError: ErrorReporting.report,
                ),
        );

  late final SyncControls? _controls = widget.sync == null
      ? null
      : SyncControls(
          watchStatus: widget.sync!.watchStatus,
          syncNow: _scheduler!.manual,
          visitCompleted: _scheduler.visitCompleted,
          dismissAppUpdate: widget.sync!.dismissAppUpdate,
          reminderPermission: widget.reminder == null
              ? null
              : ReminderPermission(
                  shouldAsk: widget.reminder!.shouldAsk,
                  ask: widget.reminder!.ask,
                ),
        );

  /// Taken by the first sign-in screen only: never again after a sign-in.
  late SfaLogin? _initialLogin = widget.initialLogin;
  bool _signedIn = false;

  /// A revoke mark found at start while the host hands over a sign-in: the host is told only if
  /// that sign-in is refused (403), not before — it would take OctoSFA off the screen while the
  /// sign-in, which clears the mark, still runs.
  bool _revokedAtStart = false;

  StreamSubscription<int>? _pending;
  StreamSubscription<DateTime>? _pushFlush;
  final _navigator = GlobalKey<NavigatorState>();
  AppLifecycleListener? _lifecycle;

  @override
  void initState() {
    super.initState();
    _language.addListener(_languageChanged);
    final push = widget.push;
    if (push != null) {
      unawaited(push.start());
      unawaited(push.createChannels(pushChannelNames(_language.strings())));
      // A token that did not go (offline, iOS before APNs) or the phone's language changed.
      _lifecycle = AppLifecycleListener(
        onResume: () => unawaited(push.refresh()),
      );
    }
  }

  /// A scheduled reminder is rewritten in the new language (ADR-0094 p. 9), and so are the
  /// channels and the language of the push texts (ADR-0116 p. 3).
  void _languageChanged() {
    unawaited(widget.reminder?.update());
    final push = widget.push;
    if (push == null) return;
    unawaited(push.createChannels(pushChannelNames(_language.strings())));
    unawaited(push.refresh());
  }

  @override
  void dispose() {
    _lifecycle?.dispose();
    _language.removeListener(_languageChanged);
    if (widget.language == null) _language.dispose();
    unawaited(_pending?.cancel());
    unawaited(_pushFlush?.cancel());
    _scheduler?.stop();
    super.dispose();
  }

  void _onSession(SessionState state) {
    // Error reports carry the user id and the project of the session (task 0.11).
    ErrorReporting.setSession(state is SessionSignedIn ? state.session : null);
    final wasSignedIn = _signedIn;
    _signedIn = state is SessionSignedIn;
    if (state is SessionSignedIn) {
      _initialLogin = null;
      _revokedAtStart = false;
      if (!wasSignedIn) widget.onSignedIn?.call();
      _scheduler?.start();
      _followOutbox();
      unawaited(widget.push?.signedIn(state.session));
      _flushPushSettings(state.session.user.id);
    } else if (state is SessionSignedOut) {
      // The data is gone (ADR-0038 p. 4): no visit or «Upload» stays open over the sign-in screen.
      if (state.revoked) {
        _navigator.currentState?.popUntil((route) => route.isFirst);
      }
      _scheduler?.signedOut();
      unawaited(_pending?.cancel());
      _pending = null;
      unawaited(_pushFlush?.cancel());
      _pushFlush = null;
      // After a wipe nothing waits: the reminder goes. The pushes on the screen go first, with
      // every other notification of the app (P-5).
      // SessionSignedOut(revoked) also has expired set when it comes during the work.
      final reason = state.revoked
          ? SfaSignOutReason.accessRevoked
          : state.expired
          ? SfaSignOutReason.sessionExpired
          : SfaSignOutReason.userRequested;
      // A revoke seen at start (the mark stays until the next sign-in) goes to the host only when
      // OctoSFA opened from the host's memory, without a sign-in handed over.
      final handedOver = !wasSignedIn && state.revoked && _initialLogin != null;
      _revokedAtStart = handedOver;
      final tellHost = wasSignedIn || (state.revoked && !handedOver);
      unawaited(() async {
        try {
          await widget.push?.signedOut();
          await widget.reminder?.update();
        } finally {
          // After the database work: the host may take OctoSFA off the screen at once, and that
          // closes the database.
          if (tellHost && mounted) widget.onSignedOut?.call(reason);
        }
      }());
    } else {
      _scheduler?.stop();
    }
  }

  /// The sign-in handed over by the host failed (ADR-0145 p. 2). With a revoke mark from the start
  /// and a refusal of the server (403), the host learns the access is revoked; other failures stay
  /// on this screen with the email filled in (В2).
  void _initialLoginFailed(LoginError error) {
    if (!_revokedAtStart || error != LoginError.notAllowed) return;
    _revokedAtStart = false;
    if (mounted) widget.onSignedOut?.call(SfaSignOutReason.accessRevoked);
  }

  /// Every change of the number of waiting visits reschedules the reminder (ADR-0046).
  void _followOutbox() {
    final sync = widget.sync;
    final reminder = widget.reminder;
    if (sync == null || reminder == null || _pending != null) return;
    _pending = sync
        .watchStatus()
        .map((s) => s.pendingVisits)
        .distinct()
        .listen((_) => unawaited(reminder.update()));
  }

  /// A notification switch changed offline goes after the next successful session (ADR-0119).
  void _flushPushSettings(String userId) {
    final sync = widget.sync;
    final store = widget.work.notifications?.store;
    if (sync == null || store == null || _pushFlush != null) return;
    _pushFlush = store.flushAfterSync(sync.watchStatus(), userId);
  }

  @override
  Widget build(BuildContext context) {
    final auth = widget.auth;
    return RepositoryProvider.value(
      value: auth,
      child: BlocProvider(
        create: (_) => SessionBloc(auth)..add(const SessionStarted()),
        child: BlocListener<SessionBloc, SessionState>(
          listener: (_, state) => _onSession(state),
          child: ListenableBuilder(
            listenable: _language,
            builder: (context, _) => MaterialApp(
              navigatorKey: _navigator,
              title: 'OctoSFA',
              debugShowCheckedModeBanner: false,
              theme: SfaTheme.light(),
              darkTheme: SfaTheme.dark(),
              locale: _language.value.locale,
              localizationsDelegates: AppLocalization.delegates,
              supportedLocales: AppLocalization.locales,
              localeListResolutionCallback: resolveLanguage,
              // Above the navigator: every screen and dialog reaches the choice.
              builder: (context, child) =>
                  LanguageScope(controller: _language, child: child!),
              home: _SessionGate(
                work: widget.work,
                sync: _controls,
                push: widget.push,
                initialLogin: () => _initialLogin,
                onInitialLoginFailed: _initialLoginFailed,
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _SessionGate extends StatelessWidget {
  const _SessionGate({
    required this.work,
    required this.sync,
    required this.push,
    required this.initialLogin,
    required this.onInitialLoginFailed,
  });

  final FieldWork work;
  final SyncControls? sync;
  final PushService? push;
  final SfaLogin? Function() initialLogin;
  final void Function(LoginError error) onInitialLoginFailed;

  @override
  Widget build(BuildContext context) {
    return BlocBuilder<SessionBloc, SessionState>(
      builder: (context, state) => switch (state) {
        // Reading the local database takes a moment; no spinner (RFC-4 principle 1).
        SessionUnknown() => const Scaffold(),
        SessionSignedOut(:final expired, :final revoked) => BlocProvider(
          create: (context) => LoginBloc(context.read<AuthRepository>()),
          child: LoginScreen(
            sessionExpired: expired,
            accessRevoked: revoked,
            initialLogin: initialLogin(),
            onInitialLoginFailed: onInitialLoginFailed,
          ),
        ),
        SessionSignedIn(:final session) => HomeScreen(
          session: session,
          work: work,
          sync: sync,
          push: push,
          onSignOut: () async {
            final bloc = context.read<SessionBloc>();
            // While the session works: the token is deleted first (ADR-0116 p. 3).
            await push?.signingOut();
            bloc.add(const SessionLoggedOut());
          },
        ),
      },
    );
  }
}
