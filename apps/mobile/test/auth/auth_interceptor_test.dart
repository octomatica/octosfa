import 'dart:async';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/auth/auth_errors.dart';

import '../helpers/fake_api.dart';

/// Any authorised endpoint; slice 0 has none yet, sync arrives in slice 1.
const protectedPath = '/api/mobile/v1/projects/p/sync/pull';

void main() {
  late Directory dir;
  late AuthHarness h;
  late List<String?> seenTokens;

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_interceptor_test');
    h = await AuthHarness.create(directory: dir);
    h.api.routes[loginPath] = (_, _) => FakeReply(200, loginBody());
    await h.auth.login('field@example.test', 'secret');
    seenTokens = [];
    // Accepts only the newest access token.
    h.api.routes[protectedPath] = (request, _) {
      final header = request.headers['Authorization'] as String?;
      seenTokens.add(header);
      return header == 'Bearer ${h.auth.currentAccessToken}'
          ? const FakeReply(200, {'ok': true})
          : FakeReply(401, error(401, 'expired'));
    };
  });

  tearDown(() async {
    await h.dispose();
    dir.deleteSync(recursive: true);
  });

  test('adds the access token from memory', () async {
    final response = await h.apiDio.post<Map<String, Object?>>(protectedPath);

    expect(response.data, {'ok': true});
    expect(seenTokens, ['Bearer access-1']);
    expect(h.api.count(refreshPath), 0);
  });

  test('an expired access token is refreshed before the request', () async {
    h.api.routes[refreshPath] = (_, _) =>
        FakeReply(200, tokensBody('access-2', 'refresh-2'));
    h.clock.now = h.clock.now.add(const Duration(minutes: 15));

    await h.apiDio.post<Object?>(protectedPath);

    expect(seenTokens, ['Bearer access-2']);
  });

  test(
    'S0-M3: on 401 refreshes and repeats the request without the login screen',
    () async {
      var rejectFirst = true;
      h.api.routes[protectedPath] = (request, _) {
        seenTokens.add(request.headers['Authorization'] as String?);
        if (rejectFirst) {
          rejectFirst = false;
          return FakeReply(401, error(401, 'revoked access'));
        }
        return const FakeReply(200, {'ok': true});
      };
      h.api.routes[refreshPath] = (_, _) =>
          FakeReply(200, tokensBody('access-2', 'refresh-2'));

      final response = await h.apiDio.post<Map<String, Object?>>(protectedPath);

      expect(response.data, {'ok': true});
      expect(seenTokens, ['Bearer access-1', 'Bearer access-2']);
      expect(await h.store.readRefreshToken(), 'refresh-2');
    },
  );

  test(
    'S0-M3: refresh rejected -> the request fails and the session ends',
    () async {
      h.api.routes[protectedPath] = (_, _) =>
          FakeReply(401, error(401, 'revoked'));
      h.api.routes[refreshPath] = (_, _) =>
          FakeReply(401, error(401, 'revoked'));
      final expired = expectLater(h.auth.sessionExpired, emits(null));

      await expectLater(
        h.apiDio.post<Object?>(protectedPath),
        throwsA(
          isA<DioException>().having(
            (e) => e.response?.statusCode,
            'status',
            401,
          ),
        ),
      );
      await expired;
      expect(await h.store.readRefreshToken(), isNull);
    },
  );

  test('a request is repeated once at most', () async {
    h.api.routes[protectedPath] = (_, _) =>
        FakeReply(401, error(401, 'always'));
    h.api.routes[refreshPath] = (_, _) =>
        FakeReply(200, tokensBody('access-2', 'refresh-2'));

    await expectLater(
      h.apiDio.post<Object?>(protectedPath),
      throwsA(isA<DioException>()),
    );
    expect(h.api.count(protectedPath), 2);
    expect(h.api.count(refreshPath), 1);
  });

  test('parallel 401s share one refresh', () async {
    final gate = Completer<void>();
    h.api.routes[refreshPath] = (_, _) async {
      await gate.future;
      return FakeReply(200, tokensBody('access-2', 'refresh-2'));
    };
    // The API already rejects access-1 while the app still thinks it is valid.
    h.api.routes[protectedPath] = (request, _) {
      final header = request.headers['Authorization'];
      return header == 'Bearer access-2'
          ? const FakeReply(200, {'ok': true})
          : FakeReply(401, error(401, 'expired'));
    };

    final all = Future.wait(
      List.generate(3, (_) => h.apiDio.post<Object?>(protectedPath)),
    );
    await Future<void>.delayed(Duration.zero);
    gate.complete();

    expect(await all, hasLength(3));
    expect(h.api.count(refreshPath), 1);
  });

  test('a 401 after another request refreshed uses the new token without a second refresh', () async {
    h.api.routes[refreshPath] = (_, _) =>
        FakeReply(200, tokensBody('access-2', 'refresh-2'));
    // Simulates a request that was sent with access-1 and came back after the refresh.
    await h.auth.refresh();
    final stale = RequestOptions(
      path: protectedPath,
      method: 'POST',
      headers: {'Authorization': 'Bearer access-1'},
    );
    seenTokens.clear();

    final response = await h.apiDio.fetch<Object?>(stale);

    expect(response.statusCode, 200);
    expect(h.api.count(refreshPath), 1);
  });

  test('no network while refreshing -> the request fails with a network error, session kept', () async {
    h.api.routes[refreshPath] = (_, _) => const FakeReply.offline();
    h.clock.now = h.clock.now.add(const Duration(minutes: 15));

    await expectLater(
      h.apiDio.post<Object?>(protectedPath),
      throwsA(
        isA<DioException>().having(isNetworkError, 'network error', isTrue),
      ),
    );
    expect(await h.store.readRefreshToken(), 'refresh-1');
  });

  test('signed out -> the request fails before reaching the API', () async {
    h.api.routes[refreshPath] = (_, _) => FakeReply(401, error(401, 'revoked'));
    h.clock.now = h.clock.now.add(const Duration(minutes: 15));
    await expectLater(
      h.auth.refresh(),
      throwsA(isA<SessionExpiredException>()),
    );

    await expectLater(
      h.apiDio.post<Object?>(protectedPath),
      throwsA(
        isA<DioException>().having(
          (e) => e.error,
          'error',
          isA<SessionExpiredException>(),
        ),
      ),
    );
    expect(h.api.count(protectedPath), 0);
  });
}
