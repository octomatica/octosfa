import 'dart:async';
import 'dart:io';

import 'package:flutter_map/flutter_map.dart';
import 'package:http/http.dart';
import 'package:http/retry.dart';

// Tiles of the day map (RFC-4 «Карта дня», ADR-0048): Stadia Maps raster tiles of the style
// `alidade_smooth` (`alidade_smooth_dark` in the dark theme), cached on disk by flutter_map's built-in cache within Stadia's limit of 100 MB
// per device. Without a key the map has no tile layer at all: a grey background, no requests.

/// The base map of the day map: where tiles come from and where they are kept.
class MapTiles {
  const MapTiles({required this.apiKey, required this.cacheDirectory});

  /// The Stadia Maps key from the build (`SFA_STADIA_MAPS_API_KEY`); never logged.
  final String apiKey;

  /// Directory of the tile cache: in the app's support directory, which the OS does not clear on
  /// its own, unlike the cache directory — the map must work offline later in the day.
  final String cacheDirectory;

  /// Muted base map: the status colours of the markers and the route stand out on it (ADR-0048).
  static const style = 'alidade_smooth';

  /// The same map in dark colours, for the dark theme of the app.
  static const darkStyle = 'alidade_smooth_dark';

  /// Raster tiles of [style]; `{r}` becomes `@2x` on high-density screens.
  static String urlTemplate(String style) =>
      'https://tiles.stadiamaps.com/tiles/$style/{z}/{x}/{y}{r}.png';

  /// The tile URL with the key, for the tile layer; [dark] — the dark map.
  String url({bool dark = false}) =>
      '${urlTemplate(dark ? darkStyle : style)}?api_key=$apiKey';

  /// What Stadia, OpenMapTiles and OpenStreetMap require to be visible on the map, always.
  static const attribution =
      '© Stadia Maps © OpenMapTiles © OpenStreetMap contributors';

  /// The deepest zoom the map allows.
  static const maxZoom = 18.0;

  /// The cache limit of Stadia is 100 MB per device. flutter_map trims the cache to its limit only
  /// when the cache opens and lets it grow while it is open. The cache opens with the first tile of
  /// a map and closes when that map goes ([releaseCache]): each opening of the day map trims it
  /// again, and the margin of 20 MB covers the tiles of one opening (ADR-0048).
  static const maxCacheBytes = 80 * 1000 * 1000;

  /// Identifies the app to the tile server (flutter_map sends it as the User-Agent).
  static const userAgentPackageName = 'io.octomatica.sfa';

  /// The tile provider of a map over [client] ([OfflineTileClient]): tiles through the cache, a
  /// stale cached tile when there is no network. The provider does not close a client it was given:
  /// the map closes [client] when it goes.
  TileProvider provider(Client client) => NetworkTileProvider(
    httpClient: client,
    silenceExceptions: true,
    cachingProvider: BuiltInMapCachingProvider.getOrCreateInstance(
      cacheDirectory: cacheDirectory,
      maxCacheSize: maxCacheBytes,
      tileKeyGenerator: tileKey,
    ),
  );

  /// Closes the disk cache of [provider] without deleting it, when its map goes: the cache is one
  /// per process and trims itself to [maxCacheBytes] only when it opens, and an Android process can
  /// live for days. The next map opens it again and trims it.
  static Future<void> releaseCache(TileProvider provider) async {
    if (provider case NetworkTileProvider(
      cachingProvider: final BuiltInMapCachingProvider cache,
    )) {
      await cache.destroy();
    }
  }

  /// The cache key of a tile URL: without the key, so a new key keeps the cache.
  static String tileKey(String url) {
    final uri = Uri.parse(url);
    final query = Map.of(uri.queryParameters)..remove('api_key');
    final plain = query.isEmpty
        ? uri.toString().split('?').first
        : uri.replace(queryParameters: query).toString();
    return BuiltInMapCachingProvider.uuidTileKeyGenerator(plain);
  }
}

/// The HTTP client of the tile provider that answers «not modified» when the network is not there.
///
/// flutter_map returns a cached tile without a request only while it is fresh by the server's
/// headers; a stale one it asks the server about and drops on a network error. Stadia lets the app
/// show a stale cached tile while the phone is offline (and asks to revalidate it once online):
/// on a network error this client answers 304 with `max-age=0`, so flutter_map shows the cached
/// tile, keeps it stale and asks the server again next time. Without a cached tile the 304 is an
/// error, as before, and the map stays grey there.
class OfflineTileClient extends BaseClient {
  /// Over [inner]; by default a client that retries a busy server (503), as flutter_map's own.
  OfflineTileClient([Client? inner]) : _inner = inner ?? RetryClient(Client());

  final Client _inner;

  @override
  Future<StreamedResponse> send(BaseRequest request) async {
    try {
      return await _inner.send(request);
    } on RequestAbortedException {
      // The map no longer needs the tile.
      rethrow;
    } on ClientException catch (e) {
      // This client was closed: the map is gone. «Connection closed before full header was
      // received» and the like are the network.
      if (e.message.contains(_clientClosed)) rethrow;
      return _notModified(request);
    } on SocketException {
      return _notModified(request);
    } on HttpException {
      return _notModified(request);
    } on TimeoutException {
      return _notModified(request);
    }
  }

  /// What package:http says when a request is sent on a closed client.
  static const _clientClosed = 'Client is already closed';

  static StreamedResponse _notModified(BaseRequest request) => StreamedResponse(
    const Stream.empty(),
    HttpStatus.notModified,
    request: request,
    headers: const {'cache-control': 'max-age=0', 'age': '0'},
  );

  @override
  void close() => _inner.close();
}
