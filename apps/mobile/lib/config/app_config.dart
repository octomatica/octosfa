/// Build configuration: which API the app talks to (local, staging) and where errors go.
///
/// Set at build time from a file in `config/`:
/// `fvm flutter run --dart-define-from-file=config/local.json`. The Sentry DSN is a secret of the
/// environment (ADR-0006), not in `config/`: the build adds `--dart-define=SENTRY_DSN=…`.
class AppConfig {
  const AppConfig({
    required this.apiBaseUrl,
    this.sentryDsn,
    this.sentryEnvironment = 'local',
  });

  /// Reads the build's `--dart-define` values. Fails fast on a build without a configuration.
  factory AppConfig.fromEnvironment() => AppConfig.parse(
    const String.fromEnvironment('API_BASE_URL'),
    sentryDsn: const String.fromEnvironment('SENTRY_DSN'),
    sentryEnvironment: const String.fromEnvironment('SENTRY_ENVIRONMENT'),
  );

  /// Validates the API address: absolute http(s) URL without a trailing slash.
  ///
  /// An empty [sentryDsn] turns error reporting off; an empty [sentryEnvironment] is `local`.
  factory AppConfig.parse(
    String apiBaseUrl, {
    String sentryDsn = '',
    String sentryEnvironment = '',
  }) {
    final uri = Uri.tryParse(apiBaseUrl);
    if (apiBaseUrl.isEmpty ||
        uri == null ||
        !uri.isAbsolute ||
        !(uri.scheme == 'http' || uri.scheme == 'https') ||
        uri.host.isEmpty) {
      throw StateError(
        'API_BASE_URL is not set or invalid ("$apiBaseUrl"): '
        'build with --dart-define-from-file=config/<env>.json',
      );
    }
    final dsn = Uri.tryParse(sentryDsn);
    if (sentryDsn.isNotEmpty &&
        (dsn == null || dsn.scheme != 'https' || dsn.host.isEmpty)) {
      // The value is not printed: it is a secret of the environment.
      throw StateError('SENTRY_DSN is not a Sentry DSN (https://…)');
    }
    return AppConfig(
      apiBaseUrl: apiBaseUrl.replaceFirst(RegExp(r'/+$'), ''),
      sentryDsn: sentryDsn.isEmpty ? null : sentryDsn,
      sentryEnvironment: sentryEnvironment.isEmpty
          ? 'local'
          : sentryEnvironment,
    );
  }

  final String apiBaseUrl;

  /// Sentry project of the app; null — error reporting is off (local builds, tests).
  final String? sentryDsn;

  /// `staging`, `production`; tells environments apart in Sentry.
  final String sentryEnvironment;
}
