import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:sentry_flutter/sentry_flutter.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/config/app_config.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/errors/error_reporting.dart';

/// Keeps the events of the envelopes instead of sending them.
class _Transport implements Transport {
  final events = <Map<String, dynamic>>[];

  @override
  Future<SentryId?> send(SentryEnvelope envelope) async {
    for (final item in envelope.items) {
      if (item.header.type == 'event') {
        events.add(
          jsonDecode(utf8.decode(await item.dataFactory()))
              as Map<String, dynamic>,
        );
      }
    }
    return SentryId.newId();
  }
}

const _jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1MSJ9.c2lnbmF0dXJl';

/// Task 0.11: S0-E1 (errors reach Sentry with environment and project) and S0-E2 (no passwords,
/// tokens, Authorization, emails or names in an event).
void main() {
  group('scrubEvent', () {
    test('keeps only the user id; drops the request and the device name', () {
      final event = SentryEvent(
        user: SentryUser(id: 'u1', email: 'anna@example.test', name: 'Anna'),
        request: SentryRequest(
          url: 'https://api.example.test/x',
          headers: {'Authorization': 'Bearer $_jwt'},
        ),
        contexts: Contexts(device: SentryDevice(name: "Anna's phone")),
      );
      final out = scrubEvent(event, Hint());
      expect(out.user?.toJson(), {'id': 'u1'});
      expect(out.request, isNull);
      expect(out.contexts.device?.name, isNull);
      expect(
        scrubEvent(
          SentryEvent(user: SentryUser(email: 'a@b.test')),
          Hint(),
        ).user,
        isNull,
      );
    });

    test('the map tile key in a URL is cut out (ADR-0048)', () {
      expect(
        scrubText(
          'HTTP 401: https://tiles.stadiamaps.com/tiles/alidade_smooth/1/2/3.png'
          '?api_key=abc-123&x=1 and "api_key=K2"',
        ),
        'HTTP 401: https://tiles.stadiamaps.com/tiles/alidade_smooth/1/2/3.png'
        '?api_key=[Filtered]&x=1 and "api_key=[Filtered]"',
      );
      expect(scrubText('no key here'), 'no key here');
    });

    test('emails and tokens in messages, exceptions and breadcrumbs', () {
      final event = SentryEvent(
        message: SentryMessage(
          'failed for anna@example.test',
          params: ['anna@example.test'],
        ),
        exceptions: [
          SentryException(
            type: 'StateError',
            value: 'token $_jwt, Bearer abc.def',
          ),
          SentryException(type: 'Error', value: null),
        ],
        breadcrumbs: [
          Breadcrumb(
            message: 'signed in as anna@example.test',
            data: {
              'url': 'https://api.example.test/a?token=t',
              'refreshToken': 'r',
              'nested': {
                'password': 'p',
                'list': ['anna@example.test'],
              },
              // ADR-0042: the raw database key of `PUT /db-keys/{db_id}`.
              'body': {'key': 'ab' * 32, 'key_count': 2},
            },
          ),
        ],
      );
      final out = scrubEvent(event, Hint());
      expect(out.message?.formatted, 'failed for $filtered');
      expect(out.message?.params, isNull);
      expect(out.exceptions?.first.value, 'token $filtered, $filtered');
      final crumb = out.breadcrumbs!.single;
      expect(crumb.message, 'signed in as $filtered');
      expect(crumb.data, {
        'url': 'https://api.example.test/a',
        'refreshToken': filtered,
        'nested': {
          'password': filtered,
          'list': [filtered],
        },
        'body': {'key': filtered, 'key_count': 2},
      });
      expect(scrubBreadcrumb(null, Hint()), isNull);
      expect(
        scrubBreadcrumb(Breadcrumb(category: 'navigation'), Hint())?.category,
        'navigation',
      );
    });
  });

  test('without a DSN the app runs without Sentry', () async {
    var ran = false;
    await ErrorReporting.run(
      AppConfig.parse('https://api.example.test'),
      () => ran = true,
    );
    expect(ran, isTrue);
    expect(Sentry.isEnabled, isFalse);
  });

  group('Sentry with a test transport', () {
    late _Transport transport;

    setUp(() async {
      transport = _Transport();
      await Sentry.init((options) {
        ErrorReporting.configure(
          options,
          AppConfig.parse(
            'https://api.example.test',
            sentryDsn: 'https://public@sentry.example.test/1',
            sentryEnvironment: 'staging',
          ),
        );
        options
          ..release = 'io.octomatica.sfa@1.0.0+1'
          ..transport = transport;
      });
    });

    tearDown(Sentry.close);

    Future<Map<String, dynamic>> reported(Object error) async {
      await Sentry.captureException(error);
      expect(transport.events, hasLength(1));
      return transport.events.single;
    }

    const session = Session(
      user: UserRow(id: 'u1', name: 'Anna Field', email: 'anna@example.test'),
      project: ProjectRow(id: 'p1', name: 'Demo Merch'),
    );

    test(
      'S0-E1: environment, release, user id and project of the session',
      () async {
        await ErrorReporting.setSession(session);
        final event = await reported(
          StateError('sync failed for anna@example.test'),
        );
        expect(event['environment'], 'staging');
        expect(event['release'], 'io.octomatica.sfa@1.0.0+1');
        expect(event['tags'], containsPair('project', 'p1'));
        expect(event['user'], {'id': 'u1'});
        // S0-E2: neither the email nor the name of the user.
        final text = jsonEncode(event);
        expect(text, isNot(contains('anna@example.test')));
        expect(text, isNot(contains('Anna Field')));
      },
    );

    test('signed out: no user and no project tag', () async {
      await ErrorReporting.setSession(session);
      await ErrorReporting.setSession(null);
      final event = await reported(StateError('x'));
      expect(event['user'], isNull);
      expect((event['tags'] as Map?) ?? {}, isNot(contains('project')));
    });
  });
}
