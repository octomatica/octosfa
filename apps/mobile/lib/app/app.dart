import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../auth/auth_repository.dart';
import '../features/login/login_bloc.dart';
import '../features/login/login_screen.dart';
import '../features/project/project_screen.dart';
import '../session/session_bloc.dart';
import '../ui/tokens/tokens.dart';

/// Root widget: theme from the tokens and the screen for the current session.
class SfaApp extends StatelessWidget {
  const SfaApp({super.key, required this.auth});

  final AuthRepository auth;

  @override
  Widget build(BuildContext context) {
    return RepositoryProvider.value(
      value: auth,
      child: BlocProvider(
        create: (_) => SessionBloc(auth)..add(const SessionStarted()),
        child: MaterialApp(
          title: 'OctoSFA',
          debugShowCheckedModeBanner: false,
          theme: SfaTheme.light(),
          darkTheme: SfaTheme.dark(),
          home: const _SessionGate(),
        ),
      ),
    );
  }
}

class _SessionGate extends StatelessWidget {
  const _SessionGate();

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
        SessionSignedIn(:final session) => ProjectScreen(session: session),
      },
    );
  }
}
