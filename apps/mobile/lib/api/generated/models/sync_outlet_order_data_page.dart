// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'sync_outlet_order_data.dart';

part 'sync_outlet_order_data_page.g.dart';

@JsonSerializable()
class SyncOutletOrderDataPage {
  const SyncOutletOrderDataPage({
    required this.records,
    required this.nextCursor,
    required this.hasMore,
    required this.scopeChanged,
  });

  factory SyncOutletOrderDataPage.fromJson(Map<String, Object?> json) =>
      _$SyncOutletOrderDataPageFromJson(json);

  final List<SyncOutletOrderData> records;
  @JsonKey(name: 'next_cursor')
  final String? nextCursor;
  @JsonKey(name: 'has_more')
  final bool hasMore;

  /// true — the cursor no longer fits (orders were turned on or off for the user, the user's own outlets changed, or the stream format): `records` is empty; drop the cursor, pull the stream from the beginning and, after its last page, delete the local order data of outlets that did not come. A record is the whole order data of its outlet: replace what is stored for it. An outlet without contracts, promos, days off and orders has no record. While `settings.orders.enabled` is false the stream is always empty (ADR-0131 п. 4).
  @JsonKey(name: 'scope_changed')
  final bool scopeChanged;

  Map<String, Object?> toJson() => _$SyncOutletOrderDataPageToJson(this);
}
