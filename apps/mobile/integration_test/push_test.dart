// Integration test of task P.5 on a device or emulator against the API in containers
// (integration_test/stack.sh): the push token of the phone goes to the server after sign-in, again
// when FCM renews it and when the language changes, and is deleted before sign-out (ADR-0116 p. 3,
// ADR-0120 p. 3; scenario P-5). FCM itself is faked: the emulator of CI has no Google services,
// and the worker sends nothing without its secret (ADR-0117).
//
//   integration_test/stack.sh up
//   fvm flutter test integration_test/push_test.dart --dart-define-from-file=integration_test/stack.json

import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:sfa/api/generated/export.dart';
import 'package:sfa/chat/chat_presence.dart';
import 'package:sfa/push/push_messaging.dart';
import 'package:sfa/push/push_service.dart';

import 'sync_stack.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('P-5: the token reaches the server and goes before sign-out', (
    tester,
  ) async {
    final stack = await Stack.create();
    final messaging = _Messaging();
    final tokens = _Recorded(ApiPushTokens(FallbackClient(stack.apiDio)));
    var locale = 'en';
    final push = PushService(
      messaging: messaging,
      tokens: tokens,
      notices: _Notices(),
      presence: ChatPresence(),
      platform: 'android',
      locale: () => locale,
      sync: () async {},
    );
    try {
      await push.start();
      final session = (await stack.auth.restore())!;
      await push.signedIn(session);
      messaging.renew('it-token-2');
      await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 200)),
      );
      await push.refresh();
      locale = 'ru';
      await push.refresh();
      await push.signingOut();
      expect(tokens.log, [
        'save it-token-1 en: ok',
        'save it-token-2 en: ok',
        'save it-token-2 ru: ok',
        'remove: ok',
      ]);
      expect(messaging.deleted, 1);

      // Signed out: the server refuses the token of a revoked session.
      await stack.auth.logout();
      await push.signedOut();
      await push.signedIn(session);
      expect(tokens.log.last, startsWith('save it-token-2 ru: '));
      expect(tokens.log.last, isNot(endsWith(': ok')));
    } finally {
      await push.dispose();
      await stack.dispose();
    }
  });
}

class _Recorded implements PushTokens {
  _Recorded(this._inner);

  final PushTokens _inner;
  final log = <String>[];

  Future<void> _record(String what, Future<void> Function() call) async {
    try {
      await call();
      log.add('$what: ok');
    } on Object catch (e) {
      // Refused (a status) or not sent at all (no session to send it with).
      log.add(
        '$what: ${e is DioException ? e.response?.statusCode : 'not sent'}',
      );
      rethrow;
    }
  }

  @override
  Future<void> save(String token, String platform, String locale) => _record(
    'save $token $locale',
    () => _inner.save(token, platform, locale),
  );

  @override
  Future<void> remove() => _record('remove', _inner.remove);
}

class _Messaging implements PushMessaging {
  String _token = 'it-token-1';
  int deleted = 0;
  final _refreshes = StreamController<String>.broadcast();

  void renew(String token) {
    _token = token;
    _refreshes.add(token);
  }

  @override
  Future<String?> token() async => _token;

  @override
  Stream<String> get tokenRefreshes => _refreshes.stream;

  @override
  Stream<PushMessage> get foreground => const Stream.empty();

  @override
  Stream<PushMessage> get opened => const Stream.empty();

  @override
  Future<PushMessage?> initialOpened() async => null;

  @override
  Future<void> deleteToken() async => deleted++;
}

class _Notices implements PushNotices {
  @override
  Future<void> createChannels(PushChannelNames channels) async {}

  @override
  Future<void> show(PushNotice notice) async {}

  @override
  Stream<String> get taps => const Stream.empty();

  @override
  Future<String?> launchPayload() async => null;

  @override
  Future<void> clearAll() async {}
}
