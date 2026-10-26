import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';

import '../../app/field_work.dart';
import '../../l10n/language.dart';
import '../../location/geolocation.dart';
import '../../map/map_tiles.dart';
import '../../ui/tokens/tokens.dart';
import 'day_plan.dart';
import 'route_order.dart';

/// The day map of «My day» (RFC-4 «Карта дня», S3-10): today's planned outlets as numbered markers
/// with their status, a straight line through them in order and the worker's own position as a
/// blue dot. The base map is Stadia tiles from the disk cache or the network; without them (no key,
/// no network and no cache) the background is grey and the markers and the line are still there —
/// their coordinates are in the local database. Tapping a marker calls [onOpen]: a finished
/// planned visit opens to read, as in the list; the others open the outlet card (ADR-0048 p. 6).
class DayMap extends StatefulWidget {
  const DayMap({
    super.key,
    required this.plan,
    required this.work,
    required this.onOpen,
  });

  /// Today's planned visits in the order of «My day».
  final List<PlannedVisit> plan;
  final FieldWork work;
  final void Function(PlannedVisit planned) onOpen;

  @override
  State<DayMap> createState() => _DayMapState();
}

/// The coordinates of a planned visit's outlet; null when the outlet has none.
LatLng? outletPoint(PlannedVisit p) =>
    switch ((p.outlet.latitude, p.outlet.longitude)) {
      (final lat?, final lng?) => LatLng(lat, lng),
      _ => null,
    };

/// [plan] in the order of the day map, numbered from 1 ([routeOrder]).
List<(int, PlannedVisit)> mapOrder(List<PlannedVisit> plan, LatLng? from) => [
  for (final (i, p) in routeOrder(
    plan,
    hasPosition: (p) => p.plan.position != null,
    point: outletPoint,
    from: from,
  ).indexed)
    (i + 1, p),
];

class _DayMapState extends State<DayMap> {
  final _controller = MapController();
  OfflineTileClient? _client;
  TileProvider? _tiles;

  /// The worker's position from the location wrapper; null until it answers or without one.
  LatLng? _me;
  bool _locating = false;

  @override
  void initState() {
    super.initState();
    if (widget.work.tiles case final tiles?) {
      final client = _client = OfflineTileClient();
      _tiles = tiles.provider(client);
    }
    _locate();
  }

  /// One position through the location wrapper: when the map opens and on «My location».
  Future<void> _locate({bool center = false}) async {
    if (_locating) return;
    setState(() => _locating = true);
    final result = await widget.work.location.current(
      source: LocationSource.dayMap,
    );
    if (!mounted) return;
    setState(() {
      _locating = false;
      if (result is LocationFix) {
        _me = LatLng(result.point.latitude, result.point.longitude);
      }
    });
    if (center && _me != null) {
      _controller.move(_me!, _controller.camera.zoom);
    }
  }

  @override
  void dispose() {
    // The cache trims itself to its limit only when it opens: let the next map open it again.
    if (_tiles case final tiles?) unawaited(MapTiles.releaseCache(tiles));
    _client?.close();
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final brightness = Theme.of(context).brightness;
    final base = SfaMapColors.of(brightness);
    final numbered = mapOrder(widget.plan, _me);
    final onMap = [
      for (final (n, p) in numbered)
        if (outletPoint(p) case final point?) (n, p, point),
    ];
    if (onMap.isEmpty) {
      return ColoredBox(
        color: base.background,
        child: Center(
          child: Padding(
            padding: const EdgeInsets.all(SfaSpacing.xl),
            child: Text(
              widget.plan.isEmpty
                  ? context.l10n.mapNoPlan
                  : context.l10n.mapNoCoordinates,
              key: const Key('day.map.empty'),
              textAlign: TextAlign.center,
              style: text.bodyLarge?.copyWith(color: base.text),
            ),
          ),
        ),
      );
    }
    final points = [for (final (_, _, point) in onMap) point];
    final tiles = widget.work.tiles;
    final provider = _tiles;
    final me = _me;
    return FlutterMap(
      key: const Key('day.map'),
      mapController: _controller,
      options: MapOptions(
        backgroundColor: base.background,
        initialCenter: points.first,
        initialZoom: _singleZoom,
        initialCameraFit: points.length < 2
            ? null
            : CameraFit.coordinates(
                coordinates: points,
                padding: const EdgeInsets.all(SfaMapSize.fitPadding),
                maxZoom: _singleZoom,
              ),
        minZoom: 3,
        maxZoom: MapTiles.maxZoom,
        interactionOptions: const InteractionOptions(
          flags: InteractiveFlag.all & ~InteractiveFlag.rotate,
        ),
      ),
      children: [
        if (tiles != null && provider != null)
          TileLayer(
            urlTemplate: tiles.url(dark: brightness == Brightness.dark),
            tileProvider: provider,
            userAgentPackageName: MapTiles.userAgentPackageName,
            maxZoom: MapTiles.maxZoom,
            retinaMode: RetinaMode.isHighDensity(context),
          ),
        PolylineLayer(
          key: const Key('day.map.route'),
          polylines: [
            if (points.length > 1)
              Polyline(
                points: points,
                color: base.route,
                strokeWidth: SfaMapSize.route,
              ),
          ],
        ),
        if (me != null)
          MarkerLayer(
            markers: [
              Marker(
                point: me,
                width: SfaMapSize.position,
                height: SfaMapSize.position,
                child: const _OwnPosition(),
              ),
            ],
          ),
        MarkerLayer(
          markers: [
            for (final (n, p, point) in onMap)
              Marker(
                key: Key('day.map.marker.${p.plan.id}'),
                point: point,
                width: SfaSize.minTouchTarget,
                height: SfaSize.minTouchTarget,
                child: PlanMarker(
                  number: n,
                  planned: p,
                  onTap: () => widget.onOpen(p),
                ),
              ),
          ],
        ),
        Align(
          alignment: Alignment.topRight,
          child: Padding(
            padding: const EdgeInsets.all(SfaSpacing.s),
            child: IconButton.filledTonal(
              key: const Key('day.map.locate'),
              tooltip: context.l10n.mapMyLocation,
              onPressed: _locating ? null : () => _locate(center: true),
              icon: const Icon(Icons.my_location),
            ),
          ),
        ),
        const _Attribution(),
      ],
    );
  }
}

/// Zoom of a map with one outlet, and the closest a fit of several goes.
const _singleZoom = 16.0;

/// Colour and icon of a planned visit's status on the map (RFC-4 principle 5).
(Color, IconData) planStatusLook(PlanStatus status) => switch (status) {
  PlanStatus.notStarted => (
    SfaMapColors.notStarted,
    Icons.radio_button_unchecked,
  ),
  PlanStatus.inProgress => (SfaMapColors.inProgress, Icons.timelapse),
  PlanStatus.completed => (SfaMapColors.completed, SfaStatus.success.icon),
  PlanStatus.cancelled => (SfaMapColors.cancelled, Icons.cancel_outlined),
};

/// A planned outlet on the map: its number in the day's order in a circle of its status colour,
/// and the status icon on a badge.
class PlanMarker extends StatelessWidget {
  const PlanMarker({
    super.key,
    required this.number,
    required this.planned,
    required this.onTap,
  });

  final int number;
  final PlannedVisit planned;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final (color, icon) = planStatusLook(planned.status);
    final label = planStatusText(planned.status, context.l10n);
    final text = Theme.of(context).textTheme;
    return Semantics(
      button: true,
      label: '$number. ${planned.outlet.name}, $label',
      excludeSemantics: true,
      child: GestureDetector(
        onTap: onTap,
        behavior: HitTestBehavior.opaque,
        child: Stack(
          alignment: Alignment.center,
          children: [
            Container(
              width: SfaMapSize.marker,
              height: SfaMapSize.marker,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: color,
                shape: BoxShape.circle,
                border: Border.all(
                  color: SfaMapColors.onMarker,
                  width: SfaSize.border,
                ),
              ),
              child: Text(
                '$number',
                style: text.labelLarge?.copyWith(color: SfaMapColors.onMarker),
              ),
            ),
            Positioned(
              right: 0,
              bottom: 0,
              child: Container(
                decoration: const BoxDecoration(
                  color: SfaMapColors.onMarker,
                  shape: BoxShape.circle,
                ),
                child: Icon(
                  icon,
                  key: Key('day.map.status.${planned.plan.id}'),
                  color: color,
                  size: SfaSize.iconSmall,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _OwnPosition extends StatelessWidget {
  const _OwnPosition();

  @override
  Widget build(BuildContext context) => Semantics(
    label: context.l10n.mapYouAreHere,
    child: Container(
      key: const Key('day.map.me'),
      decoration: BoxDecoration(
        color: SfaMapColors.position,
        shape: BoxShape.circle,
        border: Border.all(
          color: SfaMapColors.onMarker,
          width: SfaMapSize.positionRing,
        ),
      ),
    ),
  );
}

/// The attribution the tile and data licences require, always visible, tiles or not.
class _Attribution extends StatelessWidget {
  const _Attribution();

  @override
  Widget build(BuildContext context) {
    final base = SfaMapColors.of(Theme.of(context).brightness);
    return Align(
      alignment: Alignment.bottomRight,
      child: ColoredBox(
        color: base.scrim,
        child: Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: SfaSpacing.xs,
            vertical: SfaSpacing.xs / 2,
          ),
          child: Text(
            MapTiles.attribution,
            key: const Key('day.map.attribution'),
            style: Theme.of(context).textTheme.labelSmall
                ?.copyWith(color: base.text),
          ),
        ),
      ),
    );
  }
}
