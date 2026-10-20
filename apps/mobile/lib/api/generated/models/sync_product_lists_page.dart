// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'sync_product_list.dart';

part 'sync_product_lists_page.g.dart';

@JsonSerializable()
class SyncProductListsPage {
  const SyncProductListsPage({
    required this.records,
    required this.nextCursor,
    required this.hasMore,
    required this.scopeChanged,
  });

  factory SyncProductListsPage.fromJson(Map<String, Object?> json) =>
      _$SyncProductListsPageFromJson(json);

  final List<SyncProductList> records;
  @JsonKey(name: 'next_cursor')
  final String? nextCursor;
  @JsonKey(name: 'has_more')
  final bool hasMore;

  /// true — the cursor no longer fits (the current config version refers to other lists, or the stream format): `records` is empty; drop the cursor, pull the stream from the beginning and, after its last page, delete the local lists that did not come (ADR-0031). Apply pages of the SKU streams only together with the config version of the same response (ADR-0031 п. 1).
  @JsonKey(name: 'scope_changed')
  final bool scopeChanged;

  Map<String, Object?> toJson() => _$SyncProductListsPageToJson(this);
}
