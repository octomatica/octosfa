import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../auth/initial_login.dart';
import '../auth/sign_out_reason.dart';
import '../features/login/login_bloc.dart';
import '../features/login/login_screen.dart';
import '../l10n/language.dart';
import '../security/secure_store.dart';
import '../ui/tokens/tokens.dart';
import '../ui/widgets/status_message.dart';
import 'app.dart';
import 'dependencies.dart';

/// Opens the app's dependencies, then shows [SfaApp]. If the secure storage of the OS cannot be
/// read, it says so and offers to try again: nothing is deleted and no new key is made
/// (ADR-0012 p. 1, S1-M3). If the data is there but its key is not, it asks to sign in and brings
/// the key back from the server (ADR-0042 p. 8, S3-9), then opens the app signed in. Taken off the
/// screen (a host app switching to its own screens, ADR-0145 p. 2), it closes the dependencies.
class AppLoader extends StatefulWidget {
  const AppLoader({
    super.key,
    required this.create,
    this.language,
    this.initialLogin,
    this.onSignedOut,
    this.onSignedIn,
  });

  final Future<AppDependencies> Function() create;

  /// The language of the interface (ADR-0094); null — the phone's.
  final LanguageController? language;

  /// As [SfaApp.initialLogin]; the unlock sign-in takes it too.
  final SfaLogin? initialLogin;

  /// As [SfaApp.onSignedOut].
  final void Function(SfaSignOutReason reason)? onSignedOut;

  /// As [SfaApp.onSignedIn].
  final void Function()? onSignedIn;

  @override
  State<AppLoader> createState() => _AppLoaderState();
}

class _AppLoaderState extends State<AppLoader> {
  late Future<AppDependencies> _dependencies = _create();

  // Handled by the FutureBuilder, which subscribes only at the next build.
  Future<AppDependencies> _create() => widget.create()..ignore();

  void _retry() {
    setState(() {
      _dependencies = _create();
    });
  }

  @override
  void dispose() {
    // The database, the sync and the clients go with the screen: a host app may start OctoSFA
    // again later, over the same files.
    unawaited(
      _dependencies.then((deps) => deps.dispose(), onError: (Object _) {}),
    );
    super.dispose();
  }

  /// The screens before the app opens follow the chosen language too.
  Widget _app(Widget home) {
    final language = widget.language;
    return MaterialApp(
      debugShowCheckedModeBanner: false,
      theme: SfaTheme.light(),
      darkTheme: SfaTheme.dark(),
      locale: language?.value.locale,
      localizationsDelegates: AppLocalization.delegates,
      supportedLocales: AppLocalization.locales,
      localeListResolutionCallback: resolveLanguage,
      home: home,
    );
  }

  @override
  Widget build(BuildContext context) => FutureBuilder<AppDependencies>(
    future: _dependencies,
    builder: (context, snapshot) {
      final deps = snapshot.data;
      if (deps != null) {
        return SfaApp(
          auth: deps.auth,
          work: deps.work,
          sync: deps.sync,
          background: deps.background,
          reminder: deps.reminder,
          push: deps.push,
          language: widget.language,
          initialLogin: widget.initialLogin,
          onSignedOut: widget.onSignedOut,
          onSignedIn: widget.onSignedIn,
        );
      }
      final error = snapshot.error;
      if (error == null) return const SizedBox.shrink();
      final recovery = error is DatabaseLockedException ? error.recovery : null;
      if (recovery != null) {
        return _app(
          BlocProvider(
            create: (_) => LoginBloc.using(recovery.signIn),
            child: LoginScreen(
              unlock: true,
              onSignedIn: (_) => _retry(),
              initialLogin: widget.initialLogin,
            ),
          ),
        );
      }
      if (error is! KeyStoreException) {
        FlutterError.reportError(
          FlutterErrorDetails(exception: error, stack: snapshot.stackTrace),
        );
      }
      return _app(StartupErrorScreen(onRetry: _retry));
    },
  );
}

/// The app could not open its data. Nothing is lost; trying again usually helps.
class StartupErrorScreen extends StatelessWidget {
  const StartupErrorScreen({super.key, required this.onRetry});

  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) => Scaffold(
    body: SafeArea(
      child: Padding(
        padding: const EdgeInsets.all(SfaSpacing.l),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            StatusMessage(
              status: SfaStatus.error,
              text: context.l10n.startupError,
            ),
            const SizedBox(height: SfaSpacing.xl),
            FilledButton(
              key: const Key('startup.retry'),
              onPressed: onRetry,
              child: Text(context.l10n.tryAgain),
            ),
          ],
        ),
      ),
    ),
  );
}
