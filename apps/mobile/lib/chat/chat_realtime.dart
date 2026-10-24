import 'dart:async';
import 'dart:convert';

import 'package:sfa_config/sfa_config.dart'
    show AuthFrame, ClientFrame, PongFrame, ReadyFrame, ServerFrame;
import 'package:web_socket_channel/io.dart';
import 'package:web_socket_channel/web_socket_channel.dart';

import '../auth/auth_errors.dart';

/// Where the WebSocket of the messenger is (ADR-0103 p. 1).
enum RealtimeState {
  /// Not started, or paused while the app is in the background.
  idle,

  /// Opening the connection or waiting for `ready`.
  connecting,

  /// `ready` came: events arrive.
  ready,

  /// The connection failed or dropped; a new attempt is scheduled.
  offline,

  /// The server said not to come back (4403, 4404, 4400) or the session ended: no reconnect until
  /// [ChatRealtime.start] again — the app does it on return to the foreground, after a sync.
  stopped,
}

/// Opens a WebSocket at a URL; tests pass a fake.
typedef ChannelConnector = WebSocketChannel Function(Uri uri);

/// The address of the messenger's WebSocket of the mobile API at [apiBaseUrl] (ADR-0103 p. 1).
Uri realtimeUri(String apiBaseUrl) {
  final base = Uri.parse(apiBaseUrl);
  return base.replace(
    scheme: base.scheme == 'https' ? 'wss' : 'ws',
    path: '${base.path.replaceAll(RegExp(r'/+$'), '')}/api/mobile/v1/realtime',
  );
}

WebSocketChannel _connect(Uri uri) => IOWebSocketChannel.connect(
  uri,
  // A dead connection behind NAT shows only as missing pongs: dart:io closes it then.
  pingInterval: const Duration(seconds: 25),
  connectTimeout: const Duration(seconds: 10),
);

/// The client of the messenger's WebSocket (ADR-0103): sends `auth` first, renews the token
/// before it expires, passes the events on and connects again after a drop. Events carry only ids
/// (p. 3): the listener reads what changed over REST, and after every `ready` ([readies]) reads
/// what it missed, so a lost event costs nothing.
///
/// Close codes (p. 9): 4401 — a new token and at once again; 1012 and drops of the network — again
/// after a pause that grows to 30 s; 4403, 4404, 4400 and 1009 — [RealtimeState.stopped].
class ChatRealtime {
  ChatRealtime({
    required this.uri,
    required this.projectId,
    required this._token,
    required this._refreshToken,
    ChannelConnector? connect,
    Duration Function(int attempt)? backoff,
    DateTime Function()? clock,
  }) : _connector = connect ?? _connect,
       _backoff = backoff ?? reconnectDelay,
       _clock = clock ?? DateTime.now;

  final Uri uri;
  final String projectId;
  final Future<String> Function() _token;
  final Future<String> Function() _refreshToken;
  final ChannelConnector _connector;
  final Duration Function(int attempt) _backoff;
  final DateTime Function() _clock;

  /// How long before the token expires a new `auth` goes (the server closes at expiry, p. 2).
  static const renewBefore = Duration(seconds: 20);

  final _events = StreamController<ServerFrame>.broadcast();
  final _readies = StreamController<void>.broadcast();
  final _states = StreamController<RealtimeState>.broadcast();

  RealtimeState _state = RealtimeState.idle;
  WebSocketChannel? _channel;
  StreamSubscription<Object?>? _frames;
  Timer? _retry;
  Timer? _renew;
  int _attempt = 0;

  /// A 4401 right after a refreshed token: the next one waits as a drop does.
  bool _refreshed = false;

  /// The token of the last `auth` of this connection.
  String? _sentToken;

  /// The first `ready` of this connection went to [readies].
  bool _announced = false;

  /// Bumped by every [start] and [stop]: a connection of an older generation ends quietly.
  int _generation = 0;
  bool _disposed = false;

  /// Events of the project: `message.*` and `chat.*`; `ready` and `pong` are not passed on.
  Stream<ServerFrame> get events => _events.stream;

  /// Each `ready`: the time to read over REST what was missed.
  Stream<void> get readies => _readies.stream;

  Stream<RealtimeState> get states => _states.stream;
  RealtimeState get state => _state;

  /// Connects, unless already connected or connecting. Also after [RealtimeState.stopped].
  void start() {
    if (_disposed) return;
    if (_state == RealtimeState.connecting || _state == RealtimeState.ready) {
      return;
    }
    _retry?.cancel();
    _attempt = 0;
    _refreshed = false;
    unawaited(_open(++_generation));
  }

  /// Closes the connection, no reconnect: the app went to the background (no push, ADR-0100 p. 5).
  Future<void> stop() async {
    _generation++;
    await _close();
    _set(RealtimeState.idle);
  }

  Future<void> dispose() async {
    await stop();
    _disposed = true;
    await _events.close();
    await _readies.close();
    await _states.close();
  }

  void _set(RealtimeState state) {
    if (_state == state || _disposed) return;
    _state = state;
    _states.add(state);
  }

  Future<void> _close() async {
    _retry?.cancel();
    _renew?.cancel();
    final frames = _frames;
    final channel = _channel;
    _frames = null;
    _channel = null;
    await frames?.cancel();
    // Not awaited: a close handshake over a dead network would hold the caller.
    unawaited(channel?.sink.close().catchError((Object _) {}));
  }

  Future<void> _open(int generation) async {
    _set(RealtimeState.connecting);
    final String token;
    try {
      token = await _token();
    } on SessionExpiredException {
      if (generation == _generation) _set(RealtimeState.stopped);
      return;
    } on Object {
      // No network for a refresh: try again later.
      if (generation == _generation) _again(generation);
      return;
    }
    if (generation != _generation) return;
    final WebSocketChannel channel;
    try {
      channel = _connector(uri);
      await channel.ready;
    } on Object {
      if (generation == _generation) _again(generation);
      return;
    }
    if (generation != _generation) {
      unawaited(channel.sink.close().catchError((Object _) {}));
      return;
    }
    _channel = channel;
    _frames = channel.stream.listen(
      (data) => _frame(data, generation),
      onError: (Object _) {},
      onDone: () => unawaited(_closed(channel, generation)),
    );
    _announced = false;
    _sentToken = token;
    _send(AuthFrame(token: token, projectId: projectId));
  }

  void _send(ClientFrame frame) {
    try {
      _channel?.sink.add(jsonEncode(frame.toJson()));
    } on Object {
      // The connection is closing: its onDone decides what next.
    }
  }

  void _frame(Object? data, int generation) {
    if (generation != _generation || data is! String) return;
    final ServerFrame frame;
    try {
      frame = ServerFrame.fromJson(jsonDecode(data) as Map<String, Object?>);
    } on Object {
      // An unknown `type` is skipped: the server may add events (ADR-0103 p. 11).
      return;
    }
    switch (frame) {
      case ReadyFrame(:final expiresAt):
        _attempt = 0;
        _refreshed = false;
        _set(RealtimeState.ready);
        _scheduleRenewal(expiresAt, generation);
        // A `ready` to a renewal is the same connection: nothing was missed.
        if (!_announced) {
          _announced = true;
          _readies.add(null);
        }
      case PongFrame():
        break;
      default:
        _events.add(frame);
    }
  }

  /// A new `auth` before [expiresAt]: the connection stays (ADR-0103 p. 2).
  void _scheduleRenewal(String expiresAt, int generation) {
    _renew?.cancel();
    final at = DateTime.tryParse(expiresAt);
    if (at == null) return;
    var wait = at.difference(_clock()) - renewBefore;
    if (wait.isNegative) wait = Duration.zero;
    _renew = Timer(wait, () async {
      try {
        var token = await _token();
        // The phone's clock is ahead: the cached token is the one sent, a new pair is needed, or
        // the server answers the same `expires_at` and the renewal repeats at once.
        if (token == _sentToken) token = await _refreshToken();
        if (generation == _generation) {
          _sentToken = token;
          _send(AuthFrame(token: token, projectId: projectId));
        }
      } on Object {
        // Offline: the server closes with 4401, and the reconnect refreshes.
      }
    });
  }

  Future<void> _closed(WebSocketChannel channel, int generation) async {
    if (generation != _generation || channel != _channel) return;
    _renew?.cancel();
    _channel = null;
    _frames = null;
    switch (channel.closeCode) {
      case 4401 when !_refreshed:
        _refreshed = true;
        _set(RealtimeState.connecting);
        try {
          await _refreshToken();
        } on SessionExpiredException {
          if (generation == _generation) _set(RealtimeState.stopped);
          return;
        } on Object {
          if (generation == _generation) _again(generation);
          return;
        }
        if (generation == _generation) unawaited(_open(generation));
      case 4400 || 4403 || 4404 || 1009:
        _set(RealtimeState.stopped);
      default:
        // A drop of the network, 1012 `restart`, 4408 or a second 4401.
        _again(generation);
    }
  }

  void _again(int generation) {
    _set(RealtimeState.offline);
    _retry?.cancel();
    _retry = Timer(_backoff(_attempt++), () {
      if (generation == _generation) unawaited(_open(generation));
    });
  }
}

/// 1, 2, 4, 8, 16 s, then 30 s between attempts.
Duration reconnectDelay(int attempt) =>
    Duration(seconds: attempt >= 5 ? 30 : 1 << attempt);
