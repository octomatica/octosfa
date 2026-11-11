// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'sync_price.g.dart';

@JsonSerializable()
class SyncPrice {
  const SyncPrice({
    required this.id,
    required this.priceListId,
    required this.productId,
    required this.price,
    required this.active,
  });

  factory SyncPrice.fromJson(Map<String, Object?> json) =>
      _$SyncPriceFromJson(json);

  final String id;
  @JsonKey(name: 'price_list_id')
  final String priceListId;
  @JsonKey(name: 'product_id')
  final String productId;
  final String price;
  final bool active;

  Map<String, Object?> toJson() => _$SyncPriceToJson(this);
}
