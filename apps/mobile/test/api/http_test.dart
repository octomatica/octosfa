import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/api/http.dart';

/// The client of the API over a real socket: what goes on the wire.
void main() {
  late HttpServer server;
  late List<String?> types;

  setUp(() async {
    types = [];
    server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    server.listen((request) async {
      types.add(request.headers.value(HttpHeaders.contentTypeHeader));
      await request.drain<void>();
      await request.response.close();
    });
  });

  tearDown(() => server.close(force: true));

  test('a POST without a body declares no type, one with a body is JSON '
      '(an empty JSON body is a 400 of the API)', () async {
    final dio = createDio('http://127.0.0.1:${server.port}');
    await dio.post<void>('/complete');
    await dio.post<void>('/read', data: {'seq': 1});
    expect(types, [isNull, startsWith('application/json')]);
  });
}
