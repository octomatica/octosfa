// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'sync_order.dart';

part 'sync_orders_page.g.dart';

@JsonSerializable()
class SyncOrdersPage {
  const SyncOrdersPage({
    required this.records,
    required this.nextCursor,
    required this.hasMore,
    required this.scopeChanged,
  });

  factory SyncOrdersPage.fromJson(Map<String, Object?> json) =>
      _$SyncOrdersPageFromJson(json);

  final List<SyncOrder> records;
  @JsonKey(name: 'next_cursor')
  final String? nextCursor;
  @JsonKey(name: 'has_more')
  final bool hasMore;

  /// true — the cursor no longer fits (orders were turned on or off for the user, or the stream format): `records` is empty; drop the cursor, pull the stream from the beginning and, after its last page, delete the local sent orders that did not come. Orders of the user accepted in the last 90 days; a record replaces the stored order (it changes when final lines arrive). Delete local orders accepted more than 90 days ago yourself: the stream does not remove them (ADR-0131 п. 6).
  @JsonKey(name: 'scope_changed')
  final bool scopeChanged;

  Map<String, Object?> toJson() => _$SyncOrdersPageToJson(this);
}
