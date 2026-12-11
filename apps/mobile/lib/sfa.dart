/// OctoSFA as a package (ADR-0145): what a host app that embeds OctoSFA uses. The host owns
/// `runApp` and Sentry; it starts OctoSFA with [startSfa] and filters every event of the process
/// with [scrubEvent] and [scrubBreadcrumb]. It registers [firebaseBackgroundPush], the one
/// background push handler of the process, at every start (ADR-0145 p. 11).
///
/// The host builds with `--dart-define=SFA_EMBEDDED=true`: the fonts and assets of OctoSFA are then
/// taken under `packages/sfa/` (ADR-0145 p. 7, `app/package_resources.dart`). It also passes its
/// Android small icon of OctoSFA's notifications: `--dart-define=SFA_NOTIFICATION_ICON=@drawable/<name>`.
library;

export 'app/mode.dart' show SfaMode;
export 'app/start.dart' show startSfa;
export 'app/version.dart' show sfaVersion;
export 'auth/initial_login.dart' show SfaLogin;
export 'auth/sign_out_reason.dart' show SfaSignOutReason;
export 'background/background_tasks.dart' show SfaBackgroundTaskIds;
export 'errors/error_reporting.dart' show scrubBreadcrumb, scrubEvent;
export 'push/firebase_push.dart' show firebaseBackgroundPush;
