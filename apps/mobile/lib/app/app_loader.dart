import 'package:flutter/material.dart';

import '../security/secure_store.dart';
import '../ui/tokens/tokens.dart';
import '../ui/widgets/status_message.dart';
import 'app.dart';
import 'dependencies.dart';

/// Opens the app's dependencies, then shows [SfaApp]. If the secure storage of the OS cannot be
/// read, it says so and offers to try again: nothing is deleted and no new key is made
/// (ADR-0012 p. 1, S1-M3).
class AppLoader extends StatefulWidget {
  const AppLoader({super.key, required this.create});

  final Future<AppDependencies> Function() create;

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
        );
      }
      final error = snapshot.error;
      if (error == null) return const SizedBox.shrink();
      if (error is! KeyStoreException) {
        FlutterError.reportError(
          FlutterErrorDetails(exception: error, stack: snapshot.stackTrace),
        );
      }
      return MaterialApp(
        debugShowCheckedModeBanner: false,
        theme: SfaTheme.light(),
        darkTheme: SfaTheme.dark(),
        home: StartupErrorScreen(onRetry: _retry),
      );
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
            const StatusMessage(
              status: SfaStatus.error,
              text:
                  'The phone could not unlock the app data. Your visits are '
                  'safe. Try again; if it keeps failing, restart the phone.',
            ),
            const SizedBox(height: SfaSpacing.xl),
            FilledButton(
              key: const Key('startup.retry'),
              onPressed: onRetry,
              child: const Text('Try again'),
            ),
          ],
        ),
      ),
    ),
  );
}
