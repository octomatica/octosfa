// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'sync_product_group.dart';

part 'sync_product_groups_page.g.dart';

@JsonSerializable()
class SyncProductGroupsPage {
  const SyncProductGroupsPage({
    required this.records,
    required this.nextCursor,
    required this.hasMore,
    required this.scopeChanged,
  });

  factory SyncProductGroupsPage.fromJson(Map<String, Object?> json) =>
      _$SyncProductGroupsPageFromJson(json);

  final List<SyncProductGroup> records;
  @JsonKey(name: 'next_cursor')
  final String? nextCursor;
  @JsonKey(name: 'has_more')
  final bool hasMore;

  /// true — the cursor no longer fits (orders were turned on or off for the user: the project's switch or «Может создавать заказы»; or the stream format): `records` is empty; drop the cursor, pull the stream from the beginning and, after its last page, delete the local records that did not come. While `settings.orders.enabled` is false the stream is always empty.
  @JsonKey(name: 'scope_changed')
  final bool scopeChanged;

  Map<String, Object?> toJson() => _$SyncProductGroupsPageToJson(this);
}
