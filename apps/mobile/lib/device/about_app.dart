import 'device_registration.dart';

/// This installation as «Technical information» shows it to support: the device facts of the
/// registration (RFC-1 «Привязка к устройству») and the environment of the build.
class AboutApp {
  const AboutApp({
    required this.device,
    required this.environment,
    required this.apiBaseUrl,
  });

  /// Installation id, model, OS and app version, as sent at sign-in.
  final DeviceRegistrationSource device;

  /// `staging`, `production` or `local` (`AppConfig.sentryEnvironment`).
  final String environment;

  /// The API the build talks to.
  final String apiBaseUrl;
}
