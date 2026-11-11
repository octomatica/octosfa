// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'sync_product.dart';

part 'sync_products_page.g.dart';

@JsonSerializable()
class SyncProductsPage {
  const SyncProductsPage({
    required this.records,
    required this.nextCursor,
    required this.hasMore,
    required this.scopeChanged,
  });

  factory SyncProductsPage.fromJson(Map<String, Object?> json) =>
      _$SyncProductsPageFromJson(json);

  final List<SyncProduct> records;
  @JsonKey(name: 'next_cursor')
  final String? nextCursor;
  @JsonKey(name: 'has_more')
  final bool hasMore;

  /// true — the cursor no longer fits (the stream format changed, e.g. version 2 added `weight_kg` and `vat_rate`): `records` is empty; drop the cursor, pull the stream from the beginning and, after its last page, delete the local SKU that did not come (ADR-0019 п. 4).
  @JsonKey(name: 'scope_changed')
  final bool scopeChanged;

  Map<String, Object?> toJson() => _$SyncProductsPageToJson(this);
}
