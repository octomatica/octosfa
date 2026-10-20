// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'sync_outlet_assortment.g.dart';

@JsonSerializable()
class SyncOutletAssortment {
  const SyncOutletAssortment({
    required this.id,
    required this.listId,
    required this.outletId,
    required this.productId,
    required this.active,
  });

  factory SyncOutletAssortment.fromJson(Map<String, Object?> json) =>
      _$SyncOutletAssortmentFromJson(json);

  final String id;
  @JsonKey(name: 'list_id')
  final String listId;
  @JsonKey(name: 'outlet_id')
  final String outletId;
  @JsonKey(name: 'product_id')
  final String productId;
  final bool active;

  Map<String, Object?> toJson() => _$SyncOutletAssortmentToJson(this);
}
