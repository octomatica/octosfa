import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';

import '../api/generated/export.dart';
import '../auth/session.dart';
import '../chat/chat_presence.dart';
import '../l10n/language.dart';
import 'push_data.dart';
import 'push_messaging.dart';

/// The push token of this installation on the server (ADR-0116 p. 3).
abstract interface class PushTokens {
  /// `PUT /me/push-token`: repeatable; [platform] `android` | `ios`, [locale] `en` | `ru`.
  Future<void> save(String token, String platform, String locale);

  /// `DELETE /me/push-token`.
  Future<void> remove();
}

/// [PushTokens] over the mobile API.
class ApiPushTokens implements PushTokens {
  const ApiPushTokens(this._api);

  final FallbackClient _api;

  @override
  Future<void> save(String token, String platform, String locale) =>
      _api.putApiMobileV1MePushToken(
        body: PushTokenRequestInput(
          token: token,
          platform: PushTokenRequestInputPlatform.fromJson(platform),
          locale: PushTokenRequestInputLocale.fromJson(locale),
        ),
      );

  @override
  Future<void> remove() => _api.deleteApiMobileV1MePushToken();
}

/// The Android channels of visible pushes (`PushChannel`) in the language of [l10n]: the user mutes
/// each in the system's settings (ADR-0116 p. 9).
PushChannelNames pushChannelNames(AppLocalizations l10n) => {
  PushChannel.tasks.json: (
    name: l10n.pushChannelTasks,
    description: l10n.pushChannelTasksDescription,
  ),
  PushChannel.messages.json: (
    name: l10n.pushChannelMessages,
    description: l10n.pushChannelMessagesDescription,
  ),
  PushChannel.announcements.json: (
    name: l10n.pushChannelAnnouncements,
    description: l10n.pushChannelAnnouncementsDescription,
  ),
};

/// Push in the app (ADR-0116 p. 9, ADR-0118):
///
/// - **Token.** Sent with the language of the interface after sign-in, at every start (the server
///   clears the token when the user is deactivated, and the app does not know when the user comes
///   back), when FCM renews it, when the language changes and on return to the app if it did not go
///   yet. A failed request is not an error: offline, it goes on the next [refresh]. Before sign-out
///   it is deleted on the server and at FCM ([signingOut]).
/// - **Foreground.** The system shows nothing in the foreground, so the app shows a visible push
///   itself, except a message of the chat open on the screen ([ChatPresence]). A push that asks
///   for a sync (`sync`, a new task) starts a session at once.
/// - **Taps.** A tap on a notification, the system's or the app's, gives a [PushTarget] to the main
///   screen ([takePending], [targets]); only while a user is signed in.
/// - Unknown or broken data is skipped ([parsePush]).
class PushService implements PushTaps {
  PushService({
    required this._messaging,
    required this._tokens,
    required this._notices,
    required this._presence,
    required this._platform,
    required this._locale,
    required this._sync,
    this.onError,
    this.signOutTimeout = const Duration(seconds: 5),
  });

  final PushMessaging _messaging;
  final PushTokens _tokens;
  final PushNotices _notices;
  final ChatPresence _presence;
  final String _platform;
  final String Function() _locale;
  final Future<void> Function() _sync;

  /// Unexpected errors (Sentry in the app); a request without network is not one.
  final void Function(Object error, StackTrace stack)? onError;

  /// How long sign-out waits for the token to be deleted; offline it signs out anyway.
  final Duration signOutTimeout;

  final _subscriptions = <StreamSubscription<Object?>>[];
  final _targets = StreamController<PushTarget>.broadcast();
  Session? _session;

  /// Signed in or out is known: a tap before that (the one that started the app) waits for it.
  bool _sessionKnown = false;
  PushTarget? _pending;

  /// `user|token|locale` the server has: not sent again in this start of the app.
  String? _sent;
  Future<void>? _registering;
  bool _again = false;

  /// The chat the app shows for [presence]; the Messenger of the session shares it.
  ChatPresence get presence => _presence;

  /// Follows the pushes and the taps, and takes the tap that started the app.
  Future<void> start() async {
    _subscriptions.addAll([
      _messaging.tokenRefreshes.listen((_) {
        _sent = null;
        unawaited(refresh());
      }),
      _messaging.foreground.listen((m) => unawaited(_received(m))),
      _messaging.opened.listen((m) => _tapped(m.data)),
      _notices.taps.listen(_tappedPayload),
    ]);
    try {
      final initial = await _messaging.initialOpened();
      if (initial != null) _tapped(initial.data);
      final payload = await _notices.launchPayload();
      if (payload != null) _tappedPayload(payload);
    } catch (error, stack) {
      onError?.call(error, stack);
    }
  }

  /// A user is signed in (at start or after sign-in): the token goes to the server.
  Future<void> signedIn(Session session) {
    if (_session?.user.id != session.user.id) _sent = null;
    _session = session;
    _sessionKnown = true;
    return refresh();
  }

  /// Sends the token if the server does not have it with this user and language yet.
  Future<void> refresh() {
    if (_registering != null) {
      _again = true;
      return _registering!;
    }
    return _registering = _register().whenComplete(() {
      _registering = null;
      if (_again) {
        _again = false;
        unawaited(refresh());
      }
    });
  }

  Future<void> _register() async {
    final session = _session;
    if (session == null) return;
    try {
      final token = await _messaging.token();
      if (token == null) return;
      final locale = _locale();
      final key = '${session.user.id}|$token|$locale';
      if (key == _sent) return;
      await _tokens.save(token, _platform, locale);
      // Signed out meanwhile: the next sign-in sends it again.
      if (identical(_session, session)) _sent = key;
    } on DioException {
      // Offline or refused (a revoked device): tried again on the next refresh.
    } catch (error, stack) {
      // iOS before APNs gives a token, a plugin failure: tried again on the next refresh.
      onError?.call(error, stack);
    }
  }

  /// Before sign-out (ADR-0060): the token is deleted on the server, while the session still
  /// works, and at FCM, so this phone gets nothing of this user (P-5). Waits at most
  /// [signOutTimeout]; the server clears the token at sign-out anyway. From here on nothing is sent
  /// for the leaving user: a token sent meanwhile would outlive the deleted one.
  Future<void> signingOut() async {
    _session = null;
    _sent = null;
    _again = false;
    Future<void> quietly(Future<void> Function() call) async {
      try {
        await call();
      } on DioException {
        // Offline: the server clears the token when it revokes the session.
      } catch (error, stack) {
        onError?.call(error, stack);
      }
    }

    Future<void> delete() async {
      // A token being sent goes first, or the deletion would come before it.
      await _registering;
      await Future.wait([
        quietly(_tokens.remove),
        quietly(_messaging.deleteToken),
      ]);
    }

    try {
      await delete().timeout(signOutTimeout);
    } on TimeoutException {
      // Signed out on the phone all the same.
    }
  }

  /// Nobody is signed in: no pushes are shown or opened, those on the screen go.
  Future<void> signedOut() async {
    _session = null;
    _sessionKnown = true;
    _sent = null;
    _pending = null;
    try {
      await _notices.clearAll();
    } catch (error, stack) {
      onError?.call(error, stack);
    }
  }

  /// Taps for the main screen: take the target with [takePending] (it may have come before).
  @override
  Stream<PushTarget> get targets => _targets.stream;

  /// The tapped target not opened yet, once. The main screen of a signed-in user takes it when it
  /// opens: a tap that started the app came before the session was read.
  @override
  PushTarget? takePending() {
    final pending = _pending;
    _pending = null;
    return pending;
  }

  /// The Android channels in the app's language (at start and when the language changes).
  Future<void> createChannels(PushChannelNames channels) async {
    try {
      await _notices.createChannels(channels);
    } catch (error, stack) {
      onError?.call(error, stack);
    }
  }

  Future<void> _received(PushMessage message) async {
    final push = parsePush(message.data);
    if (push == null || _session == null) return;
    if (asksSync(push)) unawaited(_syncQuietly());
    final channel = channelOf(push);
    final title = message.title;
    final body = message.body;
    if (channel == null || title == null) return;
    final chat = chatOf(push);
    if (chat != null && _presence.isOpen(chat)) return;
    try {
      await _notices.show(
        PushNotice(
          id: noticeId(push),
          title: title,
          body: body ?? '',
          channel: channel.json,
          group: chat,
          payload: jsonEncode(push.toJson()),
        ),
      );
    } catch (error, stack) {
      onError?.call(error, stack);
    }
  }

  Future<void> _syncQuietly() async {
    try {
      await _sync();
    } catch (error, stack) {
      onError?.call(error, stack);
    }
  }

  void _tappedPayload(String payload) {
    try {
      final json = jsonDecode(payload);
      if (json is Map<String, Object?>) _tapped(json);
    } on FormatException {
      // Not a push of this app.
    }
  }

  void _tapped(Map<String, Object?> data) {
    final push = parsePush(data);
    if (push == null || (_sessionKnown && _session == null)) return;
    final target = PushTarget.of(push);
    if (target == null) return;
    _pending = target;
    if (_session != null) _targets.add(target);
  }

  Future<void> dispose() async {
    for (final s in _subscriptions) {
      await s.cancel();
    }
    // Not awaited: its future waits for the done event of every listener.
    unawaited(_targets.close());
  }
}
