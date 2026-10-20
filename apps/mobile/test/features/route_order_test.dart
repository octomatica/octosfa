import 'package:flutter_test/flutter_test.dart';
import 'package:latlong2/latlong.dart';
import 'package:sfa/features/home/route_order.dart';

/// A planned outlet in tests: name, plan position and coordinates.
typedef Stop = (String, int?, LatLng?);

List<String> order(List<Stop> stops, {LatLng? from}) => [
  for (final s in routeOrder<Stop>(
    stops,
    hasPosition: (s) => s.$2 != null,
    point: (s) => s.$3,
    from: from,
  ))
    s.$1,
];

/// Task 3.12 (RFC-4 «Карта дня»): the plan's order, else nearest neighbour.
void main() {
  // Along one street to the east: 0.01° of longitude is ~680 m here.
  const a = LatLng(52.23, 21.00);
  const b = LatLng(52.23, 21.01);
  const c = LatLng(52.23, 21.02);
  const d = LatLng(52.23, 21.03);

  test('the plan has an order: it is kept, wherever the worker is', () {
    expect(
      order([('C', 1, c), ('A', 2, a), ('D', 3, d), ('B', 4, b)], from: a),
      ['C', 'A', 'D', 'B'],
    );
  });

  test('no order in the plan: nearest neighbour from the worker', () {
    // «My day» lists them by name; the map goes along the street from the worker at D.
    expect(
      order([
        ('A', null, a),
        ('B', null, b),
        ('C', null, c),
        ('D', null, d),
      ], from: const LatLng(52.23, 21.031)),
      ['D', 'C', 'B', 'A'],
    );
    // Each next one is the closest to the one before, not to the start.
    expect(
      order([
        ('A', null, a),
        ('C', null, c),
        ('D', null, d),
      ], from: const LatLng(52.23, 21.012)),
      ['C', 'D', 'A'],
    );
  });

  test('no order and no position: from the first outlet in the list', () {
    expect(
      order([
        ('B', null, b),
        ('D', null, d),
        ('A', null, a),
        ('C', null, const LatLng(52.23, 21.025)),
      ]),
      ['B', 'A', 'C', 'D'],
    );
  });

  test('a partial order: the rest follow from the last planned outlet', () {
    expect(order([('D', 1, d), ('A', null, a), ('C', null, c)], from: a), [
      'D',
      'C',
      'A',
    ]);
    // The last planned outlet has no coordinates: from the worker.
    expect(order([('X', 1, null), ('A', null, a), ('D', null, d)], from: d), [
      'X',
      'D',
      'A',
    ]);
  });

  test('outlets without coordinates and order go last, in their order', () {
    expect(
      order([
        ('Y', null, null),
        ('B', null, b),
        ('Z', null, null),
        ('A', null, a),
      ], from: a),
      ['A', 'B', 'Y', 'Z'],
    );
    expect(order(const []), isEmpty);
  });
}
