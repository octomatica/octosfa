import 'dart:async';

import 'package:flutter/foundation.dart' show visibleForTesting;
import 'package:package_info_plus/package_info_plus.dart';
import 'package:sentry_flutter/sentry_flutter.dart';

import '../auth/session.dart';
import '../config/app_config.dart';

/// Error reporting to Sentry (task 0.11, RFC-3 «Наблюдаемость и безопасность»).
///
/// Events carry the environment, the app version (`io.octomatica.sfa@<version>+<build>`, set by
/// the SDK) and the `project` tag of the signed-in user. The tenant is not known to the app: the
/// mobile API does not return it. Events never carry passwords, tokens, the Authorization header,
/// emails or names of people (S0-E2): no user but its id, no HTTP request context, emails and
/// tokens cut out of messages and breadcrumbs.
abstract final class ErrorReporting {
  /// Runs [app] under Sentry; without a DSN (local builds, tests) just runs it.
  static Future<void> run(
    AppConfig config,
    FutureOr<void> Function() app,
  ) async {
    if (config.sentryDsn == null) {
      await app();
      return;
    }
    await SentryFlutter.init(
      (options) => configure(options, config),
      appRunner: app,
    );
  }

  /// Runs [task] of a background isolate under Sentry, its events tagged `background`
  /// (ADR-0022 p. 5); without a DSN just runs it. Only the Dart SDK of this isolate: the native
  /// SDK belongs to the whole process, the app's isolate included, and stays untouched.
  static Future<void> runBackground(
    AppConfig config,
    Future<void> Function() task, {
    @visibleForTesting Transport? transport,
  }) async {
    if (config.sentryDsn == null) {
      await task();
      return;
    }
    final package = await _package();
    await Sentry.init((options) {
      configure(options, config);
      options
        ..release = package?.release
        ..dist = package?.buildNumber;
      if (transport != null) options.transport = transport;
    });
    await Sentry.configureScope((scope) => scope.setTag('background', 'true'));
    try {
      await task();
    } finally {
      // Reports made through a `void` callback (the sync's onError) are not awaited by anyone:
      // closing before they are sent loses them, and the OS freezes the worker soon after (#123).
      await flush();
      await Sentry.close();
    }
  }

  /// Reports not sent yet; [flush] waits for them.
  static final _pending = <Future<void>>{};

  /// Waits until every report made so far went through the transport, at most [timeout]: a
  /// report must not keep a background task of the OS alive without network.
  static Future<void> flush({
    Duration timeout = const Duration(seconds: 15),
  }) async {
    final deadline = DateTime.now().add(timeout);
    while (_pending.isNotEmpty) {
      final left = deadline.difference(DateTime.now());
      if (left <= Duration.zero) return;
      try {
        await Future.wait(_pending.toList()).timeout(left);
      } on TimeoutException {
        return;
      }
    }
  }

  /// The release as the app's events name it: `<package>@<version>+<build>`.
  static Future<({String release, String buildNumber})?> _package() async {
    try {
      final p = await PackageInfo.fromPlatform();
      return (
        release: '${p.packageName}@${p.version}+${p.buildNumber}',
        buildNumber: p.buildNumber,
      );
    } catch (_) {
      return null; // Events without a release rather than none.
    }
  }

  /// Options shared by the app and the tests: DSN, environment, scrubbing, errors only.
  static void configure(SentryOptions options, AppConfig config) {
    options
      ..dsn = config.sentryDsn
      ..environment = config.sentryEnvironment
      ..sendDefaultPii = false
      ..tracesSampleRate = null
      ..beforeSend = scrubEvent
      ..beforeBreadcrumb = scrubBreadcrumb;
  }

  /// The user id and the `project` tag of [session] on the events that follow; null clears them.
  static Future<void> setSession(Session? session) async =>
      Sentry.configureScope((scope) async {
        if (session == null) {
          await scope.setUser(null);
          await scope.removeTag('project');
        } else {
          await scope.setUser(SentryUser(id: session.user.id));
          await scope.setTag('project', session.project.id);
        }
      });

  /// An unexpected error caught by the app (e.g. in a sync session). No-op without Sentry. Safe
  /// to call without awaiting: [flush] waits for it.
  static Future<void> report(Object error, StackTrace stack) =>
      _track(Sentry.captureException(error, stackTrace: stack));

  static Future<void> _track(Future<Object?> sending) {
    late final Future<void> done;
    done = sending
        .then<void>((_) {}, onError: (Object _) {})
        .whenComplete(() => _pending.remove(done));
    _pending.add(done);
    return done;
  }

  /// A background task left the database alone: the database is missing, or its key is missing
  /// or wrong (ADR-0022 p. 4).
  static Future<void> backgroundSkipped(String reason) => _track(
    Sentry.captureMessage(
      'background sync skipped: $reason',
      level: SentryLevel.warning,
    ),
  );

  /// The local database was deleted because its key is lost (ADR-0012, ADR-0021 p. 11).
  static Future<void> databaseReset(String reason) => Sentry.captureMessage(
    'local database deleted: $reason',
    level: SentryLevel.warning,
  );
}

const filtered = '[Filtered]';

final _email = RegExp(r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}');

/// A JWT (three base64url parts) or a Bearer credential.
final _token = RegExp(r'\beyJ[\w-]+\.[\w-]+\.[\w-]+|\bBearer\s+[\w.~+/-]+=*');

/// Keys whose values never leave the app in an event, at any depth.
final _sensitiveKey = RegExp(
  r'pass(word)?|token|secret|authorization|cookie|session|e-?mail|'
  r'^(user_?name|full_?name|first_?name|last_?name)$|^dsn$|^key$',
  caseSensitive: false,
);

const _maxDepth = 8;

/// The value of an `api_key` query parameter, such as the Stadia Maps key in a tile URL (ADR-0048).
final _apiKey = RegExp(r'(api_key=)[^&#\s"]+', caseSensitive: false);

/// Emails, tokens and API keys inside free text (error messages, breadcrumbs).
String scrubText(String text) => text
    .replaceAll(_token, filtered)
    .replaceAll(_email, filtered)
    .replaceAllMapped(_apiKey, (m) => '${m[1]}$filtered');

Object? _scrubValue(Object? value, [int depth = 0]) {
  if (value is String) return scrubText(value);
  if (depth >= _maxDepth) return value;
  if (value is List) return [for (final v in value) _scrubValue(v, depth + 1)];
  if (value is Map) {
    return {
      for (final MapEntry(:key, value: v) in value.entries)
        key: _sensitiveKey.hasMatch('$key')
            ? filtered
            : _scrubValue(v, depth + 1),
    };
  }
  return value;
}

String _scrubUrl(String url) => scrubText(url.split(RegExp('[?#]')).first);

/// Removes passwords, tokens, Authorization, emails and people's names from an event.
SentryEvent scrubEvent(SentryEvent event, Hint hint) {
  final user = event.user;
  if (user != null) {
    event.user = user.id == null ? null : SentryUser(id: user.id);
  }
  // The app attaches no HTTP request context (dio is not instrumented); drop any that appears.
  event.request = null;
  final message = event.message;
  if (message != null) {
    message
      ..formatted = scrubText(message.formatted)
      ..params = null;
  }
  for (final exception in event.exceptions ?? const <SentryException>[]) {
    final value = exception.value;
    if (value != null) exception.value = scrubText(value);
  }
  event.breadcrumbs = [
    for (final breadcrumb in event.breadcrumbs ?? const <Breadcrumb>[])
      scrubBreadcrumb(breadcrumb, hint)!,
  ];
  // The device name is set by its owner ("Anna's phone").
  event.contexts.device?.name = null;
  return event;
}

/// Removes emails, tokens, query strings and sensitive keys from a breadcrumb.
Breadcrumb? scrubBreadcrumb(Breadcrumb? breadcrumb, Hint hint) {
  if (breadcrumb == null) return null;
  final message = breadcrumb.message;
  if (message != null) breadcrumb.message = scrubText(message);
  final data = breadcrumb.data;
  if (data != null) {
    final scrubbed = Map<String, dynamic>.from(_scrubValue(data)! as Map);
    for (final key in ['url', 'from', 'to']) {
      final value = scrubbed[key];
      if (value is String) scrubbed[key] = _scrubUrl(value);
    }
    breadcrumb.data = scrubbed;
  }
  return breadcrumb;
}
