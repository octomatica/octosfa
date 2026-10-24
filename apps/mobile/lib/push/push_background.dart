import 'push_data.dart';

/// A push received while the app is not in the foreground (ADR-0116 p. 7, ADR-0120): the system
/// has shown a visible one by itself; a push that asks for a sync gets one.
///
/// - Android: [schedule]s the one-off sync task of the OS (WorkManager, with network). It runs the
///   same full session as the other tasks: in the live app if there is one, else on its own under
///   the process lock, never creating a database (ADR-0022, ADR-0046).
/// - iOS: the push wakes the app for about 30 seconds and a task scheduled now would run much
///   later, so the same session of the background task runs at once ([runNow]).
///
/// Unknown or broken data is skipped.
Future<void> backgroundPush(
  Map<String, Object?> data, {
  required bool ios,
  required Future<void> Function() schedule,
  required Future<void> Function() runNow,
  void Function(Object error, StackTrace stack)? onError,
}) async {
  final push = parsePush(data);
  if (push == null || !asksSync(push)) return;
  try {
    await (ios ? runNow() : schedule());
  } catch (error, stack) {
    onError?.call(error, stack);
  }
}
