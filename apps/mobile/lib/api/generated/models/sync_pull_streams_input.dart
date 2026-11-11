// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'sync_stream_cursor_input.dart';

part 'sync_pull_streams_input.g.dart';

@JsonSerializable()
class SyncPullStreamsInput {
  const SyncPullStreamsInput({
    required this.outlets,
    required this.products,
    required this.productLists,
    required this.outletAssortment,
    required this.plans,
    required this.tasks,
    required this.team,
    required this.lastPrices,
    required this.productGroups,
    required this.priceLists,
    required this.prices,
    required this.warehouses,
    required this.stock,
    required this.outletOrderData,
    required this.orders,
  });

  factory SyncPullStreamsInput.fromJson(Map<String, Object?> json) =>
      _$SyncPullStreamsInputFromJson(json);

  final SyncStreamCursorInput? outlets;
  final SyncStreamCursorInput? products;
  @JsonKey(name: 'product_lists')
  final SyncStreamCursorInput? productLists;
  @JsonKey(name: 'outlet_assortment')
  final SyncStreamCursorInput? outletAssortment;
  final SyncStreamCursorInput? plans;
  final SyncStreamCursorInput? tasks;
  final SyncStreamCursorInput? team;
  @JsonKey(name: 'last_prices')
  final SyncStreamCursorInput? lastPrices;
  @JsonKey(name: 'product_groups')
  final SyncStreamCursorInput? productGroups;
  @JsonKey(name: 'price_lists')
  final SyncStreamCursorInput? priceLists;
  final SyncStreamCursorInput? prices;
  final SyncStreamCursorInput? warehouses;
  final SyncStreamCursorInput? stock;
  @JsonKey(name: 'outlet_order_data')
  final SyncStreamCursorInput? outletOrderData;
  final SyncStreamCursorInput? orders;

  Map<String, Object?> toJson() => _$SyncPullStreamsInputToJson(this);
}
