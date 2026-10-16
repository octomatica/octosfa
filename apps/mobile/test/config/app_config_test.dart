import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/config/app_config.dart';

void main() {
  test('accepts an http(s) address and drops a trailing slash', () {
    expect(
      AppConfig.parse('https://api.example.test/').apiBaseUrl,
      'https://api.example.test',
    );
    expect(
      AppConfig.parse('http://localhost:3000').apiBaseUrl,
      'http://localhost:3000',
    );
  });

  for (final bad in [
    '',
    'localhost:3000',
    'ftp://api.example.test',
    '/api',
    'http://',
  ]) {
    test(
      'rejects "$bad"',
      () => expect(() => AppConfig.parse(bad), throwsStateError),
    );
  }

  test(
    'Sentry: a DSN turns reporting on; the environment defaults to local',
    () {
      final on = AppConfig.parse(
        'https://api.example.test',
        sentryDsn: 'https://public@o1.ingest.sentry.io/2',
        sentryEnvironment: 'staging',
      );
      expect(on.sentryDsn, 'https://public@o1.ingest.sentry.io/2');
      expect(on.sentryEnvironment, 'staging');
      final off = AppConfig.parse('https://api.example.test');
      expect(off.sentryDsn, isNull);
      expect(off.sentryEnvironment, 'local');
    },
  );

  test('a DSN that is not an https URL is rejected without its value', () {
    expect(
      () => AppConfig.parse('https://api.example.test', sentryDsn: 'secret-x'),
      throwsA(
        isA<StateError>().having(
          (e) => e.message,
          'message',
          allOf(contains('SENTRY_DSN'), isNot(contains('secret-x'))),
        ),
      ),
    );
  });

  test('a test build without --dart-define fails with a hint', () {
    expect(
      AppConfig.fromEnvironment,
      throwsA(
        isA<StateError>().having(
          (e) => e.message,
          'message',
          contains('config/'),
        ),
      ),
    );
  });

  for (final name in ['local', 'staging']) {
    test('config/$name.json is a valid build configuration', () {
      final values =
          jsonDecode(File('config/$name.json').readAsStringSync()) as Map;
      expect(
        () => AppConfig.parse(values['API_BASE_URL'] as String),
        returnsNormally,
      );
    });
  }
}
