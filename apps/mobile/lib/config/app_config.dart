/// Build configuration: which API the app talks to (local, staging).
///
/// Set at build time from a file in `config/`:
/// `fvm flutter run --dart-define-from-file=config/local.json`.
class AppConfig {
  const AppConfig({required this.apiBaseUrl});

  /// Reads the build's `--dart-define` values. Fails fast on a build without a configuration.
  factory AppConfig.fromEnvironment() =>
      AppConfig.parse(const String.fromEnvironment('API_BASE_URL'));

  /// Validates the API address: absolute http(s) URL without a trailing slash.
  factory AppConfig.parse(String apiBaseUrl) {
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
    return AppConfig(apiBaseUrl: apiBaseUrl.replaceFirst(RegExp(r'/+$'), ''));
  }

  final String apiBaseUrl;
}
