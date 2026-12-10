import 'package:flutter/services.dart' show appFlavor;

/// Build configuration: which API the app talks to (local, staging) and where errors go.
///
/// Set at build time from a file in `config/`:
/// `fvm flutter run --dart-define-from-file=config/local.json`. The Sentry DSN and the map tile key
/// are secrets of the environment (ADR-0006, ADR-0048), not in `config/`: the build adds
/// `--dart-define=SFA_SENTRY_DSN=…` and `--dart-define=SFA_STADIA_MAPS_API_KEY=…`. Every name has
/// the `SFA_` prefix (ADR-0145 p. 6): a host app that embeds OctoSFA has its own Sentry names.
///
/// The flavor (`--flavor`) is the app's identity: `production` (default) is `io.octomatica.sfa`,
/// `staging` is the test build `io.octomatica.sfa.staging` (ADR-0013). Inside a host app the flavor
/// is the host's and means nothing here.
class AppConfig {
  const AppConfig({
    required this.apiBaseUrl,
    this.sentryDsn,
    this.sentryEnvironment = 'local',
    this.stagingBuild = false,
    this.stadiaMapsApiKey,
  });

  /// Reads the build's `--dart-define` values. Fails fast on a build without a configuration.
  /// [embedded]: OctoSFA inside a host app, whose flavor is not OctoSFA's (ADR-0145 p. 3).
  factory AppConfig.fromEnvironment({bool embedded = false}) => AppConfig.parse(
    const String.fromEnvironment('SFA_API_BASE_URL'),
    sentryDsn: const String.fromEnvironment('SFA_SENTRY_DSN'),
    sentryEnvironment: const String.fromEnvironment('SFA_SENTRY_ENVIRONMENT'),
    flavor: embedded ? null : appFlavor,
    stadiaMapsApiKey: const String.fromEnvironment('SFA_STADIA_MAPS_API_KEY'),
  );

  /// The flavor of the test build that must talk to staging.
  static const stagingFlavor = 'staging';

  /// Validates the API address: absolute http(s) URL without a trailing slash.
  ///
  /// An empty [sentryDsn] turns error reporting off; an empty [sentryEnvironment] is `local`; an
  /// empty [stadiaMapsApiKey] leaves the day map without tiles (grey, ADR-0048).
  /// The `staging` [flavor] accepts only the staging configuration: a test build that sits next to
  /// the normal app must not talk to another environment unnoticed.
  factory AppConfig.parse(
    String apiBaseUrl, {
    String sentryDsn = '',
    String sentryEnvironment = '',
    String? flavor,
    String stadiaMapsApiKey = '',
  }) {
    final uri = Uri.tryParse(apiBaseUrl);
    if (apiBaseUrl.isEmpty ||
        uri == null ||
        !uri.isAbsolute ||
        !(uri.scheme == 'http' || uri.scheme == 'https') ||
        uri.host.isEmpty) {
      throw StateError(
        'SFA_API_BASE_URL is not set or invalid ("$apiBaseUrl"): '
        'build with --dart-define-from-file=config/<env>.json',
      );
    }
    final dsn = Uri.tryParse(sentryDsn);
    if (sentryDsn.isNotEmpty &&
        (dsn == null || dsn.scheme != 'https' || dsn.host.isEmpty)) {
      // The value is not printed: it is a secret of the environment.
      throw StateError('SFA_SENTRY_DSN is not a Sentry DSN (https://…)');
    }
    if (flavor == stagingFlavor && sentryEnvironment != 'staging') {
      throw StateError(
        'The staging app (--flavor staging) is built with '
        '--dart-define-from-file=config/staging.json',
      );
    }
    return AppConfig(
      apiBaseUrl: apiBaseUrl.replaceFirst(RegExp(r'/+$'), ''),
      sentryDsn: sentryDsn.isEmpty ? null : sentryDsn,
      sentryEnvironment: sentryEnvironment.isEmpty
          ? 'local'
          : sentryEnvironment,
      stagingBuild: flavor == stagingFlavor,
      stadiaMapsApiKey: stadiaMapsApiKey.trim().isEmpty
          ? null
          : stadiaMapsApiKey.trim(),
    );
  }

  final String apiBaseUrl;

  /// Sentry project of the app; null — error reporting is off (local builds, tests).
  final String? sentryDsn;

  /// `staging`, `production`; tells environments apart in Sentry.
  final String sentryEnvironment;

  /// The test build `io.octomatica.sfa.staging` (flavor `staging`): it has the test hooks of the
  /// acceptance, such as deleting the database key (ADR-0042 p. 9).
  final bool stagingBuild;

  /// Key of the Stadia Maps tiles of the day map (RFC-4 «Карта дня», ADR-0048); null — the map
  /// shows a grey background and requests no tiles.
  final String? stadiaMapsApiKey;
}
