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

  Map<String, Object?> toJson() => _$SyncPullStreamsInputToJson(this);
}
