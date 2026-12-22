import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:logging/logging.dart';
import 'package:sentry_flutter/sentry_flutter.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/app/version.dart';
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

  group('#38: contexts, extra data, tags, names and refresh tokens', () {
    test(
      'a name under `name` is filtered; the typed contexts of the SDK stay',
      () {
        final event = SentryEvent(
          contexts: Contexts(
            operatingSystem: SentryOperatingSystem(name: 'Android'),
            device: SentryDevice(name: "Anna's phone", model: 'Pixel'),
          ),
          // ignore: deprecated_member_use
          extra: {
            'name': 'Anna Field',
            'user': {'id': 'u1', 'name': 'Anna Field', 'email': 'a@b.test'},
            'members': [
              {'name': 'Ivan Petrov', 'display_name': 'Ivan'},
            ],
            'note': 'for anna@example.test',
            'count': 2,
          },
          tags: {
            'project': 'p1',
            'note': 'for anna@example.test',
            'name': 'Anna',
            'refreshToken': 'r',
          },
        );
        event.contexts['member'] = {'id': 'u1', 'name': 'Anna Field'};
        event.contexts['os_info'] = {
          'os': {'name': 'Android'},
        };
        event.contexts['session'] = {'id': 's1'};
        event.contexts['label'] = 'mail anna@example.test';
        final out = scrubEvent(event, Hint());
        expect(out.contexts.operatingSystem?.name, 'Android');
        expect(out.contexts.device?.name, isNull);
        expect(out.contexts.device?.model, 'Pixel');
        expect(out.contexts['member'], {'id': 'u1', 'name': filtered});
        expect(out.contexts['os_info'], {
          'os': {'name': 'Android'},
        });
        expect(out.contexts['session'], filtered);
        expect(out.contexts['label'], 'mail $filtered');
        // ignore: deprecated_member_use
        expect(out.extra, {
          'name': filtered,
          'user': {'id': 'u1', 'name': filtered, 'email': filtered},
          'members': [
            {'name': filtered, 'display_name': filtered},
          ],
          'note': 'for $filtered',
          'count': 2,
        });
        expect(out.tags, {
          'project': 'p1',
          'note': 'for $filtered',
          'name': filtered,
          'refreshToken': filtered,
        });
      },
    );

    test('a refresh token is cut out of text; UUIDs and other words stay', () {
      final token = '${'Ab1_-' * 8}Ab1';
      expect(token, hasLength(43));
      expect(scrubText('refresh $token failed'), 'refresh $filtered failed');
      expect(scrubText('"$token"'), '"$filtered"');
      const constraint =
          'constraint "project_membership_project_user_role_unique"';
      expect(scrubText(constraint), constraint);
      const id = '0b9f3c1e-7d2a-4c55-9e0b-3f1a2b4c5d6e';
      final near = '${'a' * 42} ${'b' * 44}';
      expect(scrubText('no session $id $near'), 'no session $id $near');
    });

    test('the template of a message is scrubbed too', () {
      final out = scrubEvent(
        SentryEvent(
          message: SentryMessage(
            'failed for anna@example.test',
            template: 'failed for anna@example.test',
          ),
        ),
        Hint(),
      );
      expect(out.message?.template, 'failed for $filtered');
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

    test(
      '#38: a name in a context of the scope does not reach Sentry',
      () async {
        // Built, not written: nothing in this file's source can then match.
        final person = ['Anna', 'Field'].join(' ');
        await Sentry.configureScope(
          (scope) => scope.setContexts('member', {'id': 'u1', 'name': person}),
        );
        final event = await reported(StateError('x'));
        expect(jsonEncode(event), isNot(contains(person)));
        expect((event['contexts'] as Map)['member'], {
          'id': 'u1',
          'name': filtered,
        });
        // The typed contexts of the SDK keep their names.
        expect(
          (event['contexts'] as Map)['os'],
          containsPair('name', isNotNull),
        );
      },
    );

    test(
      'ADR-0145 p. 5: events carry OctoSFA\'s version as sfa_version',
      () async {
        await ErrorReporting.tagVersion();
        final event = await reported(StateError('x'));
        expect(event['tags'], containsPair('sfa_version', sfaVersion));
      },
    );

    group('ADR-0147 p. 9: SEVERE records of package:logging', () {
      late Logger root;

      setUp(() {
        // A detached logger stands for Logger.root, so other tests' logs do not leak in.
        root = Logger.detached('root')..level = Level.ALL;
      });

      test('an error with its stack goes to Sentry, scrubbed', () async {
        final subscription = ErrorReporting.reportLogs(root: root);
        root.severe(
          'Failed to process captured photo for anna@example.test',
          StateError('codec failed'),
          StackTrace.current,
        );
        await ErrorReporting.flush();
        await subscription.cancel();

        final event = transport.events.single;
        expect(jsonEncode(event['exception']), contains('codec failed'));
        expect(event['tags'], containsPair('logger', 'root'));
        final text = jsonEncode(event);
        expect(text, contains('Failed to process captured photo'));
        expect(text, isNot(contains('anna@example.test')));
      });

      test('a message without an error goes as an error message', () async {
        final subscription = ErrorReporting.reportLogs(root: root);
        root.severe('Orientation sensor failed');
        await ErrorReporting.flush();
        await subscription.cancel();

        final event = transport.events.single;
        expect(
          jsonEncode(event['message']),
          contains('Orientation sensor failed'),
        );
        expect(event['level'], 'error');
      });

      test('records below SEVERE stay out', () async {
        final subscription = ErrorReporting.reportLogs(root: root);
        root
          ..warning('slow codec')
          ..info('opened');
        await ErrorReporting.flush();
        await subscription.cancel();

        expect(transport.events, isEmpty);
      });
    });

    test('signed out: no user and no project tag', () async {
      await ErrorReporting.setSession(session);
      await ErrorReporting.setSession(null);
      final event = await reported(StateError('x'));
      expect(event['user'], isNull);
      expect((event['tags'] as Map?) ?? {}, isNot(contains('project')));
    });
  });
}
