import 'package:latlong2/latlong.dart';
import 'package:sfa_config/sfa_config.dart' show distanceMeters;

/// The order of the day map (RFC-4 «Карта дня»): the plan's order where the plan has one, else
/// nearest neighbour.
///
/// [items] come in the order of «My day» — those with a `position` first, by it. They keep that
/// order. The rest go after them by nearest neighbour: each next one is the closest to the one
/// before, starting from the last placed item that has coordinates, else from [from] (the worker's
/// position), else from the first of them. Those without a `position` and without coordinates go
/// last in their order: they are not on the map.
List<T> routeOrder<T>(
  List<T> items, {
  required bool Function(T) hasPosition,
  required LatLng? Function(T) point,
  LatLng? from,
}) {
  final ordered = [
    for (final i in items)
      if (hasPosition(i)) i,
  ];
  final rest = [
    for (final i in items)
      if (!hasPosition(i) && point(i) != null) i,
  ];
  var at = from;
  for (final placed in ordered.reversed) {
    if (point(placed) case final p?) {
      at = p;
      break;
    }
  }
  while (rest.isNotEmpty) {
    var next = 0;
    if (at != null) {
      final here = at;
      var best = double.infinity;
      for (final (i, item) in rest.indexed) {
        final p = point(item)!;
        final d = distanceMeters(
          here.latitude,
          here.longitude,
          p.latitude,
          p.longitude,
        );
        if (d < best) {
          best = d;
          next = i;
        }
      }
    }
    final item = rest.removeAt(next);
    ordered.add(item);
    at = point(item);
  }
  ordered.addAll([
    for (final i in items)
      if (!hasPosition(i) && point(i) == null) i,
  ]);
  return ordered;
}
