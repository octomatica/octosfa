/// OctoSFA as a package (ADR-0145): what a host app that embeds OctoSFA uses. The host owns
/// `runApp` and Sentry; it starts OctoSFA with [startSfa] and filters every event of the process
/// with [scrubEvent] and [scrubBreadcrumb].
library;

export 'app/start.dart' show SfaMode, startSfa;
export 'app/version.dart' show sfaVersion;
export 'auth/initial_login.dart' show SfaLogin;
export 'auth/sign_out_reason.dart' show SfaSignOutReason;
export 'background/background_tasks.dart' show SfaBackgroundTaskIds;
export 'errors/error_reporting.dart' show scrubBreadcrumb, scrubEvent;
