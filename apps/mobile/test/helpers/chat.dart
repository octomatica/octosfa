import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:sfa/api/generated/export.dart';
import 'package:sfa/api/http.dart';
import 'package:sfa/chat/chat_realtime.dart';
import 'package:sfa/chat/messenger.dart';
import 'package:stream_channel/stream_channel.dart';
import 'package:web_socket_channel/web_socket_channel.dart';

import 'fake_api.dart' show projectId, userId;

const supervisorId = '55555555-5555-4555-8555-555555555555';
const colleagueId = '66666666-6666-4666-8666-666666666666';
const adminId = '77777777-7777-4777-8777-777777777777';

const teamChat = 'aaaaaaaa-0000-4000-8000-000000000001';
const announcementsChat = 'aaaaaaaa-0000-4000-8000-000000000002';
const directChat = 'aaaaaaaa-0000-4000-8000-000000000003';

const names = {
  userId: 'Field Worker',
  supervisorId: 'Irina Kovaleva',
  colleagueId: 'Anna Lavrova',
  adminId: 'Maria Novik',
};

/// A chat of [FakeChatServer].
class FakeChat {
  FakeChat({
    required this.id,
    required this.kind,
    required this.members,
    this.title,
    this.peer,
    this.supervisor,
    this.canWrite = true,
    DateTime? createdAt,
  }) : createdAt = createdAt ?? DateTime.utc(2026, 10, 1);

  final String id;
  final String kind;
  final String? title;
  final String? peer;
  final String? supervisor;
  bool canWrite;
  final DateTime createdAt;

  /// Member id → read seq.
  final Map<String, int> members;
  final List<Map<String, Object?>> messages = [];

  int get lastSeq => messages.isEmpty ? 0 : messages.last['seq']! as int;
}

/// The chat API of the server in memory, over a dio adapter: what the screens and the messenger
/// read and write. [offline] fails every request as a lost network; [reject] answers `PUT` 403
/// `read_only`.
class FakeChatServer implements HttpClientAdapter {
  FakeChatServer({DateTime Function()? clock})
    : clock = clock ?? (() => DateTime.utc(2026, 10, 24, 10));

  final DateTime Function() clock;
  final chats = <String, FakeChat>{};
  final requests = <String>[];
  bool offline = false;
  bool reject = false;
  bool disabled = false;

  /// The next `PUT` is stored, but its answer is lost on the way back.
  bool loseNextAnswer = false;

  /// Every request is answered with this status (a deploy: 502, 503), or broken off midway
  /// with `-1`.
  int? failing;

  /// The first page of a history waits for this after it is read (an answer on the way).
  Completer<void>? holdHistory;

  /// `after` of every history read since the start.
  final afters = <int>[];
  List<Map<String, Object?>> contacts = [
    {'id': supervisorId, 'name': names[supervisorId], 'role': 'supervisor'},
    {'id': adminId, 'name': names[adminId], 'role': 'project_admin'},
  ];

  /// Count of `PUT` of each message id that reached the server.
  final puts = <String, int>{};

  /// Attachments by id: what `upload-url` was asked for, with `uploaded` once `complete` saw the
  /// object.
  final attachments = <String, Map<String, Object?>>{};

  /// Objects in the storage by attachment id, and the reads of each.
  final objects = <String, List<int>>{};
  final reads = <String, int>{};

  /// The storage refuses the next `PUT` (an expired link).
  bool storageFails = false;

  /// The storage answers the next `PUT` but keeps nothing: `complete` answers 409.
  bool storageLoses = false;

  /// Objects the storage does not give, by key (`p1` — the original, `p1_400` — the preview).
  final missing = <String>{};

  /// The options of every `PUT` to the storage.
  final storagePuts = <RequestOptions>[];

  /// An attachment of a sent message as the history gives it: [deleted] — after the storage
  /// period, without links.
  Map<String, Object?> attachment(
    String id, {
    String kind = 'photo',
    String contentType = 'image/jpeg',
    String fileName = 'photo.jpg',
    int size = 3,
    bool deleted = false,
    DateTime? linksExpireAt,
  }) => {
    'id': id,
    'kind': kind,
    'content_type': contentType,
    'size_bytes': size,
    'file_name': fileName,
    'deleted': deleted,
    'url': deleted ? null : 'https://storage.test/chat/$id?sig=1',
    'preview_url': deleted || kind != 'photo'
        ? null
        : 'https://storage.test/chat/${id}_400?sig=1',
    'links_expire_at': deleted
        ? null
        : (linksExpireAt ?? clock().add(const Duration(minutes: 15)))
              .toIso8601String(),
  };

  int count(String method, String pathEnd) => requests
      .where((r) => r.startsWith('$method ') && r.endsWith(pathEnd))
      .length;

  static const _base = '/api/mobile/v1/projects/$projectId';

  /// The standard set: a team chat of the supervisor with the user and a colleague,
  /// «Announcements» and a direct chat with the supervisor.
  void seed() {
    chats[teamChat] = FakeChat(
      id: teamChat,
      kind: 'team',
      supervisor: supervisorId,
      members: {supervisorId: 0, userId: 0, colleagueId: 0},
    );
    chats[announcementsChat] = FakeChat(
      id: announcementsChat,
      kind: 'announcements',
      canWrite: false,
      members: {adminId: 0, supervisorId: 0, userId: 0, colleagueId: 0},
    );
    chats[directChat] = FakeChat(
      id: directChat,
      kind: 'direct',
      peer: supervisorId,
      members: {supervisorId: 0, userId: 0},
    );
  }

  /// A message from [author] in [chatId], as written on the server.
  Map<String, Object?> write(
    String chatId,
    String author,
    String text, {
    String? id,
    String? replyTo,
    Map<String, Object?>? entity,
    List<Map<String, Object?>> attachments = const [],
    DateTime? at,
  }) {
    final chat = chats[chatId]!;
    final seq = chat.lastSeq + 1;
    final message = <String, Object?>{
      'id': id ?? 'bbbbbbbb-0000-4000-8000-${seq.toString().padLeft(12, '0')}',
      'chat_id': chatId,
      'seq': seq,
      'author': _person(author),
      'text': text,
      'reply_to': replyTo == null ? null : _reply(chat, replyTo),
      'entity': entity,
      'attachments': attachments,
      'created_at': (at ?? clock()).toUtc().toIso8601String(),
      'deleted_at': null,
      'read_count': 0,
    };
    chat.messages.add(message);
    chat.members[author] = seq;
    return message;
  }

  Map<String, Object?> _person(String id) => {'id': id, 'name': names[id]};

  Map<String, Object?>? _reply(FakeChat chat, String id) {
    final m = chat.messages.where((m) => m['id'] == id).firstOrNull;
    if (m == null) return null;
    return {
      'id': id,
      'seq': m['seq'],
      'author': m['author'],
      'text': m['text'],
      'deleted': m['deleted_at'] != null,
    };
  }

  Map<String, Object?> _withReads(FakeChat chat, Map<String, Object?> m) {
    final author = (m['author']! as Map)['id'];
    final seq = m['seq']! as int;
    return {
      ...m,
      'read_count': chat.members.entries
          .where((e) => e.key != author && e.value >= seq)
          .length,
    };
  }

  int _unread(FakeChat chat) {
    final read = chat.members[userId] ?? 0;
    return chat.messages
        .where(
          (m) =>
              (m['seq']! as int) > read &&
              (m['author']! as Map)['id'] != userId &&
              m['deleted_at'] == null,
        )
        .length;
  }

  Map<String, Object?> _chat(FakeChat chat) {
    final last = chat.messages.lastOrNull;
    return {
      'id': chat.id,
      'kind': chat.kind,
      'title': chat.title,
      'peer': chat.peer == null ? null : _person(chat.peer!),
      'supervisor': chat.supervisor == null ? null : _person(chat.supervisor!),
      'last_seq': chat.lastSeq,
      'read_seq': chat.members[userId] ?? 0,
      'unread_count': _unread(chat),
      'last_message': last == null
          ? null
          : {
              for (final k in [
                'id',
                'seq',
                'author',
                'text',
                'entity',
                'attachments',
                'created_at',
                'deleted_at',
              ])
                k: last[k],
            },
      'can_write': chat.canWrite,
      'created_at': chat.createdAt.toIso8601String(),
    };
  }

  Map<String, Object?> _details(FakeChat chat) => {
    ..._chat(chat),
    'members': [
      for (final e in chat.members.entries)
        {
          'id': e.key,
          'name': names[e.key],
          'role': e.key == adminId
              ? 'project_admin'
              : e.key == supervisorId
              ? 'supervisor'
              : 'field_worker',
          'read_seq': e.value,
          'active': true,
        },
    ],
    'can_manage': false,
  };

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    final bytes = requestStream == null
        ? const <int>[]
        : await requestStream.expand((c) => c).toList();
    final path = options.path;
    requests.add('${options.method} $path');
    if (options.uri.host == 'storage.test') return _storage(options, bytes);
    final raw = utf8.decode(bytes);
    final body = raw.isEmpty ? <String, Object?>{} : jsonDecode(raw) as Map;
    if (offline) {
      throw DioException.connectionError(
        requestOptions: options,
        reason: 'offline',
        error: const SocketException('offline'),
      );
    }
    if (failing case final status?) {
      if (status < 0) {
        throw DioException(
          requestOptions: options,
          error: const HttpException('Connection closed before full header'),
        );
      }
      return _json(status, {'statusCode': status, 'message': 'unavailable'});
    }
    if (disabled) {
      return _json(403, {
        'statusCode': 403,
        'error': 'Forbidden',
        'message': 'off',
        'code': 'messenger_disabled',
      });
    }
    if (!path.startsWith(_base)) return _json(404, {});
    final rest = path.substring(_base.length).split('/')..removeAt(0);
    final method = options.method;
    if (rest case ['chats'] when method == 'GET') {
      final list = [for (final c in chats.values) _chat(c)];
      return _json(200, {
        'chats': list,
        'unread_total': list.fold<int>(
          0,
          (a, c) => a + (c['unread_count']! as int),
        ),
      });
    }
    if (rest case ['chat-contacts']) return _json(200, contacts);
    if (rest case ['direct-chats']) {
      final person = body['user_id']! as String;
      final existing = chats.values
          .where((c) => c.kind == 'direct' && c.peer == person)
          .firstOrNull;
      final chat =
          existing ??
          FakeChat(
            id: 'aaaaaaaa-0000-4000-8000-${person.substring(24)}',
            kind: 'direct',
            peer: person,
            members: {person: 0, userId: 0},
          );
      chats[chat.id] = chat;
      return _json(existing == null ? 201 : 200, _details(chat));
    }
    final chat = rest.length >= 2 ? chats[rest[1]] : null;
    if (chat == null) return _json(404, {'message': 'no chat'});
    switch (rest.sublist(2)) {
      case [] when method == 'GET':
        return _json(200, _details(chat));
      case ['attachments', final id, 'upload-url']:
        if (!chat.canWrite) {
          return _json(403, {'statusCode': 403, 'code': 'read_only'});
        }
        final a = attachments[id] ??= {
          'id': id,
          'kind': body['content_type'] == 'image/jpeg' ? 'photo' : 'file',
          'content_type': body['content_type'],
          'size_bytes': body['size_bytes'],
          'file_name': body['file_name'],
          'uploaded': false,
        };
        if (a['uploaded'] == true) return _json(200, {'uploaded': true});
        return _json(200, {
          'uploaded': false,
          'url': 'https://storage.test/chat/$id?sig=upload',
          'headers': {'Content-Type': a['content_type']},
          'expires_at': clock()
              .add(const Duration(minutes: 15))
              .toIso8601String(),
        });
      case ['attachments', final id, 'complete']:
        final a = attachments[id];
        final object = objects[id];
        if (a == null || object == null) {
          return _json(409, {'statusCode': 409, 'code': 'not_uploaded'});
        }
        if (object.length != a['size_bytes']) {
          return _json(409, {'statusCode': 409, 'code': 'size_mismatch'});
        }
        a['uploaded'] = true;
        return _json(200, _attachment(a));
      case ['attachments', final id] when method == 'GET':
        final a = attachments[id];
        if (a == null) return _json(404, {'message': 'no attachment'});
        return _json(200, _attachment(a));
      case ['messages'] when method == 'GET':
        final q = options.queryParameters;
        final limit = int.parse('${q['limit'] ?? 50}');
        final before = q['before'] == null ? null : int.parse('${q['before']}');
        final after = q['after'] == null ? null : int.parse('${q['after']}');
        var page = chat.messages;
        bool more;
        if (after != null) afters.add(after);
        if (after != null) {
          page = page.where((m) => (m['seq']! as int) > after).toList();
          more = page.length > limit;
          page = page.take(limit).toList();
        } else {
          if (before != null) {
            page = page.where((m) => (m['seq']! as int) < before).toList();
          }
          more = page.length > limit;
          page = page
              .skip(page.length > limit ? page.length - limit : 0)
              .toList();
        }
        final answer = {
          'messages': [for (final m in page) _withReads(chat, m)],
          'has_more': more,
          'last_seq': chat.lastSeq,
          'read_seq': chat.members[userId] ?? 0,
        };
        if (after == null && before == null) await holdHistory?.future;
        return _json(200, answer);
      case ['messages', final id] when method == 'PUT':
        puts[id] = (puts[id] ?? 0) + 1;
        if (reject || !chat.canWrite) {
          return _json(403, {
            'statusCode': 403,
            'error': 'Forbidden',
            'message': 'read only',
            'code': 'read_only',
          });
        }
        final existing = chat.messages.where((m) => m['id'] == id).firstOrNull;
        final message =
            existing ??
            write(
              chat.id,
              userId,
              body['text']! as String,
              id: id,
              replyTo: body['reply_to_id'] as String?,
              attachments: [
                for (final a
                    in (body['attachment_ids'] as List<Object?>?) ?? const [])
                  _attachment(attachments[a]!),
              ],
            );
        if (loseNextAnswer) {
          loseNextAnswer = false;
          throw DioException.connectionError(
            requestOptions: options,
            reason: 'lost',
            error: const SocketException('lost'),
          );
        }
        return _json(existing == null ? 201 : 200, _withReads(chat, message));
      case ['messages', final id] when method == 'DELETE':
        final m = chat.messages.firstWhere((m) => m['id'] == id);
        m['text'] = '';
        m['entity'] = null;
        m['attachments'] = <Object?>[];
        m['deleted_at'] ??= clock().toIso8601String();
        return _json(200, _withReads(chat, m));
      case ['read']:
        final seq = body['seq']! as int;
        final read = chat.members[userId] ?? 0;
        if (seq > read) chat.members[userId] = seq.clamp(0, chat.lastSeq);
        return _json(200, {
          'read_seq': chat.members[userId],
          'unread_count': _unread(chat),
        });
    }
    return _json(404, {'message': 'no route $method $path'});
  }

  Map<String, Object?> _attachment(Map<String, Object?> a) => attachment(
    a['id']! as String,
    kind: a['kind']! as String,
    contentType: a['content_type']! as String,
    fileName: a['file_name']! as String,
    size: a['size_bytes']! as int,
  );

  ResponseBody _storage(RequestOptions options, List<int> bytes) {
    if (offline) {
      throw DioException.connectionError(
        requestOptions: options,
        reason: 'offline',
        error: const SocketException('offline'),
      );
    }
    final key = options.uri.pathSegments.last;
    if (options.method == 'PUT') {
      storagePuts.add(options);
      if (storageLoses) {
        storageLoses = false;
        return ResponseBody.fromString('', 200);
      }
      if (storageFails) {
        storageFails = false;
        return ResponseBody.fromString('expired', 403);
      }
      objects[key] = bytes;
      return ResponseBody.fromString('', 200);
    }
    reads[key] = (reads[key] ?? 0) + 1;
    if (missing.contains(key)) return ResponseBody.fromString('no object', 404);
    final id = key.endsWith('_400') ? key.substring(0, key.length - 4) : key;
    final object = objects[id];
    if (object == null) return ResponseBody.fromString('no object', 404);
    return ResponseBody.fromBytes(object, 200);
  }

  ResponseBody _json(int status, Object body) => ResponseBody.fromString(
    jsonEncode(body),
    status,
    headers: {
      Headers.contentTypeHeader: [Headers.jsonContentType],
    },
  );

  @override
  void close({bool force = false}) {}
}

/// A WebSocket in memory: what the app sends is in [sent], the server side writes with [push]
/// and closes with [closeWith].
class FakeSocket extends StreamChannelMixin<dynamic>
    implements WebSocketChannel {
  FakeSocket({this.fail = false});

  /// The connection cannot be opened (no network).
  final bool fail;
  final _incoming = StreamController<dynamic>();
  final sent = <Map<String, Object?>>[];
  late final _sink = _FakeSink(this);
  int? _closeCode;

  @override
  Future<void> get ready =>
      fail ? Future.error(const SocketException('offline')) : Future.value();

  @override
  Stream<dynamic> get stream => _incoming.stream;

  @override
  WebSocketSink get sink => _sink;

  @override
  int? get closeCode => _closeCode;

  @override
  String? get closeReason => null;

  @override
  String? get protocol => null;

  void push(Map<String, Object?> frame) => _incoming.add(jsonEncode(frame));

  Future<void> closeWith(int? code) async {
    _closeCode = code;
    await _incoming.close();
  }

  bool get closed => _incoming.isClosed;
}

class _FakeSink implements WebSocketSink {
  _FakeSink(this._socket);

  final FakeSocket _socket;
  final _done = Completer<void>();

  @override
  void add(dynamic data) =>
      _socket.sent.add(jsonDecode(data as String) as Map<String, Object?>);

  @override
  void addError(Object error, [StackTrace? stackTrace]) {}

  @override
  Future<void> addStream(Stream<dynamic> stream) => stream.forEach(add);

  @override
  Future<void> close([int? closeCode, String? closeReason]) async {
    if (!_socket.closed) await _socket.closeWith(closeCode ?? 1000);
    if (!_done.isCompleted) _done.complete();
  }

  @override
  Future<void> get done => _done.future;
}

/// Opens [FakeSocket]s, the last one in [current]; [failing] — the next ones cannot connect.
class FakeSockets {
  final opened = <FakeSocket>[];
  bool failing = false;

  FakeSocket get current => opened.last;

  WebSocketChannel connect(Uri uri) {
    final socket = FakeSocket(fail: failing);
    opened.add(socket);
    return socket;
  }

  /// The server accepts the `auth` of the current socket.
  void ready({DateTime? expiresAt}) => current.push({
    'type': 'ready',
    'user_id': userId,
    'expires_at': (expiresAt ?? DateTime.utc(2026, 10, 24, 11))
        .toIso8601String(),
  });
}

/// A messenger over [server] and [sockets], no real network.
Messenger fakeMessenger(
  FakeChatServer server,
  FakeSockets sockets, {
  Duration retryEvery = const Duration(seconds: 10),
  DateTime Function()? clock,
  Directory? uploads,
}) {
  final dio = createDio('https://api.test')..httpClientAdapter = server;
  var n = 0;
  return Messenger(
    api: FallbackClient(dio),
    storage: Dio()..httpClientAdapter = server,
    uploads: uploads ?? Directory.systemTemp.createTempSync('chat_uploads'),
    // The picture as it is: compression is photo_processing's own test.
    processPhoto: (source, target) async {
      File(source).copySync(target);
      File(source).deleteSync();
      return null;
    },
    projectId: projectId,
    userId: userId,
    retryEvery: retryEvery,
    clock: clock ?? server.clock,
    newId: () => 'cccccccc-0000-4000-8000-${(++n).toString().padLeft(12, '0')}',
    realtime: ChatRealtime(
      uri: Uri.parse('wss://api.test/api/mobile/v1/realtime'),
      projectId: projectId,
      token: () async => 'access-1',
      refreshToken: () async => 'access-2',
      connect: sockets.connect,
      clock: clock ?? server.clock,
    ),
  );
}
