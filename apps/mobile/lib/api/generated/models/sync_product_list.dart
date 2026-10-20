// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'sync_product_list_kind.dart';

part 'sync_product_list.g.dart';

@JsonSerializable()
class SyncProductList {
  const SyncProductList({
    required this.id,
    required this.key,
    required this.name,
    required this.kind,
    required this.active,
    required this.productIds,
  });

  factory SyncProductList.fromJson(Map<String, Object?> json) =>
      _$SyncProductListFromJson(json);

  final String id;
  final String key;
  final String name;
  final SyncProductListKind kind;
  final bool active;
  @JsonKey(name: 'product_ids')
  final List<String> productIds;

  Map<String, Object?> toJson() => _$SyncProductListToJson(this);
}
