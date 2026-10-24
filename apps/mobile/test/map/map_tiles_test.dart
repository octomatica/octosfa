import 'dart:io';

import 'package:flutter_map/flutter_map.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart';
import 'package:http/testing.dart';
import 'package:sfa/map/map_tiles.dart';

/// Tiles of the day map (ADR-0048).
void main() {
  test('Stadia tiles of alidade_smooth with the key; the attribution', () {
    const tiles = MapTiles(apiKey: 'k-1', cacheDirectory: '/tmp/x');
    expect(
      tiles.url(),
      'https://tiles.stadiamaps.com/tiles/alidade_smooth/{z}/{x}/{y}{r}.png'
      '?api_key=k-1',
    );
    // The dark theme of the app gets the same map in dark colours.
    expect(
      tiles.url(dark: true),
      'https://tiles.stadiamaps.com/tiles/alidade_smooth_dark/{z}/{x}/{y}{r}.png'
      '?api_key=k-1',
    );
    expect(
      MapTiles.attribution,
      '© Stadia Maps © OpenMapTiles © OpenStreetMap contributors',
    );
    // Stadia allows 100 MB per device; the cache grows while the app runs (ADR-0048).
    expect(MapTiles.maxCacheBytes, lessThan(100 * 1000 * 1000));
  });

  test('the cache key of a tile does not depend on the API key', () {
    const url =
        'https://tiles.stadiamaps.com/tiles/alidade_smooth/12/1/2@2x.png';
    expect(
      MapTiles.tileKey('$url?api_key=one'),
      MapTiles.tileKey('$url?api_key=two'),
    );
    expect(MapTiles.tileKey('$url?api_key=one'), MapTiles.tileKey(url));
    expect(
      MapTiles.tileKey('$url?api_key=one'),
      isNot(MapTiles.tileKey(url.replaceFirst('/12/1/2', '/12/1/3'))),
    );
  });

  test('the provider caches on disk with the limit', () async {
    final dir = Directory.systemTemp.createTempSync('sfa_tiles_test');
    final client = OfflineTileClient(
      MockClient((_) async => Response('', 200)),
    );
    final provider = MapTiles(
      apiKey: 'k',
      cacheDirectory: dir.path,
    ).provider(client);
    expect(provider, isA<NetworkTileProvider>());
    final network = provider as NetworkTileProvider;
    expect(network.silenceExceptions, isTrue);
    expect(network.cachingProvider, isA<BuiltInMapCachingProvider>());
    await (network.cachingProvider! as BuiltInMapCachingProvider).destroy(
      deleteCache: true,
    );
    client.close();
    if (dir.existsSync()) dir.deleteSync(recursive: true);
  });

  test('a map that goes closes the cache, keeping it: the next map opens and '
      'trims it again (ADR-0048)', () async {
    final dir = Directory.systemTemp.createTempSync('sfa_tiles_release');
    final client = OfflineTileClient(
      MockClient((_) async => Response('', 200)),
    );
    final tiles = MapTiles(apiKey: 'k', cacheDirectory: dir.path);
    final first = tiles.provider(client) as NetworkTileProvider;
    // Still open: a second map in the same process shares it.
    expect(
      (tiles.provider(client) as NetworkTileProvider).cachingProvider,
      same(first.cachingProvider),
    );
    final cache = first.cachingProvider! as BuiltInMapCachingProvider;
    await cache.getTile('https://tiles.example/0/0/0.png');

    await MapTiles.releaseCache(first);

    expect(Directory('${dir.path}/fm_cache').existsSync(), isTrue);
    final next = tiles.provider(client) as NetworkTileProvider;
    expect(next.cachingProvider, isNot(same(cache)), reason: 'opened again');
    await (next.cachingProvider! as BuiltInMapCachingProvider).destroy(
      deleteCache: true,
    );
    // A provider without the built-in cache: nothing to close.
    await MapTiles.releaseCache(NetworkTileProvider(httpClient: client));
    client.close();
    if (dir.existsSync()) dir.deleteSync(recursive: true);
  });

  group('OfflineTileClient', () {
    Request request() =>
        Request('GET', Uri.parse('https://tiles.example/1/2/3.png'));

    test('passes the answer of the server through', () async {
      final client = OfflineTileClient(
        MockClient((_) async => Response('png', 200)),
      );
      final response = await client.send(request());
      expect(response.statusCode, 200);
      expect(await response.stream.bytesToString(), 'png');
    });

    for (final (name, error) in <(String, Object)>[
      ('no network', ClientException('Failed host lookup')),
      (
        'a connection cut by the network',
        ClientException('Connection closed before full header was received'),
      ),
      ('a socket error', const SocketException('unreachable')),
      ('an HTTP error', const HttpException('connection closed early')),
    ]) {
      test(
        '$name: «not modified», stale at once — the cached tile shows',
        () async {
          final client = OfflineTileClient(
            MockClient((_) async => throw error),
          );
          final response = await client.send(request());
          expect(response.statusCode, HttpStatus.notModified);
          expect(response.headers['cache-control'], 'max-age=0');
          // Stale from now on: flutter_map asks the server again next time.
          final meta = CachedMapTileMetadata.fromHttpHeaders(response.headers);
          expect(meta.staleAt.isAfter(DateTime.timestamp()), isFalse);
          expect(await response.stream.toBytes(), isEmpty);
        },
      );
    }

    test('an aborted request and a closed client are not «offline»', () async {
      final aborted = OfflineTileClient(
        MockClient((r) async => throw RequestAbortedException(r.url)),
      );
      await expectLater(
        aborted.send(request()),
        throwsA(isA<RequestAbortedException>()),
      );
      final closed = OfflineTileClient(
        MockClient(
          (_) async => throw ClientException(
            'HTTP request failed. Client is already closed.',
          ),
        ),
      );
      await expectLater(
        closed.send(request()),
        throwsA(isA<ClientException>()),
      );
    });

    test('close closes the inner client', () async {
      var closed = false;
      final client = OfflineTileClient(_Closing(() => closed = true));
      client.close();
      expect(closed, isTrue);
    });
  });
}

class _Closing extends BaseClient {
  _Closing(this.onClose);

  final void Function() onClose;

  @override
  Future<StreamedResponse> send(BaseRequest request) =>
      throw UnimplementedError();

  @override
  void close() => onClose();
}
