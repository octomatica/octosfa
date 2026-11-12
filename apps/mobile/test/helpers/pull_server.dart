import 'fake_api.dart';
import 'sync_harness.dart';

/// A pull server of task 2.11: every stream serves its [pages] one per request, the cursor being
/// `<stream>:<index of the next page>`; [scopeChanged] streams answer `scope_changed` to their
/// next request with a cursor.
class PullServer {
  PullServer(this.pages, {this.configVersion = 1});

  final Map<String, List<List<Map<String, Object?>>>> pages;
  int? configVersion;
  bool markRest = false;
  bool priceHint = false;

  /// `settings.orders` of every answer; null — the default (orders off).
  Map<String, Object?>? orderSettings;
  final Set<String> scopeChanged = {};

  /// `team_status` of every answer; null — none (not a supervisor, ADR-0056 p. 5).
  Map<String, Object?>? teamStatus;

  /// The `team` flag of each request (ADR-0056 p. 1).
  final List<Object?> teamFlags = [];

  /// Streams asked for, by request.
  final List<Set<String>> asked = [];

  FakeReply call(Map<String, Object?> body) {
    teamFlags.add(body['team']);
    final streams = (body['streams']! as Map).cast<String, Object?>();
    final out = <String, Object?>{};
    final requested = <String>{};
    for (final MapEntry(key: name, value: cursorInput) in streams.entries) {
      if (cursorInput == null) continue;
      requested.add(name);
      final cursor = (cursorInput as Map)['cursor'] as String?;
      if (cursor != null && scopeChanged.remove(name)) {
        out[name] = {
          'records': <Object?>[],
          'next_cursor': null,
          'has_more': false,
          'scope_changed': true,
        };
        continue;
      }
      final all = pages[name] ?? const [];
      final index = cursor == null ? 0 : int.parse(cursor.split(':').last);
      out[name] = {
        'records': index < all.length ? all[index] : <Object?>[],
        'next_cursor': '$name:${index < all.length ? index + 1 : index}',
        'has_more': index + 1 < all.length,
        'scope_changed': false,
      };
    }
    asked.add(requested);
    return FakeReply(200, {
      'config_version': configVersion,
      'settings': {
        ...pullSettings(markRest: markRest, priceHint: priceHint),
        'orders': ?orderSettings,
      },
      'team_status': ?teamStatus,
      'streams': out,
    });
  }
}
