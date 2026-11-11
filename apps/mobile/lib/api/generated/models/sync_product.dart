// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'sync_product.g.dart';

@JsonSerializable()
class SyncProduct {
  const SyncProduct({
    required this.id,
    required this.externalCode,
    required this.name,
    required this.brand,
    required this.category,
    required this.attributes,
    required this.weightKg,
    required this.vatRate,
    required this.active,
  });

  factory SyncProduct.fromJson(Map<String, Object?> json) =>
      _$SyncProductFromJson(json);

  final String id;
  @JsonKey(name: 'external_code')
  final String externalCode;
  final String name;
  final String? brand;
  final String? category;
  final Map<String, String> attributes;
  @JsonKey(name: 'weight_kg')
  final String weightKg;
  @JsonKey(name: 'vat_rate')
  final String? vatRate;
  final bool active;

  Map<String, Object?> toJson() => _$SyncProductToJson(this);
}
