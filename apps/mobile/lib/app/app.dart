import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../auth/auth_repository.dart';
import '../background/background_tasks.dart';
import '../errors/error_reporting.dart';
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
  });

  final AuthRepository auth;

  /// Local data, location and camera of the field screens.
  final FieldWork work;

  /// Synchronisation; its triggers run while a user is signed in (null in widget tests).
  final SyncService? sync;

  /// Background tasks of the OS: the upload after going to the background (ADR-0022).
  final BackgroundTasks? background;

  @override
  State<SfaApp> createState() => _SfaAppState();
}

class _SfaAppState extends State<SfaApp> {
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
        );

  @override
  void dispose() {
    _scheduler?.stop();
    super.dispose();
  }

  void _onSession(SessionState state) {
    // Error reports carry the user id and the project of the session (task 0.11).
    ErrorReporting.setSession(state is SessionSignedIn ? state.session : null);
    if (state is SessionSignedIn) {
      _scheduler?.start();
    } else {
      _scheduler?.stop();
    }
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
          child: MaterialApp(
            title: 'OctoSFA',
            debugShowCheckedModeBanner: false,
            theme: SfaTheme.light(),
            darkTheme: SfaTheme.dark(),
            home: _SessionGate(work: widget.work, sync: _controls),
          ),
        ),
      ),
    );
  }
}

class _SessionGate extends StatelessWidget {
  const _SessionGate({required this.work, required this.sync});

  final FieldWork work;
  final SyncControls? sync;

  @override
  Widget build(BuildContext context) {
    return BlocBuilder<SessionBloc, SessionState>(
      builder: (context, state) => switch (state) {
        // Reading the local database takes a moment; no spinner (RFC-4 principle 1).
        SessionUnknown() => const Scaffold(),
        SessionSignedOut(:final expired) => BlocProvider(
          create: (context) => LoginBloc(context.read<AuthRepository>()),
          child: LoginScreen(sessionExpired: expired),
        ),
        SessionSignedIn(:final session) => HomeScreen(
          session: session,
          work: work,
          sync: sync,
        ),
      },
    );
  }
}
