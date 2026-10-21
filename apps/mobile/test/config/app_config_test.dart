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

  test('the map tile key: set from the build, empty — no tiles (ADR-0048)', () {
    expect(
      AppConfig.parse(
        'https://api.example.test',
        stadiaMapsApiKey: ' key-1 ',
      ).stadiaMapsApiKey,
      'key-1',
    );
    expect(
      AppConfig.parse('https://api.example.test').stadiaMapsApiKey,
      isNull,
    );
    // Not in config/*.json: the key is a secret of the build, like the DSN.
    for (final file in Directory('config').listSync().whereType<File>()) {
      expect(file.readAsStringSync(), isNot(contains('STADIA_MAPS_API_KEY')));
    }
  });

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

  Map<String, Object?> readConfig(String name) =>
      jsonDecode(File('config/$name.json').readAsStringSync())
          as Map<String, Object?>;

  AppConfig parseFile(String name, {String? flavor}) {
    final values = readConfig(name);
    return AppConfig.parse(
      values['API_BASE_URL']! as String,
      sentryEnvironment: (values['SENTRY_ENVIRONMENT'] as String?) ?? '',
      flavor: flavor,
    );
  }

  test('the staging flavor takes the staging API and Sentry environment', () {
    final config = parseFile('staging', flavor: AppConfig.stagingFlavor);
    expect(config.apiBaseUrl, 'https://api.staging.sfa.octomatica.io');
    expect(config.sentryEnvironment, 'staging');
  });

  test('the staging flavor with another configuration does not start', () {
    expect(
      () => parseFile('local', flavor: AppConfig.stagingFlavor),
      throwsA(
        isA<StateError>().having(
          (e) => e.message,
          'message',
          contains('config/staging.json'),
        ),
      ),
    );
    expect(
      () => AppConfig.parse(
        'https://api.staging.sfa.octomatica.io',
        flavor: AppConfig.stagingFlavor,
      ),
      throwsStateError,
    );
  });

  test('the normal app may point at staging or at a local API', () {
    for (final flavor in [null, 'production']) {
      expect(parseFile('staging', flavor: flavor).sentryEnvironment, 'staging');
      expect(parseFile('local', flavor: flavor).sentryEnvironment, 'local');
    }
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
